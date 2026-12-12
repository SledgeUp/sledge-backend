// Payout and refund notices end to end: the real payout ledger (keeper payout, failed send and
// retry, operator retry, reconciliation from chain history) feeding the real Activity reader.
// A fresh payout or refund gives its recipient exactly one notice with the amount and the claim
// transaction; payouts imported from before the ledger went live keep their claim time and are
// listed already read.
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { Keypair, PublicKey, Transaction, type VersionedTransactionResponse } from "@solana/web3.js";
import type { ActivityItem } from "@vertigo/consumer-contracts";
import { migrate, migrationManifest } from "../migrations";
import type { Database, Tx } from "../db";
import { readActivity } from "../activity";
import idl from "./solana/idl.json";
import { solanaChain, type ChainPool } from "./solana/chain";
import { solanaSettlements, type Entitlement } from "./settlements";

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
const programLog = (data: Buffer) => {
  const id = real.program.programId.toBase58();
  return [`Program ${id} invoke [1]`, `Program data: ${data.toString("base64")}`, `Program ${id} success`];
};

// Chain stub: transactions by signature (logs + block time), pool accounts, position history.
const txs = new Map<string, { logs: string[]; blockTime: number }>();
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
    const t = txs.get(sig);
    if (!t) return null;
    const message = new Transaction({ feePayer: relayer.publicKey, recentBlockhash: relayer.publicKey.toBase58() }).compileMessage();
    return { slot: 1, blockTime: t.blockTime, transaction: { message, signatures: [sig] }, meta: { err: null, logMessages: t.logs } } as unknown as VersionedTransactionResponse;
  },
} as typeof real;
const ledger = solanaSettlements({ chain, network: "devnet" });

const seconds = (d: Date) => Math.floor(d.getTime() / 1000);
const claimed = (pool: string, owner: string, side: 0 | 1, stake: bigint, gross: bigint) =>
  programLog(Buffer.concat([event("Claimed"), new PublicKey(pool).toBuffer(), new PublicKey(owner).toBuffer(), Buffer.from([side]), u64(stake), u64(gross)]));
let n = 0;
/** A keeper send that lands now and emits this Claimed event. */
const send = (logs: string[], at = new Date()) => async () => {
  const sig = `fresh-${n++}`;
  txs.set(sig, { logs, blockTime: seconds(at) });
  return sig;
};

const user = (name: string) => ({ userId: randomUUID(), sessionId: name });
const winner = user("winner");
const refunded = user("refunded");
const bystander = user("bystander");
const wallets = new Map<string, string>();
const walletOf = (u: { userId: string }) => wallets.get(u.userId)!;

async function market(question: string) {
  const id = randomUUID();
  const address = Keypair.generate().publicKey.toBase58();
  await db.query(
    `INSERT INTO consumer.market_pools(id,group_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,close_at,confirmed_at)
     VALUES($1,$2,$3,'solana','devnet',$4,$5,1,'w',$6,'c','s','Cricket','standard',now()-interval '10 minutes',now())`,
    [id, randomUUID(), winner.userId, real.programId, address, question],
  );
  return { id, address };
}
async function stake(m: { id: string }, who: { userId: string }, side: "yes" | "no", amount: number) {
  await db.query("INSERT INTO consumer.market_receipts(id,pool_id,user_id,wallet,kind,side,amount,signature) VALUES($1,$2,$3,$4,'stake',$5,$6,$7)", [
    randomUUID(), m.id, who.userId, walletOf(who), side, amount, randomUUID(),
  ]);
}
const entitlement = (m: { id: string; address: string }, who: { userId: string }, side: "yes" | "no", kind: "payout" | "refund", expected: bigint): Entitlement => ({
  resourceKind: "pool", resourceId: m.id, market: m.address, rules: "pool:v1", memberIndex: null, side, kind, recipient: walletOf(who), expected,
  position: real.pda.position(new PublicKey(m.address), new PublicKey(walletOf(who)), side === "yes" ? 0 : 1).toBase58(),
});
const notices = async (who: { userId: string; sessionId: string }) =>
  (await readActivity(db, who)).items.filter((i): i is ActivityItem => i.kind === "payout");

beforeAll(async () => {
  await pg.exec("CREATE ROLE consumer_runtime");
  await migrate(db);
  // The ledger went live on this database yesterday.
  await db.query("UPDATE consumer.migrations SET applied_at=now()-interval '1 day' WHERE id='ops_0001_chain_transactions'");
  await pg.exec("SET session_replication_role = replica");
  for (const u of [winner, refunded, bystander]) {
    const w = Keypair.generate().publicKey.toBase58();
    wallets.set(u.userId, w);
    await db.query("INSERT INTO consumer.wallet_links(id,user_id,namespace,network,address,verified_at,revoked) VALUES($1,$2,'solana','devnet',$3,now(),false)", [randomUUID(), u.userId, w]);
  }
}, 30000);

describe("payout and refund notices", () => {
  it("gives a fresh payout and a fresh refund exactly one notice each, with the amount and claim transaction, through retries", async () => {
    const won = await market("Toss winner bats first?");
    await stake(won, winner, "yes", 6_000_000);
    const payout = entitlement(won, winner, "yes", "payout", 10_000_000n);
    // First send fails on an RPC error: the record waits for a retry and the notice says so.
    await expect(ledger.payout(db, payout, async () => { throw new Error("fetch failed"); })).rejects.toThrow();
    expect((await notices(winner)).map((i) => [i.detail, i.readAt])).toEqual([["Payout is being checked.", null]]);
    // The next keeper run pays it.
    const paidAt = new Date(Date.now() - 5_000);
    const signature = await ledger.payout(db, payout, send(claimed(won.address, walletOf(winner), 0, 6_000_000n, 10_000_000n), paidAt));
    // Repeat keeper runs, reconciliation, verification and an operator retry change nothing.
    expect(await ledger.payout(db, payout, async () => { throw new Error("must not pay twice"); })).toBe("already paid");
    expect(await ledger.reconcile(db)).toEqual({ recorded: 0, settled: 0 });
    await ledger.verifyPaid(db);
    const id = (await db.query<{ id: string }>("SELECT id FROM consumer.settlement_records WHERE position=$1", [payout.position])).rows[0]!.id;
    await expect(ledger.retry(db, id)).rejects.toThrow(/paid/);

    const voided = await market("Rain stops play?");
    await stake(voided, refunded, "no", 2_000_000);
    const refund = entitlement(voided, refunded, "no", "refund", 2_000_000n);
    const refundSig = await ledger.payout(db, refund, send(claimed(voided.address, walletOf(refunded), 1, 2_000_000n, 2_000_000n)));
    await ledger.payout(db, refund, send([]));

    const [w] = await notices(winner);
    expect(await notices(winner)).toHaveLength(1);
    expect(w).toMatchObject({
      id: `payout:${id}:paid`,
      title: "Toss winner bats first?",
      detail: "Payout confirmed: 10 test USDC.",
      occurredAt: new Date(seconds(paidAt) * 1000).toISOString(),
      readAt: null,
      target: { kind: "receipt", signature, network: "devnet" },
    });
    const [r] = await notices(refunded);
    expect(await notices(refunded)).toHaveLength(1);
    expect(r).toMatchObject({ detail: "Refund confirmed: 2 test USDC.", readAt: null, target: { kind: "receipt", signature: refundSig, network: "devnet" } });
    expect(await notices(bystander)).toEqual([]);

    // The ledger row behind each notice: recipient, amount and the explorer link to that transaction.
    const rows = (await db.query<{ recipient: string; paid: string; signature: string; status: string }>(
      "SELECT recipient, paid::text, signature, status FROM consumer.settlement_records WHERE position = ANY($1) ORDER BY expected DESC", [[payout.position, refund.position]],
    )).rows;
    expect(rows).toEqual([
      { recipient: walletOf(winner), paid: "10000000", signature, status: "paid" },
      { recipient: walletOf(refunded), paid: "2000000", signature: refundSig, status: "paid" },
    ]);
    expect(chain.explorer("tx", signature)).toBe(`https://explorer.solana.com/tx/${signature}?cluster=devnet`);
  });

  it("keeps the claim time of payouts found in history, and lists ones from before the ledger went live as already read", async () => {
    const old = await market("Old final, claimed last week");
    const fresh = await market("Claimed outside this keeper today");
    for (const m of [old, fresh]) {
      await stake(m, bystander, "yes", 3_000_000);
      chainPools.set(m.address, { status: "final", settlement: "settled", outcome: "yes", yesTotal: "3000000", noTotal: "1000000", fee: "0" } as ChainPool);
    }
    const lastWeek = new Date(Date.now() - 7 * 86_400_000);
    const minuteAgo = new Date(Date.now() - 60_000);
    for (const [m, at, sig] of [[old, lastWeek, "historical-claim"], [fresh, minuteAgo, "external-claim"]] as const) {
      const position = entitlement(m, bystander, "yes", "payout", 0n).position;
      history.set(position, [sig]);
      txs.set(sig, { logs: claimed(m.address, walletOf(bystander), 0, 3_000_000n, 4_000_000n), blockTime: seconds(at) });
    }
    expect(await ledger.reconcile(db)).toEqual({ recorded: 2, settled: 2 });
    const list = await notices(bystander);
    expect(list.map((i) => [i.title, i.occurredAt, i.readAt])).toEqual([
      // Found a minute after it landed, after go-live: a normal unread notice.
      ["Claimed outside this keeper today", new Date(seconds(minuteAgo) * 1000).toISOString(), null],
      // Paid before ops_0001 was applied: listed at its real date, already read.
      ["Old final, claimed last week", new Date(seconds(lastWeek) * 1000).toISOString(), new Date(seconds(lastWeek) * 1000).toISOString()],
    ]);
  });
});
