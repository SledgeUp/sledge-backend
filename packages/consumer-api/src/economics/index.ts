// Engineer A economics service factory (C1/C2). B's composition root mounts it:
//   const econ = economics({ grantEpoch: 1, venue: overtimeVenue() });
//   createConsumerApi({ ..., mountEconomics: econ.mount, drainJobs: () => econ.drain(db) })
// Every command runs in one transaction with B's access ports invoked inside it.
import type { Hono } from "hono";
import {
  contestEntryInput,
  contestFundInput,
  contestInput,
  nativePoolInput,
  nativeQuoteInput,
  nativeStakeInput,
  resolutionAction,
  type EconBalance,
  type EconReceipt,
  type Principal,
} from "@vertigo/consumer-contracts";
import type { Database, Tx } from "../db";
import { actOnContest, createContest, enterContest, fundEntry, listContests, viewContest } from "./contests";
import { account, ASSET, balanceOf, fail, grant, reconcile } from "./ledger";
import { actOnPool, createPool, listPools, quotePool, stakePool, viewPool } from "./pools";
import type { VenuePort } from "./venue";

export { economicsMigrations } from "./migrations";
export { overtimeVenue, type VenuePort } from "./venue";
export { reconcile } from "./ledger";

type Env = { Variables: { actor: Principal | null } };
export type EconomicsOptions = { grantEpoch?: number; venue?: VenuePort };

const RECEIPT_KIND: Record<string, EconReceipt["kind"]> = {
  sandbox_grant: "grant",
  pool_stake: "pool_stake",
  pool_settle: "pool_payout",
  pool_refund: "refund",
  contest_entry: "contest_entry",
  contest_settle: "contest_payout",
  contest_cancel: "refund",
  contest_unlocked_refund: "refund",
  contest_sponsor: "sponsor",
};

export function economics(options: EconomicsOptions = {}) {
  const epoch = options.grantEpoch ?? 1;
  const actorOf = (c: { get: (k: "actor") => Principal | null }) => c.get("actor") ?? fail("AUTH_REQUIRED", "Sign in to continue.");
  const json = async (c: { req: { json(): Promise<unknown> } }) => {
    try {
      return await c.req.json();
    } catch {
      return fail("INVALID_INPUT", "Invalid JSON.");
    }
  };

  async function balance(tx: Tx, actor: Principal): Promise<EconBalance> {
    const granted = (await tx.query(`SELECT 1 FROM consumer.econ_grants WHERE user_id=$1 AND epoch=$2 AND asset=$3`, [actor.userId, epoch, ASSET])).rows.length > 0;
    return {
      asset: ASSET,
      available: (await balanceOf(tx, await account(tx, "user_available", actor.userId))).toString(),
      reserved: (await balanceOf(tx, await account(tx, "user_reserved", actor.userId))).toString(),
      granted,
    };
  }

  function mount(app: Hono<Env>, db: Database) {
    const tx = <T>(fn: (t: Tx) => Promise<T>) => db.transaction(fn);
    app.get("/economics/balance", async (c) => c.json({ ok: true, data: await tx((t) => balance(t, actorOf(c))) }));
    app.post("/economics/grant", async (c) => {
      const actor = actorOf(c);
      return c.json({ ok: true, data: await tx(async (t) => (await grant(t, actor, epoch), await balance(t, actor))) });
    });
    app.get("/economics/receipts", async (c) => {
      const actor = actorOf(c);
      const rows = (
        await db.query<{ id: string; reason: string; ref_id: string | null; amount: string; created_at: Date }>(
          `SELECT j.id, j.reason, j.ref_id, e.amount::text AS amount, j.created_at FROM consumer.econ_entries e
           JOIN consumer.econ_journal j ON j.id=e.journal_id JOIN consumer.econ_accounts a ON a.id=e.account_id
           WHERE a.kind='user_available' AND a.owner_id=$1 ORDER BY j.created_at DESC, e.id DESC LIMIT 200`,
          [actor.userId],
        )
      ).rows;
      const data: EconReceipt[] = rows.map((r) => ({ id: r.id, kind: RECEIPT_KIND[r.reason] ?? "refund", refId: r.ref_id, amount: r.amount, createdAt: new Date(r.created_at).toISOString() }));
      return c.json({ ok: true, data });
    });

    // Native pools
    app.get("/groups/:groupId/native-pools", async (c) => c.json({ ok: true, data: await tx((t) => listPools(t, actorOf(c), c.req.param("groupId"))) }));
    app.post("/groups/:groupId/native-pools", async (c) => {
      const actor = actorOf(c);
      const input = nativePoolInput.parse(await json(c));
      return c.json({ ok: true, data: await tx(async (t) => viewPool(t, actor, await createPool(t, actor, c.req.param("groupId"), input))) });
    });
    app.get("/native-pools/:id", async (c) => c.json({ ok: true, data: await tx((t) => viewPool(t, actorOf(c), c.req.param("id"))) }));
    app.post("/native-pools/:id/quote", async (c) => {
      const input = nativeQuoteInput.parse(await json(c));
      return c.json({ ok: true, data: await tx((t) => quotePool(t, actorOf(c), c.req.param("id"), input.side, BigInt(input.stake))) });
    });
    app.post("/native-pools/:id/stake", async (c) => {
      const actor = actorOf(c);
      const input = nativeStakeInput.parse(await json(c));
      const receipt = await tx((t) => stakePool(t, actor, c.req.param("id"), input));
      return c.json({ ok: true, data: { receipt, pool: await tx((t) => viewPool(t, actor, c.req.param("id"))) } });
    });
    app.post("/native-pools/:id/actions", async (c) => {
      const actor = actorOf(c);
      const action = resolutionAction.parse(await json(c));
      return c.json({ ok: true, data: await tx(async (t) => viewPool(t, actor, await actOnPool(t, actor, c.req.param("id"), action))) });
    });

    // Competitions
    app.get("/groups/:groupId/contests", async (c) => c.json({ ok: true, data: await tx((t) => listContests(t, actorOf(c), c.req.param("groupId"))) }));
    app.post("/groups/:groupId/contests", async (c) => {
      const actor = actorOf(c);
      const input = contestInput.parse(await json(c));
      return c.json({ ok: true, data: await tx(async (t) => viewContest(t, actor, await createContest(t, actor, c.req.param("groupId"), input))) });
    });
    app.get("/contests/:id", async (c) => c.json({ ok: true, data: await tx((t) => viewContest(t, actorOf(c), c.req.param("id"))) }));
    app.post("/contests/:id/entries", async (c) => {
      const actor = actorOf(c);
      const input = contestEntryInput.parse(await json(c));
      return c.json({ ok: true, data: await tx(async (t) => (await enterContest(t, actor, c.req.param("id"), input), viewContest(t, actor, c.req.param("id")))) });
    });
    app.post("/contest-entries/:id/fund", async (c) => {
      const actor = actorOf(c);
      const input = contestFundInput.parse(await json(c));
      return c.json({ ok: true, data: await tx((t) => fundEntry(t, actor, c.req.param("id"), input.idempotencyKey)) });
    });
    app.post("/contests/:id/actions", async (c) => {
      const actor = actorOf(c);
      const action = resolutionAction.parse(await json(c));
      return c.json({ ok: true, data: await tx(async (t) => viewContest(t, actor, await actOnContest(t, actor, c.req.param("id"), action))) });
    });
  }

  /**
   * External venue discovery: read-only and independent of sandbox credits, so a hosted testnet backend
   * serves it too. Reads the public venue catalog only; nothing here moves money or touches the ledger.
   */
  function mountVenue(app: Hono<Env>) {
    app.get("/economics/venue/catalog", async (c) => {
      if (!options.venue) fail("UNAVAILABLE", "No venue is configured.");
      return c.json({ ok: true, data: await options.venue!.catalog() });
    });
    app.get("/economics/venue", async (c) => {
      if (!options.venue) fail("UNAVAILABLE", "No venue is configured.");
      return c.json({ ok: true, data: await options.venue!.status() });
    });
  }

  /** Durable, idempotent cranks for B's job drain. Each item runs in its own transaction. */
  async function drain(db: Database) {
    const done: string[] = [];
    const failed: string[] = [];
    const due = async (table: "native_pools" | "native_contests") =>
      (
        await db.query<{ id: string; action: "close" | "finalize" }>(
          `SELECT id, CASE WHEN state='open' THEN 'close' ELSE 'finalize' END AS action FROM consumer.${table}
           WHERE (state='open' AND close_at <= now())
              OR (state='provisional' AND (proposal->>'objectionUntil')::timestamptz <= now())
              OR (state IN ('closed','disputed') AND now() > determination_at + ((terms->>'reviewMinutes')::int * interval '1 minute'))
           ORDER BY close_at LIMIT 100`,
        )
      ).rows;
    for (const [table, act] of [
      ["native_pools", actOnPool],
      ["native_contests", actOnContest],
    ] as const) {
      for (const item of await due(table)) {
        try {
          await db.transaction((t) => act(t, null, item.id, { type: item.action }));
          done.push(`${table}:${item.id}:${item.action}`);
          // A pool closed past its review window may also be finalizable now.
          if (item.action === "close")
            await db.transaction((t) => act(t, null, item.id, { type: "finalize" })).then(
              () => done.push(`${table}:${item.id}:finalize`),
              () => undefined,
            );
        } catch (e) {
          failed.push(`${table}:${item.id}:${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    const reconciliation = await db.transaction((t) => reconcile(t));
    return { done, failed, reconciliation };
  }

  return { mount, mountVenue, drain, reconcile: (db: Database) => db.transaction((t) => reconcile(t)) };
}
