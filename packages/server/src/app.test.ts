import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { migrate, migrationManifest, type Database, type Tx } from "@vertigo/consumer-api";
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

  it("answers CORS preflight only for the frontend origin", async () => {
    const ok = await call("/api/v1/me", { method: "OPTIONS", headers: { "access-control-request-method": "POST", "access-control-request-headers": "authorization,content-type" } });
    expect(ok.status).toBe(204);
    expect(ok.headers.get("access-control-allow-origin")).toBe(FRONTEND);
    expect(ok.headers.get("access-control-allow-headers")?.toLowerCase()).toContain("authorization");
    const bad = await call("/api/v1/me", { method: "OPTIONS", origin: "https://evil.example", headers: { "access-control-request-method": "POST" } });
    expect(bad.headers.get("access-control-allow-origin")).not.toBe("https://evil.example");
  });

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

  it("does not expose Solana routes when Solana is not configured", async () => {
    expect((await server.fetch(new Request("http://api.test/api/public/pools/11111111111111111111111111111111"))).status).toBe(404);
  });
});
