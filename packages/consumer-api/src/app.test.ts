import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createConsumerApi } from "./app";
import { migrate, migrationManifest } from "./migrations";
import { socialAccess } from "./social";
import type { Database, Tx } from "./db";
import type { Principal } from "@vertigo/consumer-contracts";

// Auth is injected only by the test process; the deployed route always verifies Supabase.
const origin = "http://127.0.0.1:3200";
const pg = new PGlite();
const txAdapter = (p: {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;
  exec: (sql: string) => Promise<unknown>;
}): Tx => ({
  async query<T extends Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) {
    if (migrationManifest.some((m) => m.sql === sql)) {
      await p.exec(sql);
      return { rows: [] };
    }
    return { rows: (await p.query(sql, params)).rows as T[] };
  },
});
const db: Database = {
  ...txAdapter(pg),
  transaction: (fn) => pg.transaction((p) => fn(txAdapter(p))),
};
const as = (subject: string | null, sessionId = "session") =>
  createConsumerApi({
    db,
    origin,
    authenticate: async () => (subject ? { subject, sessionId } : null),
    jobSecret: "test-scheduler-secret",
    drainJobs: async () => ({ processed: 0 }),
  });
const api = async (
  subject: string | null,
  path: string,
  method = "GET",
  data?: unknown,
  sessionId = "session",
  requestOrigin = origin,
) => {
  const response = await as(subject, sessionId).request("/api/v1" + path, {
    method,
    headers: { origin: requestOrigin, "content-type": "application/json" },
    body: method === "GET" ? undefined : JSON.stringify(data ?? {}),
  });
  const raw = await response.json();
  return { status: response.status, ...raw, headers: response.headers };
};
const success = async (
  subject: string | null,
  path: string,
  method = "GET",
  data?: unknown,
) => {
  const r = await api(subject, path, method, data);
  expect(r.ok, JSON.stringify(r.error)).toBe(true);
  return r.data;
};
let maya: Principal,
  rohan: Principal,
  outsider: Principal,
  privateId: string,
  publicId: string,
  inviteId: string,
  inviteToken: string,
  teamId: string,
  draftId: string;
beforeAll(async () => {
  await pg.exec("CREATE ROLE consumer_runtime");
  await migrate(db);
  await migrate(db);
  maya = { userId: (await success("maya", "/me")).id, sessionId: "session" };
  rohan = { userId: (await success("rohan", "/me")).id, sessionId: "session" };
  outsider = {
    userId: (await success("outsider", "/me")).id,
    sessionId: "session",
  };
}, 30000);
afterAll(async () => {
  await pg.close();
});

describe("B1 consumer integration against embedded PostgreSQL", () => {
  it("migration repeatability, runtime privilege boundary, stable verified identity and private responses", async () => {
    expect(
      (await db.query("SELECT id FROM consumer.migrations")).rows,
    ).toHaveLength(1);
    expect(
      (
        await db.query(
          "SELECT has_table_privilege('consumer_runtime','consumer.migrations','UPDATE') AS allowed",
        )
      ).rows[0]?.allowed,
    ).toBe(false);
    expect(
      (
        await db.query(
          "SELECT has_table_privilege('consumer_runtime','consumer.groups','INSERT') AS allowed",
        )
      ).rows[0]?.allowed,
    ).toBe(true);
    expect((await success("maya", "/me")).id).toBe(maya.userId);
    expect((await api(null, "/me")).status).toBe(401);
    expect(
      (
        await api(
          "maya",
          "/me",
          "PATCH",
          { displayName: "Maya" },
          "session",
          "https://untrusted.invalid",
        )
      ).status,
    ).toBe(403);
    expect((await api("maya", "/me")).headers.get("cache-control")).toContain(
      "no-store",
    );
    expect(
      (await success("maya", "/me", "PATCH", { displayName: "Maya" }))
        .displayName,
    ).toBe("Maya");
    expect(
      (await success("rohan", "/me", "PATCH", { displayName: "Rohan" }))
        .displayName,
    ).toBe("Rohan");
    expect(
      (
        await api("maya", "/groups", "POST", {
          name: "a".repeat(66000),
          visibility: "public",
        })
      ).status,
    ).toBe(413);
    const c = await success(null, "/catalog");
    expect(c.executionEnabled).toBe(false);
    expect(c.provenance).toBe("fixture");
    const provider = createConsumerApi({
      origin,
      authenticate: async () => null,
      readPublicCatalog: async () => ({
        items: [
          {
            ...c.items[0],
            provenance: "provider",
            sourceLabel: "Test source",
            sourceId: "test-source",
          },
        ],
        asOf: c.asOf,
        provenance: "live",
        freshness: "stale",
        executionEnabled: false,
      }),
    });
    const stale = await provider.request("/api/v1/catalog");
    expect(stale.status).toBe(200);
    expect((await stale.json()).data.freshness).toBe("stale");
    const failed = createConsumerApi({
      origin,
      authenticate: async () => null,
      readPublicCatalog: async () => {
        throw new Error("source unavailable");
      },
    });
    expect((await failed.request("/api/v1/catalog")).status).toBe(503);
  });
  it("creates groups, rejects unauthenticated mutation, honors public and private discovery", async () => {
    expect(
      (
        await api(null, "/groups", "POST", {
          name: "Hidden",
          visibility: "private",
        })
      ).status,
    ).toBe(401);
    privateId = (
      await success("maya", "/groups", "POST", {
        name: "The Pavilion",
        visibility: "private",
      })
    ).id;
    publicId = (
      await success("maya", "/groups", "POST", {
        name: "Weekend XI",
        visibility: "public",
      })
    ).id;
    expect(
      (await success("maya", "/groups")).map((g: { id: string }) => g.id),
    ).toContain(privateId);
    expect(
      (await success("outsider", "/groups")).map((g: { id: string }) => g.id),
    ).not.toContain(privateId);
    expect((await api("outsider", "/groups/" + privateId)).status).toBe(404);
    expect(
      (await api("outsider", "/groups/" + privateId + "/join", "POST")).status,
    ).toBe(404);
    expect((await success(null, "/groups/" + publicId)).members).toEqual([]);
    await success("outsider", "/groups/" + publicId + "/join", "POST");
    expect((await success("outsider", "/groups/" + publicId)).role).toBe(
      "member",
    );
    expect(
      (
        await api("outsider", "/groups/" + publicId, "PATCH", {
          name: "Other",
          visibility: "public",
          version: 1,
        })
      ).status,
    ).toBe(403);
  });
  it("hashed invites expose limited preview, consume once, reject exhausted/revoked and expired tokens", async () => {
    const invite = await success(
      "maya",
      "/groups/" + privateId + "/invites",
      "POST",
      { hours: 24, maxUses: 1 },
    );
    inviteId = invite.id;
    inviteToken = invite.token;
    expect(
      (
        await db.query("SELECT token_hash FROM consumer.invites WHERE id=$1", [
          inviteId,
        ])
      ).rows[0]?.token_hash,
    ).not.toEqual(inviteToken);
    expect(await success(null, "/invites/" + inviteToken + "/preview")).toEqual(
      { name: "The Pavilion" },
    );
    expect(
      (await api("outsider", "/groups/" + privateId + "/invites", "POST"))
        .status,
    ).toBe(404);
    await success("rohan", "/invites/" + inviteToken + "/accept", "POST");
    await success("rohan", "/invites/" + inviteToken + "/accept", "POST");
    expect(
      (
        await db.query("SELECT uses FROM consumer.invites WHERE id=$1", [
          inviteId,
        ])
      ).rows[0]?.uses,
    ).toBe(1);
    expect(
      (await api("outsider", "/invites/" + inviteToken + "/accept", "POST"))
        .status,
    ).toBe(410);
    const rev = await success(
      "maya",
      "/groups/" + privateId + "/invites",
      "POST",
      { hours: 24, maxUses: 2 },
    );
    await success("maya", "/invites/" + rev.id + "/revoke", "POST");
    expect((await api(null, "/invites/" + rev.token + "/preview")).status).toBe(
      410,
    );
    const exp = await success(
      "maya",
      "/groups/" + privateId + "/invites",
      "POST",
      { hours: 24, maxUses: 2 },
    );
    await db.query(
      "UPDATE consumer.invites SET expires_at=now()-interval '1 second' WHERE id=$1",
      [exp.id],
    );
    expect(
      (await api("outsider", "/invites/" + exp.token + "/accept", "POST"))
        .status,
    ).toBe(410);
    const single = await success(
      "maya",
      "/groups/" + privateId + "/invites",
      "POST",
      { hours: 24, maxUses: 1 },
    );
    const results = await Promise.all([
      api("fresh-one", "/invites/" + single.token + "/accept", "POST"),
      api("fresh-two", "/invites/" + single.token + "/accept", "POST"),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 410]);
    expect(
      (
        await db.query("SELECT uses FROM consumer.invites WHERE id=$1", [
          single.id,
        ])
      ).rows[0]?.uses,
    ).toBe(1);
  });
  it("role enforcement, group revisions, room and roster snapshots", async () => {
    const path = "/groups/" + privateId;
    expect(
      (await api("rohan", path + "/rooms", "POST", { name: "Matchday" }))
        .status,
    ).toBe(403);
    await success("maya", path + "/members/" + rohan.userId + "/role", "POST", {
      role: "host",
    });
    const room = await success("rohan", path + "/rooms", "POST", {
      name: "Matchday",
      description: "Saturday fixtures",
    });
    await success("rohan", "/rooms/" + room.id, "PATCH", {
      name: "Sunday round",
      description: "New round",
      version: 1,
    });
    expect(
      (
        await api("rohan", "/rooms/" + room.id, "PATCH", {
          name: "Old edit",
          version: 1,
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await api("rohan", path, "PATCH", {
          name: "Pavilion",
          visibility: "public",
          version: 1,
        })
      ).status,
    ).toBe(403);
    await success("maya", path, "PATCH", {
      name: "Pavilion",
      visibility: "private",
      version: 1,
    });
    expect(
      (
        await api("maya", path, "PATCH", {
          name: "Stale edit",
          visibility: "private",
          version: 1,
        })
      ).status,
    ).toBe(409);
    const team = await success("maya", path + "/teams", "POST", {
      name: "Blue XI",
    });
    teamId = team.id;
    expect(
      (
        await api("maya", "/teams/" + teamId + "/members", "POST", {
          userId: rohan.userId,
          version: 1,
        })
      ).status,
    ).toBe(403);
    await success("rohan", "/teams/" + teamId + "/members", "POST", {
      userId: rohan.userId,
      version: 1,
    });
    expect((await success("rohan", path)).teams[0].userIds.sort()).toEqual(
      [maya.userId, rohan.userId].sort(),
    );
    const snapshot = await db.transaction((tx) =>
      socialAccess.lockRoster(tx, maya, teamId, 2),
    );
    expect(snapshot.version).toBe(2);
    await expect(
      db.transaction((tx) => socialAccess.lockRoster(tx, maya, teamId, 1)),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      (await api("rohan", path + "/members/" + maya.userId + "/remove", "POST"))
        .status,
    ).toBe(403);
  });
  it("draft membership, immutable revisions, collaborator attribution and stale revision handling", async () => {
    const d = await success("maya", "/drafts", "POST", {
      groupId: privateId,
      name: "Weekend combo",
    });
    draftId = d.id;
    expect((await api("rohan", "/drafts/" + draftId)).status).toBe(404);
    await success("maya", "/drafts/" + draftId + "/collaborators", "POST", {
      userId: rohan.userId,
    });
    await success("maya", "/drafts/" + draftId + "/collaborators", "POST", {
      userId: rohan.userId,
    });
    const inbox = await success("rohan", "/inbox");
    expect(
      inbox.filter(
        (n: { message: string }) =>
          n.message === "You were invited to a shared draft.",
      ),
    ).toHaveLength(1);
    expect(
      (await api("maya", "/inbox/" + inbox[0].id + "/read", "POST")).status,
    ).toBe(404);
    await success("rohan", "/inbox/" + inbox[0].id + "/read", "POST");
    expect(
      (
        await api("maya", "/drafts/" + draftId + "/collaborators", "POST", {
          userId: outsider.userId,
        })
      ).status,
    ).toBe(404);
    const p = {
      sourceId: "fixture",
      marketId: "A",
      criteriaVersion: "1",
      outcomeId: "yes",
    };
    const q = {
      sourceId: "fixture",
      marketId: "B",
      criteriaVersion: "1",
      outcomeId: "no",
    };
    const r = await success(
      "maya",
      "/drafts/" + draftId + "/revisions",
      "POST",
      { revision: 1, picks: [p] },
    );
    expect(r.picks[0].contributorId).toBe(maya.userId);
    expect(
      (
        await api("rohan", "/drafts/" + draftId + "/revisions", "POST", {
          revision: 1,
          picks: [p, q],
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await api("rohan", "/drafts/" + draftId + "/revisions", "POST", {
          revision: 2,
          picks: [{ ...p, outcomeId: "no" }],
        })
      ).status,
    ).toBe(403);
    const v3 = await success(
      "rohan",
      "/drafts/" + draftId + "/revisions",
      "POST",
      { revision: 2, picks: [p, q] },
    );
    expect(v3.picks[1].contributorId).toBe(rohan.userId);
    expect(v3.digest).not.toBe(r.digest);
    expect(
      (
        await db.query(
          "SELECT revision FROM consumer.draft_revisions WHERE draft_id=$1 ORDER BY revision",
          [draftId],
        )
      ).rows,
    ).toHaveLength(3);
    await expect(
      db.transaction((tx) => socialAccess.lockDraft(tx, maya, draftId, 2)),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      (
        await db.transaction((tx) =>
          socialAccess.lockDraft(tx, maya, draftId, 3),
        )
      ).picks,
    ).toHaveLength(2);
  });
  it("wallet ownership proof is scoped, unique, one-time, and revocable", async () => {
    const wallet = privateKeyToAccount(generatePrivateKey());
    const a = {
      namespace: "eip155",
      network: "84532",
      address: wallet.address,
    };
    const ch = await success("maya", "/wallets/challenge", "POST", a);
    const signature = await wallet.signMessage({ message: ch.message });
    const proof = { challengeId: ch.id, signature };
    expect((await api("rohan", "/wallets/verify", "POST", proof)).status).toBe(
      400,
    );
    expect(
      (await api("maya", "/wallets/verify", "POST", proof, "different-session"))
        .status,
    ).toBe(400);
    const link = await success("maya", "/wallets/verify", "POST", proof);
    expect((await api("maya", "/wallets/verify", "POST", proof)).status).toBe(
      400,
    );
    const other = await success("rohan", "/wallets/challenge", "POST", a);
    expect(
      (
        await api("rohan", "/wallets/verify", "POST", {
          challengeId: other.id,
          signature: await wallet.signMessage({ message: other.message }),
        })
      ).status,
    ).toBe(409);
    await db.transaction((tx) => socialAccess.authorizeWallet(tx, maya, a));
    await success("maya", "/wallets/" + link.id + "/revoke", "POST");
    expect(await success("maya", "/wallets")).toHaveLength(0);
    await expect(
      db.transaction((tx) => socialAccess.authorizeWallet(tx, maya, a)),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("removal immediately cuts private access and invalidates roster version, preserves account", async () => {
    await success(
      "maya",
      "/groups/" + privateId + "/members/" + rohan.userId + "/remove",
      "POST",
    );
    expect((await api("rohan", "/groups/" + privateId)).status).toBe(404);
    expect((await api("rohan", "/drafts/" + draftId)).status).toBe(404);
    expect(await success("rohan", "/inbox")).toEqual([]);
    expect((await success("rohan", "/me")).id).toBe(rohan.userId);
    expect(
      (await api("rohan", "/invites/" + inviteToken + "/accept", "POST"))
        .status,
    ).toBe(410);
    await expect(
      db.transaction((tx) => socialAccess.lockRoster(tx, maya, teamId, 2)),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      (
        await db.transaction((tx) =>
          socialAccess.lockRoster(tx, maya, teamId, 3),
        )
      ).userIds,
    ).toEqual([maya.userId]);
    await expect(
      db.transaction((tx) =>
        socialAccess.authorize(tx, rohan, "market.commit", privateId),
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("authenticates the scheduler without pretending a financial job ran", async () => {
    const app = as(null);
    expect(
      (await app.request("/api/v1/internal/jobs/drain", { method: "POST" }))
        .status,
    ).toBe(403);
    const r = await app.request("/api/v1/internal/jobs/drain", {
      method: "POST",
      headers: { Authorization: "Bearer test-scheduler-secret" },
    });
    expect(r.status).toBe(200);
    expect((await r.json()).data.processed).toBe(0);
  });
});
