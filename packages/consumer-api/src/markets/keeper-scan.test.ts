import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { Keypair } from "@solana/web3.js";
import { migrate, migrationManifest } from "../migrations";
import type { Database, Tx } from "../db";
import type { ChainPool } from "./solana/chain";
import { markPoolsSettled, poolSettled, readPoolsBatched, unsettledPoolAddresses } from "./keeper-scan";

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

const program = Keypair.generate().publicKey.toBase58();
const otherProgram = Keypair.generate().publicKey.toBase58();
const owner = randomUUID();
const groupId = randomUUID();

const chainPool = (over: Partial<ChainPool>): ChainPool => ({
  creator: "c", resolver: "r", question: "q", closeAt: 0, objectionSecs: 0, resolveBy: 0, feeBps: 0, minStake: "1",
  maxStake: "1", yesTotal: "0", noTotal: "0", yesPeople: 0, noPeople: 0, status: "open", proposed: "pending", proposedAt: 0,
  outcome: "pending", settlement: "pending", feesCollected: false, fee: "0", paidOut: "0", swept: false, createdAt: 0,
  finalizedAt: 0, ...over,
});

async function pool(opts: { programId?: string; cluster?: string } = {}) {
  const address = Keypair.generate().publicKey.toBase58();
  await db.query(
    `INSERT INTO consumer.market_pools(id,group_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,close_at,confirmed_at)
     VALUES($1,$2,$3,'solana',$4,$5,$6,1,'w','q','c','s','Football','standard',now(),now())`,
    [randomUUID(), groupId, owner, opts.cluster ?? "devnet", opts.programId ?? program, address],
  );
  return address;
}

beforeAll(async () => {
  await migrate(db);
  await db.query("INSERT INTO consumer.users(id,auth_subject,display_name) VALUES($1,$2,'Owner')", [owner, "sub-" + owner]);
  await db.query("INSERT INTO consumer.groups(id,name,description,visibility) VALUES($1,'Keeper scan','d','private')", [groupId]);
});

describe("keeper pool scan", () => {
  it("lists only this deployment's unsettled pools and skips them once marked settled", async () => {
    const a = await pool();
    const b = await pool();
    await pool({ programId: otherProgram });
    await pool({ cluster: "localnet" });
    expect(new Set(await unsettledPoolAddresses(db, "devnet", program))).toEqual(new Set([a, b]));
    await markPoolsSettled(db, [a]);
    expect(await unsettledPoolAddresses(db, "devnet", program)).toEqual([b]);
    // Marking again keeps the first settled time and is harmless.
    await markPoolsSettled(db, [a, b]);
    expect(await unsettledPoolAddresses(db, "devnet", program)).toEqual([]);
  });

  it("treats only final-and-swept or closed accounts as settled", () => {
    expect(poolSettled(null)).toBe(true);
    expect(poolSettled(chainPool({ status: "final", swept: true }))).toBe(true);
    expect(poolSettled(chainPool({ status: "final", swept: false }))).toBe(false);
    expect(poolSettled(chainPool({ status: "proposed" }))).toBe(false);
    expect(poolSettled(chainPool({ status: "disputed" }))).toBe(false);
  });

  it("reads pools in RPC-sized batches and keeps each address with its account", async () => {
    const addresses = Array.from({ length: 205 }, (_, i) => `addr-${i}`);
    const calls: number[] = [];
    const out = await readPoolsBatched(async (batch) => {
      calls.push(batch.length);
      return batch.map((x) => (x === "addr-150" ? null : chainPool({ question: x })));
    }, addresses);
    expect(calls).toEqual([100, 100, 5]);
    expect(out).toHaveLength(205);
    expect(out[150]).toEqual({ address: "addr-150", pool: null });
    expect(out[204]!.pool!.question).toBe("addr-204");
  });

  it("falls back to a full scan when the settled_at column is missing", async () => {
    const missing: Tx = {
      async query() {
        throw Object.assign(new Error('column "settled_at" does not exist'), { code: "42703" });
      },
    };
    expect(await unsettledPoolAddresses(missing, "devnet", program)).toBeNull();
    await expect(markPoolsSettled(missing, ["x"])).resolves.toBeUndefined();
  });
});
