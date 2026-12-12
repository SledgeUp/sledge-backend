// The payout ledger on embedded PostgreSQL: one record per position and recipient slot, paid
// amounts read from the program's events, retries, and who can see which payouts.
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { Hono } from "hono";
import { Keypair, Transaction, type PublicKey, type VersionedTransactionResponse } from "@solana/web3.js";
import type { PayoutRecord, Principal } from "@vertigo/consumer-contracts";
import { migrate, migrationManifest } from "../migrations";
import type { Database, Tx } from "../db";
import idl from "./solana/idl.json";
import { solanaChain, type ChainPool } from "./solana/chain";
import { poolEntitlement, solanaSettlements } from "./settlements";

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

const relayer = Keypair.generate();
const real = solanaChain({
  rpcUrl: "http://127.0.0.1:1", cluster: "devnet", programId: (idl as { address: string }).address,
  mint: Keypair.generate().publicKey.toBase58(), relayerSecret: JSON.stringify(Array.from(relayer.secretKey)), appOrigin: "http://localhost",
});
const event = (name: string) => Buffer.from((idl as { events: { name: string; discriminator: number[] }[] }).events.find((e) => e.name === name)!.discriminator);
const u64 = (n: bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(n);
  return b;
};
const logs = new Map<string, string[]>();
const programLog = (data: Buffer) => {
  const id = real.program.programId.toBase58();
  return [`Program ${id} invoke [1]`, `Program data: ${data.toString("base64")}`, `Program ${id} success`];
};
const chainPools = new Map<string, ChainPool>();
const history = new Map<string, string[]>();
const chain = {
  ...real,
  readPools: async (a: string[]) => a.map((x) => chainPools.get(x) ?? null),
  readPosition: async () => null,
  signaturesFor: async (address: string) => history.get(address) ?? [],
  readContests: async (a: string[]) => a.map(() => null),
  readEntryAccounts: async (a: string[]) => a.map(() => null),
  async getTransaction(sig: string) {
    const l = logs.get(sig);
    if (!l) return null;
    const message = new Transaction({ feePayer: relayer.publicKey, recentBlockhash: relayer.publicKey.toBase58() }).compileMessage();
    return { slot: 1, blockTime: null, transaction: { message, signatures: [sig] }, meta: { err: null, logMessages: l } } as unknown as VersionedTransactionResponse;
  },
} as typeof real;
const ledger = solanaSettlements({ chain, network: "devnet" });

const owner = Keypair.generate().publicKey;
const other = Keypair.generate().publicKey;
const pool = Keypair.generate().publicKey;
const contest = Keypair.generate().publicKey;
const ticket = Keypair.generate().publicKey;
const poolId = randomUUID();
const parlayId = randomUUID();
const ownerUser = randomUUID();
const otherUser = randomUUID();
const stranger = randomUUID();
const positionYes = Keypair.generate().publicKey.toBase58();
const positionNo = Keypair.generate().publicKey.toBase58();

const claimed = (side: 0 | 1, stake: bigint, gross: bigint, who: PublicKey = owner) =>
  programLog(Buffer.concat([event("Claimed"), pool.toBuffer(), who.toBuffer(), Buffer.from([side]), u64(stake), u64(gross)]));
const memberPaid = (member: PublicKey, gross: bigint) =>
  programLog(Buffer.concat([event("MemberPaid"), contest.toBuffer(), ticket.toBuffer(), member.toBuffer(), u64(gross)]));

const poolBase = { resourceKind: "pool" as const, resourceId: poolId, market: pool.toBase58(), rules: "pool:v1", memberIndex: null, recipient: owner.toBase58(), kind: "refund" as const };
const slot = (i: number, recipient: PublicKey, expected: bigint) => ({
  resourceKind: "parlay" as const, resourceId: parlayId, market: contest.toBase58(), rules: "parlay:v1:abc", position: ticket.toBase58(),
  memberIndex: i, side: null, kind: "payout" as const, recipient: recipient.toBase58(), expected,
});
let n = 0;
const pay = (gross: string[]) => async () => {
  const sig = `sig-${n++}`;
  logs.set(sig, gross);
  return sig;
};

function routes(userId: string) {
  const app = new Hono<{ Variables: { actor: Principal | null } }>();
  app.use("*", async (c, next) => {
    c.set("actor", { userId, sessionId: "s" });
    await next();
  });
  ledger.mount(app as never, db);
  return async (path: string) => ((await (await app.request(path)).json()) as { data: PayoutRecord[] }).data;
}

beforeAll(async () => {
  await migrate(db);
  await pg.exec("SET session_replication_role = replica");
  await db.query("INSERT INTO consumer.market_pools(id,address,question) VALUES($1,$2,'Rain stops play?')", [poolId, pool.toBase58()]).catch(async () => {
    // market_pools has more NOT NULL columns; titles are optional for this test.
  });
  await db.query("INSERT INTO consumer.wallet_links(id,user_id,namespace,network,address,verified_at,revoked) VALUES($1,$2,'solana','devnet',$3,now(),true)", [randomUUID(), ownerUser, owner.toBase58()]).catch(() => undefined);
  await db.query("INSERT INTO consumer.wallet_links(id,user_id,namespace,network,address,verified_at,revoked) VALUES($1,$2,'solana','devnet',$3,now(),false)", [randomUUID(), otherUser, other.toBase58()]).catch(() => undefined);
});

describe("payout ledger", () => {
  it("records payouts another keeper sent, from the market's receipts and the position's history", async () => {
    const pid = randomUUID();
    const market = Keypair.generate().publicKey;
    const winner = Keypair.generate().publicKey;
    const loser = Keypair.generate().publicKey;
    await db.query(
      `INSERT INTO consumer.market_pools(id,group_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,close_at,confirmed_at)
       VALUES($1,$2,$3,'solana','devnet',$4,$5,1,'w','Toss winner bats first?','c','s','Cricket','standard',now()-interval '10 minutes',now())`,
      [pid, randomUUID(), ownerUser, real.programId, market.toBase58()],
    );
    for (const [w, side, amount] of [[winner, "yes", 6_000_000], [loser, "no", 4_000_000]] as const)
      await db.query("INSERT INTO consumer.market_receipts(id,pool_id,user_id,wallet,kind,side,amount,signature) VALUES($1,$2,$3,$4,'stake',$5,$6,$7)", [
        randomUUID(), pid, w === winner ? ownerUser : otherUser, w.toBase58(), side, amount, randomUUID(),
      ]);
    chainPools.set(market.toBase58(), { status: "final", settlement: "settled", outcome: "yes", yesTotal: "6000000", noTotal: "4000000", fee: "0" } as ChainPool);
    // Someone else's keeper already claimed the winning position.
    const position = real.pda.position(market, winner, 0).toBase58();
    history.set(position, ["external-claim"]);
    logs.set("external-claim", programLog(Buffer.concat([event("Claimed"), market.toBuffer(), winner.toBuffer(), Buffer.from([0]), u64(6_000_000n), u64(10_000_000n)])));
    expect(await ledger.reconcile(db)).toEqual({ recorded: 2, settled: 1 });
    const rows = (await db.query<{ recipient: string; position: string; expected: string; paid: string; status: string; signature: string | null }>(
      "SELECT recipient, position, expected::text, paid::text, status, signature FROM consumer.settlement_records WHERE resource_id=$1 ORDER BY expected DESC", [pid],
    )).rows;
    expect(rows).toEqual([
      { recipient: winner.toBase58(), position, expected: "10000000", paid: "10000000", status: "paid", signature: "external-claim" },
      { recipient: loser.toBase58(), position: real.pda.position(market, loser, 1).toBase58(), expected: "0", paid: "0", status: "paid", signature: null },
    ]);
    // Nothing left to reconcile, and the loser's zero record stays out of people's payouts.
    expect(await ledger.reconcile(db)).toEqual({ recorded: 0, settled: 0 });
    expect((await routes(otherUser)(`/pools/${pid}/payouts`))).toEqual([]);
    await db.query("DELETE FROM consumer.settlement_records WHERE resource_id=$1", [pid]);
    await db.query("DELETE FROM consumer.market_receipts WHERE pool_id=$1", [pid]);
  });

  it("computes what the program pays a pool position", () => {
    const p = { settlement: "settled", outcome: "yes", yesTotal: "6000000", noTotal: "4000000", fee: "0" } as ChainPool;
    expect(poolEntitlement(p, { address: "a", owner: "o", side: "yes", stake: "3000000", rentPayer: "r" })).toEqual({ kind: "payout", expected: 5_000_000n });
    expect(poolEntitlement(p, { address: "a", owner: "o", side: "no", stake: "4000000", rentPayer: "r" })).toEqual({ kind: "payout", expected: 0n });
    expect(poolEntitlement({ ...p, settlement: "refundVoid" }, { address: "a", owner: "o", side: "no", stake: "4000000", rentPayer: "r" })).toEqual({ kind: "refund", expected: 4_000_000n });
  });

  it("keeps a wallet's Yes and No refunds, and each co-owner slot, as separate records", async () => {
    await ledger.payout(db, { ...poolBase, position: positionYes, side: "yes", expected: 4_000_000n }, pay(claimed(0, 4_000_000n, 4_000_000n)));
    await ledger.payout(db, { ...poolBase, position: positionNo, side: "no", expected: 1_500_000n }, pay(claimed(1, 1_500_000n, 1_500_000n)));
    // Two keeper runs racing on the same slot update one record.
    await Promise.all([ledger.due(db, slot(0, owner, 5_820_000n)), ledger.due(db, slot(0, owner, 5_820_000n))]);
    await ledger.due(db, slot(1, other, 3_880_000n));
    const rows = (await db.query<{ position: string; member_index: number | null; side: string | null; status: string; paid: string | null }>(
      "SELECT position, member_index, side, status, paid::text AS paid FROM consumer.settlement_records ORDER BY position, member_index",
    )).rows;
    expect(rows).toHaveLength(4);
    expect(rows.filter((r) => r.position === ticket.toBase58()).map((r) => r.member_index)).toEqual([0, 1]);
    expect(rows.filter((r) => r.side).map((r) => [r.side, r.status, r.paid]).sort()).toEqual([["no", "paid", "1500000"], ["yes", "paid", "4000000"]]);
  });

  it("reads the paid amount from the program event, and never pays a settled record again", async () => {
    await ledger.payout(db, slot(0, owner, 5_820_000n), pay(memberPaid(owner, 5_820_000n)));
    let again = false;
    expect(await ledger.payout(db, slot(0, owner, 5_820_000n), async () => ((again = true), "x"))).toBe("already paid");
    expect(again).toBe(false);
    // The program paid a different amount than expected: flagged for an operator.
    await ledger.payout(db, slot(1, other, 3_880_000n), pay(memberPaid(other, 3_000_000n)));
    const r = (await db.query<{ status: string; last_error: string }>("SELECT status,last_error FROM consumer.settlement_records WHERE member_index=1")).rows[0]!;
    expect(r).toEqual({ status: "mismatch", last_error: "Paid 3000000, expected 3880000" });
  });

  it("retries RPC failures and gives up on repeated program failures", async () => {
    const e = { ...poolBase, position: Keypair.generate().publicKey.toBase58(), side: "yes" as const, expected: 2_000_000n };
    await expect(ledger.payout(db, e, async () => { throw new Error("fetch failed"); })).rejects.toThrow();
    const status = async () => (await db.query<{ status: string; attempts: number }>("SELECT status, attempts FROM consumer.settlement_records WHERE position=$1", [e.position])).rows[0];
    expect(await status()).toEqual({ status: "retrying", attempts: 1 });
    for (let i = 0; i < 2; i++) await expect(ledger.payout(db, e, async () => { throw new Error("custom program error: 0x1775"); })).rejects.toThrow();
    expect(await status()).toEqual({ status: "failed", attempts: 3 });
    // Nothing is recorded for a losing position.
    await ledger.payout(db, { ...e, position: Keypair.generate().publicKey.toBase58(), expected: 0n }, pay([]));
    expect((await db.query("SELECT 1 FROM consumer.settlement_records WHERE expected=0")).rows).toHaveLength(0);
  });

  it("shows people their own payouts, and co-owners every slot of their ticket", async () => {
    const asOwner = routes(ownerUser);
    const mine = await asOwner(`/pools/${poolId}/payouts`);
    expect(mine.map((p) => [p.side, p.status, p.mine])).toEqual(expect.arrayContaining([["yes", "paid", true], ["no", "paid", true]]));
    expect(mine.every((p) => p.reference.kind === "pool" && p.reference.ticket === null)).toBe(true);
    const ticketView = await routes(otherUser)(`/parlays/${parlayId}/payouts`);
    expect(ticketView.map((p) => [p.memberIndex, p.mine, p.status]).sort()).toEqual([[0, false, "paid"], [1, true, "delayed"]]);
    expect(ticketView[0]!.reference.ticket).toBe(ticket.toBase58());
    expect(await routes(stranger)(`/parlays/${parlayId}/payouts`)).toEqual([]);
    expect(await routes(stranger)(`/pools/${poolId}/payouts`)).toEqual([]);
    // My Predictions: the revoked wallet link still makes these the owner's payouts.
    const account = await asOwner("/account/payouts");
    expect(account.length).toBeGreaterThanOrEqual(3);
    expect(account.every((p) => p.recipient === owner.toBase58())).toBe(true);
  });
});
