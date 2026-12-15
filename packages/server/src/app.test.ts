import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { migrate, migrationManifest, type Database, type Tx } from "@vertigo/consumer-api";
import { limiter } from "./actions";
import { createServer } from "./app";

const FRONTEND = "http://localhost:3200";
const pg = new PGlite();
const adapt = (p: { query: (s: string, v?: unknown[]) => Promise<{ rows: unknown[] }>; exec: (s: string) => Promise<unknown> }): Tx => ({
  async query<T extends Record<string, unknown>>(sql: string, params?: unknown[]) {
    if (migrationManifest.some((m) => m.sql === sql)) {
      await p.exec(sql);
      return { rows: [] };
    }
    return { rows: (await p.query(sql, params)).rows as T[] };
  },
});
const db: Database = { ...adapt(pg), transaction: (fn) => pg.transaction((p) => fn(adapt(p))) };
// Test-only verifier: tokens map to subjects. Production verifies with Supabase.
const server = createServer(
  { FRONTEND_ORIGIN: FRONTEND, CONSUMER_ENVIRONMENT: "sandbox", CONSUMER_JOB_SECRET: "job" },
  { db, verify: async (t) => (t.startsWith("t-") ? { subject: "test|" + t.slice(2), sessionId: "s" } : null) },
);
const call = (path: string, init: RequestInit & { token?: string; origin?: string } = {}) =>
  server.fetch(
    new Request("http://api.test" + path, {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(init.origin !== undefined ? { origin: init.origin } : { origin: FRONTEND }),
        ...(init.token ? { authorization: "Bearer " + init.token } : {}),
        ...init.headers,
      },
    }),
  );

beforeAll(async () => {
  await pg.exec("CREATE ROLE consumer_runtime");
  await migrate(db);
}, 30_000);
afterAll(() => pg.close());

describe("sledge-backend server", () => {
  it("reports health", async () => {
    const r = await server.fetch(new Request("http://api.test/health"));
    expect(await r.json()).toMatchObject({ ok: true, sandbox: true, solana: null });
  });

  it("mounts care and gates operators and analytics through server configuration", async () => {
    const identity = await call("/api/v1/me", { token: "t-care-operator" });
    const { data: { id } } = await identity.json();
    expect((await call("/api/v1/care/operator", { token: "t-care-operator" })).status).toBe(403);
    const configured = createServer(
      { FRONTEND_ORIGIN: FRONTEND, CONSUMER_ENVIRONMENT: "testnet", CONSUMER_OPERATOR_USER_IDS: id, CONSUMER_ANALYTICS_MODE: "pilot" },
      { db, verify: async () => ({ subject: "test|care-operator", sessionId: "s" }) },
    );
    const r = await configured.fetch(new Request("http://api.test/api/v1/care/operator", { headers: { authorization: "Bearer t-care-operator" } }));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, data: { analytics: { enabled: true, enrolled: 0 } } });
    expect(() => createServer({ FRONTEND_ORIGIN: FRONTEND, CONSUMER_ANALYTICS_MODE: "invalid" })).toThrow();
  });

  it("answers CORS preflight only for the frontend origin", async () => {
    const ok = await call("/api/v1/me", { method: "OPTIONS", headers: { "access-control-request-method": "POST", "access-control-request-headers": "authorization,content-type" } });
    expect(ok.status).toBe(204);
    expect(ok.headers.get("access-control-allow-origin")).toBe(FRONTEND);
    expect(ok.headers.get("access-control-allow-headers")?.toLowerCase()).toContain("authorization");
    const bad = await call("/api/v1/me", { method: "OPTIONS", origin: "https://evil.example", headers: { "access-control-request-method": "POST" } });
    expect(bad.headers.get("access-control-allow-origin")).not.toBe("https://evil.example");
    const production = await call("/api/v1/me", { method: "OPTIONS", origin: "https://sledge.live", headers: { "access-control-request-method": "POST" } });
    expect(production.headers.get("access-control-allow-origin")).toBeNull();
  });

  it.each(["https://sledgeup.vercel.app", "https://sledge.live"])(
    "allows both production hosts with FRONTEND_ORIGIN=%s",
    async (frontend) => {
      const configured = createServer(
        { FRONTEND_ORIGIN: frontend, CONSUMER_ENVIRONMENT: "sandbox" },
        { db, verify: async (token) => ({ subject: "test|" + token, sessionId: "s" }) },
      );
      for (const origin of ["https://sledge.live", "https://sledgeup.vercel.app"]) {
        const preflight = await configured.fetch(new Request("http://api.test/api/v1/explore", {
          method: "OPTIONS",
          headers: { origin, "access-control-request-method": "GET", "access-control-request-headers": "content-type,authorization" },
        }));
        expect(preflight.status).toBe(204);
        expect(preflight.headers.get("access-control-allow-origin")).toBe(origin);
        const response = await configured.fetch(new Request("http://api.test/api/v1/groups", {
          method: "POST",
          headers: { origin, "content-type": "application/json", authorization: "Bearer rally-origin-test" },
          body: JSON.stringify({ name: "Domain QA", visibility: "private" }),
        }));
        expect(response.status).toBe(201);
        expect(response.headers.get("access-control-allow-origin")).toBe(origin);
      }
      for (const origin of ["https://sledge.live.evil.example", "https://evil.example", "http://sledge.live", "null", ""]) {
        const preflight = await configured.fetch(new Request("http://api.test/api/v1/explore", {
          method: "OPTIONS", headers: { origin, "access-control-request-method": "GET" },
        }));
        expect(preflight.headers.get("access-control-allow-origin")).toBeNull();
        const response = await configured.fetch(new Request("http://api.test/api/v1/groups", {
          method: "POST",
          headers: { origin, "content-type": "application/json", authorization: "Bearer rally-origin-test" },
          body: JSON.stringify({ name: "Blocked", visibility: "private" }),
        }));
        expect(response.status).toBe(403);
      }
    },
  );

  it("authenticates with a Bearer token and keeps B's write-origin guard", async () => {
    expect((await call("/api/v1/me")).status).toBe(401);
    const me = await call("/api/v1/me", { token: "t-maya" });
    expect(me.status).toBe(200);
    expect(me.headers.get("access-control-allow-origin")).toBe(FRONTEND);
    const created = await call("/api/v1/groups", { method: "POST", token: "t-maya", body: JSON.stringify({ name: "Weekend XI", visibility: "private" }) });
    expect(created.status).toBe(201);
    const blocked = await call("/api/v1/groups", { method: "POST", token: "t-maya", origin: "https://evil.example", body: JSON.stringify({ name: "Nope", visibility: "private" }) });
    expect(blocked.status).toBe(403);
  });

  it("mounts economics and the job drain", async () => {
    const g = await call("/api/v1/economics/grant", { method: "POST", token: "t-maya", body: "{}" });
    expect((await g.json()).data.available).toBe("1000000000");
    const drain = await call("/api/v1/internal/jobs/drain", { method: "POST", origin: "", headers: { authorization: "Bearer job" } });
    const body = await drain.json();
    expect(body.ok).toBe(true);
    expect(body.data.economics.reconciliation.ok).toBe(true);
  });

  it("accepts the Vercel cron GET with the job secret", async () => {
    const ok = await server.fetch(new Request("http://api.test/api/v1/internal/jobs/drain", { headers: { authorization: "Bearer job" } }));
    expect(ok.status).toBe(200);
    expect((await ok.json()).data.economics.reconciliation.ok).toBe(true);
    const bad = await server.fetch(new Request("http://api.test/api/v1/internal/jobs/drain", { headers: { authorization: "Bearer nope" } }));
    expect(bad.status).toBe(403);
  });

  it("lets signed-out visitors reach the public feed, live rooms and stats", async () => {
    // Solana isn't configured in this test, so the routes are absent (404), but they're not behind sign-in (401).
    for (const path of ["/api/v1/explore", "/api/v1/stats", "/api/v1/live/00000000-0000-4000-8000-000000000000"]) {
      const r = await call(path);
      expect(r.status, path).not.toBe(401);
    }
    expect((await call("/api/v1/pools/x")).status).toBe(401);
  });

  it("runs Solana-only in testnet mode: no practice routes, drain still works", async () => {
    const testnet = createServer(
      { FRONTEND_ORIGIN: FRONTEND, CONSUMER_ENVIRONMENT: "testnet", CONSUMER_JOB_SECRET: "job" },
      { db, verify: async (t) => (t.startsWith("t-") ? { subject: "test|" + t.slice(2), sessionId: "s" } : null) },
    );
    const health = await testnet.fetch(new Request("http://api.test/health"));
    expect(await health.json()).toMatchObject({ ok: true, sandbox: false });
    const practice = await testnet.fetch(new Request("http://api.test/api/v1/practice/discover", { headers: { origin: FRONTEND } }));
    expect(practice.status).toBe(503);
    const grant = await testnet.fetch(
      new Request("http://api.test/api/v1/economics/grant", {
        method: "POST",
        headers: { origin: FRONTEND, authorization: "Bearer t-maya", "content-type": "application/json" },
        body: "{}",
      }),
    );
    expect(grant.status).toBe(404);
  });

  it("serves read-only external discovery in testnet mode while sandbox credits stay off", async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request) =>
      String(url).includes("api.overtime.io")
        ? new Response(JSON.stringify({ 20: { id: 20, sport: "Cricket", label: "Indian Premier League", provider: "opticOdds", matchResolveType: "regular" } }), { status: 200 })
        : realFetch(url as string)) as typeof fetch;
    try {
      const testnet = createServer(
        { FRONTEND_ORIGIN: FRONTEND, CONSUMER_ENVIRONMENT: "testnet", CONSUMER_JOB_SECRET: "job" },
        { db, verify: async (t) => (t.startsWith("t-") ? { subject: "test|" + t.slice(2), sessionId: "s" } : null) },
      );
      const get = (path: string) => testnet.fetch(new Request("http://api.test/api/v1" + path, { headers: { origin: FRONTEND, authorization: "Bearer t-maya" } }));
      const r = await get("/economics/venue/catalog");
      expect(r.status).toBe(200);
      expect((await r.json()).data).toMatchObject({ source: "overtime-v2", status: "fresh", action: "link", leagues: [{ id: "overtime-v2:20", sport: "Cricket" }] });
      expect((await get("/economics/venue")).status).toBe(200);
      expect((await get("/economics/balance")).status).toBe(404);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("limits Blink requests per key in a fixed window", () => {
    const allow = limiter(2, 60_000);
    expect([allow("a", 0), allow("a", 1), allow("a", 2), allow("b", 3)]).toEqual([true, true, false, true]);
    expect(allow("a", 60_001)).toBe(true);
  });

  it("does not expose Solana routes when Solana is not configured", async () => {
    expect((await server.fetch(new Request("http://api.test/api/public/pools/11111111111111111111111111111111"))).status).toBe(404);
  });
});
