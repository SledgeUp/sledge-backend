// Pool stake history on embedded PostgreSQL: running totals, ordering, the point limit and
// that only stake receipts count.
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { migrate, migrationManifest } from "../migrations";
import type { Database, Tx } from "../db";
import { poolStakeHistory } from "./receipts";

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

const pool = randomUUID();
const other = randomUUID();
const user = randomUUID();
let n = 0;
async function receipt(poolId: string, kind: string, side: "yes" | "no" | null, amount: number | null, minute: number) {
  await db.query(
    `INSERT INTO consumer.market_receipts(id,pool_id,user_id,wallet,kind,side,amount,signature,created_at)
     VALUES($1,$2,$3,'synthetic-wallet',$4,$5,$6,$7,timestamptz '2026-12-08T12:00:00Z' + make_interval(mins => $8))`,
    [randomUUID(), poolId, user, kind, side, amount, `synthetic-${n++}`, minute],
  );
}

beforeAll(async () => {
  await migrate(db);
  // Synthetic receipts only: skip foreign keys to users, groups and pools.
  await pg.exec("SET session_replication_role = replica");
  await receipt(pool, "create", null, null, 0);
  await receipt(pool, "stake", "yes", 5_000_000, 1);
  await receipt(pool, "stake", "no", 3_000_000, 2);
  await receipt(pool, "object", null, null, 3);
  await receipt(pool, "stake", "yes", 2_000_000, 4);
  await receipt(other, "stake", "no", 9_000_000, 1);
}, 30000);

describe("poolStakeHistory", () => {
  it("returns running totals after each stake, oldest first, for this pool only", async () => {
    expect(await poolStakeHistory(db, pool)).toEqual([
      { at: "2026-12-08T12:01:00.000Z", side: "yes", amount: "5000000", yes: "5000000", no: "0" },
      { at: "2026-12-08T12:02:00.000Z", side: "no", amount: "3000000", yes: "5000000", no: "3000000" },
      { at: "2026-12-08T12:04:00.000Z", side: "yes", amount: "2000000", yes: "7000000", no: "3000000" },
    ]);
  });

  it("keeps the latest points but sums every stake", async () => {
    const points = await poolStakeHistory(db, pool, 2);
    expect(points.map((p) => p.at)).toEqual(["2026-12-08T12:02:00.000Z", "2026-12-08T12:04:00.000Z"]);
    expect(points.at(-1)).toMatchObject({ yes: "7000000", no: "3000000" });
  });

  it("is empty before the first stake", async () => {
    expect(await poolStakeHistory(db, randomUUID())).toEqual([]);
  });
});
