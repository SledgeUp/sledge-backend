// Engineer A: native participant-funded pari-mutuel pools (C2).
import { randomUUID } from "node:crypto";
import { estimatePool, settlePool, type PoolEntry } from "@vertigo/prediction-core";
import type { NativePool, NativePoolInput, Principal, ResolutionAction } from "@vertigo/consumer-contracts";
import type { Tx } from "../db";
import { notifyMember, socialAccess } from "../social";
import { account, command, fail, post, termsDigest } from "./ledger";
import { dbNow, isReviewer, resolve, type Outcomes, type Resolvable } from "./resolution";

type PoolRow = Resolvable & { room_id: string | null; terms: NativePoolInput; terms_digest: string; outcome: "yes" | "no" | "void" | null; settlement: any; version: number };
type EntryRow = { id: string; owner_id: string; side: "yes" | "no"; stake: string; status: string; created_at: Date };

async function lockPool(tx: Tx, id: string): Promise<PoolRow> {
  const r = (await tx.query<PoolRow>(`SELECT * FROM consumer.native_pools WHERE id=$1 FOR UPDATE`, [id])).rows[0];
  return r ?? fail("NOT_FOUND", "Pool not found.");
}
async function readPool(tx: Tx, id: string): Promise<PoolRow> {
  const r = (await tx.query<PoolRow>(`SELECT * FROM consumer.native_pools WHERE id=$1`, [id])).rows[0];
  return r ?? fail("NOT_FOUND", "Pool not found.");
}
const entriesOf = async (tx: Tx, poolId: string) =>
  (await tx.query<EntryRow>(`SELECT id, owner_id, side, stake::text AS stake, status, created_at FROM consumer.native_pool_entries WHERE pool_id=$1 ORDER BY created_at, id`, [poolId])).rows;

async function member(tx: Tx, groupId: string, userId: string) {
  const r = await tx.query(`SELECT 1 FROM consumer.memberships WHERE group_id=$1 AND user_id=$2 AND active`, [groupId, userId]);
  return r.rows.length > 0;
}

export async function createPool(tx: Tx, actor: Principal, groupId: string, input: NativePoolInput) {
  await socialAccess.authorize(tx, actor, "market.publish", groupId);
  const now = await dbNow(tx);
  if (new Date(input.closeAt) <= now) fail("INVALID_INPUT", "Close time must be in the future.");
  const resolverId = input.resolverId ?? actor.userId;
  if (!(await member(tx, groupId, resolverId))) fail("INVALID_INPUT", "The resolver must be a group member.");
  if (input.reviewerId && (input.reviewerId === resolverId || !(await member(tx, groupId, input.reviewerId))))
    fail("INVALID_INPUT", "The reviewer must be a different group member.");
  if (input.roomId) {
    const room = await tx.query("SELECT 1 FROM consumer.rooms WHERE id=$1 AND group_id=$2", [input.roomId, groupId]);
    if (!room.rows.length) fail("NOT_FOUND", "Room not found in this group.");
  }
  const id = randomUUID();
  // Terms are frozen at publication; their digest goes on every receipt.
  await tx.query(
    `INSERT INTO consumer.native_pools(id,group_id,room_id,creator_id,terms,terms_digest,close_at,determination_at,resolver_id,reviewer_id,state)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'open')`,
    [id, groupId, input.roomId, actor.userId, JSON.stringify(input), termsDigest(input), input.closeAt, input.determinationAt, resolverId, input.reviewerId],
  );
  await account(tx, "pool_pot", null, id);
  return id;
}

export async function viewPool(tx: Tx, actor: Principal, id: string): Promise<NativePool> {
  const p = await readPool(tx, id);
  await socialAccess.authorize(tx, actor, "group.read", p.group_id);
  const entries = await entriesOf(tx, id);
  const totals = { yes: 0n, no: 0n };
  const people = { yes: new Set<string>(), no: new Set<string>() };
  for (const e of entries) {
    totals[e.side] += BigInt(e.stake);
    people[e.side].add(e.owner_id);
  }
  const now = await dbNow(tx);
  const open = p.state === "open" && now < p.close_at;
  const mine = entries.filter((e) => e.owner_id === actor.userId);
  const objectionOpen = p.state === "provisional" && !!p.proposal && now < new Date(p.proposal.objectionUntil);
  const myRow = p.settlement?.positions?.filter((x: any) => x.ownerId === actor.userId) ?? [];
  const myResult = myRow.length
    ? {
        stake: myRow.reduce((a: bigint, x: any) => a + BigInt(x.stake), 0n).toString(),
        gross: myRow.reduce((a: bigint, x: any) => a + BigInt(x.gross), 0n).toString(),
        net: myRow.reduce((a: bigint, x: any) => a + BigInt(x.net), 0n).toString(),
        result: myRow.map((x: any) => x.result).join("/"),
      }
    : null;
  return {
    id: p.id,
    groupId: p.group_id,
    roomId: p.room_id,
    creatorId: p.creator_id,
    question: p.terms.question,
    category: p.terms.category,
    terms: p.terms,
    termsDigest: p.terms_digest,
    state: p.state === "open" && !open ? "closed" : p.state,
    closeAt: p.close_at.toISOString(),
    totals: { yes: totals.yes.toString(), no: totals.no.toString() },
    participants: { yes: people.yes.size, no: people.no.size },
    myEntries: mine.map((e) => ({ id: e.id, side: e.side, stake: e.stake, createdAt: new Date(e.created_at).toISOString() })),
    canStake: open && actor.userId !== p.resolver_id,
    canPropose: actor.userId === p.resolver_id && (p.state === "closed" || (p.state === "open" && !open)),
    canObject: objectionOpen && mine.length > 0 && actor.userId !== p.resolver_id,
    canReview: p.state === "disputed" && (await isReviewer(tx, p, actor.userId)),
    proposal: p.proposal,
    outcome: p.outcome,
    settlement: p.settlement,
    myResult,
    version: p.version,
  };
}

export async function listPools(tx: Tx, actor: Principal, groupId: string) {
  await socialAccess.authorize(tx, actor, "group.read", groupId);
  const ids = (await tx.query<{ id: string }>(`SELECT id FROM consumer.native_pools WHERE group_id=$1 ORDER BY created_at DESC LIMIT 100`, [groupId])).rows;
  const out: NativePool[] = [];
  for (const { id } of ids) out.push(await viewPool(tx, actor, id));
  return out;
}

export async function quotePool(tx: Tx, actor: Principal, id: string, side: "yes" | "no", stake: bigint) {
  const p = await readPool(tx, id);
  await socialAccess.authorize(tx, actor, "group.read", p.group_id);
  const totals = { yes: 0n, no: 0n };
  for (const e of await entriesOf(tx, id)) totals[e.side] += BigInt(e.stake);
  return estimatePool(p.terms, totals, side, stake);
}

/** Authoritative stake: locks the pool, checks the db clock and limits, and moves exact funds into the pot. */
export async function stakePool(tx: Tx, actor: Principal, id: string, input: { side: "yes" | "no"; stake: string; idempotencyKey: string }) {
  return command(tx, actor, input.idempotencyKey, { op: "pool_stake", id, side: input.side, stake: input.stake }, async () => {
    const p = await lockPool(tx, id);
    await socialAccess.authorize(tx, actor, "market.commit", p.group_id);
    const now = await dbNow(tx);
    if (p.state !== "open" || now >= p.close_at) fail("EXPIRED", "Entries are closed.");
    if (actor.userId === p.resolver_id) fail("FORBIDDEN", "The resolver cannot take a position in this pool.");
    const stake = BigInt(input.stake);
    if (stake < BigInt(p.terms.minStake) || stake > BigInt(p.terms.maxStake)) fail("INVALID_INPUT", "Stake is outside this pool's limits.");
    const journal = await post(tx, { reason: "pool_stake", refKind: "native_pool", refId: id, actorId: actor.userId }, [
      { account: await account(tx, "user_available", actor.userId), amount: -stake },
      { account: await account(tx, "pool_pot", null, id), amount: stake },
    ]);
    const entryId = randomUUID();
    await tx.query(
      `INSERT INTO consumer.native_pool_entries(id,pool_id,owner_id,side,stake,status,journal_id) VALUES($1,$2,$3,$4,$5,'confirmed',$6)`,
      [entryId, id, actor.userId, input.side, input.stake, journal],
    );
    await tx.query(`UPDATE consumer.native_pools SET version=version+1 WHERE id=$1`, [id]);
    return { entryId, poolId: id, side: input.side, stake: input.stake, termsDigest: p.terms_digest, journalId: journal };
  });
}

/** Settle a final pool exactly once from the pure core and post every unit. */
export async function settleNativePool(tx: Tx, p: PoolRow, outcome: "yes" | "no" | "void") {
  const entries = await entriesOf(tx, p.id);
  const coreEntries: PoolEntry[] = entries.map((e) => ({ entryId: e.id, ownerId: e.owner_id, side: e.side, stake: BigInt(e.stake), status: "confirmed" }));
  const result = settlePool(p.terms, coreEntries, outcome);
  const legs = [{ account: await account(tx, "pool_pot", null, p.id), amount: -BigInt(result.pot) }];
  for (const pos of result.positions) legs.push({ account: await account(tx, "user_available", pos.ownerId), amount: BigInt(pos.gross) });
  if (BigInt(result.creatorFee)) legs.push({ account: await account(tx, "user_available", p.creator_id), amount: BigInt(result.creatorFee) });
  if (BigInt(result.platformFee)) legs.push({ account: await account(tx, "fees"), amount: BigInt(result.platformFee) });
  if (BigInt(result.rounding)) legs.push({ account: await account(tx, "rounding"), amount: BigInt(result.rounding) });
  await post(tx, { reason: result.status === "settled" ? "pool_settle" : "pool_refund", refKind: "native_pool", refId: p.id, actorId: null }, legs);
  const state = result.status === "settled" ? "settled" : "refunded";
  await tx.query(`UPDATE consumer.native_pool_entries SET status=$2 WHERE pool_id=$1`, [p.id, state]);
  await tx.query(`UPDATE consumer.native_pools SET state=$2, outcome=$3, settlement=$4, version=version+1 WHERE id=$1`, [p.id, state, outcome, JSON.stringify(result)]);
  for (const owner of new Set(entries.map((e) => e.owner_id)))
    await notifyMember(tx, {
      userId: owner,
      groupId: p.group_id,
      factId: `native_pool:${p.id}:${state}`,
      message: state === "settled" ? `A pool you joined settled: ${outcome.toUpperCase()}.` : "A pool you joined was refunded.",
    });
  return result;
}

export async function actOnPool(tx: Tx, actor: Principal | null, id: string, action: ResolutionAction) {
  const p = await lockPool(tx, id);
  if (actor) await socialAccess.authorize(tx, actor, "group.read", p.group_id);
  const next = await resolve(tx, p, actor, action, {
    questions: 1,
    isParticipant: async (u) => (await tx.query(`SELECT 1 FROM consumer.native_pool_entries WHERE pool_id=$1 AND owner_id=$2`, [id, u])).rows.length > 0,
  });
  await tx.query(`UPDATE consumer.native_pools SET state=$2, proposal=$3, version=version+1 WHERE id=$1`, [id, next.state, next.proposal ? JSON.stringify(next.proposal) : null]);
  if (next.final) await settleNativePool(tx, { ...p, state: "final" }, (next.final as Outcomes)[0]!);
  return id;
}
