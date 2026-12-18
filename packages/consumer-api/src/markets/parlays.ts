import {progress} from "./ticket-progress";
import {opsReady} from "../db/ops-migrations";
import { checkFundingAllowed } from "../account";
// Engineer A: on-chain parlays (Sledge program contests). A group host publishes the legs; the
// leg text lives here and the program stores its SHA-256 (`legs_hash`). Members buy tickets
// with a pick on every leg, alone or co-owned with up to four friends who each fund a share.
// The resolver records live leg results here, proposes them on-chain once every leg is in, and
// the keeper finalizes, scores every ticket and pays out. Money only moves on chain.
import type { ResolutionService } from "../resolution/service";
import { randomUUID } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import type { Hono } from "hono";
import {
  marketParlayInput,
  sharedParlayAction,
  sharedParlayFunding,
  type SharedParlayWorkspace,
  marketWalletInput,
  parlayLegResultInput,
  parlayLegsHash,
  parlayReceiptInput,
  parlayTicketInput,
  type MarketParlay,
  type MarketParlayLeg,
  type MarketParlayPrepared,
  type MarketParlayReceipt,
  type ExploreParlay,
  type MarketParlaySummary,
  type MarketStatus,
  type MarketTicket,
  type ParlaySettlement,
  type Principal,
} from "@vertigo/consumer-contracts";
import { approvedReview, changeWorkspace, matchesEntry, readWorkspace } from "./shared-parlays";
import { z } from "zod";
import type { Database, Tx } from "../db";
import { rate, socialAccess } from "../social";
import { grantTopUp } from "./faucet";
import { estimates, maskToPicks, masksToResults, ownerPayout, picksToMask, prizePot, resultsToMasks, tally, type LegResult } from "./parlay-math";
import type { ChainContest, ChainEntry, SolanaChain } from "./solana/chain";
import { fail, groupBytes, iso, myWallets, newNonce, short, walletLabels } from "./util";
import { ownedParlayReceipts } from "./receipts";
import { postCard } from "../chat";
import type { OperationRow, OperationSpec, SolanaOperations } from "./operations";
import { parlayEntitlement, type SolanaSettlements } from "./settlements";
import { checkEffect } from "./effects";

type Env = { Variables: { actor: Principal | null } };
type ParlayRow = {
  id: string;
  group_id: string;
  cluster: string;
  program_id: string;
  creator_id: string;
  creator_name: string;
  address: string;
  creator_wallet: string;
  title: string;
  mode: "perfect" | "closest";
  entry_fee: string;
  max_team: number;
  leg_count: number;
  legs_hash: string;
  close_at: Date;
  created_at: Date;
  confirmed_at: Date | null;
};
type LegRow = { idx: number; question: string; criteria: string; outcome: "yes" | "no" | "void" | null };

const SELECT_PARLAY = `SELECT p.*, p.entry_fee::text AS entry_fee, u.display_name AS creator_name
  FROM consumer.market_parlays p JOIN consumer.users u ON u.id=p.creator_id`;

export function contestStatus(c: ChainContest | null, now: number): MarketStatus {
  if (!c) return "pending";
  if (c.status === "open") return now < c.closeAt ? "open" : "closed";
  return c.status;
}

export function contestSettlement(c: ChainContest | null): ParlaySettlement {
  if (!c || c.status !== "final") return "pending";
  if (c.noWinner) return "noWinner";
  if (c.cancelled) return "cancelled";
  // A perfect-only parlay may still turn into a refund until every ticket is scored.
  if (c.perfectOnly && c.scoredEntries < c.lockedEntries) return "pending";
  return "settled";
}

const funded = (e: ChainEntry, i: number) => Math.floor(e.fundedMask / 2 ** i) % 2 === 1;
const claimed = (e: ChainEntry, i: number) => Math.floor(e.claimedMask / 2 ** i) % 2 === 1;

export function solanaParlays(opts: {
  chain: SolanaChain;
  network: "devnet" | "localnet";
  appOrigin: string;
  resolution?: Pick<ResolutionService, "recordObjection">;
  ops: SolanaOperations;
  settlements?: SolanaSettlements;
  /** Throws ENTRIES_PAUSED while the network is paused for new entries. */
  assertEntriesOpen?: (db: Database) => Promise<void>;
}) {
  const { chain, network, ops } = opts;
  const entriesOpen = (db: Database) => opts.assertEntriesOpen?.(db);
  const actorOf = (c: { get: (k: "actor") => Principal | null }) => c.get("actor") ?? fail("AUTH_REQUIRED", "Sign in to continue.");
  const wallet = (tx: Tx, actor: Principal, address: string) =>
    socialAccess.authorizeWallet(tx, actor, { namespace: "solana", network, address });
  const shareUrl = (address: string) => `${opts.appOrigin}/#slip=${address}`;

  async function parlayRow(db: Tx, id: string): Promise<ParlayRow> {
    const r = (await db.query<ParlayRow>(`${SELECT_PARLAY} WHERE p.id=$1`, [id])).rows[0];
    return r ?? fail("NOT_FOUND", "Parlay not found.");
  }
  async function legRows(db: Tx, parlayId: string): Promise<LegRow[]> {
    return (
      await db.query<LegRow>(
        "SELECT idx, question, criteria, outcome FROM consumer.market_parlay_legs WHERE parlay_id=$1 ORDER BY idx",
        [parlayId],
      )
    ).rows;
  }

  function summary(row: ParlayRow, c: ChainContest | null, now: number): MarketParlaySummary {
    return {
      id: row.id,
      address: row.address,
      groupId: row.group_id,
      title: row.title,
      mode: row.mode,
      legCount: row.leg_count,
      entryFee: row.entry_fee,
      status: contestStatus(c, now),
      settlement: contestSettlement(c),
      closeAt: c ? iso(c.closeAt) : row.close_at.toISOString(),
      ticketCount: c?.lockedEntries ?? 0,
      pot: c ? prizePot(c).toString() : "0",
      shareUrl: shareUrl(row.address),
    };
  }

  async function detail(db: Database, actor: Principal, row: ParlayRow, workspaceEntry?: ChainEntry | null): Promise<MarketParlay> {
    const [[found], entries, names, mine, legs] = await Promise.all([
      chain.readContests([row.address]),
      workspaceEntry === undefined
        ? chain.readEntries(row.address).catch(() => [] as ChainEntry[])
        : Promise.resolve(workspaceEntry ? [workspaceEntry] : []),
      walletLabels(db, row.group_id, network),
      myWallets(db, actor.userId, network),
      legRows(db, row.id),
    ]);
    const c = found ?? null;
    const now = Math.floor(Date.now() / 1000);
    const st = contestStatus(c, now);
    const n = legs.length;

    // Leg results: final on-chain, else the on-chain proposal, else the resolver's live calls.
    let results: LegResult[];
    let stage: MarketParlayLeg["stage"];
    if (c?.status === "final") {
      results = masksToResults(c.resultsYes, c.resultsVoid, n);
      stage = "final";
    } else if (c && (c.status === "proposed" || c.status === "disputed")) {
      results = masksToResults(c.proposedYes, c.proposedVoid, n);
      stage = "proposed";
    } else {
      results = legs.map((l) => l.outcome ?? "pending");
      stage = "live";
    }
    const legsHash = await parlayLegsHash(legs.map((l) => ({ question: l.question, criteria: l.criteria })));
    const pot = c ? prizePot(c) : 0n;

    const ordered = [...entries].sort((a, b) => a.lockSeq - b.lockSeq || a.address.localeCompare(b.address));
    const picksOf = ordered.map((e) => maskToPicks(e.picks, n));
    const est = estimates(
      ordered.map((e, i) => ({ picks: picksOf[i]!, locked: e.locked })),
      results,
      row.mode,
      pot,
    );
    const tickets: MarketTicket[] = ordered.map((e, i) => {
      const picks = picksOf[i]!;
      const { correct, misses } = tally(picks, results);
      const owners = e.members.map((w, k) => {
        const payout = c ? ownerPayout(c, e, k) : null;
        return {
          label: names.get(w)?.name ?? short(w),
          wallet: w,
          share: e.shares[k]!,
          funded: funded(e, k),
          paid: claimed(e, k),
          mine: mine.has(w),
          payout: payout === null ? null : payout.toString(),
        };
      });
      const leading = row.mode === "perfect" ? misses === 0 : est[i] !== null;
      return {
        address: e.address,
        label: e.label,
        picks,
        owners,
        locked: e.locked,
        correct,
        alive: e.locked && leading,
        score: e.scored ? e.score : null,
        estimate: workspaceEntry !== undefined || est[i] === null || est[i] === undefined ? null : est[i]!.toString(),
        mine: owners.some((o) => o.mine),
        canFund: st === "open" && owners.some((o) => o.mine && !o.funded),
      };
    });
    tickets.sort((a, b) => Number(b.mine) - Number(a.mine) || Number(b.alive) - Number(a.alive) || b.correct - a.correct);

    const isResolver = !!c && mine.has(c.resolver);
    const objectionEnds = c && c.status === "proposed" ? c.proposedAt + c.objectionSecs : null;
    return {
      ...summary(row, c, now),
      creatorName: row.creator_name,
      cluster: chain.cluster,
      explorerUrl: chain.explorer("address", row.address),
      // The on-chain commitment; the browser recomputes it from the leg text it shows.
      legsHash: c?.legsHash ?? row.legs_hash,
      legsVerified: !!c && c.legsHash === legsHash,
      legs: legs.map((l, i) => ({
        index: i,
        question: l.question,
        criteria: l.criteria,
        result: results[i] ?? "pending",
        stage: (results[i] ?? "pending") === "pending" ? "pending" : stage,
      })),
      maxTeam: row.max_team,
      objectionEndsAt: objectionEnds ? iso(objectionEnds) : null,
      resolveBy: c ? iso(c.resolveBy) : row.close_at.toISOString(),
      resolver: c?.resolver ?? row.creator_wallet,
      canBuy: st === "open",
      canSetResults: isResolver && st === "closed",
      canPropose: isResolver && st === "closed" && legs.every((l) => l.outcome !== null),
      canObject:
        st === "proposed" && objectionEnds! > now && tickets.some((t) => t.locked && t.owners.some((o) => o.mine && o.funded)),
      aliveTickets: tickets.filter(t=>t.alive).length,
      tickets: tickets.filter(t=>t.mine || workspaceEntry != null),
      maxScore: c && c.status === "final" && c.scoredEntries > 0 ? c.maxScore : null,
      winners: c?.winners ?? 0,
      paidOut: c?.paidOut ?? "0",
      createdAt: row.created_at.toISOString(),
    };
  }

  const rules = (row: ParlayRow) => `parlay:v1:${row.legs_hash}`;
  /** Records the operation (and any spending reservation) and returns the prepare response. */
  async function prepared(
    db: Database,
    row: ParlayRow,
    spec: Omit<OperationSpec, "resourceKind" | "resourceId" | "market" | "rules">,
    ixs: Parameters<SolanaChain["sponsored"]>[0],
    extra: { entry?: string; faucet?: boolean } = {},
  ): Promise<MarketParlayPrepared> {
    const { transaction, meta } = await ops.prepare(
      db,
      { ...spec, resourceKind: "parlay", resourceId: row.id, market: row.address, rules: rules(row) },
      ixs,
    );
    return { address: row.address, transaction, faucet: extra.faucet ?? false, ...(extra.entry ? { entry: extra.entry } : {}), ...meta };
  }

  async function prepareFirstShare(
    db: Database, actor: Principal, row: ParlayRow, leader: PublicKey, contest: PublicKey,
    entry: PublicKey, label: string, picks: ("yes" | "no")[], members: PublicKey[], shares: bigint[],
  ) {
    const spec = {
      actor, action: "parlay.ticket", wallet: leader.toBase58(), ticket: entry.toBase58(), amount: shares[0]!, reserve: shares[0]!,
    } as const;
    // Before the faucet grant: a waiting ticket must not cost another top-up.
    await ops.assertNoPending(db, { ...spec, market: row.address });
    await checkFundingAllowed(db, actor, shares[0]!);
    const topUp = await grantTopUp(db, chain, network, leader, shares[0]!);
    const ixs = [
      ...topUp,
      await chain.createEntry(contest, leader, label, picksToMask(picks), members, shares),
      await chain.fundEntry(contest, entry, leader),
    ];
    return prepared(db, row, spec, ixs, { entry: entry.toBase58(), faucet: topUp.length > 0 });
  }

  type ParlayReceipt = {
    wallet: string;
    kind: "create" | "ticket" | "fund" | "propose" | "object";
    entry: string | null;
    amount: string | null;
    signature: string;
    reason?: string | null;
  };
  /** Stores a checked receipt once (keyed by signature); side effects run only on the first insert. */
  async function storeParlayReceipt(tx: Tx, userId: string, row: ParlayRow, input: ParlayReceipt): Promise<string> {
    const inserted = (
      await tx.query<{ id: string }>(
        `INSERT INTO consumer.market_parlay_receipts(id,parlay_id,user_id,wallet,kind,entry,amount,signature) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(signature) DO NOTHING RETURNING id`,
        [randomUUID(), row.id, userId, input.wallet, input.kind, input.entry, input.amount, input.signature],
      )
    ).rows[0];
    if (!inserted)
      return (await tx.query<{ id: string }>("SELECT id FROM consumer.market_parlay_receipts WHERE signature=$1", [input.signature])).rows[0]!.id;
    if (input.kind === "object" && opts.resolution) {
      const who = (await tx.query<{ display_name: string }>("SELECT display_name FROM consumer.users WHERE id=$1", [userId])).rows[0];
      await opts.resolution.recordObjection(tx, { parlayId: row.id, groupId: row.group_id, roomId: null }, userId, who?.display_name ?? "A member", input.reason ?? null, input.signature);
    }
    if (input.kind === "create") {
      await tx.query(
        `UPDATE consumer.market_parlays SET confirmed_at=COALESCE(confirmed_at,now()), create_signature=COALESCE(create_signature,$2) WHERE id=$1`,
        [row.id, input.signature],
      );
      await postCard(tx, {
        groupId: row.group_id,
        roomId: null,
        kind: "parlay",
        refId: row.id,
        embed: {
          kind: "parlay",
          title: row.title,
          legCount: row.leg_count,
          entryFee: row.entry_fee,
          closeAt: row.close_at.toISOString(),
          address: row.address,
          creatorName: row.creator_name,
        },
      });
    }
    return inserted.id;
  }

  const PARLAY_KINDS = {
    "parlay.create": "create", "parlay.ticket": "ticket", "parlay.fund": "fund", "parlay.propose": "propose", "parlay.object": "object",
  } as const;
  for (const [action, kind] of Object.entries(PARLAY_KINDS) as [keyof typeof PARLAY_KINDS, ParlayReceipt["kind"]][])
    ops.register(action, async (tx, op: OperationRow) =>
      storeParlayReceipt(tx, op.user_id, await parlayRow(tx, op.resource_id), {
        wallet: op.wallet, kind, entry: op.ticket, amount: op.amount, signature: op.signature!, reason: op.note,
      }),
    );

  async function workspaceDetails(db: Database, actor: Principal, id: string): Promise<SharedParlayWorkspace> {
    const { draft, workspace } = await db.transaction(tx => readWorkspace(tx, actor, id));
    if (!workspace) { const empty = { draft,parlay:null,reviewNumber:0,review:null,approvals:{},entryAddress:null,ticket:null,ticketConflict:false,canLaunch:false }; return {...empty,progress:progress(empty,actor.userId,new Set())}; }
    const review = approvedReview(draft,workspace);
    const approvals = review ? workspace.approvals : {};
    const row = await parlayRow(db,workspace.parlay_id);
    const entry = workspace.entry_address ? await chain.readEntry(workspace.entry_address) : null;
    const ticketConflict = !!entry && (!review || !matchesEntry(entry,row.address,review,approvals));
    const parlay = await detail(db,actor,row,entry && !ticketConflict ? entry : null);
    // Share only the entry matched against the frozen review. Other tickets stay out of this view.
    const ticket = parlay.tickets[0] ?? null;
    const view = {draft,parlay,reviewNumber:workspace.review_number,review,approvals,entryAddress:workspace.entry_address,ticket,ticketConflict,
      canLaunch:!entry && !ticketConflict && !!review && parlay.canBuy && parlay.legsVerified &&
        draft.ownerId === actor.userId && review.owners.every(o=>!!approvals[o.userId])};
    const checking = new Set<string>();
    if (workspace.entry_address && await opsReady(db)) {
      const pending = await db.query<{user_id:string}>(`SELECT DISTINCT user_id FROM consumer.chain_transactions
        WHERE resource_id=$1 AND ticket=$2 AND action IN ('parlay.ticket','parlay.fund')
        AND status IN ('prepared','submitted','confirmed')`,[row.id,workspace.entry_address]);
      for(const item of pending.rows) checking.add(item.user_id);
    }
    return {...view,progress:progress(view,actor.userId,checking)};
  }

  function mount(app: Hono<Env>, db: Database) {
    app.get("/groups/:groupId/parlays", async (c) => {
      const actor = actorOf(c);
      const groupId = c.req.param("groupId");
      const rows = await db.transaction(async (tx) => {
        await socialAccess.authorize(tx, actor, "group.read", groupId);
        return (await tx.query<ParlayRow>(`${SELECT_PARLAY} WHERE p.group_id=$1 ORDER BY p.created_at DESC LIMIT 100`, [groupId])).rows;
      });
      const contests = await chain.readContests(rows.map((r) => r.address));
      const now = Math.floor(Date.now() / 1000);
      const visible = rows
        .map((r, i) => ({ r, c: contests[i] ?? null }))
        .filter(({ r, c: k }) => k || Date.now() - r.created_at.getTime() < 5 * 60_000);
      return c.json({ ok: true, data: visible.map(({ r, c: k }) => summary(r, k, now)) });
    });

    app.post("/groups/:groupId/parlays", async (c) => {
      const actor = actorOf(c);
      const groupId = c.req.param("groupId");
      const input = marketParlayInput.parse(await c.req.json());
      await entriesOpen(db);
      const closeAt = Math.floor(Date.parse(input.closeAt) / 1000);
      if (closeAt < Date.now() / 1000 + 60) fail("INVALID_INPUT", "Close time must be at least a minute away.");
      const creator = new PublicKey(input.wallet.address);
      const nonce = newNonce();
      const address = chain.pda.contest(creator, nonce).toBase58();
      const legsHash = await parlayLegsHash(input.legs);
      const id = randomUUID();
      await db.transaction(async (tx) => {
        await socialAccess.authorize(tx, actor, "market.publish", groupId);
        await wallet(tx, actor, input.wallet.address);
        await tx.query(
          `INSERT INTO consumer.market_parlays(id,group_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,title,mode,entry_fee,max_team,leg_count,legs_hash,close_at)
           VALUES($1,$2,$3,'solana',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,to_timestamp($15))`,
          [id, groupId, actor.userId, chain.cluster, chain.programId, address, nonce.toString(), input.wallet.address, input.title,
            input.mode, input.entryFee, input.maxTeam, input.legs.length, legsHash, closeAt],
        );
        for (const [i, leg] of input.legs.entries())
          await tx.query("INSERT INTO consumer.market_parlay_legs(parlay_id,idx,question,criteria) VALUES($1,$2,$3,$4)", [
            id, i, leg.question.trim(), leg.criteria.trim(),
          ]);
      });
      const ix = await chain.createContest({
        creator,
        resolver: creator,
        nonce,
        title: input.title,
        legsHash: Buffer.from(legsHash, "hex"),
        nLegs: input.legs.length,
        groupId: groupBytes(groupId),
        entryFee: BigInt(input.entryFee),
        perfectOnly: input.mode === "perfect",
        maxTeam: input.maxTeam,
        minEntries: 1,
        closeAt,
        objectionSecs: Math.max(30, input.objectionMinutes * 60),
        resolveWindowSecs: 2 * 86400,
      });
      const row = await parlayRow(db, id);
      return c.json({ ok: true, data: { id, ...(await prepared(db, row, { actor, action: "parlay.create", wallet: input.wallet.address }, [ix])) } });
    });

    app.get("/markets/parlays/by-address/:address", async (c) => {
      const actor = actorOf(c);
      const data = await db.transaction(async (tx) => {
        const r = (
          await tx.query<{ id: string; group_id: string }>("SELECT id, group_id FROM consumer.market_parlays WHERE address=$1", [
            c.req.param("address"),
          ])
        ).rows[0];
        if (!r) fail("NOT_FOUND", "Parlay not found.");
        await socialAccess.authorize(tx, actor, "group.read", r!.group_id);
        return { id: r!.id, groupId: r!.group_id };
      });
      return c.json({ ok: true, data });
    });

    app.get("/parlays/:id", async (c) => {
      const actor = actorOf(c);
      const row = await db.transaction(async (tx) => {
        const r = await parlayRow(tx, c.req.param("id"));
        await socialAccess.authorize(tx, actor, "group.read", r.group_id);
        return r;
      });
      return c.json({ ok: true, data: await detail(db, actor, row) });
    });

    app.get("/drafts/:id/shared-parlay", async (c) => {
      const actor = actorOf(c);
      const draftId = z.string().uuid().parse(c.req.param("id"));
      return c.json({ ok: true, data: await workspaceDetails(db, actor, draftId) });
    });
    app.post("/drafts/:id/shared-parlay", async (c) => {
      const actor = actorOf(c);
      const draftId = z.string().uuid().parse(c.req.param("id"));
      const action = sharedParlayAction.parse(await c.req.json());
      await db.transaction(async tx => {
        const { draft } = await readWorkspace(tx, actor, draftId);
        await rate(tx, actor, "shared-parlay", 180);
        if (action.action === "choose") {
          const row = await parlayRow(tx,action.parlayId);
          if (row.group_id !== draft.groupId) fail("NOT_FOUND", "Parlay not found.");
        }
        await changeWorkspace(tx, actor, draftId, action, network, chain.programId);
      });
      return c.json({ ok: true, data: await workspaceDetails(db, actor, draftId) });
    });
    app.post("/drafts/:id/shared-parlay/ticket", async (c) => {
      const actor = actorOf(c);
      const id = z.string().uuid().parse(c.req.param("id"));
      const input = sharedParlayFunding.parse(await c.req.json());
      if (input.wallet.network !== network) fail("INVALID_INPUT", "Switch to this parlay's network.");
      await entriesOpen(db);
      const launch = await db.transaction(async tx => {
        const { draft, workspace } = await readWorkspace(tx, actor, id);
        if (draft.ownerId !== actor.userId) fail("FORBIDDEN", "The slip creator funds the first share.");
        if (!workspace || workspace.review_number !== input.reviewNumber) return fail("CONFLICT", "This review changed. Open the latest slip.", { reason: "REVIEW_CHANGED" });
        const review = approvedReview(draft, workspace);
        if (!review) return fail("CONFLICT", "Ask everyone to approve the current slip.", { reason: "APPROVAL_MISSING" });
        const members = review.owners.map(o => workspace.approvals[o.userId]);
        if (members.some(w => !w) || new Set(members).size !== members.length) fail("CONFLICT", "Every co-owner must approve with a different verified wallet.");
        if (members[0] !== input.wallet.address) fail("CONFLICT", "Connect the wallet you used to approve the slip.", { reason: "WALLET_MISMATCH" });
        const active = (await tx.query("SELECT 1 FROM consumer.memberships WHERE group_id=$1 AND active AND user_id=ANY($2::uuid[])",[draft.groupId,review.owners.map(o=>o.userId)])).rows.length;
        if (active !== members.length) fail("CONFLICT", "A co-owner left the group. Create a new slip with the current members.");
        for (const [i,address] of members.entries()) await wallet(tx,{userId:review.owners[i]!.userId,sessionId:actor.sessionId},address!);
        await rate(tx, actor, "market-ticket", 60);
        const row = await parlayRow(tx, workspace.parlay_id);
        const leader = new PublicKey(input.wallet.address);
        const contest = new PublicKey(row.address);
        const entry = chain.pda.entry(contest, leader);
        const [current, existing, legs] = await Promise.all([chain.readContests([row.address]).then(rows=>rows[0]),chain.readEntry(entry.toBase58()),legRows(tx,row.id)]);
        if (existing) return fail("CONFLICT", workspace.entry_address ? "Your ticket is already on Solana. Refresh the slip." : "This wallet already leads a ticket in this parlay.");
        if (!current || contestStatus(current,Math.floor(Date.now()/1000)) !== "open") return fail("CONFLICT", "This parlay is closed for entries.", { reason: "MARKET_CLOSED" });
        const hash = await parlayLegsHash(legs);
        const shares = review.owners.map(o=>BigInt(o.share));
        if (hash !== current.legsHash || row.legs_hash !== hash || current.nLegs !== review.picks.length ||
            row.cluster !== network || row.program_id !== chain.programId || row.close_at.getTime() !== current.closeAt * 1000 ||
            current.maxTeam < members.length || current.perfectOnly !== (row.mode === "perfect") ||
            shares.reduce((a,b)=>a+b,0n) !== BigInt(current.entryFee))
          fail("CONFLICT", "The approved terms could not be verified on Solana.");
        await checkFundingAllowed(tx, actor, shares[0]!);
        const bound = await tx.query("UPDATE consumer.shared_parlay_workspaces SET entry_address=$2 WHERE draft_id=$1 AND (entry_address IS NULL OR entry_address=$2) AND NOT EXISTS (SELECT 1 FROM consumer.shared_parlay_workspaces WHERE entry_address=$2 AND draft_id<>$1) RETURNING draft_id",[id,entry.toBase58()]);
        if (!bound.rows.length) fail("CONFLICT", "Another shared slip is already using this wallet for this parlay.");
        // Send a transaction for this exact approved ticket and retain the reservation if the wallet prompt is closed.
        return { row, leader, contest, entry, review, members: members.map(w=>new PublicKey(w!)), shares };
      }).catch((error: unknown)=>{
        if ((error as {code?:string}).code==="23505") return fail("CONFLICT", "Another shared slip is already using this wallet for this parlay.");
        throw error;
      });
      const result = await prepareFirstShare(db, actor, launch.row, launch.leader, launch.contest, launch.entry, launch.review.label, launch.review.picks, launch.members, launch.shares);
      return c.json({ok:true,data:result});
    });

    app.post("/parlays/:id/tickets", async (c) => {
      const actor = actorOf(c);
      const input = parlayTicketInput.parse(await c.req.json());
      await entriesOpen(db);
      const leader = input.wallet.address;
      const { row, coWallets } = await db.transaction(async (tx) => {
        const r = await parlayRow(tx, c.req.param("id"));
        await socialAccess.authorize(tx, actor, "market.commit", r.group_id);
        await wallet(tx, actor, leader);
        await rate(tx, actor, "market-ticket", 60);
        const ids = input.coOwners.map((o) => o.userId);
        if (ids.includes(actor.userId)) fail("INVALID_INPUT", "You're already on this ticket.");
        if (new Set(ids).size !== ids.length) fail("INVALID_INPUT", "Each co-owner can appear once.");
        const found = ids.length
          ? (
              await tx.query<{ user_id: string; address: string }>(
                `SELECT DISTINCT ON (m.user_id) m.user_id, w.address FROM consumer.memberships m
                 JOIN consumer.wallet_links w ON w.user_id=m.user_id AND w.namespace='solana' AND w.network=$2 AND NOT w.revoked
                 WHERE m.group_id=$1 AND m.active AND m.user_id = ANY($3::uuid[]) ORDER BY m.user_id, w.verified_at DESC`,
                [r.group_id, network, ids],
              )
            ).rows
          : [];
        const byUser = new Map(found.map((f) => [f.user_id, f.address]));
        const missing = ids.filter((u) => !byUser.has(u));
        if (missing.length) fail("INVALID_INPUT", "Every co-owner must be in the group with a verified Solana wallet.");
        return { row: r, coWallets: ids.map((u) => byUser.get(u)!) };
      });
      const [k] = await chain.readContests([row.address]);
      if (!k || contestStatus(k, Math.floor(Date.now() / 1000)) !== "open") fail("CONFLICT", "Tickets are closed for this parlay.", { reason: "MARKET_CLOSED" });
      if (input.picks.length !== k!.nLegs) fail("INVALID_INPUT", `Pick Yes or No on all ${k!.nLegs} legs.`);
      const members = [leader, ...coWallets];
      const shares = [BigInt(input.share), ...input.coOwners.map((o) => BigInt(o.share))];
      if (new Set(members).size !== members.length) fail("INVALID_INPUT", "Co-owners need different wallets.");
      if (members.length > k!.maxTeam) fail("INVALID_INPUT", `A ticket can have at most ${k!.maxTeam} owners here.`);
      if (shares.some((s) => s < 1n)) fail("INVALID_INPUT", "Every owner pays something.");
      if (shares.reduce((a, b) => a + b, 0n) !== BigInt(k!.entryFee)) fail("INVALID_INPUT", "Shares must add up to the ticket price.");
      const contest = new PublicKey(row.address);
      const leaderKey = new PublicKey(leader);
      const entry = chain.pda.entry(contest, leaderKey);
      if (await chain.readEntry(entry.toBase58())) fail("CONFLICT", "You already lead a ticket in this parlay. Join a friend's instead.");
      const result = await prepareFirstShare(db, actor, row, leaderKey, contest, entry, input.label, input.picks, members.map(m=>new PublicKey(m)), shares);
      return c.json({ ok: true, data: result });
    });

    app.post("/parlays/:id/tickets/:entry/fund", async (c) => {
      const actor = actorOf(c);
      const input = marketWalletInput.parse(await c.req.json());
      await entriesOpen(db);
      const row = await db.transaction(async (tx) => {
        const r = await parlayRow(tx, c.req.param("id"));
        await socialAccess.authorize(tx, actor, "market.commit", r.group_id);
        await wallet(tx, actor, input.wallet.address);
        await rate(tx, actor, "market-ticket", 60);
        return r;
      });
      const [e, terms] = await Promise.all([chain.readEntry(c.req.param("entry")),chain.readContests([row.address]).then(rows=>rows[0])]);
      if (!terms || contestStatus(terms,Math.floor(Date.now()/1000)) !== "open") fail("CONFLICT", "This parlay is closed for entries.", { reason: "MARKET_CLOSED" });
      if (!e || e.contest !== row.address) fail("NOT_FOUND", "Ticket not found.");
      const i = e!.members.indexOf(input.wallet.address);
      if (i < 0) fail("FORBIDDEN", "You're not on this ticket.", { reason: "WALLET_MISMATCH" });
      if (funded(e!, i)) fail("CONFLICT", "You've already paid your share.", { reason: "ALREADY_FUNDED" });
      const member = new PublicKey(input.wallet.address);
      const share = BigInt(e!.shares[i]!);
      const spec = { actor, action: "parlay.fund", wallet: input.wallet.address, ticket: e!.address, amount: share, reserve: share } as const;
      await ops.assertNoPending(db, { ...spec, market: row.address });
      await checkFundingAllowed(db, actor, share);
      const topUp = await grantTopUp(db, chain, network, member, share);
      const ixs = [...topUp, await chain.fundEntry(new PublicKey(row.address), new PublicKey(e!.address), member)];
      const result = await prepared(db, row, spec, ixs, { entry: e!.address, faucet: topUp.length > 0 });
      return c.json({ ok: true, data: result });
    });

    app.post("/parlays/:id/legs/:index/result", async (c) => {
      const actor = actorOf(c);
      const input = parlayLegResultInput.parse(await c.req.json());
      const index = Number(c.req.param("index"));
      const row = await db.transaction(async (tx) => {
        const r = await parlayRow(tx, c.req.param("id"));
        await socialAccess.authorize(tx, actor, "group.read", r.group_id);
        await wallet(tx, actor, input.wallet.address);
        return r;
      });
      const [k] = await chain.readContests([row.address]);
      if (!k || k.resolver !== input.wallet.address) fail("FORBIDDEN", "Only the parlay's resolver can record results.", { reason: "RESOLVER_ONLY" });
      if (contestStatus(k!, Math.floor(Date.now() / 1000)) !== "closed") fail("CONFLICT", "Results open once tickets close, until they're proposed.");
      if (!Number.isInteger(index) || index < 0 || index >= k!.nLegs) fail("INVALID_INPUT", "Unknown leg.");
      await db.query(
        "UPDATE consumer.market_parlay_legs SET outcome=$3, set_by=$4, set_at=now() WHERE parlay_id=$1 AND idx=$2",
        [row.id, index, input.outcome, actor.userId],
      );
      return c.json({ ok: true, data: await detail(db, actor, row) });
    });

    app.post("/parlays/:id/propose", async (c) => {
      const actor = actorOf(c);
      const input = marketWalletInput.parse(await c.req.json());
      const row = await db.transaction(async (tx) => {
        const r = await parlayRow(tx, c.req.param("id"));
        await socialAccess.authorize(tx, actor, "group.read", r.group_id);
        await wallet(tx, actor, input.wallet.address);
        return r;
      });
      const [k] = await chain.readContests([row.address]);
      if (!k || k.resolver !== input.wallet.address) fail("FORBIDDEN", "Only the parlay's resolver can propose results.", { reason: "RESOLVER_ONLY" });
      const legs = await legRows(db, row.id);
      if (legs.some((l) => l.outcome === null)) fail("INVALID_INPUT", "Record a result for every leg first.");
      const masks = resultsToMasks(legs.map((l) => l.outcome!));
      const ix = await chain.proposeResults(new PublicKey(row.address), new PublicKey(input.wallet.address), masks.yes, masks.void);
      return c.json({ ok: true, data: await prepared(db, row, { actor, action: "parlay.propose", wallet: input.wallet.address }, [ix]) });
    });

    app.post("/parlays/:id/object", async (c) => {
      const actor = actorOf(c);
      const raw = await c.req.json();
      const input = marketWalletInput.parse(raw);
      const reason = typeof raw?.reason === "string" ? raw.reason.slice(0, 300) : null;
      const row = await db.transaction(async (tx) => {
        const r = await parlayRow(tx, c.req.param("id"));
        await socialAccess.authorize(tx, actor, "market.commit", r.group_id);
        await wallet(tx, actor, input.wallet.address);
        return r;
      });
      const entries = await chain.readEntries(row.address);
      const mineEntry = entries.find((e) => e.locked && e.members.includes(input.wallet.address));
      if (!mineEntry) fail("FORBIDDEN", "Only owners of a locked ticket can object.");
      const ix = await chain.objectResults(new PublicKey(row.address), new PublicKey(mineEntry!.address), new PublicKey(input.wallet.address));
      return c.json({ ok: true, data: await prepared(db, row, { actor, action: "parlay.object", wallet: input.wallet.address, note: reason }, [ix]) });
    });

    // A tracked operation is synced (and checked) by the operations module; an untracked
    // transaction gets the same effect check here before anything is stored.
    app.post("/parlays/:id/receipts", async (c) => {
      const actor = actorOf(c);
      const input = parlayReceiptInput.parse(await c.req.json());
      const row = await parlayRow(db, c.req.param("id"));
      const w = input.wallet.address;
      const notConfirmed = () => fail("INVALID_INPUT", "That transaction is not confirmed for this parlay and wallet.", { reason: "TX_NOT_CONFIRMED" });
      const mismatch = () => fail("INVALID_INPUT", "That transaction doesn't match this receipt.", { reason: "TX_EFFECT_MISMATCH" });
      const op = await ops.bySignature(db, input.signature);
      if (op) {
        if (op.user_id !== actor.userId || op.resource_id !== row.id || op.wallet !== w || PARLAY_KINDS[op.action as keyof typeof PARLAY_KINDS] !== input.kind)
          notConfirmed();
        const reason = input.kind === "object" ? (input.reason ?? null) : null;
        if (reason && !op!.note) await db.query("UPDATE consumer.chain_transactions SET note=$2 WHERE id=$1 AND note IS NULL", [op!.id, reason]);
        const after = await ops.sync(db, { ...op!, note: op!.note ?? reason });
        if (after.status !== "recorded") return after.status === "mismatch" ? mismatch() : notConfirmed();
        return c.json({ ok: true, data: await detail(db, actor, row) });
      }
      let entry: string | null = null;
      let amount: bigint | null = null;
      if (input.kind === "ticket" || input.kind === "fund") {
        entry = input.entry ?? (input.kind === "ticket" ? chain.pda.entry(new PublicKey(row.address), new PublicKey(w)).toBase58() : null);
        if (!entry) fail("INVALID_INPUT", "Say which ticket was funded.");
        // The amount is this wallet's share on chain; the transaction must have paid exactly that.
        const e = await chain.readEntry(entry!);
        const i = e ? e.members.indexOf(w) : -1;
        if (!e || e.contest !== row.address || i < 0 || !funded(e, i) || (input.kind === "ticket" && i !== 0))
          fail("INVALID_INPUT", "No funding by this wallet was found for that ticket.", { reason: "TX_EFFECT_MISMATCH" });
        amount = BigInt(e!.shares[i]!);
      }
      const tx = await chain.getTransaction(input.signature);
      if (!tx || tx.meta?.err) notConfirmed();
      const effect = checkEffect(chain.program, tx!, {
        action: `parlay.${input.kind}`,
        wallet: w,
        market: row.address,
        ticket: entry,
        vault: amount !== null ? chain.pda.vault(new PublicKey(row.address)).toBase58() : null,
        amount,
      });
      if (!effect.ok) mismatch();
      await db.transaction(async (t) => {
        await socialAccess.authorize(t, actor, "group.read", row.group_id);
        await wallet(t, actor, w);
        await storeParlayReceipt(t, actor.userId, row, {
          wallet: w, kind: input.kind, entry, amount: amount?.toString() ?? null, signature: input.signature,
          reason: input.kind === "object" ? (input.reason ?? null) : null,
        });
      });
      return c.json({ ok: true, data: await detail(db, actor, row) });
    });

    app.get("/markets/parlay-receipts", async (c) => {
      const actor = actorOf(c);
      const rows = await ownedParlayReceipts(db, actor.userId, network);
      const addresses = [...new Set(rows.map((r) => r.address))];
      const contests = await chain.readContests(addresses);
      const byAddress = new Map(addresses.map((a, i) => [a, contests[i] ?? null]));
      const now = Math.floor(Date.now() / 1000);
      const data: MarketParlayReceipt[] = rows.map((r) => {
        const k = byAddress.get(r.address) ?? null;
        return {
          id: r.id,
          parlayId: r.parlay_id,
          address: r.address,
          groupId: r.group_id,
          title: r.title,
          kind: r.kind,
          entry: r.entry,
          amount: r.amount,
          signature: r.signature,
          explorerUrl: chain.explorer("tx", r.signature),
          status: contestStatus(k, now),
          settlement: contestSettlement(k),
          createdAt: r.created_at.toISOString(),
        };
      });
      return c.json({ ok: true, data });
    });
  }

  /**
   * Permissionless cranks: finalize proposed or expired parlays, score every locked ticket,
   * settle fees or the sponsor refund, pay every funded owner, then sweep rounding.
   */
  async function keeper(limit: number, db?: Database, known?: Set<string> | null) {
    const now = Math.floor(Date.now() / 1000);
    const done: string[] = [];
    const failed: string[] = [];
    let budget = limit;
    const run = async (label: string, build: () => Promise<Parameters<SolanaChain["send"]>[0]>) => {
      budget--;
      try {
        await chain.send(await build());
        done.push(label);
      } catch (e) {
        failed.push(`${label}: ${e instanceof Error ? e.message.slice(0, 100) : String(e)}`);
      }
    };
    if (budget <= 0) return { done, failed };
    const treasury = await chain.treasury();
    for (const { address, contest } of await chain.allContests()) {
      if (budget <= 0) break;
      if (known && !known.has(address)) continue;
      const key = new PublicKey(address);
      const creator = new PublicKey(contest.creator);
      const reread = async () => (await chain.readContests([address]))[0] ?? c;
      let c = contest;
      if ((c.status === "proposed" && now >= c.proposedAt + c.objectionSecs) || (c.status === "open" && now > c.resolveBy)) {
        await run(`finalize ${address}`, async () => [await chain.finalizeContest(key)]);
        c = await reread();
      }
      if (c.status !== "final" || c.swept) continue;
      let entries = await chain.readEntries(address);
      if (!c.cancelled && c.scoredEntries < c.lockedEntries) {
        for (const e of entries.filter((x) => x.locked && !x.scored)) {
          if (budget <= 0) break;
          await run(`score ${e.address}`, async () => [await chain.scoreEntry(key, new PublicKey(e.address))]);
        }
        c = await reread();
        entries = await chain.readEntries(address);
        if (!c.cancelled && c.scoredEntries < c.lockedEntries) continue;
      }
      if ((!c.feesCollected || !c.sponsorRefunded) && budget > 0) {
        await run(`collect ${address}`, async () => [await chain.collectContestFees(key, creator, treasury)]);
        c = await reread();
      }
      const parlayId = db && entries.length
        ? ((await db.query<{ id: string; legs_hash: string }>("SELECT id, legs_hash FROM consumer.market_parlays WHERE address=$1", [address])).rows[0] ?? null)
        : null;
      for (const e of entries) {
        for (const [i, member] of e.members.entries()) {
          if (budget <= 0) break;
          if (!funded(e, i) || claimed(e, i)) continue;
          const owed = parlayEntitlement(c, e, i);
          const entitlement = parlayId && owed
            ? { resourceKind: "parlay" as const, resourceId: parlayId.id, market: address, rules: `parlay:v1:${parlayId.legs_hash}`, position: e.address, memberIndex: i, side: null, recipient: member, ...owed }
            : null;
          const label = `claim ${e.address}:${i}`;
          budget--;
          try {
            const pay = async () => chain.send([await chain.claimMember(key, new PublicKey(e.address), new PublicKey(member))]);
            if (opts.settlements) await opts.settlements.payout(db, entitlement, pay);
            else await pay();
            done.push(label);
          } catch (err) {
            failed.push(`${label}: ${err instanceof Error ? err.message.slice(0, 100) : String(err)}`);
          }
        }
      }
      c = await reread();
      if (c.feesCollected && c.sponsorRefunded && c.membersClaimed >= c.membersToClaim && budget > 0)
        await run(`sweep ${address}`, async () => [await chain.sweepContest(key, creator, treasury)]);
    }
    return { done, failed };
  }

  /** Parlays from public groups for the Explore feed, newest first, open ones on top. */
  async function publicSummaries(db: Tx, limit = 12): Promise<ExploreParlay[]> {
    const rows = (
      await db.query<ParlayRow & { group_name: string }>(
        `SELECT p.*, p.entry_fee::text AS entry_fee, u.display_name AS creator_name, g.name AS group_name
         FROM consumer.market_parlays p JOIN consumer.users u ON u.id=p.creator_id JOIN consumer.groups g ON g.id=p.group_id
         WHERE g.visibility='public' AND p.cluster=$1 AND p.confirmed_at IS NOT NULL ORDER BY p.created_at DESC LIMIT 30`,
        [network],
      )
    ).rows;
    const contests = await chain.readContests(rows.map((r) => r.address));
    const now = Math.floor(Date.now() / 1000);
    return rows
      .map((r, i) => ({ ...summary(r, contests[i] ?? null, now), groupName: r.group_name }))
      .filter((p) => p.status !== "pending")
      .sort((a, b) => Number(b.status === "open") - Number(a.status === "open"))
      .slice(0, limit);
  }

  return { mount, keeper, publicSummaries };
}
