// Engineer A: the payout ledger (docs/OPERATIONS_API.md, section 2). The keeper writes one record
// per recipient entitlement before paying it (a pool position, which is per wallet and side, or a
// co-owner slot on a parlay ticket), then reads the program's Claimed / MemberPaid event for the
// amount actually paid. Repeated or concurrent keeper runs update the same record.
import { randomUUID } from "node:crypto";
import { EventParser } from "@anchor-lang/core";
import { PublicKey } from "@solana/web3.js";
import type { Hono } from "hono";
import type { PayoutRecord, PayoutStatus, Principal, SettlementRecord } from "@vertigo/consumer-contracts";
import type { Database, Tx } from "../db";
import { opsReady } from "../db/ops-migrations";
import type { ChainContest, ChainEntry, ChainPool, ChainPosition, SolanaChain } from "./solana/chain";
import { winnerGross } from "./solana/math";
import { ownerPayout } from "./parlay-math";
import { fail } from "./util";

type Env = { Variables: { actor: Principal | null } };

type Row = {
  id: string;
  resource_kind: "pool" | "parlay";
  resource_id: string;
  network: string;
  deployment: string;
  mint: string;
  market: string;
  rules: string;
  position: string;
  member_index: number | null;
  side: "yes" | "no" | null;
  kind: "payout" | "refund";
  recipient: string;
  user_id: string | null;
  expected: string;
  paid: string | null;
  status: SettlementRecord["status"];
  signature: string | null;
  attempts: number;
  last_error: string | null;
  paid_at: Date | null;
  updated_at: Date;
  title: string | null;
};

export type Entitlement = {
  resourceKind: "pool" | "parlay";
  resourceId: string;
  market: string;
  rules: string;
  position: string;
  memberIndex: number | null;
  side: "yes" | "no" | null;
  kind: "payout" | "refund";
  recipient: string;
  expected: bigint;
};

/** What the program will pay a pool position (programs/sledge handle_claim). */
export function poolEntitlement(pool: ChainPool, pos: ChainPosition): { kind: "payout" | "refund"; expected: bigint } {
  const stake = BigInt(pos.stake);
  if (pool.settlement.startsWith("refund")) return { kind: "refund", expected: stake };
  if (pool.outcome !== pos.side) return { kind: "payout", expected: 0n };
  const [win, lose] = pos.side === "yes" ? [pool.yesTotal, pool.noTotal] : [pool.noTotal, pool.yesTotal];
  return { kind: "payout", expected: winnerGross(stake, BigInt(win), BigInt(lose), BigInt(pool.fee)) };
}

/** What the program will pay a parlay co-owner slot, or null while scoring is incomplete. */
export function parlayEntitlement(contest: ChainContest, entry: ChainEntry, i: number): { kind: "payout" | "refund"; expected: bigint } | null {
  const expected = ownerPayout(contest, entry, i);
  if (expected === null) return null;
  return { kind: contest.cancelled || !entry.locked ? "refund" : "payout", expected };
}

const usdc = (minor: string) => {
  const n = Number(minor) / 1_000_000;
  return `${Number.isInteger(n) ? n : n.toFixed(2)} USDC`;
};

export function solanaSettlements(deps: { chain: SolanaChain; network: "devnet" | "localnet" }) {
  const { chain, network } = deps;
  const parser = new EventParser(chain.program.programId, chain.program.coder);
  const SELECT = `SELECT s.*, s.expected::text AS expected, s.paid::text AS paid,
      COALESCE(p.question, l.title) AS title
    FROM consumer.settlement_records s
    LEFT JOIN consumer.market_pools p ON s.resource_kind='pool' AND p.id=s.resource_id
    LEFT JOIN consumer.market_parlays l ON s.resource_kind='parlay' AND l.id=s.resource_id`;

  function entitlement(r: Row) {
    return {
      id: r.id,
      reference: {
        version: 1 as const,
        chain: "solana" as const,
        network: r.network as "devnet" | "localnet",
        deployment: r.deployment,
        kind: r.resource_kind,
        market: r.market,
        ticket: r.resource_kind === "parlay" ? r.position : null,
        collateral: { token: r.mint, symbol: "USDC", decimals: 6 },
        rules: r.rules,
      },
      resourceId: r.resource_id,
      title: r.title ?? "",
      kind: r.kind,
      position: r.position,
      side: r.side,
      memberIndex: r.member_index,
      recipient: r.recipient,
      expected: r.expected,
      paid: r.paid,
      signature: r.signature,
      explorerUrl: r.signature ? chain.explorer("tx", r.signature) : null,
      paidAt: r.paid_at?.toISOString() ?? null,
      updatedAt: r.updated_at.toISOString(),
    };
  }

  function operatorView(r: Row): SettlementRecord {
    return { ...entitlement(r), status: r.status, attempts: r.attempts, lastError: r.last_error };
  }

  function personView(r: Row, mine: boolean): PayoutRecord {
    const status: PayoutStatus = r.status === "paid" ? "paid" : r.status === "due" ? "due" : "delayed";
    const amount = usdc(r.paid ?? r.expected);
    const message =
      status === "paid"
        ? r.kind === "refund"
          ? `${amount} refunded to ${mine ? "your" : "their"} wallet.`
          : `${amount} paid to ${mine ? "your" : "their"} wallet.`
        : status === "due"
          ? `${amount} ${r.kind} is on its way.`
          : r.status === "retrying"
            ? `${r.kind === "refund" ? "Refund" : "Payout"} is retrying automatically after a Solana delay.`
            : `Sledge is checking this ${r.kind}. The money is safe on Solana.`;
    return { ...entitlement(r), mine, status, message };
  }

  /** Records (or refreshes) an entitlement before paying it. Never touches a paid record. */
  async function due(db: Tx, e: Entitlement): Promise<{ id: string; status: Row["status"] }> {
    const inserted = (
      await db.query<{ id: string; status: Row["status"] }>(
        `INSERT INTO consumer.settlement_records(id,resource_kind,resource_id,network,deployment,mint,market,rules,position,member_index,side,kind,recipient,user_id,expected)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,
           COALESCE(
             (SELECT r.user_id FROM consumer.market_receipts r WHERE $2='pool' AND r.pool_id=$3 AND r.wallet=$13 AND r.kind='stake' ORDER BY r.created_at LIMIT 1),
             (SELECT r.user_id FROM consumer.market_parlay_receipts r WHERE $2='parlay' AND r.parlay_id=$3 AND r.wallet=$13 AND r.kind IN ('ticket','fund') ORDER BY r.created_at LIMIT 1),
             (SELECT w.user_id FROM consumer.wallet_links w WHERE w.namespace='solana' AND w.network=$4 AND w.address=$13 ORDER BY w.revoked, w.verified_at DESC LIMIT 1)),
           $14)
         ON CONFLICT (position, (COALESCE(member_index, -1))) DO UPDATE SET expected=EXCLUDED.expected, kind=EXCLUDED.kind, updated_at=now()
           WHERE consumer.settlement_records.status NOT IN ('paid','mismatch')
         RETURNING id, status`,
        [
          randomUUID(), e.resourceKind, e.resourceId, network, chain.programId, chain.mint.toBase58(), e.market, e.rules, e.position,
          e.memberIndex, e.side, e.kind, e.recipient, e.expected.toString(),
        ],
      )
    ).rows[0];
    if (inserted) return inserted;
    return (
      await db.query<{ id: string; status: Row["status"] }>(
        "SELECT id, status FROM consumer.settlement_records WHERE position=$1 AND COALESCE(member_index,-1)=$2",
        [e.position, e.memberIndex ?? -1],
      )
    ).rows[0]!;
  }

  /**
   * The program's Claimed / MemberPaid event for this entitlement in a transaction: gross, the pool
   * stake, and when the claim landed (the block time, so a payout found later keeps its real time).
   */
  async function claimIn(signature: string, e: Pick<Entitlement, "position" | "recipient" | "market" | "resourceKind" | "side">) {
    const tx = await chain.getTransaction(signature);
    if (!tx || tx.meta?.err) return null;
    const at = typeof tx.blockTime === "number" ? new Date(tx.blockTime * 1000) : null;
    for (const ev of parser.parseLogs(tx.meta?.logMessages ?? [])) {
      const d = ev.data as { pool?: { toBase58(): string }; contest?: { toBase58(): string }; entry?: { toBase58(): string }; owner?: { toBase58(): string }; member?: { toBase58(): string }; side?: object; stake?: { toString(): string }; gross: { toString(): string } };
      const side = d.side ? (Object.keys(d.side)[0] === "yes" ? "yes" : "no") : null;
      if (e.resourceKind === "pool" && ev.name.toLowerCase() === "claimed" && d.pool?.toBase58() === e.market && d.owner?.toBase58() === e.recipient && side === e.side)
        return { gross: BigInt(d.gross.toString()), stake: d.stake ? BigInt(d.stake.toString()) : null, at };
      if (e.resourceKind === "parlay" && ev.name.toLowerCase() === "memberpaid" && d.entry?.toBase58() === e.position && d.member?.toBase58() === e.recipient)
        return { gross: BigInt(d.gross.toString()), stake: null, at };
    }
    return null;
  }

  /**
   * After a payout transaction confirmed: read the paid amount and settle the record. `paid_at` is
   * the claim's block time, not the time this ran, so payouts recovered from history keep their date.
   */
  async function settle(db: Tx, id: string, signature: string, e: Entitlement) {
    let claim: Awaited<ReturnType<typeof claimIn>> = null;
    try {
      claim = await claimIn(signature, e);
    } catch {
      claim = null;
    }
    if (claim === null) {
      // Keep the signature; verifyPaid() reads the event on a later run.
      await db.query(
        `UPDATE consumer.settlement_records SET signature=$2, status='retrying', last_error='Payout sent; confirming the paid amount.', updated_at=now() WHERE id=$1 AND status<>'paid'`,
        [id, signature],
      );
      return;
    }
    await db.query(
      `UPDATE consumer.settlement_records SET signature=$2, paid=$3, status=CASE WHEN $3::numeric=expected THEN 'paid' ELSE 'mismatch' END,
         last_error=CASE WHEN $3::numeric=expected THEN NULL ELSE 'Paid ' || $3 || ', expected ' || expected::text END,
         paid_at=COALESCE($4::timestamptz, now()), attempts=attempts+1, updated_at=now() WHERE id=$1`,
      [id, signature, claim.gross.toString(), claim.at?.toISOString() ?? null],
    );
  }

  async function attemptFailed(db: Tx, id: string, error: string) {
    const rpc = /fetch|timeout|429|503|ECONN|socket|blockhash/i.test(error);
    await db.query(
      `UPDATE consumer.settlement_records SET attempts=attempts+1, last_error=$2,
         status=CASE WHEN $3 OR attempts+1<3 THEN 'retrying' ELSE 'failed' END, updated_at=now()
       WHERE id=$1 AND status NOT IN ('paid','mismatch')`,
      [id, error.slice(0, 300), rpc],
    );
  }

  const toEntitlement = (r: Row): Entitlement => ({
    resourceKind: r.resource_kind, resourceId: r.resource_id, market: r.market, rules: r.rules, position: r.position,
    memberIndex: r.member_index, side: r.side, kind: r.kind, recipient: r.recipient, expected: BigInt(r.expected),
  });

  /** A payout that already landed for this record (e.g. its confirmation timed out), from chain history. */
  async function fromHistory(r: Row): Promise<string | null> {
    return (await claimFromHistory(toEntitlement(r)))?.signature ?? null;
  }
  async function claimFromHistory(e: Entitlement) {
    for (const signature of await chain.signaturesFor(e.position, 50)) {
      const found = await claimIn(signature, e);
      if (found) return { signature, ...found };
    }
    return null;
  }

  /**
   * Builds entitlements for settled markets from their own receipts, whoever paid them. Claims
   * are permissionless, so a payout sent by another keeper (or anyone) is found in the position's
   * chain history. Also backfills markets settled before the ledger existed. Positions owed
   * nothing get a zero record (hidden from people) so they aren't looked at again.
   */
  async function reconcile(db: Database, limit = 40): Promise<{ recorded: number; settled: number }> {
    let recorded = 0;
    let settled = 0;
    if (!(await opsReady(db))) return { recorded, settled };
    const zero = (id: string) =>
      db.query("UPDATE consumer.settlement_records SET status='paid', paid=0, paid_at=COALESCE(paid_at,now()), updated_at=now() WHERE id=$1 AND status<>'paid'", [id]);
    const finish = async (id: string, e: Entitlement, found: Awaited<ReturnType<typeof claimFromHistory>>) => {
      if (!found) {
        await db.query(
          `UPDATE consumer.settlement_records SET status='retrying', last_error='Paid outside this keeper; looking for the payout transaction.', updated_at=now()
           WHERE id=$1 AND status='due'`,
          [id],
        );
        return;
      }
      await settle(db, id, found.signature, e);
      settled++;
    };

    const pools = (
      await db.query<{ pool_id: string; address: string; wallet: string; side: "yes" | "no"; stake: string }>(
        `SELECT r.pool_id, p.address, r.wallet, r.side, sum(r.amount)::text AS stake
         FROM consumer.market_receipts r JOIN consumer.market_pools p ON p.id=r.pool_id
         WHERE r.kind='stake' AND r.side IS NOT NULL AND r.amount IS NOT NULL AND p.cluster=$1 AND p.program_id=$2 AND p.close_at<now()
           AND NOT EXISTS (SELECT 1 FROM consumer.settlement_records s WHERE s.resource_id=r.pool_id AND s.recipient=r.wallet AND s.side=r.side)
         GROUP BY r.pool_id, p.address, r.wallet, r.side ORDER BY max(p.close_at) DESC LIMIT $3`,
        [network, chain.programId, limit],
      )
    ).rows;
    const poolState = new Map<string, ChainPool | null>();
    const poolAddresses = [...new Set(pools.map((r) => r.address))];
    (await chain.readPools(poolAddresses)).forEach((p, i) => poolState.set(poolAddresses[i]!, p));
    for (const r of pools) {
      const pool = poolState.get(r.address);
      if (!pool || pool.status !== "final") continue;
      const position = chain.pda.position(new PublicKey(r.address), new PublicKey(r.wallet), r.side === "yes" ? 0 : 1).toBase58();
      const open = await chain.readPosition(position);
      // An open position has its exact stake on chain; a closed one's claim event carries it.
      const found = open ? null : await claimFromHistory({ resourceKind: "pool", resourceId: r.pool_id, market: r.address, rules: "pool:v1", position, memberIndex: null, side: r.side, kind: "payout", recipient: r.wallet, expected: 0n });
      const stake = open ? open.stake : (found?.stake?.toString() ?? r.stake);
      const owed = poolEntitlement(pool, { address: position, owner: r.wallet, side: r.side, stake, rentPayer: "" });
      const e: Entitlement = { resourceKind: "pool", resourceId: r.pool_id, market: r.address, rules: "pool:v1", position, memberIndex: null, side: r.side, recipient: r.wallet, ...owed };
      const rec = await due(db, e);
      recorded++;
      if (owed.expected === 0n) await zero(rec.id);
      else if (!open) await finish(rec.id, e, found);
    }

    const tickets = (
      await db.query<{ parlay_id: string; address: string; legs_hash: string; entry: string; wallet: string }>(
        `SELECT DISTINCT r.parlay_id, p.address, p.legs_hash, r.entry, r.wallet
         FROM consumer.market_parlay_receipts r JOIN consumer.market_parlays p ON p.id=r.parlay_id
         WHERE r.kind IN ('ticket','fund') AND r.entry IS NOT NULL AND p.cluster=$1 AND p.program_id=$2 AND p.close_at<now()
           AND NOT EXISTS (SELECT 1 FROM consumer.settlement_records s WHERE s.resource_id=r.parlay_id AND s.position=r.entry AND s.recipient=r.wallet)
         LIMIT $3`,
        [network, chain.programId, limit],
      )
    ).rows;
    const contestAddresses = [...new Set(tickets.map((t) => t.address))];
    const entryAddresses = [...new Set(tickets.map((t) => t.entry))];
    const [contests, entries] = await Promise.all([chain.readContests(contestAddresses), chain.readEntryAccounts(entryAddresses)]);
    const contestOf = new Map(contestAddresses.map((a, i) => [a, contests[i] ?? null]));
    const entryOf = new Map(entryAddresses.map((a, i) => [a, entries[i] ?? null]));
    for (const t of tickets) {
      const c = contestOf.get(t.address);
      const en = entryOf.get(t.entry);
      if (!c || !en || c.status !== "final") continue;
      const i = en.members.indexOf(t.wallet);
      const owed = i < 0 ? null : parlayEntitlement(c, en, i);
      if (!owed) continue;
      const e: Entitlement = { resourceKind: "parlay", resourceId: t.parlay_id, market: t.address, rules: `parlay:v1:${t.legs_hash}`, position: t.entry, memberIndex: i, side: null, recipient: t.wallet, ...owed };
      const rec = await due(db, e);
      recorded++;
      if (owed.expected === 0n) await zero(rec.id);
      else if (Math.floor(en.claimedMask / 2 ** i) % 2 === 1) await finish(rec.id, e, await claimFromHistory(e));
    }
    return { recorded, settled };
  }

  /**
   * Keeper: finish records whose payout was sent but not read yet, and find payouts that landed
   * although sending reported an error (the position is closed, so the keeper won't pay it again).
   */
  async function verifyPaid(db: Database, limit = 10) {
    const rows = (
      await db.query<Row>(
        `${SELECT} WHERE s.network=$1 AND s.status='retrying'
           AND (s.signature IS NOT NULL OR s.updated_at < now() - interval '2 minutes') ORDER BY s.updated_at LIMIT $2`,
        [network, limit],
      )
    ).rows;
    for (const r of rows) {
      const signature = r.signature ?? (await fromHistory(r));
      if (signature) await settle(db, r.id, signature, toEntitlement(r));
      else await db.query("UPDATE consumer.settlement_records SET updated_at=now() WHERE id=$1", [r.id]);
    }
    return rows.length;
  }

  async function byId(db: Tx, id: string): Promise<Row | null> {
    return (await db.query<Row>(`${SELECT} WHERE s.id=$1`, [id])).rows[0] ?? null;
  }

  /**
   * Operator retry: settle from an existing payout if one landed, otherwise pay it now. Only due,
   * retrying or failed records are eligible; the caller logs the actor and note.
   */
  async function retry(db: Database, id: string): Promise<SettlementRecord> {
    const r = await byId(db, id);
    if (!r || r.network !== network) return fail("NOT_FOUND", "Settlement record not found.");
    if (!["due", "retrying", "failed"].includes(r.status)) fail("CONFLICT", `This record is ${r.status}; only due, retrying or failed records can be retried.`);
    const e = toEntitlement(r);
    const landed = r.signature ?? (await fromHistory(r));
    if (landed) {
      await settle(db, r.id, landed, e);
      return operatorView((await byId(db, id))!);
    }
    await db.query("UPDATE consumer.settlement_records SET status='due', updated_at=now() WHERE id=$1", [id]);
    const market = new PublicKey(r.market);
    const pay =
      r.resource_kind === "pool"
        ? async () => {
            const pos = await chain.readPosition(r.position);
            if (!pos) throw new Error("The position is already closed on chain and no payout was found for it.");
            return chain.send([await chain.claim(market, new PublicKey(pos.owner), pos.side === "yes" ? 0 : 1, new PublicKey(pos.rentPayer))]);
          }
        : async () => chain.send([await chain.claimMember(market, new PublicKey(r.position), new PublicKey(r.recipient))]);
    await payout(db, e, pay).catch(() => undefined);
    return operatorView((await byId(db, id))!);
  }

  /** Records for these markets, for the operator queue and host totals. */
  async function forResources(db: Tx, ids: string[]): Promise<Map<string, SettlementRecord[]>> {
    const out = new Map<string, SettlementRecord[]>();
    if (!ids.length || !(await opsReady(db))) return out;
    for (const r of (await db.query<Row>(`${SELECT} WHERE s.resource_id = ANY($1::uuid[]) AND s.expected>0 ORDER BY s.position, s.member_index`, [ids])).rows) {
      const list = out.get(r.resource_id) ?? [];
      list.push(operatorView(r));
      out.set(r.resource_id, list);
    }
    return out;
  }

  /**
   * Keeper hook: record the entitlement, run the payout, settle the record. `pay` sends the
   * transaction and returns its signature (it throws on failure, as before).
   */
  async function payout(db: Database | undefined, e: Entitlement | null, pay: () => Promise<string>): Promise<string> {
    const ready = db && e && (e.expected > 0n) && (await opsReady(db));
    const record = ready ? await due(db!, e!) : null;
    if (record?.status === "paid") return "already paid";
    try {
      const signature = await pay();
      if (record) await settle(db!, record.id, signature, e!);
      return signature;
    } catch (error) {
      if (record) await attemptFailed(db!, record.id, error instanceof Error ? error.message : String(error));
      throw error;
    }
  }

  function mount(app: Hono<Env>, db: Database) {
    const actorOf = (c: { get: (k: "actor") => Principal | null }) => c.get("actor") ?? fail("AUTH_REQUIRED", "Sign in to continue.");
    // "Own" follows the original position owner: the account that recorded the receipt, or
    // linked the recipient wallet (even if the link was later revoked).
    const OWN = `(s.user_id=$1 OR s.recipient IN (SELECT w.address FROM consumer.wallet_links w WHERE w.user_id=$1 AND w.namespace='solana' AND w.network=$2))`;
    const list = async (actor: Principal, where: string, params: unknown[], mine: (r: Row) => boolean) => {
      if (!(await opsReady(db))) return [];
      const rows = (await db.query<Row & { own: boolean }>(`${SELECT.replace("SELECT s.*", `SELECT s.*, ${OWN} AS own`)} WHERE s.expected>0 AND ${where} ORDER BY s.updated_at DESC LIMIT 100`, [actor.userId, network, ...params])).rows;
      return rows.map((r) => personView(r, mine(r) || r.own));
    };

    app.get("/pools/:id/payouts", async (c) => {
      const actor = actorOf(c);
      return c.json({ ok: true, data: await list(actor, `s.resource_kind='pool' AND s.resource_id=$3 AND ${OWN}`, [c.req.param("id")], () => true) });
    });
    // Every slot of the tickets the caller co-owns, so Shared Slips can show each owner's payout.
    app.get("/parlays/:id/payouts", async (c) => {
      const actor = actorOf(c);
      return c.json({
        ok: true,
        data: await list(
          actor,
          `s.resource_kind='parlay' AND s.resource_id=$3 AND s.position IN (SELECT s.position FROM consumer.settlement_records s WHERE s.resource_id=$3 AND ${OWN})`,
          [c.req.param("id")],
          () => false,
        ),
      });
    });
    app.get("/account/payouts", async (c) => {
      const actor = actorOf(c);
      return c.json({ ok: true, data: await list(actor, `s.network=$2 AND ${OWN}`, [], () => true) });
    });
  }

  return { due, settle, payout, verifyPaid, reconcile, retry, forResources, mount, operatorView, personView };
}
export type SolanaSettlements = ReturnType<typeof solanaSettlements>;
