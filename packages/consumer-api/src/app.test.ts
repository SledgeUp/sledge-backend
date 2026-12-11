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
  ParlayAction,
  ParlayWorkspace,
  ParlayReceipt,
  Draft,
} from "@vertigo/consumer-contracts";
import { fixtureCatalog } from "./catalog";
import { randomUUID } from "node:crypto";
import { recordConsumerFact } from "./analytics";
import { ownedMarketReceipts, ownedParlayReceipts } from "./markets/receipts";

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
describe("B3 collaborative slip practice", () => {
  const draftPath = (id: string) => "/drafts/" + id;
  const reviewPath = (id: string) => "/parlay/drafts/" + id;
  const pick = (marketId: string, outcomeId: "yes" | "no" = "yes") => ({
    sourceId: "vertigo-fixture",
    marketId,
    criteriaVersion: "1",
    outcomeId,
  });
  const makeDraft = async (
    host: string,
    gid: string,
    picks: ReturnType<typeof pick>[],
  ) => {
    const { id } = await success(host, "/drafts", "POST", {
      groupId: gid,
      name: "Shared cricket and football slip",
    });
    return (await success(host, draftPath(id) + "/revisions", "POST", {
      revision: 1,
      picks,
    })) as Draft;
  };
  const invite = async (host: string, other: string, d: Draft) =>
    success(host, draftPath(d.id) + "/collaborators", "POST", {
      userId: (await success(other, "/me")).id,
    });
  const action = async (who: string, id: string, a: ParlayAction) =>
    (await success(
      who,
      reviewPath(id) + "/actions",
      "POST",
      a,
    )) as ParlayWorkspace;
  const read = async (who: string, id: string) =>
    (await success(who, reviewPath(id))) as ParlayWorkspace;
  const binding = (w: ParlayWorkspace) => ({
    reviewId: w.review!.id,
    version: w.review!.version,
  });
  const choose = async (
    who: string,
    d: Draft,
    w: ParlayWorkspace,
    budget: 10 | 20 | null,
    allowPartial = false,
    shareProgress = false,
  ) =>
    action(who, d.id, {
      ...binding(w),
      type: "choose",
      choice: budget === null ? "observer" : "participant",
      budget,
      allowPartial,
      shareProgress,
    });
  const approve = async (who: string, d: Draft) => {
    const w = await read(who, d.id);
    return action(who, d.id, {
      ...binding(w),
      type: "approve",
      quoteDigest: w.review!.myQuote!.digest,
    });
  };
  const receiptAction = async (who: string, r: ParlayReceipt, a: unknown) =>
    (await success(
      who,
      "/parlay/receipts/" + r.id + "/actions",
      "POST",
      a,
    )) as ParlayReceipt;
  it("collaborative revision, independently chosen budgets and exact consent, immutable lock, separate full and partial receipts", async () => {
    const gid = await practiceGroup("b3-host", ["b3-friend"]);
    let d = await makeDraft("b3-host", gid, [pick("cricket-180")]);
    await invite("b3-host", "b3-friend", d);
    d = await success("b3-friend", draftPath(d.id) + "/revisions", "POST", {
      revision: d.revision,
      picks: [pick("cricket-180"), pick("football-score")],
    });
    expect(d.picks.map((p) => p.contributorId)).toEqual([
      (await success("b3-host", "/me")).id,
      (await success("b3-friend", "/me")).id,
    ]);
    expect((await api("outsider", reviewPath(d.id))).status).toBe(404);
    let w = await action("b3-host", d.id, {
      type: "start",
      revision: d.revision,
    });
    expect(w.capability.mode).toBe("individual-fixture");
    w = await choose("b3-host", d, w, 10, false, false);
    expect(
      (
        await api("b3-host", reviewPath(d.id) + "/actions", "POST", {
          ...binding(w),
          type: "approve",
          quoteDigest: w.review!.myQuote!.digest,
        })
      ).status,
    ).toBe(409);
    const prior = w;
    w = await choose("b3-friend", d, w, 20, true, true);
    expect(
      (
        await api("b3-host", reviewPath(d.id) + "/actions", "POST", {
          ...binding(prior),
          type: "lock",
        })
      ).status,
    ).toBe(409);
    expect(w.review!.myQuote).toMatchObject({
      budget: 20,
      partialCost: 10,
      partialGrossIfCorrect: 20,
    });
    expect(w.review!.participants.every((p) => !("budget" in p))).toBe(true);
    expect(
      (
        await api("b3-friend", reviewPath(d.id) + "/actions", "POST", {
          ...binding(w),
          type: "approve",
          quoteDigest: "0".repeat(64),
        })
      ).status,
    ).toBe(409);
    w = await approve("b3-host", d);
    w = await action("b3-friend", d.id, { ...binding(w), type: "reject" });
    expect(
      (
        await api("b3-host", reviewPath(d.id) + "/actions", "POST", {
          ...binding(w),
          type: "lock",
        })
      ).status,
    ).toBe(409);
    w = await choose("b3-friend", d, w, 20, true, true);
    expect(w.review!.participants.every((p) => p.approval === "pending")).toBe(
      true,
    );
    await approve("b3-host", d);
    w = await approve("b3-friend", d);
    w = await action("b3-host", d.id, { ...binding(w), type: "lock" });
    expect(w.review!.status).toBe("locked");
    expect(
      (
        await api("b3-host", draftPath(d.id) + "/revisions", "POST", {
          revision: d.revision,
          picks: [pick("football-score")],
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await api(
          "b3-host",
          draftPath(d.id) + "/collaborators/remove",
          "POST",
          { userId: (await success("b3-friend", "/me")).id },
        )
      ).status,
    ).toBe(409);
    w = await action("b3-host", d.id, { ...binding(w), type: "prepare" });
    const h = w.review!.myReceipt!;
    expect(h.status).toBe("reserved");
    const repeated = await action("b3-host", d.id, {
      ...binding(w),
      type: "prepare",
    });
    expect(repeated.review!.myReceipt!.id).toBe(h.id);
    w = await action("b3-friend", d.id, { ...binding(w), type: "prepare" });
    const f = w.review!.myReceipt!;
    expect(h.id).not.toBe(f.id);
    expect(
      (
        await api("b3-host", "/parlay/receipts/" + f.id + "/actions", "POST", {
          type: "recheck",
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await api("b3-host", "/parlay/receipts/" + h.id + "/actions", "POST", {
          type: "submit",
          scenario: "partial",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await receiptAction("b3-host", h, {
          type: "submit",
          scenario: "filled",
        })
      ).status,
    ).toBe("submitted");
    expect(
      (
        await receiptAction("b3-host", h, {
          type: "submit",
          scenario: "no-fill",
        })
      ).scenario,
    ).toBe("filled");
    expect(
      (
        await receiptAction("b3-friend", f, {
          type: "submit",
          scenario: "partial",
        })
      ).status,
    ).toBe("submitted");
    expect(
      (await receiptAction("b3-host", h, { type: "recheck" })).status,
    ).toBe("filled");
    expect(
      (await receiptAction("b3-friend", f, { type: "recheck" })).status,
    ).toBe("partial");
    const fView = await read("b3-friend", d.id);
    expect(
      fView.review!.participants.find((p) => p.userId === d.ownerId)?.progress,
    ).toBeNull();
    w = await read("b3-host", d.id);
    expect(
      w.review!.participants.find((p) => p.userId !== d.ownerId)?.progress,
    ).toBe("partial");
    const privateAgain = await action("b3-friend", d.id, {
      ...binding(w),
      type: "share",
      shareProgress: false,
    });
    w = await read("b3-host", d.id);
    expect(
      w.review!.participants.find((p) => p.userId !== d.ownerId)?.progress,
    ).toBeNull();
    expect(privateAgain.review!.myShareProgress).toBe(false);
    w = await action("b3-host", d.id, { ...binding(w), type: "results" });
    expect(w.review!.myReceipt).toMatchObject({
      ownership: "individual",
      actualCost: 10,
      gross: 20,
      net: 10,
      status: "settled",
    });
    const friendReceipts = (await success(
      "b3-friend",
      "/parlay/receipts",
    )) as ParlayReceipt[];
    expect(friendReceipts).toHaveLength(1);
    expect(friendReceipts[0]).toMatchObject({
      actualCost: 10,
      gross: 20,
      net: 10,
      status: "settled",
    });
    expect(
      (await receiptAction("b3-friend", f, { type: "recheck" })).status,
    ).toBe("settled");
  });
  it("unknown execution cannot be cancelled, owner can recover their own receipt after group removal", async () => {
    const gid = await practiceGroup("b3-recovery-host", ["b3-recovery-friend"]);
    const d = await makeDraft("b3-recovery-host", gid, [
      pick("football-score", "no"),
    ]);
    await invite("b3-recovery-host", "b3-recovery-friend", d);
    let w = await action("b3-recovery-host", d.id, {
      type: "start",
      revision: d.revision,
    });
    w = await choose("b3-recovery-host", d, w, null);
    w = await choose("b3-recovery-friend", d, w, 10);
    w = await approve("b3-recovery-friend", d);
    w = await action("b3-recovery-host", d.id, { ...binding(w), type: "lock" });
    expect(
      (
        await api("b3-recovery-host", reviewPath(d.id) + "/actions", "POST", {
          ...binding(w),
          type: "prepare",
        })
      ).status,
    ).toBe(403);
    w = await action("b3-recovery-friend", d.id, {
      ...binding(w),
      type: "prepare",
    });
    const r = w.review!.myReceipt!;
    expect(
      (
        await receiptAction("b3-recovery-friend", r, {
          type: "submit",
          scenario: "unknown",
        })
      ).status,
    ).toBe("unknown");
    expect(
      (
        await api(
          "b3-recovery-friend",
          "/parlay/receipts/" + r.id + "/actions",
          "POST",
          { type: "cancel" },
        )
      ).status,
    ).toBe(409);
    await success(
      "b3-recovery-host",
      "/groups/" +
        gid +
        "/members/" +
        (await success("b3-recovery-friend", "/me")).id +
        "/remove",
      "POST",
    );
    expect((await api("b3-recovery-friend", reviewPath(d.id))).status).toBe(
      404,
    );
    w = await read("b3-recovery-host", d.id);
    await action("b3-recovery-host", d.id, { ...binding(w), type: "results" });
    const mine = (await success(
      "b3-recovery-friend",
      "/parlay/receipts",
    )) as ParlayReceipt[];
    expect(mine[0]).toMatchObject({
      status: "unknown",
      gross: null,
      actualCost: null,
    });
    expect(
      await receiptAction("b3-recovery-friend", r, { type: "recheck" }),
    ).toMatchObject({ status: "lost", gross: 0, actualCost: 10, net: -10 });
    expect(await success("b3-recovery-host", "/parlay/receipts")).toEqual([]);
  });
  it("invalidates reviewed revision and roster changes, rejects mixed/stale or unsupported catalog", async () => {
    const gid = await practiceGroup("b3-stale", ["b3-stale-friend"]);
    let d = await makeDraft("b3-stale", gid, [pick("cricket-180")]);
    let w = await action("b3-stale", d.id, {
      type: "start",
      revision: d.revision,
    });
    w = await choose("b3-stale", d, w, 10);
    w = await approve("b3-stale", d);
    await invite("b3-stale", "b3-stale-friend", d);
    expect((await read("b3-stale", d.id)).review!.status).toBe("cancelled");
    expect((await read("b3-stale-friend", d.id)).review).toBeNull();
    expect(
      (
        await api("b3-stale", reviewPath(d.id) + "/actions", "POST", {
          ...binding(w),
          type: "lock",
        })
      ).status,
    ).toBe(409);
    w = await action("b3-stale", d.id, { type: "start", revision: d.revision });
    d = await success("b3-stale", draftPath(d.id) + "/revisions", "POST", {
      revision: d.revision,
      picks: [pick("football-score")],
    });
    expect((await read("b3-stale", d.id)).review!.status).toBe("stale");
    expect(
      (
        await api("b3-stale", reviewPath(d.id) + "/actions", "POST", {
          ...binding(w),
          type: "lock",
        })
      ).status,
    ).toBe(410);
    d = await success("b3-stale", draftPath(d.id) + "/revisions", "POST", {
      revision: d.revision,
      picks: [
        pick("football-score"),
        { ...pick("external"), sourceId: "other-provider" },
      ],
    });
    expect((await read("b3-stale", d.id)).capability.supported).toBe(false);
    expect(
      (
        await api("b3-stale", reviewPath(d.id) + "/actions", "POST", {
          type: "start",
          revision: d.revision,
        })
      ).status,
    ).toBe(400);
    d = await success("b3-stale", draftPath(d.id) + "/revisions", "POST", {
      revision: d.revision,
      picks: [pick("football-score")],
    });
    w = await action("b3-stale", d.id, { type: "start", revision: d.revision });
    await db.query(
      "UPDATE consumer.parlay_reviews SET state=jsonb_set(state,'{expiresAt}',to_jsonb($2::text)) WHERE id=$1",
      [w.review!.id, new Date(0).toISOString()],
    );
    expect((await read("b3-stale", d.id)).review!.status).toBe("expired");
    expect(
      (
        await api("b3-stale", reviewPath(d.id) + "/actions", "POST", {
          ...binding(w),
          type: "choose",
          choice: "participant",
          budget: 10,
          allowPartial: false,
          shareProgress: false,
        })
      ).status,
    ).toBe(410);
    const live = fixtureCatalog();
    const provider = createConsumerApi({
      db,
      origin,
      practiceEnabled: true,
      authenticate: async () => ({ subject: "b3-stale", sessionId: "session" }),
      readPublicCatalog: async () => ({
        ...live,
        provenance: "live",
        freshness: "fresh",
        items: live.items.map((m) => ({ ...m, provenance: "provider" })),
      }),
    });
    expect(
      (
        (await (
          await provider.request("/api/v1" + reviewPath(d.id))
        ).json()) as { data: ParlayWorkspace }
      ).data.capability.supported,
    ).toBe(false);
  });
  it("single prediction supports cancellation, no-fill, and void refund without a second ticket", async () => {
    const gid = await practiceGroup("b3-single", []);
    async function prepared(marketId: string) {
      const d = await makeDraft("b3-single", gid, [pick(marketId)]);
      let w = await action("b3-single", d.id, {
        type: "start",
        revision: d.revision,
      });
      w = await choose("b3-single", d, w, 20, true);
      w = await approve("b3-single", d);
      w = await action("b3-single", d.id, { ...binding(w), type: "lock" });
      w = await action("b3-single", d.id, { ...binding(w), type: "prepare" });
      return { d, w, r: w.review!.myReceipt! };
    }
    const a = await prepared("football-score");
    expect(
      await receiptAction("b3-single", a.r, { type: "cancel" }),
    ).toMatchObject({ status: "cancelled", gross: 0, actualCost: 0 });
    const b = await prepared("cricket-180");
    await receiptAction("b3-single", b.r, {
      type: "submit",
      scenario: "no-fill",
    });
    expect(
      await receiptAction("b3-single", b.r, { type: "recheck" }),
    ).toMatchObject({ status: "no-fill", gross: 0, actualCost: 0, net: 0 });
    const c = await prepared("tech-launch");
    await receiptAction("b3-single", c.r, {
      type: "submit",
      scenario: "partial",
    });
    await receiptAction("b3-single", c.r, { type: "recheck" });
    const w = await action("b3-single", c.d.id, {
      ...binding(c.w),
      type: "results",
    });
    expect(w.review!.myReceipt).toMatchObject({
      status: "refunded",
      actualCost: 10,
      gross: 10,
      net: 0,
    });
    expect(await success("b3-single", "/parlay/receipts")).toHaveLength(3);
    const disabled = createConsumerApi({
      db,
      origin,
      authenticate: async () => ({
        subject: "b3-single",
        sessionId: "session",
      }),
    });
    expect((await disabled.request("/api/v1/parlay/receipts")).status).toBe(
      503,
    );
  });
  it("provides only authorized custom group pool questions for social combinations", async () => {
    const gid = await practiceGroup("b3-native", ["b3-native-friend"]);
    const hiddenGid = await practiceGroup("b3-hidden", []);
    const pool = await createRound("b3-native", gid, practiceTerms());
    const hidden = await createRound("b3-hidden", hiddenGid, practiceTerms());
    let d = await makeDraft("b3-native", gid, [pick("cricket-180")]);
    await invite("b3-native", "b3-native-friend", d);
    const w = await read("b3-native-friend", d.id);
    expect(w.nativeMarkets.map((m) => m.id)).toContain(pool.id);
    expect(w.nativeMarkets.map((m) => m.id)).not.toContain(hidden.id);
    const custom = w.nativeMarkets.find((m) => m.id === pool.id)!;
    d = await success(
      "b3-native-friend",
      draftPath(d.id) + "/revisions",
      "POST",
      {
        revision: d.revision,
        picks: [
          pick("cricket-180"),
          {
            sourceId: custom.sourceId,
            marketId: custom.id,
            criteriaVersion: custom.criteriaVersion,
            outcomeId: "yes",
          },
        ],
      },
    );
    expect(d.picks).toHaveLength(2);
    const mixed = await read("b3-native", d.id);
    expect(mixed.capability).toMatchObject({
      supported: false,
      mode: "read-only",
    });
    expect(mixed.capability.reason).toContain("Mixed sources");
    expect(
      (
        await api("b3-native", reviewPath(d.id) + "/actions", "POST", {
          type: "start",
          revision: d.revision,
        })
      ).status,
    ).toBe(400);
  });
});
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

describe("B4 account care, moderation and pilot readiness",()=>{
 const report=(groupId:string,shareWithHost=false,details="A test report about the group rules.")=>({requestId:randomUUID(),kind:"report",category:"abuse",targetType:"group",targetId:groupId,groupId,details,shareWithHost});
 const personal=(details="I need help accessing my test account.")=>({requestId:randomUUID(),kind:"support",category:"account",targetType:"account",targetId:null,groupId:null,details,shareWithHost:false});
 const closure=()=>({requestId:randomUUID(),kind:"closure",category:"deletion",targetType:"account",targetId:null,groupId:null,details:"Please review this test account for deletion.",shareWithHost:false,confirmation:"REQUEST DELETION"});
 const elevated=async(subject:string,operatorId:string,path:string,method="GET",data?:unknown,enabled=false,environment:"sandbox"|"testnet"="sandbox")=>{
   const app=createConsumerApi({db,origin,practiceEnabled:environment==="sandbox",authenticate:async()=>({subject,sessionId:"session"}),care:{operatorIds:[operatorId],analytics:{enabled,environment}}});
   const r=await app.request("/api/v1"+path,{method,headers:{origin,"content-type":"application/json"},body:method==="GET"?undefined:JSON.stringify(data??{})});
   return {status:r.status,...await r.json(),headers:r.headers};
 };
 it("private and explicitly shared reports, scoped moderation and append-only audit",async()=>{
   const gid=await practiceGroup("care-host",["care-reporter","care-peer"]);
   const privateCase=await success("care-reporter","/care/cases","POST",report(gid));
   const input=report(gid,true,"This report was explicitly shared with the group host.");
   const shared=await success("care-reporter","/care/cases","POST",input);
   expect((await success("care-reporter","/care/cases","POST",input)).id).toBe(shared.id);
   expect((await api("care-peer","/care/groups/"+gid)).status).toBe(403);
   expect((await api("outsider","/care/groups/"+gid)).status).toBe(404);
   expect((await api("outsider","/care/cases","POST",report(gid))).status).toBe(404);
   expect((await api("care-reporter","/care/cases","POST",{...report(gid),targetId:randomUUID()})).status).toBe(400);
   const queue=await success("care-host","/care/groups/"+gid);
   expect(queue.cases).toHaveLength(1);
   expect(queue.cases[0].id).toBe(shared.id);
   expect(queue.cases[0]).not.toHaveProperty("ownerId");
   expect((await api("care-host","/care/group-cases/"+privateCase.id+"/actions","POST",{version:1,status:"in-review",note:"Private case access"})).status).toBe(404);
   expect((await api("care-peer","/care/group-cases/"+shared.id+"/actions","POST",{version:1,status:"in-review",note:"Unauthorized member"})).status).toBe(403);
   expect((await api("care-host","/care/group-cases/"+shared.id+"/actions","POST",{version:1,status:"resolved",note:"Premature closure"})).status).toBe(409);
   const reviewed=await success("care-host","/care/group-cases/"+shared.id+"/actions","POST",{version:1,status:"in-review",note:"Reviewing the shared concern."});
   expect(reviewed).not.toHaveProperty("ownerId");
   expect((await api("care-host","/care/group-cases/"+shared.id+"/actions","POST",{version:1,status:"resolved",note:"Stale update"})).status).toBe(409);
   await success("care-host","/care/group-cases/"+shared.id+"/actions","POST",{version:reviewed.version,status:"resolved",note:"Reviewed and explained the group rule."});
   const userId=(await success("care-reporter","/me")).id;
   await success("care-host","/groups/"+gid+"/members/"+userId+"/remove","POST",{reason:"Synthetic moderation test."});
   expect((await api("care-reporter","/groups/"+gid)).status).toBe(404);
   const mine=await success("care-reporter","/care/cases");
   expect(mine.find((c:{id:string})=>c.id===shared.id)).toMatchObject({status:"resolved",version:3});
   expect(mine.find((c:{id:string})=>c.id===privateCase.id).status).toBe("received");
   expect((await success("care-host","/care/groups/"+gid)).audit).toContainEqual(expect.objectContaining({action:"remove-member",targetId:userId,reason:"Synthetic moderation test."}));
   expect((await db.query("SELECT has_table_privilege('consumer_runtime','consumer.care_case_notes','UPDATE') AS allowed")).rows[0]?.allowed).toBe(false);
   expect((await db.query("SELECT has_table_privilege('consumer_runtime','consumer.group_moderation_audit','DELETE') AS allowed")).rows[0]?.allowed).toBe(false);
 });
 it("personal receipt support, own-only export and deletion review preserve records after removal",async()=>{
   const gid=await practiceGroup("care-export-host",["care-export-user"]);
   const round=await createRound("care-export-host",gid,practiceTerms());
   await enter("care-export-host",round.id,"yes");
   await enter("care-export-user",round.id,"no");
   const own=(await success("care-export-user","/practice/receipts") as PracticeReceipt[])[0]!;
   const other=(await success("care-export-host","/practice/receipts") as PracticeReceipt[])[0]!;
   const ownHelp={...personal("Please review my own practice receipt."),category:"receipt",targetType:"receipt",targetId:own.id};
   const help=await success("care-export-user","/care/cases","POST",ownHelp);
   expect((await api("care-export-user","/care/cases","POST",{...ownHelp,requestId:randomUUID(),targetId:other.id})).status).toBe(404);
   const {id:did}=await success("care-export-host","/drafts","POST",{groupId:gid,name:"Private collaboration"});
   const uid=(await success("care-export-user","/me")).id;
   await success("care-export-host","/drafts/"+did+"/collaborators","POST",{userId:uid});
   const p={sourceId:"test",marketId:"host-only-pick",criteriaVersion:"1",outcomeId:"yes"};
   const q={sourceId:"test",marketId:"my-own-pick",criteriaVersion:"1",outcomeId:"no"};
   await success("care-export-host","/drafts/"+did+"/revisions","POST",{revision:1,picks:[p]});
   await success("care-export-user","/drafts/"+did+"/revisions","POST",{revision:2,picks:[p,q]});
   await success("care-export-host","/groups/"+gid+"/members/"+uid+"/remove","POST");
   const exportResponse=await api("care-export-user","/care/export");
   expect(exportResponse.status).toBe(200);
   expect(exportResponse.headers.get("cache-control")).toContain("no-store");
   expect(exportResponse.data.practiceReceipts).toHaveLength(1);
   expect(exportResponse.data.practiceReceipts[0].id).toBe(own.id);
   expect(JSON.stringify(exportResponse.data)).not.toContain(other.id);
   expect(JSON.stringify(exportResponse.data)).not.toContain("host-only-pick");
   expect(JSON.stringify(exportResponse.data)).toContain("my-own-pick");
   expect(exportResponse.data.profile).not.toHaveProperty("auth_subject");
   expect(exportResponse.data.cases[0].id).toBe(help.id);
   expect((await api(null,"/care/export")).status).toBe(401);
   expect((await api("care-export-user","/care/cases","POST",{...closure(),confirmation:"DELETE"})).status).toBe(400);
   const c=await success("care-export-user","/care/cases","POST",closure());
   expect((await success("care-export-user","/care/cases","POST",closure())).id).toBe(c.id);
   expect((await success("care-export-user","/care/settings")).closurePending).toBe(true);
   const operatorId=(await success("care-operator","/me")).id;
   expect((await elevated("care-export-user",operatorId,"/care/operator")).status).toBe(403);
   expect((await elevated("care-operator",operatorId,"/care/operator/cases/"+c.id+"/actions","POST",{version:1,status:"resolved",note:"Attempt to erase"})).status).toBe(409);
   expect((await elevated("care-operator",operatorId,"/care/operator/cases/"+c.id+"/actions","POST",{version:1,status:"in-review",note:"Retention review required."})).status).toBe(200);
   expect((await success("care-export-user","/me")).id).toBe(uid);
   expect((await success("care-export-user","/practice/receipts"))[0].id).toBe(own.id);
   expect((await success("care-export-user","/care/cases/"+c.id+"/actions","POST",{version:2,status:"cancelled",note:"I withdraw this test request."})).status).toBe("cancelled");
   expect((await success("care-export-user","/care/settings")).closurePending).toBe(false);
   expect((await api("care-export-host","/care/cases/"+c.id+"/actions","POST",{version:3,status:"cancelled",note:"Other user"})).status).toBe(404);
 });
 it("onboarding preferences, notification opt-out and operator-only pilot facts",async()=>{
   const operatorId=(await success("care-operator","/me")).id;
   const pilotId=(await success("care-pilot","/me")).id, internalId=(await success("care-internal","/me")).id;
   const initial=await success("care-pilot","/care/settings");
   expect(initial).toMatchObject({onboardingDismissed:false,analyticsConsent:false,notifications:true,operator:false});
   expect((await success("care-pilot","/care/settings","PATCH",{onboardingDismissed:true,analyticsConsent:true,notifications:false})).onboardingDismissed).toBe(true);
   await success("care-internal","/care/settings","PATCH",{analyticsConsent:true});
   expect((await elevated("care-pilot",operatorId,"/care/operator/cohort","POST",{userId:pilotId,cohort:"pilot"},true)).status).toBe(403);
   expect((await elevated("care-operator",operatorId,"/care/operator/cohort","POST",{userId:pilotId,cohort:"pilot"},true)).status).toBe(200);
   await elevated("care-operator",operatorId,"/care/operator/cohort","POST",{userId:internalId,cohort:"internal"},true);
   const g=(await elevated("care-pilot",operatorId,"/groups","POST",{name:"Pilot social group",visibility:"private"},true)).data;
   await elevated("care-internal",operatorId,"/groups","POST",{name:"Internal QA group",visibility:"private"},true);
   const inv=(await elevated("care-pilot",operatorId,"/groups/"+g.id+"/invites","POST",{maxUses:1,hours:24},true)).data;
   const friend="care-pilot-joiner";
   await success(friend,"/care/settings","PATCH",{notifications:false});
   await success(friend,"/invites/"+inv.token+"/accept","POST");
   expect(await success(friend,"/inbox")).toEqual([]);
   const draft=(await elevated("care-pilot",operatorId,"/drafts","POST",{groupId:g.id,name:"Fixture selection"},true)).data;
   await elevated("care-pilot",operatorId,"/drafts/"+draft.id+"/revisions","POST",{revision:1,picks:[{sourceId:"vertigo-fixture",marketId:"cricket-180",criteriaVersion:"1",outcomeId:"yes"}]},true);
   await db.transaction(async tx=>{
     await recordConsumerFact(tx,{enabled:true,environment:"sandbox"},{userId:pilotId,groupId:g.id,event:"receipt_settled",factKey:"fixture:ignored",provenance:"fixture",mode:"individual"});
     await recordConsumerFact(tx,{enabled:true,environment:"sandbox"},{userId:pilotId,groupId:g.id,event:"receipt_settled",factKey:"fake:ignored",provenance:"authoritative",mode:"individual"});
     for(let i=0;i<2;i++)await recordConsumerFact(tx,{enabled:true,environment:"testnet"},{userId:pilotId,groupId:g.id,event:"receipt_settled",factKey:"synthetic-authoritative-fact",provenance:"authoritative",mode:"individual"});
   });
   const stats=(await elevated("care-operator",operatorId,"/care/operator","GET",undefined,true)).data.analytics;
   expect(stats).toMatchObject({enabled:true,enrolled:1,consented:1});
   expect(stats.counts.map((c:{event:string})=>c.event).sort()).toEqual(["draft_created","group_created","invite_created"]);
   const actual=(await elevated("care-operator",operatorId,"/care/operator","GET",undefined,true,"testnet")).data.analytics;
   expect(actual.counts).toEqual([expect.objectContaining({event:"receipt_settled",events:1,users:1,provenance:"authoritative",mode:"individual"})]);
   expect((await elevated("care-operator",operatorId,"/care/operator")).data.analytics.enabled).toBe(false);
   await success("care-pilot","/care/settings","PATCH",{analyticsConsent:false});
   expect((await elevated("care-operator",operatorId,"/care/operator","GET",undefined,true)).data.analytics.counts).toEqual([]);
   expect((await db.query("SELECT count(*)::int AS n FROM consumer.analytics_facts WHERE user_id=$1",[pilotId])).rows[0]?.n).toBe(0);
 });
  it("preserves own Solana receipt history, report scope and export after membership removal", async()=>{
    const gid=await practiceGroup("solana-care-host",["solana-care-member"]);
    const host=(await success("solana-care-host","/me")).id;
    const owner=(await success("solana-care-member","/me")).id;
    const pool=randomUUID(), mine=randomUUID(), other=randomUUID();
    // Synthetic rows standing in for chain-verified receipts. No Solana RPC or real stakes.
    await db.query(`INSERT INTO consumer.market_pools(id,group_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,close_at,confirmed_at)
      VALUES($1,$2,$3,'solana','devnet','synthetic-program','synthetic-pool',1,'synthetic-creator','Sample Solana question','Synthetic criteria','Synthetic source','Cricket','standard',now()+interval '1 day',now())`,[pool,gid,host]);
    for(const [id,user,signature] of [[mine,owner,"synthetic-owner-stake"],[other,host,"synthetic-other-stake"]]){
      await db.query(`INSERT INTO consumer.market_receipts(id,pool_id,user_id,wallet,kind,side,amount,signature)
       VALUES($1,$2,$3,'synthetic-wallet','stake','yes',1000000,$4)`,[id,pool,user,signature]);
    }
    const reportInput={requestId:randomUUID(),kind:"report",category:"other",targetType:"round",targetId:pool,groupId:gid,details:"Synthetic Solana pool report.",shareWithHost:false};
    expect((await api("solana-care-member","/care/cases","POST",reportInput)).status).toBe(201);
    expect((await api("outsider","/care/cases","POST",{...reportInput,requestId:randomUUID()})).status).toBe(404);
    await success("solana-care-host","/groups/"+gid+"/members/"+owner+"/remove","POST");
    expect((await api("solana-care-member","/groups/"+gid)).status).toBe(404);
    expect((await ownedMarketReceipts(db,owner,"devnet")).map(r=>r.id)).toEqual([mine]);
    expect(await ownedMarketReceipts(db,owner,"localnet")).toEqual([]);
    const parlay=randomUUID(), myTicket=randomUUID(), otherTicket=randomUUID();
    await db.query(`INSERT INTO consumer.market_parlays(id,group_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,title,mode,entry_fee,max_team,leg_count,legs_hash,close_at,confirmed_at)
      VALUES($1,$2,$3,'solana','devnet','synthetic-program','synthetic-parlay',2,'synthetic-creator','Sample parlay','perfect',1000000,2,2,'synthetic-hash',now()+interval '1 day',now())`,[parlay,gid,host]);
    for(const [ticket,user,signature] of [[myTicket,owner,"synthetic-owner-ticket"],[otherTicket,host,"synthetic-other-ticket"]]){
      await db.query(`INSERT INTO consumer.market_parlay_receipts(id,parlay_id,user_id,wallet,kind,entry,amount,signature)
       VALUES($1,$2,$3,'synthetic-wallet','ticket','synthetic-entry',1000000,$4)`,[ticket,parlay,user,signature]);
    }
    expect((await ownedParlayReceipts(db,owner,"devnet")).map(r=>r.id)).toEqual([myTicket]);
    expect(await ownedParlayReceipts(db,owner,"localnet")).toEqual([]);
    const help={...personal("Please check my Solana sample receipt."),category:"receipt",targetType:"receipt",targetId:mine};
    expect((await api("solana-care-member","/care/cases","POST",help)).status).toBe(201);
    expect((await api("solana-care-member","/care/cases","POST",{...help,requestId:randomUUID(),targetId:other})).status).toBe(404);
    const exported=await success("solana-care-member","/care/export");
    expect(exported.solanaReceipts.map((r:{id:string})=>r.id)).toEqual([mine]);
    expect(JSON.stringify(exported)).not.toContain(other);
    expect(exported.solanaParlayReceipts.map((r:{id:string})=>r.id)).toEqual([myTicket]);
    expect(JSON.stringify(exported)).not.toContain(otherTicket);
  });
 it("restores synthetic database backup, verifies migration checksums and receipt/case access",async()=>{
   const dump=await pg.dumpDataDir("gzip");
   const restored=new PGlite({loadDataDir:dump});
   try{
     const copy:Database={...txAdapter(restored),transaction:fn=>restored.transaction(p=>fn(txAdapter(p)))};
     await migrate(copy);
     const expected=(await db.query("SELECT id,checksum FROM consumer.migrations ORDER BY id")).rows;
     expect((await copy.query("SELECT id,checksum FROM consumer.migrations ORDER BY id")).rows).toEqual(expected);
     for(const table of ["users","groups","memberships","draft_revisions","practice_receipts","parlay_receipts","care_cases","care_case_notes","group_moderation_audit"]){
       expect((await copy.query("SELECT count(*)::int AS n FROM consumer."+table)).rows).toEqual((await db.query("SELECT count(*)::int AS n FROM consumer."+table)).rows);
     }
     const reader=createConsumerApi({db:copy,origin,practiceEnabled:true,authenticate:async()=>({subject:"care-export-user",sessionId:"session"})});
     expect((await reader.request("/api/v1/health")).status).toBe(200);
     expect((await (await reader.request("/api/v1/practice/receipts")).json()).data).toHaveLength(1);
     expect((await (await reader.request("/api/v1/care/cases")).json()).data).toHaveLength(2);
   }finally{await restored.close();}
 },30000);
});

describe("expanded account settings and safeguards", () => {
  it("persists private profile/preferences, rejects duplicate usernames and foreign wallet ids, and exports only own settings", async () => {
    const a=await success("account-alex","/account/details");
    const b=await success("account-friend","/account/details");
    expect(a.referralCode).not.toBe(b.referralCode);
    expect((await api(null,"/account/details")).status).toBe(401);
    expect(a.sessions).toMatchObject([{current:true,revokedAt:null}]);
    const updated=await success("account-alex","/account/details","PATCH",{username:"Alex_2026",matchReminders:false,activityReminders:false,dailyLimit:"5000000"});
    expect(updated).toMatchObject({username:"alex_2026",matchReminders:false,activityReminders:false,dailyLimit:"5000000"});
    expect((await success("account-friend","/account/details")).username).toBeNull();
    expect((await api("account-friend","/account/details","PATCH",{username:"alex_2026"})).status).toBe(409);
    expect((await api("account-friend","/account/details","PATCH",{preferredWallet:randomUUID()})).status).toBe(404);
    expect((await api("account-alex","/account/details","PATCH",{avatar:"data:image/svg+xml;base64,AAAA"})).status).toBe(400);
    expect((await success("account-alex","/care/export")).accountDetails.username).toBe("alex_2026");
  });
  it("attributes a referral once, rejects self-credit, and never exposes a referred user's identifier",async()=>{
    const a=await success("account-inviter","/account/details");
    await success("account-invitee","/me");
    expect((await api("account-inviter","/account/referral","POST",{code:a.referralCode})).status).toBe(400);
    await success("account-invitee","/account/referral","POST",{code:a.referralCode});
    await success("account-invitee","/account/referral","POST",{code:a.referralCode});
    const other=await success("account-other","/account/details");
    expect((await api("account-invitee","/account/referral","POST",{code:other.referralCode})).status).toBe(409);
    const ref=await success("account-inviter","/account/details");
    expect(ref.referrals).toHaveLength(1);
    expect(Object.keys(ref.referrals[0])).toEqual(["createdAt"]);
    expect((await success("account-invitee","/account/details")).referred).toBe(true);
  });
  it("revokes other known sessions, leaves current session usable, and does not allow shortening a cooling period",async()=>{
    await success("account-security","/me");
    expect((await api("account-security","/me","GET",undefined,"second")).status).toBe(200);
    await success("account-security","/account/sessions/revoke-others","POST");
    expect((await api("account-security","/me","GET",undefined,"second")).status).toBe(401);
    expect((await api("account-security","/me")).status).toBe(200);
    const d=await success("account-security","/account/details","PATCH",{coolingDays:7,dailyLimit:"1000000"});
    const shorter=await success("account-security","/account/details","PATCH",{coolingDays:1});
    expect(shorter.coolingUntil).toBe(d.coolingUntil);
    expect((await api("account-security","/account/details","PATCH",{dailyLimit:null})).status).toBe(403);
    expect((await success("account-security","/account/details","PATCH",{dailyLimit:"0"})).dailyLimit).toBe("0");
  });
  it("reserves authorizations atomically and ignores repeats; a limit or pause blocks linked Blink funding",async()=>{
    const {reserveFunding,checkFundingAllowed,checkBlinkFunding}=await import("./account");
    const {Keypair,Transaction,SystemProgram}=await import("@solana/web3.js");
    const owner=Keypair.generate();
    const who=await success("account-limit","/me");
    const actor={userId:who.id,sessionId:"session"};
    await success("account-limit","/account/details","PATCH",{dailyLimit:"6000000"});
    const tx=(n:number)=>{
      const t=new Transaction({feePayer:owner.publicKey,recentBlockhash:Keypair.generate().publicKey.toBase58()}).add(SystemProgram.transfer({fromPubkey:owner.publicKey,toPubkey:Keypair.generate().publicKey,lamports:n}));
      t.partialSign(owner);return t.serialize().toString("base64");
    };
    const first=tx(1);await reserveFunding(db,actor,3000000n,first);
    await reserveFunding(db,actor,3000000n,first);
    expect((await success("account-limit","/account/details")).authorizedToday).toBe("3000000");
    const results=await Promise.allSettled([reserveFunding(db,actor,3000000n,tx(2)),reserveFunding(db,actor,3000000n,tx(3))]);
    expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(1);
    await expect(checkFundingAllowed(db,actor,1n)).rejects.toThrow("24-hour spending limit");
    const id=randomUUID();
    await db.query("INSERT INTO consumer.wallet_links(id,user_id,namespace,network,address) VALUES($1,$2,'solana','devnet',$3)",[id,actor.userId,owner.publicKey.toBase58()]);
    expect((await success("account-limit","/account/details","PATCH",{preferredWallet:id})).preferredWallet).toBe(id);
    await expect(checkBlinkFunding(db,"devnet",owner.publicKey.toBase58())).rejects.toThrow("play controls");
    await success("account-limit","/account/details","PATCH",{coolingDays:1});
    await expect(reserveFunding(db,actor,1n,tx(4))).rejects.toThrow("cooling-off");
  });
});

it("aggregates a linked wallet's active stake, exact unclaimed pool and co-owned ticket refunds without including other members' funds", async () => {
  const {accountPortfolio}=await import("./markets/account-portfolio");
  const {Keypair}=await import("@solana/web3.js");
  type Chain = import("./markets/solana/chain").SolanaChain;
  const profile=await success("portfolio-member","/me");
  const group=await success("portfolio-member","/groups","POST",{name:"Portfolio test",visibility:"private"});
  const owner=Keypair.generate().publicKey.toBase58(), other=Keypair.generate().publicKey.toBase58(), id=randomUUID();
  await db.query("INSERT INTO consumer.wallet_links(id,user_id,namespace,network,address) VALUES($1,$2,'solana','devnet',$3)",[id,profile.id,owner]);
  const poolId=randomUUID(), pool=Keypair.generate().publicKey.toBase58(), open=Keypair.generate().publicKey.toBase58();
  const now=Math.floor(Date.now()/1000);
  await db.query(`INSERT INTO consumer.market_pools(id,group_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,close_at,confirmed_at)
  VALUES($1,$2,$3,'solana','devnet','demo',$4,1,$5,'Who wins?','Criteria','Source','Football','standard',now(),now())`,[poolId,group.id,profile.id,pool,owner]);
  // Two receipts on one side constitute one prediction, not two.
  for(const amount of ["2000000","1000000"])await db.query("INSERT INTO consumer.market_receipts(id,pool_id,user_id,wallet,kind,side,amount,signature) VALUES($1,$2,$3,$4,'stake','yes',$5,$6)",[randomUUID(),poolId,profile.id,owner,amount,randomUUID()]);
  const parlayId=randomUUID(),contest=Keypair.generate().publicKey.toBase58(), entry=Keypair.generate().publicKey.toBase58();
  await db.query(`INSERT INTO consumer.market_parlays(id,group_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,title,mode,entry_fee,max_team,leg_count,legs_hash,close_at,confirmed_at)
  VALUES($1,$2,$3,'solana','devnet','demo',$4,2,$5,'Duo','perfect',10000000,2,2,'hash',now(),now())`,[parlayId,group.id,profile.id,contest,owner]);
  await db.query("INSERT INTO consumer.market_parlay_receipts(id,parlay_id,user_id,wallet,kind,entry,amount,signature) VALUES($1,$2,$3,$4,'fund',$5,4000000,$6)",[randomUUID(),parlayId,profile.id,owner,entry,randomUUID()]);
  const fakeChain={
    cluster:"devnet", walletBalance:async()=>25000000n,
    positionsForWallet:async(address:string)=>{expect(address).toBe(owner);return [{pool,address:"pos1",owner,side:"yes",stake:"3000000"},{pool:open,address:"pos2",owner,side:"no",stake:"5000000"}];},
    readPools:async(addresses:string[])=>addresses.map(a=>a===pool?{status:"final",settlement:"settled",outcome:"yes",feeBps:200,yesTotal:"6000000",noTotal:"4000000",finalizedAt:now,swept:false,question:"Who wins?"}:{status:"open",closeAt:now+300,question:"Open pool"}),
    readEntryAccounts:async()=>[{address:entry,contest,members:[owner,other],shares:["4000000","6000000"],fundedMask:3,claimedMask:2,locked:true,scored:true,score:2,picks:3}],
    readEntries:async()=>[],readContests:async()=>[{status:"final",cancelled:true,swept:false,title:"Duo",finalizedAt:now}],
    explorer:(_kind:string,address:string)=>"https://example.test/"+address,
  } as unknown as Chain;
  const result=await accountPortfolio(db,{userId:profile.id,sessionId:"session"},fakeChain);
  expect(result).toMatchObject({available:"25000000",active:"5000000",pending:"8960000",performance:{correct:1,total:1,wins:1,decisions:1},shared:[{entry,owners:2,share:"4000000",status:"Settled"}]});
  expect(result.reminders.some(r=>r.kind==="matchReminders")).toBe(true);
  expect(result.reminders.filter(r=>r.kind==="payouts")).toHaveLength(2);
});

it("shows optional social profile only to current group members",async()=>{
  const host=await success("profile-host","/me");
  await success("profile-host","/account/details","PATCH",{username:"group_host"});
  const group=await success("profile-host","/groups","POST",{name:"Profiles",visibility:"public"});
  const anon=await success(null,"/groups/"+group.id);
  expect(anon.members).toEqual([]);
  const joined=await success("profile-host","/groups/"+group.id);
  expect(joined.members.find((m:{userId:string})=>m.userId===host.id)).toMatchObject({username:"group_host"});
});

describe("Collaborative parlay on-chain workspace", () => {
  it("reuses private drafts, requires the current unanimous approval, and follows unequal shares through payment", async () => {
    const { solanaParlays } = await import("./markets/parlays");
    const { solanaOperations } = await import("./markets/operations");
    const { base58 } = await import("./markets/util");
    const { solanaChain } = await import("./markets/solana/chain");
    const { parlayLegsHash } = await import("@vertigo/consumer-contracts");
    const { Keypair, SystemProgram, Transaction } = await import("@solana/web3.js");
    type Chain = ReturnType<typeof solanaChain>;
    type Entry = import("./markets/solana/chain").ChainEntry;
    type Contest = import("./markets/solana/chain").ChainContest;
    const leader = Keypair.generate(), friend = Keypair.generate(), relayer = Keypair.generate();
    const program = Keypair.generate().publicKey.toBase58(), address = Keypair.generate().publicKey.toBase58();
    const close = Math.floor(Date.now()/1000)+600;
    const legs = [{question:"Lions win?",criteria:"Official final result."},{question:"Two goals?",criteria:"Official goals in regular time."}];
    const hash = await parlayLegsHash(legs);
    const host = await success("shared-host", "/me");
    const guest = await success("shared-friend", "/me");
    const groupId = await practiceGroup("shared-host", ["shared-friend","shared-bystander"]);
    const { id } = await success("shared-host", "/drafts", "POST", {groupId,name:"Match day duo"});
    const route = `/drafts/${id}/shared-parlay`;
    const parlayId = randomUUID();
    const ownerWallet = leader.publicKey.toBase58(), friendWallet=friend.publicKey.toBase58();
    for (const [userId, wallet] of [[host.id,ownerWallet],[guest.id,friendWallet]]) {
      await db.query("INSERT INTO consumer.wallet_links(id,user_id,namespace,network,address) VALUES($1,$2,'solana','devnet',$3)",[randomUUID(),userId,wallet]);
    }
    await db.query(`INSERT INTO consumer.market_parlays(id,group_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,title,mode,entry_fee,max_team,leg_count,legs_hash,close_at,confirmed_at)
      VALUES($1,$2,$3,'solana','devnet',$4,$5,1,$6,'Weekend','perfect',10000000,2,2,$7,to_timestamp($8),now())`,[parlayId,groupId,host.id,program,address,ownerWallet,hash,close]);
    for(const [i,leg] of legs.entries()) await db.query("INSERT INTO consumer.market_parlay_legs(parlay_id,idx,question,criteria) VALUES($1,$2,$3,$4)",[parlayId,i,leg.question,leg.criteria]);
    const base=solanaChain({rpcUrl:"http://127.0.0.1:8899",cluster:"devnet",programId:program,mint:Keypair.generate().publicKey.toBase58(),relayerSecret:Buffer.from(relayer.secretKey).toString("base64"),appOrigin:origin});
    let entry:Entry|null=null;
    let prepared:{members:string[];shares:string[];picks:number;label:string}|null=null;
    let state:Contest={status:"open",closeAt:close,legsHash:hash,nLegs:2,entryFee:"10000000",maxTeam:2,perfectOnly:true,resolveBy:close+3600,createdAt:close-600,entryPot:"0",fee:"0",feeBps:0,sponsorTotal:"0",lockedEntries:0,scoredEntries:0,winners:0,paidOut:"0",cancelled:false,noWinner:false} as Contest;
    const chain:Chain={...base,
      readContests:async()=>[state], readEntry:async()=>entry, readEntries:async()=>entry?[entry]:[],
      balance:async()=>10000000n,
      createEntry:async(_contest,_lead,label,picks,members,shares)=>{
        prepared={members:members.map(m=>m.toBase58()),shares:shares.map(String),picks,label};
        return SystemProgram.transfer({fromPubkey:relayer.publicKey,toPubkey:leader.publicKey,lamports:1});
      },
      fundEntry:async(_contest,_entry,member)=>SystemProgram.transfer({fromPubkey:relayer.publicKey,toPubkey:member,lamports:1}),
      sponsored:async ixs=>{const t=new Transaction({feePayer:relayer.publicKey,recentBlockhash:Keypair.generate().publicKey.toBase58()}).add(...ixs); t.partialSign(relayer); return t.serialize().toString("base64");},
      prepare:async ixs=>{const t=new Transaction({feePayer:relayer.publicKey,recentBlockhash:Keypair.generate().publicKey.toBase58()}).add(...ixs); t.partialSign(relayer); return {transaction:t.serialize({requireAllSignatures:false}).toString("base64"),signature:base58(t.signature!),lastValidBlockHeight:1_000_000};},
      // Nothing has landed yet: every prepared transaction is still waiting for its wallet.
      finalizedBlockHeight:async()=>100,
      signatureStatuses:async sigs=>sigs.map(()=>null),
      verifyTx:async()=>true,
    };
    const ops=solanaOperations({chain,network:"devnet"});
    const invoke=async (subject:string,path=route,body?:unknown)=>{
      const app=createConsumerApi({db,origin,authenticate:async()=>({subject,sessionId:"session"}),mountEconomics:(server,db)=>{ops.mount(server,db);solanaParlays({chain,network:"devnet",appOrigin:origin,ops}).mount(server,db);}});
      const response=await app.request("/api/v1"+path,{method:body===undefined?"GET":"POST",headers:{origin,"content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
      return {status:response.status,...await response.json()};
    };
    const action=async (actor:string,body:unknown)=>{const r=await invoke(actor,route,body);expect(r.status,JSON.stringify(r)).toBe(200);return r.data;};
    const H="shared-host", F="shared-friend";
    expect((await invoke("shared-bystander")).status).toBe(404);
    await action(H,{action:"choose",parlayId});
    await success(H,`/drafts/${id}/collaborators`,"POST",{userId:guest.id});
    await action(H,{action:"pick",index:0,outcome:"yes",revision:1});
    expect((await invoke(F,route,{action:"pick",index:1,outcome:"no",revision:1})).status).toBe(409);
    expect((await invoke(F,route,{action:"pick",index:0,outcome:"no",revision:2})).status).toBe(403);
    const edited=await action(F,{action:"pick",index:1,outcome:"no",revision:2});
    expect(edited.draft.picks.map((p:{contributorId:string})=>p.contributorId)).toEqual([host.id,guest.id]);
    const wallet=(address:string)=>({namespace:"solana",network:"devnet",address});
    const shares=[{userId:host.id,share:"6000000"},{userId:guest.id,share:"4000000"}];
    const first=await action(H,{action:"review",revision:3,reviewNumber:0,shares});
    expect(first.review.picks).toEqual(["yes","no"]);
    await action(H,{action:"approve",reviewNumber:1,wallet:wallet(ownerWallet)});
    expect((await invoke(H,route+"/ticket",{reviewNumber:1,wallet:wallet(ownerWallet)})).status).toBe(409);
    const membershipPath=`/drafts/${id}/collaborators`;
    await success(H,membershipPath+"/remove","POST",{userId:guest.id});
    await success(H,membershipPath,"POST",{userId:guest.id});
    expect((await invoke(H)).data).toMatchObject({review:null,reviewNumber:2,approvals:{}});
    await action(F,{action:"pick",index:1,outcome:"yes",revision:3});
    expect((await invoke(F)).data.review).toBeNull();
    await action(H,{action:"review",revision:4,reviewNumber:2,shares});
    expect((await invoke(F,route,{action:"approve",reviewNumber:1,wallet:wallet(friendWallet)})).status).toBe(409);
    await action(H,{action:"approve",reviewNumber:3,wallet:wallet(ownerWallet)});
    await action(F,{action:"approve",reviewNumber:3,wallet:wallet(friendWallet)});
    expect((await invoke(F,route+"/ticket",{reviewNumber:3,wallet:wallet(friendWallet)})).status).toBe(403);
    const launch=await invoke(H,route+"/ticket",{reviewNumber:3,wallet:wallet(ownerWallet)});
    expect(launch.status,JSON.stringify(launch)).toBe(200);
    expect(prepared).toEqual({members:[ownerWallet,friendWallet],shares:["6000000","4000000"],picks:3,label:"Match day duo"});
    const entryAddress=launch.data.entry;
    expect((await invoke(F,route,{action:"revoke",reviewNumber:3})).status).toBe(409);
    expect((await api(F,`/drafts/${id}/revisions`,"POST",{revision:4,picks:[]})).status).toBe(409);
    entry={address:entryAddress,contest:address,leader:ownerWallet,label:"Match day duo",picks:0,members:[ownerWallet,friendWallet],shares:["6000000","4000000"],fundedMask:1,claimedMask:0,locked:false,lockSeq:0,scored:false,score:0};
    expect((await invoke(F)).data).toMatchObject({ticketConflict:true,ticket:null});
    entry.picks=3;
    expect((await invoke(F)).data.ticket.owners.map((o:{funded:boolean})=>o.funded)).toEqual([true,false]);
    expect(launch.data).toMatchObject({action:"parlay.ticket",entry:entryAddress});
    expect(launch.data.operationId).toMatch(/^[0-9a-f-]{36}$/);
    const fund=await invoke(F,`/parlays/${parlayId}/tickets/${entryAddress}/fund`,{wallet:wallet(friendWallet)});
    expect(fund.status,JSON.stringify(fund)).toBe(200);
    expect(fund.data).toMatchObject({action:"parlay.fund",entry:entryAddress});
    // The share is still waiting for the wallet: a second prepare points at it instead of paying twice.
    const again=await invoke(F,`/parlays/${parlayId}/tickets/${entryAddress}/fund`,{wallet:wallet(friendWallet)});
    expect(again.status).toBe(409);
    expect(again.error).toMatchObject({code:"CONFLICT",reason:"PREVIOUS_PENDING"});
    expect(again.error.details.pending).toMatchObject({operationId:fund.data.operationId,status:"prepared",nextAction:"wait",amount:"4000000",wallet:friendWallet});
    expect(again.error.details.pending.transaction).toBe(fund.data.transaction);
    // Only the owner sees an operation; the open list restores it after a refresh.
    expect((await invoke(H,`/transactions/${fund.data.operationId}`)).status).toBe(404);
    const open=await invoke(F,"/transactions?open=1");
    expect(open.data.map((t:{operationId:string})=>t.operationId)).toEqual([fund.data.operationId]);
    expect((await invoke(F,`/transactions/${fund.data.signature}`)).data.operationId).toBe(fund.data.operationId);
    entry={...entry,fundedMask:3,claimedMask:3,locked:true,scored:true,score:2};
    state={...state,status:"final",resultsYes:3,resultsVoid:0,entryPot:"20000000",lockedEntries:2,scoredEntries:2,maxScore:2,winners:1,paidOut:"20000000"};
    const final=(await invoke(F)).data;
    expect(final.ticket.owners.map((o:{payout:string;paid:boolean})=>[o.payout,o.paid])).toEqual([["12000000",true],["8000000",true]]);
    expect(final.parlay.legs.map((l:{result:string})=>l.result)).toEqual(["yes","yes"]);
    state={...state,cancelled:true,noWinner:true,paidOut:"10000000"};
    const refund=(await invoke(F)).data;
    expect(refund.parlay.settlement).toBe("noWinner");
    expect(refund.ticket.owners.map((o:{payout:string;paid:boolean})=>[o.payout,o.paid])).toEqual([["6000000",true],["4000000",true]]);
  });
});
