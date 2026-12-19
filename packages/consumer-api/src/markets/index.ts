// Engineer A: Solana-settled pools, mounted through the composition root's `mountEconomics`
// hook. Group access goes through B's `socialAccess` ports inside each request transaction;
// money only moves on chain, in transactions the user's wallet signs.
import { randomUUID } from "node:crypto";
import { EventParser } from "@anchor-lang/core";
import { PublicKey } from "@solana/web3.js";
import type { Hono } from "hono";
import {
  acceptingEntries,
  marketConfirmInput,
  marketPoolInput,
  marketProposeInput,
  marketStakeInput,
  marketWalletInput,
  type MarketPool,
  type MarketPoolSummary,
  type MarketPrepared,
  type ExploreFeed,
  type MarketReceipt,
  type MarketStatus,
  type Principal,
  type PublicStats,
  arbitrateInput,
  describeRule,
  parlayArbitrateInput,
  type ResolutionFixtures,
  type ResolutionRule,
} from "@vertigo/consumer-contracts";
import type { Database, Tx } from "../db";
import { rate, socialAccess } from "../social";
import { grantTopUp } from "./faucet";
import { cricketDataScores } from "../live/cricketdata";
import { LIVE_GROUP_ID, solanaLive } from "./live";
import { solanaStreams, type LiveKitPort } from "./streams";
import { solanaParlays } from "./parlays";
import { announceSettled, postCard, type SettledPool } from "../chat";
import { solanaChain, type ChainPool, type SolanaMarketsConfig } from "./solana/chain";
import { markPoolsSettled, poolSettled, readPoolsBatched, unsettledPoolAddresses } from "./keeper-scan";
import { fail, groupBytes, iso, newNonce } from "./util";
import { assertStakeAllowed } from "./stake-limits";
import { ownedMarketReceipts, poolStakeHistory } from "./receipts";
import { recordConsumerFact, type AnalyticsOptions } from "../analytics";
import { footballData } from "../resolution/football-data";
import { resolutionService, type OracleAttester } from "../resolution/service";
import { checkFundingAllowed } from "../account";
import { accountPortfolio, accountTransactions } from "./account-portfolio";
import { marketActivity } from "./stats";
import { ruleMatchId } from "../resolution/rules";
import { solanaOperations, type OperationRow } from "./operations";
import { poolEntitlement, solanaSettlements } from "./settlements";
import { solanaOpsDesk, type OpsDeskOptions } from "./opsdesk";
import { checkEffect } from "./effects";

export type { SolanaMarketsConfig } from "./solana/chain";
type Env = { Variables: { actor: Principal | null } };
type PoolRow = {
  id: string;
  group_id: string;
  room_id: string | null;
  creator_id: string;
  creator_name: string;
  address: string;
  creator_wallet: string;
  question: string;
  criteria: string;
  source: string;
  category: string;
  kind: "standard" | "live";
  match_ref: string | null;
  close_at: Date;
  created_at: Date;
  confirmed_at: Date | null;
  stream_id?: string | null;
};


function status(p: ChainPool | null, now: number): MarketStatus {
  if (!p) return "pending";
  if (p.status === "open") return now < p.closeAt ? "open" : "closed";
  return p.status;
}

export function solanaMarkets(
  config: SolanaMarketsConfig,
  options: {
    jobSecret?: string;
    replayPoolsEnabled?: boolean;
    relayerMinSol?: number;
    cricketDataKey?: string;
    livekit?: LiveKitPort;
    analytics?: AnalyticsOptions;
    footballDataToken?: string;
    operatorIds?: readonly string[];
    disputeTimeoutHours?: number;
    oracle?: OracleAttester;
    /** Shown in keeper health and alerts. */
    deployment?: OpsDeskOptions["deployment"];
    keeperIntervalSeconds?: number;
    /** Discord or Slack incoming webhook for keeper alerts (team channel). */
    alertWebhookUrl?: string;
  } = {},
) {
  const chain = solanaChain(config);
  const network = config.cluster;
  const actorOf = (c: { get: (k: "actor") => Principal | null }) =>
    c.get("actor") ?? fail("AUTH_REQUIRED", "Sign in to continue.");
  const wallet = (tx: Tx, actor: Principal, address: string) =>
    socialAccess.authorizeWallet(tx, actor, { namespace: "solana", network, address });
  const shareUrl = (address: string) => `${config.appOrigin}/pool/${address}`;

  async function poolRow(db: Tx, id: string): Promise<PoolRow> {
    const r = (
      await db.query<PoolRow>(
        `SELECT p.*, u.display_name AS creator_name FROM consumer.market_pools p JOIN consumer.users u ON u.id=p.creator_id WHERE p.id=$1`,
        [id],
      )
    ).rows[0];
    return r ?? fail("NOT_FOUND", "Pool not found.");
  }

  const provider = footballData({ token: options.footballDataToken });
  const resolution = resolutionService({
    chain,
    provider,
    liveGroupId: LIVE_GROUP_ID,
    oracle: options.oracle,
    disputeTimeoutHours: options.disputeTimeoutHours,
    operatorIds: options.operatorIds,
  });
  const ops = solanaOperations({ chain, network });
  const settlements = solanaSettlements({ chain, network });
  const opsdesk = solanaOpsDesk({
    chain,
    network,
    settlements,
    relayerStatus: () => relayerStatus(),
    options: {
      operatorIds: options.operatorIds,
      disputeTimeoutHours: options.disputeTimeoutHours,
      deployment: options.deployment,
      intervalSeconds: options.keeperIntervalSeconds,
      alertWebhookUrl: options.alertWebhookUrl,
    },
  });
  // Set when mounted, so callbacks without a request database (stream pools) can check pauses.
  let mountedDb: Database | null = null;
  const parlays = solanaParlays({
    chain, network, appOrigin: config.appOrigin, resolution, ops, settlements,
    assertEntriesOpen: (db) => opsdesk.assertEntriesOpen(db),
  });
  const live = solanaLive({ chain, network, jobSecret: options.jobSecret, replayPoolsEnabled: options.replayPoolsEnabled, poolSummaries });
  const liveScores = cricketDataScores({ apiKey: options.cricketDataKey });
  // Group live streams need LiveKit; without it the routes are simply not mounted.
  const streams = options.livekit
    ? solanaStreams({
        livekit: options.livekit,
        replayPoolsEnabled: options.replayPoolsEnabled,
        chain: {
          network,
          programId: chain.programId,
          poolSummaries: (db, ids) => poolSummaries(db, ids),
          poolResults: async (addresses) =>
            (await chain.readPools(addresses)).map((p) =>
              p ? { settlement: p.settlement, outcome: p.outcome, yesTotal: p.yesTotal, noTotal: p.noTotal, feeBps: p.feeBps } : null,
            ),
          createPool: async ({ creator, question, groupId, closeAt }) => {
            if (mountedDb) await opsdesk.assertEntriesOpen(mountedDb);
            const key = new PublicKey(creator);
            const nonce = newNonce();
            const ix = await chain.createPool({
              creator: key,
              resolver: key,
              nonce,
              kind: "live",
              question,
              groupId: groupBytes(groupId),
              closeAt,
              objectionSecs: 60,
              resolveWindowSecs: 3600,
              minStake: 1_000_000n,
              maxStake: 50_000_000n,
            });
            return { address: chain.pda.pool(key, nonce).toBase58(), nonce: nonce.toString(), transaction: await chain.sponsored([ix]) };
          },
        },
      })
    : null;

  /** The relayer pays every fee and rent; report its SOL and flag it when low. Cached 30s. */
  let relayerCache: { at: number; value: PublicStats["relayer"] } | null = null;
  async function relayerStatus(): Promise<PublicStats["relayer"]> {
    if (relayerCache && Date.now() - relayerCache.at < 30_000) return relayerCache.value;
    const sol = (await chain.relayerLamports()) / 1e9;
    const value = { address: chain.relayer.toBase58(), sol: Math.round(sol * 1000) / 1000, low: sol < (options.relayerMinSol ?? 2) };
    relayerCache = { at: Date.now(), value };
    return value;
  }

  async function poolSummaries(db: Tx, ids: string[]): Promise<Map<string, MarketPoolSummary>> {
    if (!ids.length) return new Map();
    const rows = (
      await db.query<PoolRow>(
        `SELECT p.*, u.display_name AS creator_name FROM consumer.market_pools p JOIN consumer.users u ON u.id=p.creator_id WHERE p.id = ANY($1::uuid[])`,
        [ids],
      )
    ).rows;
    const chainPools = await chain.readPools(rows.map((r) => r.address));
    const now = Math.floor(Date.now() / 1000);
    return new Map(rows.map((r, i) => [r.id, summary(r, chainPools[i] ?? null, now)]));
  }

  function summary(row: PoolRow, p: ChainPool | null, now: number): MarketPoolSummary {
    return {
      id: row.id,
      address: row.address,
      groupId: row.group_id,
      question: row.question,
      category: row.category,
      kind: row.kind,
      status: status(p, now),
      outcome: p?.outcome ?? "pending",
      closeAt: p ? iso(p.closeAt) : row.close_at.toISOString(),
      yesTotal: p?.yesTotal ?? "0",
      noTotal: p?.noTotal ?? "0",
      yesPeople: p?.yesPeople ?? 0,
      noPeople: p?.noPeople ?? 0,
      shareUrl: shareUrl(row.address),
      roomId: row.room_id,
      createdAt: row.created_at.toISOString(),
    };
  }

  async function detail(db: Tx, actor: Principal, row: PoolRow): Promise<MarketPool> {
    const [[found], positions, mine] = await Promise.all([
      chain.readPools([row.address]),
      chain.readPositions(row.address),
      db.query<{ address: string }>(
        `SELECT address FROM consumer.wallet_links WHERE user_id=$1 AND namespace='solana' AND network=$2 AND NOT revoked`,
        [actor.userId, network],
      ),
    ]);
    const p = found ?? null;
    const myWallets = new Set(mine.rows.map((r) => r.address));
    const now = Math.floor(Date.now() / 1000);
    const st = status(p, now);
    // Position accounts close (rent refunded) when the keeper pays them, so a final pool's
    // participants come from chain-verified stake receipts instead.
    let rows = positions.filter(pos=>myWallets.has(pos.owner)).map((pos) => ({ owner: pos.owner, side: pos.side, stake: pos.stake, label: "You" }));
    if (st === "final") {
      const receipts = (
        await db.query<{ wallet: string; side: "yes" | "no"; stake: string }>(
          `SELECT r.wallet, r.side, sum(r.amount)::text AS stake FROM consumer.market_receipts r
           WHERE r.pool_id=$1 AND r.user_id=$2 AND r.kind='stake' GROUP BY r.wallet,r.side`,
          [row.id,actor.userId],
        )
      ).rows;
      const onChain = new Set(rows.map((r) => r.owner + r.side));
      rows = rows.concat(
        receipts
          .filter((r) => !onChain.has(r.wallet + r.side))
          .map((r) => ({ owner: r.wallet, side: r.side, stake: r.stake, label: "You" })),
      );
    }
    const myStake = { yes: 0n, no: 0n };
    for (const pos of rows) if (myWallets.has(pos.owner)) myStake[pos.side] += BigInt(pos.stake);
    const objectionEnds = p && p.status === "proposed" ? p.proposedAt + p.objectionSecs : null;
    const [res, history] = await Promise.all([resolution.view(db, row.id), poolStakeHistory(db, row.id)]);
    return {
      ...summary(row, p, now),
      roomId: row.room_id,
      creatorName: row.creator_name,
      criteria: row.criteria,
      source: row.source,
      matchRef: row.match_ref,
      cluster: chain.cluster,
      explorerUrl: chain.explorer("address", row.address),
      proposed: p?.proposed ?? "pending",
      settlement: p?.settlement ?? "pending",
      objectionEndsAt: objectionEnds ? iso(objectionEnds) : null,
      resolveBy: p ? iso(p.resolveBy) : row.close_at.toISOString(),
      feeBps: p?.feeBps ?? 0,
      minStake: p?.minStake ?? "0",
      maxStake: p?.maxStake ?? "0",
      resolver: p?.resolver ?? row.creator_wallet,
      canPropose: !!p && st === "closed" && myWallets.has(p.resolver),
      canObject: !!p && st === "proposed" && (myStake.yes > 0n || myStake.no > 0n) && objectionEnds! > now,
      positions: rows
        .map((pos) => ({
          label: pos.label,
          side: pos.side,
          stake: pos.stake,
          mine: myWallets.has(pos.owner),
        }))
        .sort((a, b) => Number(BigInt(b.stake) - BigInt(a.stake))),
      myStake: { yes: myStake.yes.toString(), no: myStake.no.toString() },
      paidOut: p?.paidOut ?? "0",
      createdAt: row.created_at.toISOString(),
      resolution: res.resolution,
      resolutionEvents: res.events,
      history,
    };
  }

  type PoolReceipt = {
    wallet: string;
    kind: "create" | "stake" | "propose" | "object";
    side: "yes" | "no" | null;
    amount: string | null;
    signature: string;
    reason?: string | null;
  };
  /**
   * Stores a checked receipt once (keyed by signature) and runs its side effects only on the
   * first insert. Used by the receipt route and by tracked operations (sync and the reconciler).
   */
  async function storePoolReceipt(tx: Tx, userId: string, row: PoolRow, input: PoolReceipt): Promise<string> {
    const inserted = (
      await tx.query<{ id: string }>(
        `INSERT INTO consumer.market_receipts(id,pool_id,user_id,wallet,kind,side,amount,signature) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(signature) DO NOTHING RETURNING id`,
        [randomUUID(), row.id, userId, input.wallet, input.kind, input.side, input.amount, input.signature],
      )
    ).rows[0];
    if (!inserted)
      return (await tx.query<{ id: string }>("SELECT id FROM consumer.market_receipts WHERE signature=$1", [input.signature])).rows[0]!.id;
    if (input.kind === "object" && !row.stream_id) {
      const who = (await tx.query<{ display_name: string }>("SELECT display_name FROM consumer.users WHERE id=$1", [userId])).rows[0];
      await resolution.recordObjection(tx, { poolId: row.id, groupId: row.group_id, roomId: row.room_id }, userId, who?.display_name ?? "A member", input.reason ?? null, input.signature);
    }
    if (input.kind === "stake" && network === "devnet")
      await recordConsumerFact(tx, options.analytics, { userId, groupId: row.group_id, event: "native_entry_confirmed", factKey: "solana:stake:" + input.signature, provenance: "authoritative", mode: "native" });
    if (input.kind === "create") {
      await tx.query(
        `UPDATE consumer.market_pools SET confirmed_at=COALESCE(confirmed_at,now()), create_signature=COALESCE(create_signature,$2) WHERE id=$1`,
        [row.id, input.signature],
      );
      // Announce the new pool in the group chat (stream bets live in the stream; live-room
      // micro-pools would flood the public Sledge Live group).
      if (!row.stream_id && row.group_id !== LIVE_GROUP_ID)
        await postCard(tx, {
          groupId: row.group_id,
          roomId: row.room_id,
          kind: "pool",
          refId: row.id,
          embed: {
            kind: "pool",
            question: row.question,
            category: row.category,
            closeAt: row.close_at.toISOString(),
            address: row.address,
            creatorName: row.creator_name,
            poolKind: row.kind,
          },
        });
    }
    return inserted.id;
  }

  const POOL_KINDS = { "pool.create": "create", "pool.stake": "stake", "pool.propose": "propose", "pool.object": "object" } as const;
  for (const [action, kind] of Object.entries(POOL_KINDS) as [keyof typeof POOL_KINDS, PoolReceipt["kind"]][])
    ops.register(action, async (tx, op: OperationRow) =>
      storePoolReceipt(tx, op.user_id, await poolRow(tx, op.resource_id), {
        wallet: op.wallet, kind, side: op.side, amount: op.amount, signature: op.signature!, reason: op.note,
      }),
    );

  /**
   * POST /pools/:id/receipts. A tracked operation is synced (and checked) by the operations
   * module; an untracked transaction (prepared before tracking, or elsewhere) gets the same effect
   * check here before anything is stored.
   */
  async function record(db: Database, actor: Principal, row: PoolRow, input: Omit<PoolReceipt, "side" | "amount">) {
    const notConfirmed = () => fail("INVALID_INPUT", "That transaction is not confirmed for this pool and wallet.", { reason: "TX_NOT_CONFIRMED" });
    const mismatch = () => fail("INVALID_INPUT", "That transaction doesn't match this receipt.", { reason: "TX_EFFECT_MISMATCH" });
    const op = await ops.bySignature(db, input.signature);
    if (op) {
      if (op.user_id !== actor.userId || op.resource_id !== row.id || op.wallet !== input.wallet || POOL_KINDS[op.action as keyof typeof POOL_KINDS] !== input.kind)
        return notConfirmed();
      if (input.kind === "object" && input.reason && !op.note)
        await db.query("UPDATE consumer.chain_transactions SET note=$2 WHERE id=$1 AND note IS NULL", [op.id, input.reason]);
      const after = await ops.sync(db, { ...op, note: op.note ?? input.reason ?? null });
      if (after.status === "recorded") return;
      return after.status === "mismatch" ? mismatch() : notConfirmed();
    }
    const tx = await chain.getTransaction(input.signature);
    if (!tx || tx.meta?.err) return notConfirmed();
    const effect = checkEffect(chain.program, tx, {
      action: `pool.${input.kind}`,
      wallet: input.wallet,
      market: row.address,
      vault: input.kind === "stake" ? chain.pda.vault(new PublicKey(row.address)).toBase58() : null,
      amount: null,
      side: null,
    });
    if (!effect.ok) return mismatch();
    await db.transaction(async (t) => {
      await socialAccess.authorize(t, actor, "group.read", row.group_id);
      await wallet(t, actor, input.wallet);
      await storePoolReceipt(t, actor.userId, row, {
        ...input,
        side: effect.side,
        amount: effect.amount === null ? null : effect.amount.toString(),
      });
    });
  }

  function mount(app: Hono<Env>, db: Database) {
    mountedDb = db;
    app.get("/markets/config", (c) =>
      c.json({
        ok: true,
        data: {
          chain: "solana",
          cluster: chain.cluster,
          rpcUrl: config.cluster === "localnet" ? config.rpcUrl : undefined,
          programId: chain.programId,
          mint: chain.mint.toBase58(),
          relayer: chain.relayer.toBase58(),
        },
      }),
    );

    app.get("/groups/:groupId/pools", async (c) => {
      const actor = actorOf(c);
      const groupId = c.req.param("groupId");
      const rows = await db.transaction(async (tx) => {
        await socialAccess.authorize(tx, actor, "group.read", groupId);
        return (
          await tx.query<PoolRow>(
            `SELECT p.*, u.display_name AS creator_name FROM consumer.market_pools p JOIN consumer.users u ON u.id=p.creator_id WHERE p.group_id=$1 AND p.stream_id IS NULL ORDER BY p.created_at DESC LIMIT 100`,
            [groupId],
          )
        ).rows;
      });
      const chainPools = await chain.readPools(rows.map((r) => r.address));
      const now = Math.floor(Date.now() / 1000);
      // Unconfirmed creations that never reached the chain stay hidden after a few minutes.
      const visible = rows
        .map((r, i) => ({ r, p: chainPools[i] ?? null }))
        .filter(({ r, p }) => p || Date.now() - r.created_at.getTime() < 5 * 60_000);
      return c.json({ ok: true, data: visible.map(({ r, p }) => summary(r, p, now)) });
    });

    app.post("/groups/:groupId/pools", async (c) => {
      const actor = actorOf(c);
      const groupId = c.req.param("groupId");
      const input = marketPoolInput.parse(await c.req.json());
      await opsdesk.assertEntriesOpen(db);
      let closeAt = Math.floor(Date.parse(input.closeAt) / 1000);
      let { question, criteria, source, category, matchRef } = input;
      // Auto-resolve: the fixture or team is checked against the provider, the pool closes no later
      // than kickoff, the rule text is written here (never by the client) and Sledge is the resolver.
      let rule: ResolutionRule | null = null;
      if (input.resolution) {
        if (!provider.configured) fail("UNAVAILABLE", "Auto-resolution is not available right now.");
        const r = input.resolution.rule;
        if (r.type === "football_match_result") {
          const m = (await provider.match(db, r.matchId, 600).catch(() => fail("INVALID_INPUT", "That fixture isn't available."))).body;
          if (!["SCHEDULED", "TIMED"].includes(m.status) || Date.parse(m.utcDate) <= Date.now() + 60_000) fail("INVALID_INPUT", "That match has already started.");
          rule = { ...r, home: m.homeTeam.shortName ?? m.homeTeam.name, away: m.awayTeam.shortName ?? m.awayTeam.name, kickoff: new Date(m.utcDate).toISOString() };
          closeAt = Math.min(closeAt, Math.floor(Date.parse(m.utcDate) / 1000));
          matchRef = `football-data:${r.matchId}`;
        } else {
          const table = (await provider.standings(db, 600)).body.standings.find((t) => t.type === "TOTAL")?.table ?? [];
          const row = table.find((t) => t.team.id === r.teamId) ?? fail("INVALID_INPUT", "That team isn't in the Premier League table.");
          rule = { ...r, team: row.team.shortName ?? row.team.name };
          closeAt = Math.floor(Date.parse(r.asOf) / 1000);
          matchRef = `football-data:PL-table`;
        }
        ({ question, criteria } = describeRule(rule));
        source = "football-data.org";
        category = "Football";
      }
      if (closeAt < Date.now() / 1000 + 60) fail("INVALID_INPUT", "Close time must be at least a minute away.");
      const creator = new PublicKey(input.wallet.address);
      const nonce = newNonce();
      const address = chain.pda.pool(creator, nonce).toBase58();
      const id = randomUUID();
      await db.transaction(async (tx) => {
        await socialAccess.authorize(tx, actor, "market.publish", groupId);
        await wallet(tx, actor, input.wallet.address);
        if (input.roomId) {
          const room = await tx.query("SELECT 1 FROM consumer.rooms WHERE id=$1 AND group_id=$2", [input.roomId, groupId]);
          if (!room.rows.length) fail("NOT_FOUND", "Room not found in this group.");
        }
        await tx.query(
          `INSERT INTO consumer.market_pools(id,group_id,room_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,match_ref,close_at)
           VALUES($1,$2,$3,$4,'solana',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,to_timestamp($16))`,
          [id, groupId, input.roomId, actor.userId, chain.cluster, chain.programId, address, nonce.toString(), input.wallet.address,
            question, criteria, source, category, input.kind, matchRef, closeAt],
        );
        if (rule) await resolution.bind(tx, id, rule);
      });
      const ix = await chain.createPool({
        creator,
        resolver: rule ? chain.relayer : creator,
        nonce,
        kind: input.kind,
        question,
        groupId: groupBytes(groupId),
        closeAt,
        objectionSecs: Math.max(30, input.objectionMinutes * 60),
        resolveWindowSecs: rule ? 3 * 86400 : 2 * 86400,
        minStake: BigInt(input.minStake),
        maxStake: BigInt(input.maxStake),
        matchId: rule ? ruleMatchId(rule) : 0n,
      });
      const { transaction, meta } = await ops.prepare(
        db,
        { actor, action: "pool.create", resourceKind: "pool", resourceId: id, market: address, rules: "pool:v1", wallet: input.wallet.address },
        [ix],
      );
      const prepared: MarketPrepared & { id: string } = { id, address, transaction, faucet: false, ...meta };
      return c.json({ ok: true, data: prepared });
    });

    app.get("/markets/by-address/:address", async (c) => {
      const actor = actorOf(c);
      const data = await db.transaction(async (tx) => {
        const r = (
          await tx.query<{ id: string; group_id: string }>(
            "SELECT id, group_id FROM consumer.market_pools WHERE address=$1",
            [c.req.param("address")],
          )
        ).rows[0];
        if (!r) fail("NOT_FOUND", "Pool not found.");
        await socialAccess.authorize(tx, actor, "group.read", r!.group_id);
        return { id: r!.id, groupId: r!.group_id };
      });
      return c.json({ ok: true, data });
    });

    app.get("/pools/:id", async (c) => {
      const actor = actorOf(c);
      const data = await db.transaction(async (tx) => {
        const row = await poolRow(tx, c.req.param("id"));
        await socialAccess.authorize(tx, actor, "group.read", row.group_id);
        return row;
      });
      return c.json({ ok: true, data: await detail(db, actor, data) });
    });

    app.post("/pools/:id/stake", async (c) => {
      const actor = actorOf(c);
      const input = marketStakeInput.parse(await c.req.json());
      await opsdesk.assertEntriesOpen(db);
      const row = await db.transaction(async (tx) => {
        const r = await poolRow(tx, c.req.param("id"));
        await socialAccess.authorize(tx, actor, "market.commit", r.group_id);
        await wallet(tx, actor, input.wallet.address);
        await rate(tx, actor, "market-stake", 60);
        return r;
      });
      const owner = new PublicKey(input.wallet.address);
      const amount = BigInt(input.amount);
      const spec = {
        actor, action: "pool.stake", resourceKind: "pool", resourceId: row.id, market: row.address, rules: "pool:v1",
        wallet: input.wallet.address, amount, side: input.side, reserve: amount,
      } as const;
      // Refuse what the program would reject on chain, before anything is reserved or signed.
      const [onChain] = await chain.readPools([row.address]);
      if (onChain) assertStakeAllowed(onChain, amount, Math.floor(Date.now() / 1000));
      // Before the faucet grant: a waiting stake on this side must not cost another top-up.
      await ops.assertNoPending(db, spec);
      await checkFundingAllowed(db, actor, amount);
      const topUp = await grantTopUp(db, chain, network, owner, amount);
      const ix = await chain.stake(new PublicKey(row.address), owner, input.side === "yes" ? 0 : 1, amount);
      const { transaction, meta } = await ops.prepare(db, spec, [...topUp, ix]);
      const prepared: MarketPrepared = { address: row.address, transaction, faucet: topUp.length > 0, ...meta };
      return c.json({ ok: true, data: prepared });
    });

    app.post("/pools/:id/propose", async (c) => {
      const actor = actorOf(c);
      const input = marketProposeInput.parse(await c.req.json());
      const row = await db.transaction(async (tx) => {
        const r = await poolRow(tx, c.req.param("id"));
        await socialAccess.authorize(tx, actor, "group.read", r.group_id);
        await wallet(tx, actor, input.wallet.address);
        return r;
      });
      const [p] = await chain.readPools([row.address]);
      if (!p || p.resolver !== input.wallet.address) fail("FORBIDDEN", "Only the pool's resolver can propose the result.", { reason: "RESOLVER_ONLY" });
      const ix = await chain.propose(new PublicKey(row.address), new PublicKey(input.wallet.address), input.outcome);
      const { transaction, meta } = await ops.prepare(
        db,
        { actor, action: "pool.propose", resourceKind: "pool", resourceId: row.id, market: row.address, rules: "pool:v1", wallet: input.wallet.address },
        [ix],
      );
      const prepared: MarketPrepared = { address: row.address, transaction, faucet: false, ...meta };
      return c.json({ ok: true, data: prepared });
    });

    app.post("/pools/:id/object", async (c) => {
      const actor = actorOf(c);
      const raw = await c.req.json();
      const input = marketWalletInput.parse(raw);
      const reason = typeof raw?.reason === "string" ? raw.reason.slice(0, 300) : null;
      const row = await db.transaction(async (tx) => {
        const r = await poolRow(tx, c.req.param("id"));
        await socialAccess.authorize(tx, actor, "market.commit", r.group_id);
        await wallet(tx, actor, input.wallet.address);
        return r;
      });
      const positions = await chain.readPositions(row.address);
      const mine = positions.find((pos) => pos.owner === input.wallet.address && BigInt(pos.stake) > 0n);
      if (!mine) fail("FORBIDDEN", "Only people who staked can object.");
      const ix = await chain.object(new PublicKey(row.address), new PublicKey(input.wallet.address), mine!.side === "yes" ? 0 : 1);
      const { transaction, meta } = await ops.prepare(
        db,
        {
          actor, action: "pool.object", resourceKind: "pool", resourceId: row.id, market: row.address, rules: "pool:v1",
          wallet: input.wallet.address, note: reason,
        },
        [ix],
      );
      const prepared: MarketPrepared = { address: row.address, transaction, faucet: false, ...meta };
      return c.json({ ok: true, data: prepared });
    });

    app.post("/pools/:id/receipts", async (c) => {
      const actor = actorOf(c);
      const raw = await c.req.json();
      const { signature } = marketConfirmInput.parse({ signature: raw.signature });
      const { wallet: w } = marketWalletInput.parse({ wallet: raw.wallet });
      const kind = ["create", "stake", "propose", "object"].includes(raw.kind) ? raw.kind : fail("INVALID_INPUT", "Unknown receipt kind.");
      const row = await poolRow(db, c.req.param("id"));
      const reason = kind === "object" && typeof raw.reason === "string" ? raw.reason.slice(0, 300) : null;
      await record(db, actor, row, { signature, wallet: w.address, kind, reason });
      return c.json({ ok: true, data: await detail(db, actor, row) });
    });

    // ---------------------------------------------------------- event resolution
    // Fixtures and the current table for auto-resolve templates (cached; one shared provider quota).
    app.get("/resolution/fixtures", async (c) => {
      actorOf(c);
      if (!provider.configured) return c.json({ ok: true, data: { available: false, matches: [], table: [] } satisfies ResolutionFixtures });
      const [pl, cl, standings] = await Promise.all([
        provider.upcoming(db, "PL", 10).catch(() => []),
        provider.upcoming(db, "CL", 10).catch(() => []),
        provider.standings(db, 600).catch(() => null),
      ]);
      const table = standings?.body.standings.find((t) => t.type === "TOTAL")?.table ?? [];
      const data: ResolutionFixtures = {
        available: true,
        matches: [...pl.map((m) => ({ m, competition: "PL" as const })), ...cl.map((m) => ({ m, competition: "CL" as const }))]
          .sort((a, b) => Date.parse(a.m.utcDate) - Date.parse(b.m.utcDate))
          .slice(0, 40)
          .map(({ m, competition }) => ({
            matchId: m.id,
            competition,
            home: m.homeTeam.shortName ?? m.homeTeam.name,
            away: m.awayTeam.shortName ?? m.awayTeam.name,
            kickoff: new Date(m.utcDate).toISOString(),
            status: m.status,
          })),
        table: table.map((t) => ({ teamId: t.team.id, team: t.team.shortName ?? t.team.name, tla: t.team.tla ?? "", position: t.position, points: t.points })),
      };
      return c.json({ ok: true, data });
    });
    // Operators settle disputed (or stalled) pools and parlays with the Sledge arbiter key.
    app.get("/ops/disputes", async (c) => c.json({ ok: true, data: await resolution.disputes(db, actorOf(c).userId) }));
    app.post("/ops/pools/:id/arbitrate", async (c) => {
      const input = arbitrateInput.parse(await c.req.json());
      return c.json({ ok: true, data: await resolution.arbitratePool(db, actorOf(c).userId, c.req.param("id"), input.outcome, input.note) });
    });
    app.post("/ops/parlays/:id/arbitrate", async (c) => {
      const input = parlayArbitrateInput.parse(await c.req.json());
      return c.json({ ok: true, data: await resolution.arbitrateParlay(db, actorOf(c).userId, c.req.param("id"), input.decision, input.note) });
    });

    app.get("/account/portfolio", async c => c.json({ok:true,data:await accountPortfolio(db,actorOf(c),chain)}));
    app.get("/account/transactions", async c => c.json({ok:true,data:await accountTransactions(db,actorOf(c),chain)}));
    app.get("/markets/receipts", async (c) => {
      const actor = actorOf(c);
      const rows = await ownedMarketReceipts(db, actor.userId, network);
      const pools = await chain.readPools([...new Set(rows.map((r) => r.address))]);
      const byAddress = new Map([...new Set(rows.map((r) => r.address))].map((a, i) => [a, pools[i] ?? null]));
      const now = Math.floor(Date.now() / 1000);
      const data: MarketReceipt[] = rows.map((r) => {
        const p = byAddress.get(r.address) ?? null;
        return {
          id: r.id,
          poolId: r.pool_id,
          address: r.address,
          groupId: r.group_id,
          question: r.question,
          side: r.side,
          amount: r.amount,
          signature: r.signature,
          explorerUrl: chain.explorer("tx", r.signature),
          status: status(p, now),
          outcome: p?.outcome ?? "pending",
          createdAt: r.created_at.toISOString(),
        };
      });
      return c.json({ ok: true, data });
    });

    ops.mount(app, db);
    settlements.mount(app, db);
    opsdesk.mount(app, db);
    parlays.mount(app, db);
    live.mount(app, db);
    streams?.mount(app, db);

    // Public, signed-out: live rooms plus open pools and parlays from public groups.
    app.get("/explore", async (c) => {
      const rows = (
        await db.query<PoolRow & { group_name: string }>(
          `SELECT p.*, u.display_name AS creator_name, g.name AS group_name FROM consumer.market_pools p
           JOIN consumer.groups g ON g.id=p.group_id JOIN consumer.users u ON u.id=p.creator_id
           WHERE g.visibility='public' AND p.cluster=$1 AND p.confirmed_at IS NOT NULL AND p.group_id<>$2 AND p.stream_id IS NULL
           ORDER BY (p.close_at > now()) DESC, p.created_at DESC LIMIT 40`,
          [network, LIVE_GROUP_ID],
        )
      ).rows;
      const [chainPools, liveRooms, publicParlays, scores, liveStreams] = await Promise.all([
        chain.readPools(rows.map((r) => r.address)),
        live.summaries(db),
        parlays.publicSummaries(db),
        liveScores(),
        streams ? streams.summaries(db) : Promise.resolve([]),
      ]);
      const now = Math.floor(Date.now() / 1000);
      const pools = rows
        .map((r, i) => ({ ...summary(r, chainPools[i] ?? null, now), groupName: r.group_name }))
        .filter((p) => p.status !== "pending")
        .sort((a, b) => Number(acceptingEntries(b,now*1000)) - Number(acceptingEntries(a,now*1000)))
        .slice(0, 24);
      c.header("Cache-Control","no-store");
      const data: ExploreFeed = { asOf:new Date().toISOString(), streams: liveStreams, live: liveRooms, scores, pools, parlays: publicParlays };
      return c.json({ ok: true, data });
    });

    // Public, signed-out traction numbers for this cluster. Cached for a minute.
    let statsCache: { at: number; data: PublicStats } | null = null;
    app.get("/stats", async (c) => {
      if (statsCache && Date.now() - statsCache.at < 60_000) return c.json({ ok: true, data: statsCache.data });
      const one = async (sql: string, params: unknown[]) => (await db.query<{ n: string }>(sql, params)).rows[0]?.n ?? "0";
      const [wallets, groups, publicGroups, liveMatches, activity, relayer] = await Promise.all([
        one("SELECT count(DISTINCT address)::text AS n FROM consumer.wallet_links WHERE namespace='solana' AND network=$1 AND NOT revoked", [network]),
        one("SELECT count(*)::text AS n FROM consumer.groups WHERE id<>$1", [LIVE_GROUP_ID]),
        one("SELECT count(*)::text AS n FROM consumer.groups WHERE visibility='public' AND id<>$1", [LIVE_GROUP_ID]),
        one("SELECT count(*)::text AS n FROM consumer.live_matches WHERE cluster=$1", [network]),
        marketActivity(db, network),
        relayerStatus(),
      ]);
      const [pools, contests] = await Promise.all([
        chain.readPools([...activity.ordinaryPools]),
        chain.readContests([...activity.confirmedParlays]),
      ]);
      const paidOut = pools.reduce((a, p) => a + BigInt(p?.paidOut ?? 0), 0n) +
        contests.reduce((a, p) => a + BigInt(p?.paidOut ?? 0), 0n);
      const data: PublicStats = {
        cluster: network,
        asOf: new Date().toISOString(),
        wallets: Number(wallets),
        groups: Number(groups),
        publicGroups: Number(publicGroups),
        scope: "standard-pools-and-parlays",
        pools: activity.ordinaryPools.size,
        livePools: activity.excludedPools,
        parlays: activity.confirmedParlays.size,
        stakes: activity.stakes,
        tickets: activity.tickets,
        volume: activity.volume,
        paidOut: paidOut.toString(),
        liveMatches: Number(liveMatches),
        relayer,
      };
      statsCache = { at: Date.now(), data };
      return c.json({ ok: true, data });
    });
  }

  /** Permissionless cranks for the job drain: finalize, void silent pools, pay everyone, sweep. */
  async function keeper(limit = 25, db?: Database) {
    const now = Math.floor(Date.now() / 1000);
    const done: string[] = [];
    const failed: string[] = [];
    let budget = limit;
    const run = async (label: string, build: () => Promise<Parameters<typeof chain.send>[0]>) => {
      try {
        await chain.send(await build());
        done.push(label);
      } catch (e) {
        failed.push(`${label}: ${e instanceof Error ? e.message.slice(0, 100) : String(e)}`);
      }
    };
    // Receipts first: they are what people are waiting to see after paying.
    if (db) {
      const r = await ops.reconcile(db).catch((e) => ({ checked: 0, final: 0, failed: [`reconcile: ${e instanceof Error ? e.message.slice(0, 100) : String(e)}`] }));
      if (r.final) done.push(`receipts ${r.final}/${r.checked}`);
      failed.push(...r.failed);
    }
    const treasury = await chain.treasury();
    const finals: SettledPool[] = [];
    // Each deployment cranks only the markets in its own database, so a staging and a production
    // keeper on the same program never settle (and miss the ledger records of) each other's markets.
    // Read only the pools this database still owes work on; fully settled ones are marked and
    // skipped, so a run costs what is live, not every pool ever created. Before ops_0002 (or with
    // no database) it falls back to the full program scan.
    const unsettled = db ? await unsettledPoolAddresses(db, network, chain.programId) : null;
    let scan: { address: string; pool: ChainPool | null }[];
    if (unsettled) scan = await readPoolsBatched((a) => chain.readPools(a), unsettled);
    else {
      const known = db ? await knownAddresses(db, "market_pools") : null;
      scan = (await chain.allPools()).filter(({ address }) => !known || known.has(address));
    }
    const settledNow: string[] = [];
    for (const { address, pool } of scan) {
      if (!pool) {
        settledNow.push(address);
        continue;
      }
      if (budget <= 0) break;
      const key = new PublicKey(address);
      let p = pool;
      if ((p.status === "proposed" && now >= p.proposedAt + p.objectionSecs) || (p.status === "open" && now > p.resolveBy)) {
        budget--;
        await run(`finalize ${address}`, async () => [await chain.finalize(key)]);
        p = (await chain.readPools([address]))[0] ?? p;
      }
      if (p.status === "final" && p.outcome !== "pending")
        finals.push({ address, outcome: p.outcome, yesTotal: p.yesTotal, noTotal: p.noTotal, yesPeople: p.yesPeople, noPeople: p.noPeople });
      if (p.status !== "final" || p.swept) {
        if (poolSettled(p)) settledNow.push(address);
        continue;
      }
      const positions = await chain.readPositions(address);
      // Pools created outside Sledge's database (scripts, other deployments) get no ledger record.
      const poolId = db && positions.length
        ? ((await db.query<{ id: string }>("SELECT id FROM consumer.market_pools WHERE address=$1", [address])).rows[0]?.id ?? null)
        : null;
      for (const pos of positions) {
        if (budget-- <= 0) break;
        const owed = poolEntitlement(p, pos);
        const entitlement = poolId
          ? { resourceKind: "pool" as const, resourceId: poolId, market: address, rules: "pool:v1", position: pos.address, memberIndex: null, side: pos.side, recipient: pos.owner, ...owed }
          : null;
        try {
          await settlements.payout(db, entitlement, async () =>
            chain.send([await chain.claim(key, new PublicKey(pos.owner), pos.side === "yes" ? 0 : 1, new PublicKey(pos.rentPayer))]),
          );
          done.push(`claim ${pos.address}`);
        } catch (e) {
          failed.push(`claim ${pos.address}: ${e instanceof Error ? e.message.slice(0, 100) : String(e)}`);
        }
      }
      if (positions.length === 0 && budget-- > 0) await run(`sweep ${address}`, async () => [await chain.sweep(key, treasury)]);
    }
    if (db) await markPoolsSettled(db, settledNow).catch((e) => failed.push(`mark settled: ${e instanceof Error ? e.message.slice(0, 100) : String(e)}`));
    // Result cards for pools that were announced in a group chat (never blocks the cranks).
    if (db) await announceSettled(db, finals).catch((e) => console.warn("Chat result cards failed", e instanceof Error ? e.message : e));
    // Parlays get their own budget so a busy pool list can't starve them.
    const contests = await parlays.keeper(limit, db, db ? await knownAddresses(db, "market_parlays") : null);
    if (db) {
      // Record payouts whoever sent them (claims are permissionless), then finish unread ones.
      const r = await settlements.reconcile(db).catch((e) => {
        failed.push(`reconcile payouts: ${e instanceof Error ? e.message.slice(0, 100) : String(e)}`);
        return null;
      });
      if (r?.settled) done.push(`payouts found ${r.settled}`);
      await settlements.verifyPaid(db).catch((e) => failed.push(`verify payouts: ${e instanceof Error ? e.message.slice(0, 100) : String(e)}`));
    }
    const relayer = await relayerStatus().catch(() => null);
    if (relayer?.low) console.warn(`Sledge relayer ${relayer.address} is low on SOL: ${relayer.sol}`);
    return { done: [...done, ...contests.done], failed: [...failed, ...contests.failed], relayerLow: relayer?.low ?? null };
  }

  async function knownAddresses(db: Tx, table: "market_pools" | "market_parlays") {
    const rows = (await db.query<{ address: string }>(`SELECT address FROM consumer.${table} WHERE cluster=$1 AND program_id=$2`, [network, chain.programId])).rows;
    return new Set(rows.map((r) => r.address));
  }

  /** Live rooms: open the next micro-pools and propose finished ones (needs the database). */
  const liveTick = (db: Database) => live.tick(db);

  const resolutionTick = (db: Database) => resolution.tick(db);

  /**
   * The job drain: live rooms first (a micro-pool opens or is proposed before the keeper settles),
   * then receipts and payouts, then the resolver (leased, at most one at a time). Every run is
   * logged for keeper health, and alerts go out on a state change.
   */
  async function drain(db: Database) {
    const startedAt = new Date();
    let live: Awaited<ReturnType<typeof liveTick>> | null = null;
    let solana: Awaited<ReturnType<typeof keeper>> | null = null;
    let resolutionResult: Awaited<ReturnType<typeof resolutionTick>> | null = null;
    let error: unknown = null;
    try {
      live = await liveTick(db);
      solana = await keeper(25, db);
      resolutionResult = await resolutionTick(db);
    } catch (e) {
      error = e;
    }
    await opsdesk
      .recordRun(db, {
        startedAt,
        ok: !error,
        error: error ? (error instanceof Error ? error.message : String(error)) : undefined,
        live,
        keeper: solana,
        resolution: resolutionResult,
      })
      .catch((e) => console.warn("Keeper run log failed", e instanceof Error ? e.message : e));
    if (error) throw error;
    return { live, solana, resolution: resolutionResult };
  }

  return {
    mount, keeper, liveTick, resolutionTick, drain, relayerStatus, chain,
    /** Blinks and other entry points outside these routes. */
    assertEntriesOpen: (db: Database) => opsdesk.assertEntriesOpen(db),
    /** Public keeper freshness for /health (no details). */
    keeperPulse: (db: Database) => opsdesk.pulse(db),
  };
}
