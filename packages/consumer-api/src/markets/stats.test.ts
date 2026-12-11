import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
import type { Tx } from "../db";
import { marketActivity } from "./stats";

it("excludes replay, stream, pending and other-network receipts from ordinary activity", async () => {
  const pg = new PGlite();
  const db: Tx = { query: async <T extends Record<string, unknown>>(sql: string, args?: unknown[]) => ({ rows: (await pg.query<T>(sql, args)).rows }) };
  try {
    await pg.exec(`
      CREATE SCHEMA consumer;
      CREATE TABLE consumer.market_pools (id text, address text, kind text, stream_id text, group_id text, cluster text, confirmed_at timestamptz);
      CREATE TABLE consumer.market_receipts (pool_id text, kind text, amount numeric);
      CREATE TABLE consumer.market_parlays (id text, address text, cluster text, confirmed_at timestamptz);
      CREATE TABLE consumer.market_parlay_receipts (parlay_id text, kind text, amount numeric);
      INSERT INTO consumer.market_pools VALUES
        ('a','ordinary','standard',NULL,'group','devnet',now()),
        ('b','replay','live',NULL,'5ed9e000-0000-4000-8000-000000000002','devnet',now()),
        ('c','stream','live','stream-1','group','devnet',now()),
        ('d','stream-standard','standard','stream-2','group','devnet',now()),
        ('e','pending','standard',NULL,'group','devnet',NULL),
        ('f','other-network','standard',NULL,'group','localnet',now());
      INSERT INTO consumer.market_receipts VALUES
        ('a','stake',5000000), ('a','create',100), ('b','stake',100000000), ('c','stake',100000000),
        ('d','stake',4000000), ('e','stake',3000000), ('f','stake',6000000);
      INSERT INTO consumer.market_parlays VALUES
        ('p','parlay','devnet',now()),('q','pending-parlay','devnet',NULL);
      INSERT INTO consumer.market_parlay_receipts VALUES
        ('p','ticket',6000000),('p','fund',4000000),('q','ticket',9000000);
    `);
    const data = await marketActivity(db, "devnet");
    expect([...data.ordinaryPools]).toEqual(["ordinary"]);
    expect([...data.confirmedParlays]).toEqual(["parlay"]);
    expect(data).toMatchObject({ excludedPools: 3, stakes: 1, tickets: 1, volume: "15000000" });
  } finally {
    await pg.close();
  }
}, 60_000);
