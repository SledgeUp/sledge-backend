import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createConsumerApi } from "./app";
import { migrate, migrationManifest } from "./migrations";
import { socialAccess } from "./social";
import type { Database, Tx } from "./db";
import type {
  Principal,
  PracticeTerms,
  PracticeAction,
  PracticeRound,
  PracticeQuote,
  PracticeReceipt,
} from "@vertigo/consumer-contracts";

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

const sampleQuestion = {
  title: "Will the home team score 180 or more?",
  yesCriteria: "Official total is at least 180.",
  noCriteria: "Official total is below 180.",
  source: "Official sample scorecard",
};
function practiceTerms(overrides: Partial<PracticeTerms> = {}): PracticeTerms {
  return {
    title: "Saturday round",
    kind: "pool",
    category: "Cricket",
    visibility: "members",
    roomId: null,
    questions: [sampleQuestion],
    closeAt: new Date(Date.now() + 86400000).toISOString(),
    determinationAt: new Date(Date.now() + 172800000).toISOString(),
    minimum: 2,
    funding: "participant",
    format: "individual",
    feeBps: 0,
    resolver: "source",
    resolverId: null,
    backupId: null,
    reviewerId: null,
    objectionHours: 24,
    reviewHours: 48,
    voidPolicy: "refund",
    shareConsent: true,
    ...overrides,
  };
}
async function practiceGroup(
  host: string,
  members: string[],
  visibility: "public" | "private" = "private",
) {
  const group = await success(host, "/groups", "POST", {
    name: "Practice group",
    visibility,
  });
  for (const subject of members) {
    const invite = await success(
      host,
      "/groups/" + group.id + "/invites",
      "POST",
      { maxUses: 1, hours: 24 },
    );
    await success(subject, "/invites/" + invite.token + "/accept", "POST");
  }
  return group.id as string;
}
const createRound = (
  host: string,
  groupId: string,
  terms: PracticeTerms,
): Promise<PracticeRound> =>
  success(host, "/practice/groups/" + groupId + "/rounds", "POST", terms);
const perform = (
  who: string,
  id: string,
  action: PracticeAction,
): Promise<PracticeRound> =>
  success(who, "/practice/rounds/" + id + "/actions", "POST", action);
const getQuote = (
  who: string,
  id: string,
  side: "yes" | "no",
  stake: 6 | 12 = 12,
): Promise<PracticeQuote> =>
  success(who, "/practice/rounds/" + id + "/quote", "POST", { side, stake });
async function enter(who: string, id: string, side: "yes" | "no") {
  const q = await getQuote(who, id, side);
  const pending = await perform(who, id, {
    type: "commit-pool",
    quoteId: q.id,
  });
  const ent = pending.myEntries[0];
  expect(ent?.status).toBe("pending");
  return perform(who, id, { type: "confirm-pool", entryId: ent!.id });
}
const receipt = (who: string, roundId: string): Promise<PracticeReceipt> =>
  success(who, "/practice/receipts").then(
    (rs: PracticeReceipt[]) => rs.find((r) => r.roundId === roundId)!,
  );
const contestQuestions = [
  sampleQuestion,
  { ...sampleQuestion, title: "Will both sides score?" },
  { ...sampleQuestion, title: "Will there be three goals?" },
];

describe("B2 isolated practice end-to-end", () => {
  it("publishes immutable private pool, reviews a fixed estimate, rejects stale reviews and credits own receipt after removal", async () => {
    const gid = await practiceGroup("pool-host", ["pool-friend"]);
    const path = "/practice/groups/" + gid + "/rounds";
    expect((await api("outsider", path)).status).toBe(404);
    expect(
      (await api("pool-friend", path, "POST", practiceTerms())).status,
    ).toBe(403);
    expect(
      (
        await api(
          "pool-host",
          path,
          "POST",
          practiceTerms({ determinationAt: new Date(0).toISOString() }),
        )
      ).status,
    ).toBe(400);
    const r = await createRound("pool-host", gid, practiceTerms());
    expect(r.provenance).toBe("fixture");
    expect(
      (await success(null, "/practice/discover")).map(
        (x: { id: string }) => x.id,
      ),
    ).not.toContain(r.id);
    expect(
      (await success("outsider", "/practice/discover")).map(
        (x: { id: string }) => x.id,
      ),
    ).not.toContain(r.id);
    expect(
      (await success("pool-friend", "/practice/discover")).map(
        (x: { id: string }) => x.id,
      ),
    ).toContain(r.id);
    expect((await api("outsider", "/practice/rounds/" + r.id)).status).toBe(
      404,
    );
    const q = await getQuote("pool-host", r.id, "yes");
    expect(q).toMatchObject({
      stake: 12,
      estimatedGross: 20,
      estimatedNet: 8,
      fee: 0,
      sampleYes: 60,
      sampleNo: 40,
    });
    const old = await getQuote("pool-friend", r.id, "no");
    const pending = await perform("pool-host", r.id, {
      type: "commit-pool",
      quoteId: q.id,
    });
    expect(
      (await perform("pool-host", r.id, { type: "commit-pool", quoteId: q.id }))
        .myEntries[0]?.id,
    ).toBe(pending.myEntries[0]?.id);
    expect((await receipt("pool-host", r.id)).status).toBe("pending");
    expect(
      (
        await api(
          "pool-friend",
          "/practice/rounds/" + r.id + "/actions",
          "POST",
          { type: "commit-pool", quoteId: old.id },
        )
      ).status,
    ).toBe(409);
    await perform("pool-host", r.id, {
      type: "confirm-pool",
      entryId: pending.myEntries[0]!.id,
    });
    const confirmed = await enter("pool-friend", r.id, "no");
    expect(confirmed.sideTotals).toEqual({ yes: 12, no: 12 });
    expect(confirmed.myEntries).toHaveLength(1);
    expect(confirmed.myEntries[0]?.answers).toEqual(["no"]);
    await perform("pool-host", r.id, { type: "close" });
    expect(
      (
        await api(
          "pool-friend",
          "/practice/rounds/" + r.id + "/quote",
          "POST",
          { side: "yes", stake: 12 },
        )
      ).status,
    ).toBe(410);
    expect(
      (
        await perform("pool-host", r.id, {
          type: "propose",
          outcomes: ["yes"],
          evidence: "Practice scorecard recorded 184",
        })
      ).status,
    ).toBe("provisional");
    expect(
      (
        await perform("pool-friend", r.id, {
          type: "object",
          reason: "Please review scorecard",
        })
      ).status,
    ).toBe("disputed");
    expect(
      (
        await api(
          "pool-friend",
          "/practice/rounds/" + r.id + "/actions",
          "POST",
          { type: "review", decision: "uphold", evidence: "Test" },
        )
      ).status,
    ).toBe(403);
    const friend = (await success("pool-friend", "/me")).id;
    await success(
      "pool-host",
      "/groups/" + gid + "/members/" + friend + "/remove",
      "POST",
    );
    expect((await api("pool-friend", "/practice/rounds/" + r.id)).status).toBe(
      404,
    );
    const reviewed = await perform("pool-host", r.id, {
      type: "review",
      decision: "uphold",
      evidence: "Fixture reviewer independently checked the evidence",
    });
    expect(reviewed.status).toBe("final");
    expect((await receipt("pool-host", r.id)).status).toBe("final");
    await perform("pool-host", r.id, { type: "credit" });
    await perform("pool-host", r.id, { type: "credit" });
    expect(await receipt("pool-host", r.id)).toMatchObject({
      status: "credited",
      stake: 12,
      gross: 20,
      net: 8,
    });
    expect(await receipt("pool-friend", r.id)).toMatchObject({
      status: "lost",
      gross: 0,
      net: -12,
    });
    expect(
      (await success("pool-friend", "/inbox")).some((i: { message: string }) =>
        i.message.includes("Practice"),
      ),
    ).toBe(false);
  });
  it("returns a one-sided example stake, cancels pending entries and preserves fixture opt-out", async () => {
    const gid = await practiceGroup("void-host", ["void-friend"]);
    const r = await createRound("void-host", gid, practiceTerms());
    await success("void-host", "/practice/preferences", "PATCH", {
      notifications: false,
    });
    await enter("void-host", r.id, "yes");
    const q = await getQuote("void-friend", r.id, "no");
    await perform("void-friend", r.id, { type: "commit-pool", quoteId: q.id });
    expect((await perform("void-host", r.id, { type: "close" })).status).toBe(
      "void",
    );
    await perform("void-host", r.id, { type: "credit" });
    expect(await receipt("void-host", r.id)).toMatchObject({
      status: "refunded",
      gross: 12,
      net: 0,
    });
    expect(await receipt("void-friend", r.id)).toMatchObject({
      status: "cancelled",
      stake: 0,
    });
    expect(
      (await success("void-host", "/inbox")).some((i: { message: string }) =>
        i.message.includes("Practice"),
      ),
    ).toBe(false);
  });
  it("locks team snapshots and per-member approvals, invalidates approvals on edits, scores and distributes a tied example", async () => {
    const gid = await practiceGroup("contest-host", [
      "teammate",
      "other-contestant",
    ]);
    const id = (await success("teammate", "/me")).id;
    const team = await success(
      "contest-host",
      "/groups/" + gid + "/teams",
      "POST",
      { name: "Blue XI" },
    );
    await success("teammate", "/teams/" + team.id + "/members", "POST", {
      userId: id,
      version: 1,
    });
    const other = await success(
      "other-contestant",
      "/groups/" + gid + "/teams",
      "POST",
      { name: "Red XI" },
    );
    const r = await createRound(
      "contest-host",
      gid,
      practiceTerms({
        kind: "competition",
        title: "Football contest",
        format: "team",
        questions: contestQuestions,
      }),
    );
    let v = await perform("contest-host", r.id, {
      type: "join-contest",
      teamId: team.id,
      teamVersion: 2,
    });
    let e = v.myEntries[0]!;
    v = await perform("contest-host", r.id, {
      type: "answers",
      entryId: e.id,
      revision: e.revision,
      answers: ["yes", "yes", "no"],
    });
    e = v.myEntries[0]!;
    await perform("contest-host", r.id, {
      type: "approve",
      entryId: e.id,
      revision: e.revision,
    });
    expect(
      (
        await api(
          "contest-host",
          "/practice/rounds/" + r.id + "/actions",
          "POST",
          { type: "lock", entryId: e.id, revision: e.revision },
        )
      ).status,
    ).toBe(409);
    v = await perform("teammate", r.id, {
      type: "answers",
      entryId: e.id,
      revision: e.revision,
      answers: ["yes", "yes", "no"],
    });
    e = v.myEntries[0]!;
    expect(e.approvals).toEqual([]);
    await perform("contest-host", r.id, {
      type: "approve",
      entryId: e.id,
      revision: e.revision,
    });
    await perform("teammate", r.id, {
      type: "approve",
      entryId: e.id,
      revision: e.revision,
    });
    v = await perform("contest-host", r.id, {
      type: "lock",
      entryId: e.id,
      revision: e.revision,
    });
    expect(v.myEntries[0]?.status).toBe("locked");
    expect(
      (
        await api("teammate", "/practice/rounds/" + r.id + "/actions", "POST", {
          type: "answers",
          entryId: e.id,
          revision: e.revision,
          answers: ["no", "no", "yes"],
        })
      ).status,
    ).toBe(409);
    let otherView = await perform("other-contestant", r.id, {
        type: "join-contest",
        teamId: other.id,
        teamVersion: 1,
      }),
      oe = otherView.myEntries[0]!;
    otherView = await perform("other-contestant", r.id, {
      type: "answers",
      entryId: oe.id,
      revision: oe.revision,
      answers: ["yes", "yes", "no"],
    });
    oe = otherView.myEntries[0]!;
    await perform("other-contestant", r.id, {
      type: "approve",
      entryId: oe.id,
      revision: oe.revision,
    });
    await perform("other-contestant", r.id, {
      type: "lock",
      entryId: oe.id,
      revision: oe.revision,
    });
    await perform("contest-host", r.id, { type: "close" });
    await perform("contest-host", r.id, {
      type: "propose",
      outcomes: ["yes", "yes", "no"],
      evidence: "Example verified source",
    });
    const final = await perform("contest-host", r.id, { type: "finalize" });
    expect(final.standings.map((x) => x.score)).toEqual([3, 3]);
    await perform("contest-host", r.id, { type: "credit" });
    const receipts = await Promise.all([
      receipt("contest-host", r.id),
      receipt("teammate", r.id),
      receipt("other-contestant", r.id),
    ]);
    expect(receipts.reduce((sum, r) => sum + (r.gross ?? 0), 0)).toBe(200);
    expect(
      receipts
        .slice(0, 2)
        .map((r) => r.gross)
        .sort(),
    ).toEqual([40, 60]);
    const recapped = await perform("teammate", r.id, {
      type: "reason",
      reason: "We agreed on common picks.",
    });
    expect(
      (
        await perform("contest-host", r.id, {
          type: "react",
          recapId: recapped.recap[0]!.id,
        })
      ).recap[0]?.reactionCount,
    ).toBe(1);
  });
  it("supports prepaid prize fixture, source role recusal, independent review and public-safe discovery", async () => {
    const gid = await practiceGroup(
      "ind-host",
      ["primary", "backup", "reviewer", "entrant"],
      "public",
    );
    const primary = (await success("primary", "/me")).id,
      backup = (await success("backup", "/me")).id,
      reviewer = (await success("reviewer", "/me")).id;
    const r = await createRound(
      "ind-host",
      gid,
      practiceTerms({
        kind: "competition",
        funding: "sponsor",
        minimum: 1,
        questions: contestQuestions,
        visibility: "open",
        resolver: "member",
        resolverId: primary,
        backupId: backup,
        reviewerId: reviewer,
      }),
    );
    expect(
      (await success("outsider", "/practice/groups/" + gid + "/rounds")).map(
        (x: { id: string }) => x.id,
      ),
    ).toContain(r.id);
    expect(
      (await success(null, "/practice/discover")).map(
        (x: { id: string }) => x.id,
      ),
    ).toContain(r.id);
    expect((await api("outsider", "/practice/rounds/" + r.id)).status).toBe(
      403,
    );
    expect(
      (
        await api("reviewer", "/practice/rounds/" + r.id + "/actions", "POST", {
          type: "join-contest",
          teamId: null,
          teamVersion: null,
        })
      ).status,
    ).toBe(403);
    let e = (
      await perform("entrant", r.id, {
        type: "join-contest",
        teamId: null,
        teamVersion: null,
      })
    ).myEntries[0]!;
    e = (
      await perform("entrant", r.id, {
        type: "answers",
        entryId: e.id,
        revision: e.revision,
        answers: ["yes", "no", "no"],
      })
    ).myEntries[0]!;
    await perform("entrant", r.id, {
      type: "approve",
      entryId: e.id,
      revision: e.revision,
    });
    await perform("entrant", r.id, {
      type: "lock",
      entryId: e.id,
      revision: e.revision,
    });
    await perform("ind-host", r.id, { type: "close" });
    expect(
      (
        await api("ind-host", "/practice/rounds/" + r.id + "/actions", "POST", {
          type: "propose",
          outcomes: ["yes", "no", "no"],
          evidence: "Evidence",
        })
      ).status,
    ).toBe(403);
    await perform("primary", r.id, { type: "recuse" });
    expect(
      (
        await api("primary", "/practice/rounds/" + r.id + "/actions", "POST", {
          type: "propose",
          outcomes: ["yes", "no", "no"],
          evidence: "Evidence",
        })
      ).status,
    ).toBe(403);
    await perform("backup", r.id, {
      type: "propose",
      outcomes: ["yes", "no", "no"],
      evidence: "Backup reviewed evidence",
    });
    await perform("entrant", r.id, {
      type: "object",
      reason: "Verify the second question",
    });
    const reviewerView = await success("reviewer", "/practice/rounds/" + r.id);
    expect(reviewerView.reviewObjections).toEqual([
      "Verify the second question",
    ]);
    expect(
      (
        await api("ind-host", "/practice/rounds/" + r.id + "/actions", "POST", {
          type: "review",
          decision: "uphold",
          evidence: "Evidence",
        })
      ).status,
    ).toBe(403);
    await perform("reviewer", r.id, {
      type: "review",
      decision: "uphold",
      evidence: "Source independently checked",
    });
    await perform("ind-host", r.id, { type: "credit" });
    expect(await receipt("entrant", r.id)).toMatchObject({
      stake: 0,
      gross: 100,
      net: 100,
      score: 3,
      status: "credited",
    });
  });
  it("disables practice commands when the environment is not enabled", async () => {
    const inactive = createConsumerApi({
      db,
      origin,
      authenticate: async () => ({ subject: "maya", sessionId: "session" }),
    });
    expect((await inactive.request("/api/v1/practice/receipts")).status).toBe(
      503,
    );
  });
});
const db: Database = {
  ...txAdapter(pg),
  transaction: (fn) => pg.transaction((p) => fn(txAdapter(p))),
};
const as = (subject: string | null, sessionId = "session") =>
  createConsumerApi({
    db,
    origin,
    practiceEnabled: true,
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
    ).toHaveLength(migrationManifest.length);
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
