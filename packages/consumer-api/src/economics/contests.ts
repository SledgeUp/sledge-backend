// Engineer A: prediction competitions with team entries (C2). Common question set, frozen
// answers and owner weights at lock, sponsor prefund and return, winner takes all with equal ties.
import { randomUUID } from "node:crypto";
import { ownerWeights, settleContest, type ContestEntry } from "@vertigo/prediction-core";
import type { Contest, ContestInput, Principal, ResolutionAction } from "@vertigo/consumer-contracts";
import type { Tx } from "../db";
import { notifyMember, socialAccess } from "../social";
import { account, command, fail, post, termsDigest } from "./ledger";
import { dbNow, isReviewer, resolve, type Resolvable } from "./resolution";

type Member = { userId: string; contribution: string; weight: string; funded: boolean };
type ContestRow = Resolvable & { terms: ContestInput; terms_digest: string; results: ("yes" | "no" | "void")[] | null; settlement: any; lock_counter: number; version: number };
type EntryRow = { id: string; team_id: string | null; label: string; answers: ("yes" | "no")[]; roster: Member[]; status: Contest["entries"][number]["status"]; lock_seq: number | null; created_by: string };

const CONTEST_RULES = { prizeBandsBps: [10_000], minQuestions: 2, maxQuestions: 8 };

async function lockContest(tx: Tx, id: string): Promise<ContestRow> {
  const r = (await tx.query<ContestRow>(`SELECT * FROM consumer.native_contests WHERE id=$1 FOR UPDATE`, [id])).rows[0];
  return r ?? fail("NOT_FOUND", "Contest not found.");
}
const entriesOf = async (tx: Tx, id: string) =>
  (await tx.query<EntryRow>(`SELECT id, team_id, label, answers, roster, status, lock_seq, created_by FROM consumer.native_contest_entries WHERE contest_id=$1 ORDER BY created_at, id`, [id])).rows;
async function member(tx: Tx, groupId: string, userId: string) {
  return (await tx.query(`SELECT 1 FROM consumer.memberships WHERE group_id=$1 AND user_id=$2 AND active`, [groupId, userId])).rows.length > 0;
}

export async function createContest(tx: Tx, actor: Principal, groupId: string, input: ContestInput) {
  await socialAccess.authorize(tx, actor, "market.publish", groupId);
  if (new Date(input.closeAt) <= (await dbNow(tx))) fail("INVALID_INPUT", "Close time must be in the future.");
  const resolverId = input.resolverId ?? actor.userId;
  if (!(await member(tx, groupId, resolverId))) fail("INVALID_INPUT", "The resolver must be a group member.");
  if (input.reviewerId && (input.reviewerId === resolverId || !(await member(tx, groupId, input.reviewerId))))
    fail("INVALID_INPUT", "The reviewer must be a different group member.");
  const id = randomUUID();
  await tx.query(
    `INSERT INTO consumer.native_contests(id,group_id,creator_id,terms,terms_digest,close_at,determination_at,resolver_id,reviewer_id,state)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'open')`,
    [id, groupId, actor.userId, JSON.stringify(input), termsDigest(input), input.closeAt, input.determinationAt, resolverId, input.reviewerId],
  );
  const sponsor = BigInt(input.sponsor);
  // Sponsor money is prefunded in full at publication and never charged a fee.
  if (sponsor > 0n)
    await post(tx, { reason: "contest_sponsor", refKind: "native_contest", refId: id, actorId: actor.userId }, [
      { account: await account(tx, "user_available", actor.userId), amount: -sponsor },
      { account: await account(tx, "contest_sponsor", null, id), amount: sponsor },
    ]);
  await account(tx, "contest_pot", null, id);
  return id;
}

function sharesFor(fee: bigint, n: number): bigint[] {
  // Equal shares; the indivisible remainder goes one unit at a time to the first members.
  const base = fee / BigInt(n);
  let rem = fee - base * BigInt(n);
  return Array.from({ length: n }, () => {
    const extra = rem > 0n ? 1n : 0n;
    rem -= extra;
    return base + extra;
  });
}

async function maybeLock(tx: Tx, c: ContestRow, entryId: string, roster: Member[]) {
  if (!roster.every((m) => m.funded)) return false;
  const seq = c.lock_counter + 1;
  await tx.query(`UPDATE consumer.native_contests SET lock_counter=$2, version=version+1 WHERE id=$1`, [c.id, seq]);
  await tx.query(`UPDATE consumer.native_contest_entries SET status='locked', lock_seq=$2 WHERE id=$1`, [entryId, seq]);
  c.lock_counter = seq;
  return true;
}

export async function enterContest(
  tx: Tx,
  actor: Principal,
  id: string,
  input: { teamId: string | null; teamVersion: number | null; label: string; answers: ("yes" | "no")[]; idempotencyKey: string },
) {
  return command(tx, actor, input.idempotencyKey, { op: "contest_enter", id, ...input, idempotencyKey: undefined }, async () => {
    const c = await lockContest(tx, id);
    await socialAccess.authorize(tx, actor, "market.commit", c.group_id);
    if (c.state !== "open" || (await dbNow(tx)) >= c.close_at) fail("EXPIRED", "Entries are closed.");
    if (input.answers.length !== c.terms.questions.length) fail("INVALID_INPUT", `Answer all ${c.terms.questions.length} questions.`);
    let userIds = [actor.userId];
    if (c.terms.format === "team") {
      if (!input.teamId || !input.teamVersion) fail("INVALID_INPUT", "Choose a team.");
      // B's roster port: the approved membership snapshot, locked in this transaction.
      const roster = await socialAccess.lockRoster(tx, actor, input.teamId!, input.teamVersion!);
      if (roster.groupId !== c.group_id) fail("FORBIDDEN", "That team belongs to another group.");
      userIds = [actor.userId, ...roster.userIds.filter((u) => u !== actor.userId)];
    } else if (input.teamId) fail("INVALID_INPUT", "This is an individual contest.");
    if (userIds.includes(c.resolver_id)) fail("FORBIDDEN", "The resolver cannot enter this contest.");
    const existing = await entriesOf(tx, id);
    const taken = new Set(existing.filter((e) => e.status !== "cancelled").flatMap((e) => e.roster.map((m) => m.userId)));
    if (userIds.some((u) => taken.has(u))) fail("CONFLICT", "Someone on this roster already has an entry.");
    const fee = BigInt(c.terms.entryFee);
    const contributions = sharesFor(fee, userIds.length);
    const weights = ownerWeights(contributions);
    const roster: Member[] = userIds.map((u, i) => ({ userId: u, contribution: contributions[i]!.toString(), weight: weights[i]!.toString(), funded: false }));
    const entryId = randomUUID();
    await tx.query(
      `INSERT INTO consumer.native_contest_entries(id,contest_id,team_id,label,answers,roster,status,created_by) VALUES($1,$2,$3,$4,$5,$6,'assembling',$7)`,
      [entryId, id, input.teamId, input.label, JSON.stringify(input.answers), JSON.stringify(roster), actor.userId],
    );
    await fund(tx, actor, c, entryId, roster);
    return { entryId, contestId: id };
  });
}

/** A member pays their own share; funding is their consent to the frozen answers. */
async function fund(tx: Tx, actor: Principal, c: ContestRow, entryId: string, roster: Member[]) {
  const me = roster.find((m) => m.userId === actor.userId);
  if (!me) fail("FORBIDDEN", "You are not on this entry's roster.");
  if (me!.funded) fail("CONFLICT", "You already funded this entry.");
  const share = BigInt(me!.contribution);
  if (share > 0n)
    await post(tx, { reason: "contest_entry", refKind: "native_contest", refId: c.id, actorId: actor.userId }, [
      { account: await account(tx, "user_available", actor.userId), amount: -share },
      { account: await account(tx, "contest_pot", null, c.id), amount: share },
    ]);
  me!.funded = true;
  await tx.query(`UPDATE consumer.native_contest_entries SET roster=$2 WHERE id=$1`, [entryId, JSON.stringify(roster)]);
  await maybeLock(tx, c, entryId, roster);
}

export async function fundEntry(tx: Tx, actor: Principal, entryId: string, key: string) {
  return command(tx, actor, key, { op: "contest_fund", entryId }, async () => {
    const e = (await tx.query<EntryRow & { contest_id: string }>(`SELECT * FROM consumer.native_contest_entries WHERE id=$1`, [entryId])).rows[0];
    if (!e) fail("NOT_FOUND", "Entry not found.");
    const c = await lockContest(tx, e!.contest_id);
    await socialAccess.authorize(tx, actor, "market.commit", c.group_id);
    if (c.state !== "open" || (await dbNow(tx)) >= c.close_at) fail("EXPIRED", "Entries are closed.");
    const fresh = (await tx.query<EntryRow>(`SELECT roster, status FROM consumer.native_contest_entries WHERE id=$1 FOR UPDATE`, [entryId])).rows[0]!;
    if (fresh.status !== "assembling") fail("CONFLICT", "This entry is already locked.");
    await fund(tx, actor, c, entryId, fresh.roster);
    return { entryId };
  });
}

export async function viewContest(tx: Tx, actor: Principal, id: string): Promise<Contest> {
  const c = (await tx.query<ContestRow>(`SELECT * FROM consumer.native_contests WHERE id=$1`, [id])).rows[0] ?? fail("NOT_FOUND", "Contest not found.");
  await socialAccess.authorize(tx, actor, "group.read", c.group_id);
  const now = await dbNow(tx);
  const open = c.state === "open" && now < c.close_at;
  const entries = await entriesOf(tx, id);
  const mine = entries.find((e) => e.roster.some((m) => m.userId === actor.userId) && e.status !== "cancelled");
  const objectionOpen = c.state === "provisional" && !!c.proposal && now < new Date(c.proposal.objectionUntil);
  return {
    id: c.id,
    groupId: c.group_id,
    creatorId: c.creator_id,
    title: c.terms.title,
    category: c.terms.category,
    terms: c.terms,
    termsDigest: c.terms_digest,
    state: c.state === "open" && !open ? "closed" : c.state,
    entries: entries.map((e) => ({
      id: e.id,
      label: e.label,
      teamId: e.team_id,
      status: e.status,
      lockSeq: e.lock_seq,
      roster: e.roster,
      // Answers stay private to the entry until entries close.
      answers: !open || e.roster.some((m) => m.userId === actor.userId) ? e.answers : null,
    })),
    canEnter: open && !mine && actor.userId !== c.resolver_id,
    canPropose: actor.userId === c.resolver_id && (c.state === "closed" || (c.state === "open" && !open)),
    canObject: objectionOpen && !!mine && mine.status === "locked",
    canReview: c.state === "disputed" && (await isReviewer(tx, c, actor.userId)),
    proposal: c.proposal,
    results: c.results,
    settlement: c.settlement,
    version: c.version,
  };
}

export async function listContests(tx: Tx, actor: Principal, groupId: string) {
  await socialAccess.authorize(tx, actor, "group.read", groupId);
  const ids = (await tx.query<{ id: string }>(`SELECT id FROM consumer.native_contests WHERE group_id=$1 ORDER BY created_at DESC LIMIT 100`, [groupId])).rows;
  const out: Contest[] = [];
  for (const { id } of ids) out.push(await viewContest(tx, actor, id));
  return out;
}

/** Settle a final contest exactly once. Unlocked entries are refunded first. */
export async function settleNativeContest(tx: Tx, c: ContestRow, results: ("yes" | "no" | "void")[]) {
  const pot = await account(tx, "contest_pot", null, c.id);
  const sponsorAccount = await account(tx, "contest_sponsor", null, c.id);
  const entries = await entriesOf(tx, c.id);
  for (const e of entries.filter((x) => x.status === "assembling")) {
    const legs = e.roster.filter((m) => m.funded && BigInt(m.contribution) > 0n);
    if (legs.length)
      await post(tx, { reason: "contest_unlocked_refund", refKind: "native_contest", refId: c.id, actorId: null }, [
        { account: pot, amount: -legs.reduce((a, m) => a + BigInt(m.contribution), 0n) },
        ...(await Promise.all(legs.map(async (m) => ({ account: await account(tx, "user_available", m.userId), amount: BigInt(m.contribution) })))),
      ]);
    await tx.query(`UPDATE consumer.native_contest_entries SET status='cancelled' WHERE id=$1`, [e.id]);
  }
  const locked = entries.filter((x) => x.status === "locked");
  const coreEntries: ContestEntry[] = locked.map((e) => ({
    entryId: e.id,
    label: e.label,
    lockSeq: e.lock_seq ?? 0,
    answers: e.answers,
    roster: e.roster.map((m) => ({ userId: m.userId, contribution: BigInt(m.contribution), weight: BigInt(m.weight) })),
  }));
  const sponsor = BigInt(c.terms.sponsor);
  const result = settleContest({ ...c.terms, ...CONTEST_RULES }, coreEntries, results, sponsor);
  const legs = [
    { account: pot, amount: -BigInt(result.entryPot) },
    { account: sponsorAccount, amount: -sponsor },
  ];
  for (const o of result.owners) legs.push({ account: await account(tx, "user_available", o.userId), amount: BigInt(o.gross) });
  if (BigInt(result.sponsorReturned)) legs.push({ account: await account(tx, "user_available", c.creator_id), amount: BigInt(result.sponsorReturned) });
  if (BigInt(result.creatorFee)) legs.push({ account: await account(tx, "user_available", c.creator_id), amount: BigInt(result.creatorFee) });
  if (BigInt(result.platformFee)) legs.push({ account: await account(tx, "fees"), amount: BigInt(result.platformFee) });
  if (BigInt(result.rounding)) legs.push({ account: await account(tx, "rounding"), amount: BigInt(result.rounding) });
  await post(tx, { reason: result.status === "settled" ? "contest_settle" : "contest_cancel", refKind: "native_contest", refId: c.id, actorId: null }, legs);
  const state = result.status === "settled" ? "settled" : "refunded";
  await tx.query(`UPDATE consumer.native_contest_entries SET status=$2 WHERE contest_id=$1 AND status='locked'`, [c.id, state]);
  await tx.query(`UPDATE consumer.native_contests SET state=$2, results=$3, settlement=$4, version=version+1 WHERE id=$1`, [c.id, state, JSON.stringify(results), JSON.stringify(result)]);
  for (const userId of new Set(locked.flatMap((e) => e.roster.map((m) => m.userId))))
    await notifyMember(tx, {
      userId,
      groupId: c.group_id,
      factId: `native_contest:${c.id}:${state}`,
      message: state === "settled" ? `"${c.terms.title}" is settled.` : `"${c.terms.title}" was cancelled and refunded.`,
    });
  return result;
}

export async function actOnContest(tx: Tx, actor: Principal | null, id: string, action: ResolutionAction) {
  const c = await lockContest(tx, id);
  if (actor) await socialAccess.authorize(tx, actor, "group.read", c.group_id);
  const next = await resolve(tx, c, actor, action, {
    questions: c.terms.questions.length,
    isParticipant: async (u) => (await entriesOf(tx, id)).some((e) => e.status === "locked" && e.roster.some((m) => m.userId === u)),
  });
  await tx.query(`UPDATE consumer.native_contests SET state=$2, proposal=$3, version=version+1 WHERE id=$1`, [id, next.state, next.proposal ? JSON.stringify(next.proposal) : null]);
  if (next.final) await settleNativeContest(tx, { ...c, state: "final" }, next.final);
  return id;
}
