import { randomUUID } from "node:crypto";
import {
  ConsumerError,
  type Principal,
  type PracticeTerms,
  type PracticeRound,
  type PracticeRoundSummary,
  type PracticeStatus,
  type PracticeEntry,
  type PracticeQuote,
  type PracticeProposal,
  type PracticeReceipt,
  type PracticeAction,
  type PracticeStanding,
  type Answer,
} from "@vertigo/consumer-contracts";
import type { Database, Tx } from "./db";
import { rate, socialAccess } from "./social";
import {
  poolExample,
  poolResult,
  contestExample,
  ownerExample,
} from "./practice-fixtures";

type Recap = {
  id: string;
  userId: string;
  authorLabel: string;
  reason: string;
  reactions: string[];
};
type State = {
  terms: PracticeTerms;
  status: PracticeStatus;
  entries: PracticeEntry[];
  proposal: PracticeProposal | null;
  recused: boolean;
  objections: { userId: string; reason: string }[];
  recap: Recap[];
  voided: boolean;
};
type Row = {
  id: string;
  group_id: string;
  created_by: string;
  created_at: Date | string;
  version: number;
  state: State;
};
const fail = (
  code: ConstructorParameters<typeof ConsumerError>[0],
  message: string,
): never => {
  throw new ConsumerError(code, message);
};
const first = async <T extends Record<string, unknown>>(
  tx: Tx,
  sql: string,
  params: unknown[] = [],
) => (await tx.query<T>(sql, params)).rows[0];
const iso = (t: Date | string) => new Date(t).toISOString();
const minutes = (n: number) => new Date(Date.now() + n * 60000).toISOString();
const belongs = (entry: PracticeEntry, actor: Principal) =>
  entry.userIds.includes(actor.userId);
const activeEntries = (state: State) =>
  state.entries.filter((e) => e.status !== "cancelled");
const lockedEntries = (state: State) =>
  state.entries.filter(
    (e) => e.status === "confirmed" || e.status === "locked",
  );
const exposed = (state: State, userId: string) =>
  activeEntries(state).some((e) => e.userIds.includes(userId));
const canManage = (role: string) => role === "owner" || role === "host";
const dateReached = (date: string) => Date.parse(date) <= Date.now();
function summary(row: Row): PracticeRoundSummary {
  const { terms, status } = row.state;
  return {
    id: row.id,
    groupId: row.group_id,
    title: terms.title,
    kind: terms.kind,
    category: terms.category,
    status,
    closeAt: terms.closeAt,
    createdAt: iso(row.created_at),
  };
}
async function role(tx: Tx, actor: Principal, groupId: string) {
  await socialAccess.authorize(tx, actor, "market.commit", groupId);
  const r = await first<{ role: string }>(
    tx,
    "SELECT role FROM consumer.memberships WHERE group_id=$1 AND user_id=$2 AND active",
    [groupId, actor.userId],
  );
  if (!r) fail("NOT_FOUND", "Group unavailable.");
  return r!.role;
}
async function roundContext(tx: Tx, actor: Principal, id: string) {
  const ref = await first<{ group_id: string }>(
    tx,
    "SELECT group_id FROM consumer.practice_rounds WHERE id=$1",
    [id],
  );
  if (!ref) fail("NOT_FOUND", "Round not found.");
  const membership = await role(tx, actor, ref!.group_id);
  const row = await first<Row>(
    tx,
    "SELECT * FROM consumer.practice_rounds WHERE id=$1 FOR UPDATE",
    [id],
  );
  if (!row) fail("NOT_FOUND", "Round not found.");
  return { row: row!, membership };
}
function mayPropose(state: State, actor: Principal, manager: boolean) {
  const t = state.terms;
  if (t.resolver === "source") return manager && actor.userId !== t.reviewerId;
  return (
    !exposed(state, actor.userId) &&
    actor.userId === (state.recused ? t.backupId : t.resolverId)
  );
}
function mayReview(state: State, actor: Principal, manager: boolean) {
  if (state.terms.reviewerId)
    return (
      actor.userId === state.terms.reviewerId && !exposed(state, actor.userId)
    );
  return state.terms.resolver === "source" && manager;
}
function mayFinalize(state: State, actor: Principal, manager: boolean) {
  return mayPropose(state, actor, manager) || mayReview(state, actor, manager);
}
function scoreOf(entry: PracticeEntry, state: State) {
  return entry.answers.reduce(
    (score, a, i) => score + (state.proposal?.outcomes[i] === a ? 1 : 0),
    0,
  );
}
function standings(state: State): PracticeStanding[] {
  if (
    state.terms.kind !== "competition" ||
    !["final", "settled", "void"].includes(state.status) ||
    !state.proposal ||
    state.voided
  )
    return [];
  return lockedEntries(state)
    .map((e) => ({
      label: e.label,
      score: scoreOf(e, state),
      correct: scoreOf(e, state),
      eligible: true,
    }))
    .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
}
function view(row: Row, actor: Principal, membership: string): PracticeRound {
  const state = row.state,
    manager = canManage(membership);
  const entries = lockedEntries(state);
  return {
    ...summary(row),
    provenance: "fixture",
    terms: state.terms,
    version: row.version,
    entryCount: entries.length,
    entryOpen: state.status === "open" && !dateReached(state.terms.closeAt),
    sideTotals: {
      yes: entries.reduce(
        (n, e) => n + (e.poolQuote?.side === "yes" ? e.poolQuote.stake : 0),
        0,
      ),
      no: entries.reduce(
        (n, e) => n + (e.poolQuote?.side === "no" ? e.poolQuote.stake : 0),
        0,
      ),
    },
    myEntries: state.entries
      .filter((e) => belongs(e, actor))
      .map((e) => ({
        ...e,
        myStake:
          e.poolQuote?.stake ??
          (state.terms.funding === "sponsor"
            ? 0
            : ownerExample(
                100,
                e.userIds.length,
                e.userIds.indexOf(actor.userId),
              )),
      })),
    entrants: activeEntries(state).map((e) => ({
      label: e.label,
      status: e.status,
    })),
    canManage: manager,
    canPropose: mayPropose(state, actor, manager),
    canReview: mayReview(state, actor, manager),
    canRecuse:
      state.terms.resolver === "member" &&
      actor.userId === state.terms.resolverId &&
      !state.recused,
    canFinalize: mayFinalize(state, actor, manager),
    proposal: state.proposal,
    myObjection:
      state.objections.find((o) => o.userId === actor.userId)?.reason ?? null,
    reviewObjections: mayReview(state, actor, manager)
      ? state.objections.map((o) => o.reason)
      : [],
    standings: standings(state),
    recap: state.recap.map((r) => ({
      id: r.id,
      authorLabel: r.authorLabel,
      reason: r.reason,
      reactionCount: r.reactions.length,
      reacted: r.reactions.includes(actor.userId),
    })),
  };
}
function checkOpen(state: State) {
  if (state.status !== "open" || dateReached(state.terms.closeAt))
    fail("EXPIRED", "Entries are closed.");
}
function rosterEntry(state: State, actor: Principal, id: string) {
  const e = state.entries.find((x) => x.id === id && belongs(x, actor));
  if (!e || e.status === "cancelled") fail("NOT_FOUND", "Entry unavailable.");
  return e!;
}
async function checkRoster(
  tx: Tx,
  actor: Principal,
  groupId: string,
  e: PracticeEntry,
) {
  if (e.teamId) {
    const snap = await socialAccess.lockRoster(
      tx,
      actor,
      e.teamId,
      e.teamVersion!,
    );
    if (
      snap.groupId !== groupId ||
      JSON.stringify(snap.userIds) !== JSON.stringify(e.userIds)
    )
      fail(
        "CONFLICT",
        "Roster changed. Start a new entry after the current round.",
      );
  }
}
async function checkTerms(tx: Tx, groupId: string, t: PracticeTerms) {
  if (Date.parse(t.closeAt) <= Date.now())
    fail("INVALID_INPUT", "Choose a future close time.");
  const g = await first<{ visibility: string }>(
    tx,
    "SELECT visibility FROM consumer.groups WHERE id=$1",
    [groupId],
  );
  if (t.visibility === "open" && g?.visibility !== "public")
    fail("INVALID_INPUT", "Open rounds require a public group.");
  if (
    t.roomId &&
    !(await first(
      tx,
      "SELECT id FROM consumer.rooms WHERE id=$1 AND group_id=$2",
      [t.roomId, groupId],
    ))
  )
    fail("INVALID_INPUT", "Choose a room in this group.");
  for (const uid of [t.resolverId, t.backupId, t.reviewerId].filter(Boolean)) {
    if (
      !(await first(
        tx,
        "SELECT 1 FROM consumer.memberships WHERE group_id=$1 AND user_id=$2 AND active",
        [groupId, uid],
      ))
    )
      fail(
        "INVALID_INPUT",
        "Choose active group members for resolution roles.",
      );
  }
  if (t.kind === "competition" && t.minimum > 4)
    fail("INVALID_INPUT", "Practice competitions support up to four entries.");
}
function assertEligible(state: State, userIds: string[]) {
  const t = state.terms;
  if (userIds.some((u) => [t.resolverId, t.backupId, t.reviewerId].includes(u)))
    fail("FORBIDDEN", "Assigned resolution members cannot enter this round.");
  if (
    userIds.some((u) => activeEntries(state).some((e) => e.userIds.includes(u)))
  )
    fail("CONFLICT", "A participant already has an entry in this round.");
}
function prizes(state: State) {
  const entries = lockedEntries(state);
  if (
    state.terms.kind !== "competition" ||
    state.voided ||
    !state.proposal ||
    !entries.length
  )
    return new Map<string, number>();
  const max = Math.max(...entries.map((e) => scoreOf(e, state)));
  const winners = entries
    .filter((e) => scoreOf(e, state) === max)
    .sort((a, b) => a.id.localeCompare(b.id));
  const amounts = contestExample(
    state.terms.funding,
    entries.length,
    winners.length,
  );
  if (!amounts) throw new Error("Invalid practice fixture.");
  return new Map(winners.map((e, i) => [e.id, amounts[i]!]));
}
async function syncReceipts(tx: Tx, row: Row) {
  const state = row.state,
    t = state.terms,
    allocations = prizes(state);
  const prior = (
    await tx.query<{ receipt: PracticeReceipt }>(
      "SELECT receipt FROM consumer.practice_receipts WHERE round_id=$1",
      [row.id],
    )
  ).rows;
  const existingReceipts = new Map(
    prior.map(({ receipt }) => [
      receipt.entryId + ":" + receipt.ownerId,
      receipt,
    ]),
  );
  const updated: PracticeReceipt[] = [];
  for (const e of state.entries) {
    for (let seat = 0; seat < e.userIds.length; seat++) {
      const uid = e.userIds[seat]!;
      const existing = existingReceipts.get(e.id + ":" + uid);
      const stake =
        e.poolQuote?.stake ??
        (t.funding === "sponsor"
          ? 0
          : ownerExample(100, e.userIds.length, seat));
      const accepted = e.status === "confirmed" || e.status === "locked";
      let receipt: PracticeReceipt = {
        id: existing?.id ?? randomUUID(),
        roundId: row.id,
        groupId: row.group_id,
        title: t.title,
        kind: t.kind,
        ownerId: uid,
        entryId: e.id,
        status:
          e.status === "pending"
            ? t.kind === "pool"
              ? "pending"
              : "draft"
            : e.status,
        answers: e.answers,
        questions: t.questions,
        stake,
        estimatedGross: e.poolQuote?.estimatedGross ?? null,
        gross: null,
        net: null,
        fee: 0,
        score: null,
        outcome: null,
        createdAt: existing?.createdAt ?? new Date().toISOString(),
      };
      if (e.status === "cancelled") {
        receipt = {
          ...receipt,
          status: "cancelled",
          stake: 0,
          gross: 0,
          net: 0,
        };
      }
      if (accepted && ["final", "void", "settled"].includes(state.status)) {
        const refund =
          state.voided ||
          (t.kind === "pool" && state.proposal?.outcomes[0] === "void");
        const result = e.poolQuote
          ? poolResult(
              e.poolQuote,
              refund,
              e.poolQuote.side === state.proposal?.outcomes[0],
            )
          : {
              gross: refund
                ? stake
                : ownerExample(
                    allocations.get(e.id) ?? 0,
                    e.userIds.length,
                    seat,
                  ),
              net: 0,
            };
        const credited = state.status === "settled";
        receipt = {
          ...receipt,
          gross: result.gross,
          net: result.gross - stake,
          score: t.kind === "competition" && !refund ? scoreOf(e, state) : null,
          outcome: state.proposal?.outcomes ?? null,
          status: credited
            ? refund
              ? "refunded"
              : result.gross === 0
                ? "lost"
                : "credited"
            : "final",
        };
      }
      updated.push(receipt);
    }
  }
  if (updated.length)
    await tx.query(
      `INSERT INTO consumer.practice_receipts(id,round_id,user_id,entry_id,receipt)
    SELECT (v->>'id')::uuid,$1,(v->>'ownerId')::uuid,(v->>'entryId')::uuid,v FROM jsonb_array_elements($2::jsonb) AS v
    ON CONFLICT(entry_id,user_id) DO UPDATE SET receipt=EXCLUDED.receipt`,
      [row.id, JSON.stringify(updated)],
    );
}
async function notice(tx: Tx, row: Row, event: string, message: string) {
  const recipients = [
    ...new Set(lockedEntries(row.state).flatMap((e) => e.userIds)),
  ].map((uid) => ({ id: randomUUID(), uid }));
  if (!recipients.length) return;
  await tx.query(
    `INSERT INTO consumer.inbox(id,user_id,group_id,fact_id,message)
    SELECT r.id,r.uid,$1,$2,$3 FROM jsonb_to_recordset($4::jsonb) AS r(id uuid,uid uuid)
    JOIN consumer.memberships m ON m.user_id=r.uid AND m.group_id=$1 AND m.active
    LEFT JOIN consumer.practice_preferences p ON p.user_id=r.uid
    LEFT JOIN consumer.account_preferences ap ON ap.user_id=r.uid
    WHERE p.notifications IS DISTINCT FROM false AND ap.notifications IS DISTINCT FROM false ON CONFLICT(user_id,fact_id) DO NOTHING`,
    [
      row.group_id,
      "practice:" + row.id + ":" + event,
      "Practice · " + message,
      JSON.stringify(recipients),
    ],
  );
}
export function practice(db: Database) {
  return {
    async discover(actor: Principal | null) {
      const rows = (
        await db.query<Row & { visibility: string; member: boolean }>(
          `SELECT r.*,g.visibility,EXISTS(SELECT 1 FROM consumer.memberships m WHERE m.group_id=g.id AND m.user_id=$1 AND m.active) AS member
        FROM consumer.practice_rounds r JOIN consumer.groups g ON g.id=r.group_id
        WHERE (g.visibility='public' AND r.state->'terms'->>'visibility'='open') OR EXISTS(SELECT 1 FROM consumer.memberships m WHERE m.group_id=g.id AND m.user_id=$1 AND m.active)
        ORDER BY r.created_at DESC LIMIT 100`,
          [actor?.userId ?? null],
        )
      ).rows;
      return rows.map(summary);
    },
    async list(actor: Principal, groupId: string) {
      return db.transaction(async (tx) => {
        // Public outsiders may discover only explicitly open summaries; private content remains scoped.
        await socialAccess.authorize(tx, actor, "group.read", groupId);
        const m = await first(
          tx,
          "SELECT 1 FROM consumer.memberships WHERE group_id=$1 AND user_id=$2 AND active",
          [groupId, actor.userId],
        );
        const rows = (
          await tx.query<Row>(
            "SELECT * FROM consumer.practice_rounds WHERE group_id=$1 ORDER BY created_at DESC LIMIT 100",
            [groupId],
          )
        ).rows;
        return rows
          .filter((r) => m || r.state.terms.visibility === "open")
          .map(summary);
      });
    },
    async create(actor: Principal, groupId: string, terms: PracticeTerms) {
      return db.transaction(async (tx) => {
        await socialAccess.authorize(tx, actor, "market.publish", groupId);
        await rate(tx, actor, "practice-create", 20);
        await checkTerms(tx, groupId, terms);
        const state: State = {
          terms,
          status: "open",
          entries: [],
          proposal: null,
          recused: false,
          objections: [],
          recap: [],
          voided: false,
        };
        const row = await first<Row>(
          tx,
          "INSERT INTO consumer.practice_rounds(id,group_id,created_by,state) VALUES($1,$2,$3,$4::jsonb) RETURNING *",
          [randomUUID(), groupId, actor.userId, JSON.stringify(state)],
        );
        return view(row!, actor, "host");
      });
    },
    async get(actor: Principal, id: string) {
      return db.transaction(async (tx) => {
        const { row, membership } = await roundContext(tx, actor, id);
        return view(row, actor, membership);
      });
    },
    async quote(actor: Principal, id: string, side: Answer, stake: 6 | 12) {
      return db.transaction(async (tx) => {
        const { row } = await roundContext(tx, actor, id);
        const s = row.state;
        checkOpen(s);
        if (s.terms.kind !== "pool")
          fail("INVALID_INPUT", "Choose a prediction pool.");
        assertEligible(s, [actor.userId]);
        await rate(tx, actor, "practice-quote", 60);
        const q: PracticeQuote = {
          id: randomUUID(),
          roundId: id,
          version: row.version,
          side,
          stake,
          ...poolExample(side, stake),
          asOf: new Date().toISOString(),
          expiresAt: minutes(5),
        };
        await tx.query(
          "INSERT INTO consumer.practice_quotes(id,round_id,user_id,quote,expires_at) VALUES($1,$2,$3,$4::jsonb,$5)",
          [q.id, id, actor.userId, JSON.stringify(q), q.expiresAt],
        );
        return q;
      });
    },
    async action(actor: Principal, id: string, action: PracticeAction) {
      return db.transaction(async (tx) => {
        const { row, membership } = await roundContext(tx, actor, id);
        const s = row.state,
          t = s.terms,
          manager = canManage(membership);
        await rate(tx, actor, "practice-action", 300);
        const requireHost = () => {
          if (!manager) fail("FORBIDDEN", "Host access required.");
        };
        switch (action.type) {
          case "commit-pool": {
            const existing = s.entries.find(
              (e) => e.poolQuote?.id === action.quoteId && belongs(e, actor),
            );
            if (existing) return view(row, actor, membership);
            checkOpen(s);
            if (t.kind !== "pool") fail("INVALID_INPUT", "Choose a pool.");
            assertEligible(s, [actor.userId]);
            if (activeEntries(s).length >= 50)
              fail("CONFLICT", "Practice pool is full.");
            const q = await first<{ quote: PracticeQuote; valid: boolean }>(
              tx,
              "SELECT quote,(NOT consumed AND expires_at>now()) AS valid FROM consumer.practice_quotes WHERE id=$1 AND round_id=$2 AND user_id=$3 FOR UPDATE",
              [action.quoteId, id, actor.userId],
            );
            if (!q?.valid)
              fail("EXPIRED", "Review expired. Request a fresh example.");
            if (q!.quote.version !== row.version)
              fail("CONFLICT", "Round changed. Review again.");
            await tx.query(
              "UPDATE consumer.practice_quotes SET consumed=true WHERE id=$1",
              [action.quoteId],
            );
            const me = await first<{ display_name: string }>(
              tx,
              "SELECT display_name FROM consumer.users WHERE id=$1",
              [actor.userId],
            );
            s.entries.push({
              id: randomUUID(),
              label: me!.display_name,
              userIds: [actor.userId],
              teamId: null,
              teamVersion: null,
              revision: 1,
              answers: [q!.quote.side],
              approvals: [actor.userId],
              status: "pending",
              poolQuote: q!.quote,
            });
            break;
          }
          case "confirm-pool": {
            const e = rosterEntry(s, actor, action.entryId);
            if (e.poolQuote && e.status === "confirmed")
              return view(row, actor, membership);
            checkOpen(s);
            if (!e.poolQuote || e.status !== "pending")
              fail("CONFLICT", "Entry cannot be confirmed.");
            e.status = "confirmed";
            break;
          }
          case "join-contest": {
            checkOpen(s);
            if (t.kind !== "competition")
              fail("INVALID_INPUT", "Choose a competition.");
            const old = activeEntries(s).find((e) => belongs(e, actor));
            if (old) return view(row, actor, membership);
            if (activeEntries(s).length >= 4)
              fail("CONFLICT", "Practice competition is full.");
            let users = [actor.userId],
              label = "",
              teamVersion: number | null = null;
            if (t.format === "team") {
              if (!action.teamId || !action.teamVersion)
                fail("INVALID_INPUT", "Choose a team and its roster.");
              const snap = await socialAccess.lockRoster(
                tx,
                actor,
                action.teamId!,
                action.teamVersion!,
              );
              if (snap.groupId !== row.group_id || snap.userIds.length > 2)
                fail(
                  "INVALID_INPUT",
                  "Practice teams require one or two members in this group.",
                );
              users = snap.userIds;
              teamVersion = snap.version;
              label = (await first<{ name: string }>(
                tx,
                "SELECT name FROM consumer.teams WHERE id=$1",
                [action.teamId],
              ))!.name;
            } else {
              if (action.teamId !== null || action.teamVersion !== null)
                fail("INVALID_INPUT", "This is an individual contest.");
              label = (await first<{ display_name: string }>(
                tx,
                "SELECT display_name FROM consumer.users WHERE id=$1",
                [actor.userId],
              ))!.display_name;
            }
            assertEligible(s, users);
            s.entries.push({
              id: randomUUID(),
              label,
              userIds: users,
              teamId: action.teamId,
              teamVersion,
              revision: 1,
              answers: [],
              approvals: [],
              status: "pending",
              poolQuote: null,
            });
            break;
          }
          case "answers":
          case "approve":
          case "lock": {
            checkOpen(s);
            const e = rosterEntry(s, actor, action.entryId);
            if (e.poolQuote || e.status !== "pending")
              fail("CONFLICT", "Answers are locked.");
            if (e.revision !== action.revision)
              fail("CONFLICT", "Answers changed. Refresh.");
            await checkRoster(tx, actor, row.group_id, e);
            if (action.type === "answers") {
              if (action.answers.length !== t.questions.length)
                fail("INVALID_INPUT", "Answer every question.");
              e.answers = action.answers;
              e.revision++;
              e.approvals = [];
            } else {
              if (e.answers.length !== t.questions.length)
                fail("INVALID_INPUT", "Review the complete answer set first.");
              if (action.type === "approve") {
                if (!e.approvals.includes(actor.userId))
                  e.approvals.push(actor.userId);
              } else {
                if (!e.userIds.every((u) => e.approvals.includes(u)))
                  fail(
                    "CONFLICT",
                    "All roster members must approve this revision.",
                  );
                e.status = "locked";
              }
            }
            break;
          }
          case "close": {
            requireHost();
            if (s.status !== "open") return view(row, actor, membership);
            for (const e of s.entries)
              if (e.status === "pending") e.status = "cancelled";
            const accepted = lockedEntries(s);
            s.voided =
              accepted.length < t.minimum ||
              (t.kind === "pool" &&
                (!accepted.some((e) => e.poolQuote?.side === "yes") ||
                  !accepted.some((e) => e.poolQuote?.side === "no")));
            s.status = s.voided ? "void" : "closed";
            await notice(
              tx,
              row,
              "close",
              s.voided
                ? "Round voided; example refunds are ready."
                : "Entries closed.",
            );
            break;
          }
          case "recuse": {
            if (
              s.status !== "closed" ||
              t.resolver !== "member" ||
              actor.userId !== t.resolverId ||
              s.recused
            )
              fail(
                "FORBIDDEN",
                "Primary resolver cannot recuse in this state.",
              );
            s.recused = true;
            break;
          }
          case "propose": {
            if (s.status !== "closed" || !mayPropose(s, actor, manager))
              fail(
                "FORBIDDEN",
                "Only the assigned resolver may propose after close.",
              );
            if (action.outcomes.length !== t.questions.length)
              fail("INVALID_INPUT", "Provide every result.");
            const objectionUntil = minutes(t.objectionHours * 60);
            s.proposal = {
              outcomes: action.outcomes,
              evidence: action.evidence,
              proposedAt: new Date().toISOString(),
              objectionUntil,
              reviewUntil: new Date(
                Date.parse(objectionUntil) + t.reviewHours * 3600000,
              ).toISOString(),
              objectionCount: 0,
              reviewed: false,
              recused: s.recused,
              reviewEvidence: null,
            };
            s.status = "provisional";
            await notice(
              tx,
              row,
              "proposal",
              "A provisional result was published.",
            );
            break;
          }
          case "object": {
            if (
              !["provisional", "disputed"].includes(s.status) ||
              !s.proposal ||
              s.proposal.reviewed ||
              dateReached(s.proposal.objectionUntil) ||
              !lockedEntries(s).some((e) => belongs(e, actor))
            )
              fail(
                "FORBIDDEN",
                "Only an accepted entrant may object in the objection window.",
              );
            if (s.objections.some((o) => o.userId === actor.userId))
              fail("CONFLICT", "You already submitted an objection.");
            s.objections.push({ userId: actor.userId, reason: action.reason });
            s.proposal!.objectionCount = s.objections.length;
            s.status = "disputed";
            await notice(
              tx,
              row,
              "dispute",
              "A result objection was recorded.",
            );
            break;
          }
          case "review": {
            if (
              s.status !== "disputed" ||
              !s.proposal ||
              !mayReview(s, actor, manager)
            )
              fail(
                "FORBIDDEN",
                "Only the independent reviewer may review a dispute.",
              );
            s.proposal!.reviewed = true;
            s.proposal!.reviewEvidence = action.evidence;
            if (action.decision === "void") {
              s.voided = true;
              s.status = "void";
            } else {
              s.voided = s.proposal!.outcomes.every((o) => o === "void");
              s.status = s.voided ? "void" : "final";
            }
            await notice(
              tx,
              row,
              "review",
              "The reviewer recorded a decision.",
            );
            break;
          }
          case "finalize": {
            if (
              s.status === "final" ||
              s.status === "void" ||
              s.status === "settled"
            )
              return view(row, actor, membership);
            if (
              s.status !== "provisional" ||
              !s.proposal ||
              !mayFinalize(s, actor, manager)
            )
              fail("FORBIDDEN", "This result is not ready for finalization.");
            // Explicit practice-only advance of the objection window, with no economic effect.
            s.voided = s.proposal!.outcomes.every((o) => o === "void");
            s.status = s.voided ? "void" : "final";
            await notice(tx, row, "final", "The example result is final.");
            break;
          }
          case "expire": {
            requireHost();
            if (s.status !== "closed" && s.status !== "disputed")
              fail(
                "CONFLICT",
                "Only unresolved or disputed rounds can simulate a missed deadline.",
              );
            s.voided = true;
            s.status = "void";
            await notice(
              tx,
              row,
              "expire",
              "Example resolution deadline missed; refund is ready.",
            );
            break;
          }
          case "credit": {
            requireHost();
            if (s.status === "settled") return view(row, actor, membership);
            if (!["final", "void"].includes(s.status))
              fail("CONFLICT", "Finalize the result or refund first.");
            s.status = "settled";
            await notice(
              tx,
              row,
              "credit",
              "An example receipt was finalized.",
            );
            break;
          }
          case "reason": {
            await rate(tx, actor, "practice-reason", 20);
            if (s.recap.length >= 100) fail("CONFLICT", "Recap is full.");
            const me = await first<{ display_name: string }>(
              tx,
              "SELECT display_name FROM consumer.users WHERE id=$1",
              [actor.userId],
            );
            s.recap.push({
              id: randomUUID(),
              userId: actor.userId,
              authorLabel: me!.display_name,
              reason: action.reason,
              reactions: [],
            });
            break;
          }
          case "react": {
            const r = s.recap.find((r) => r.id === action.recapId);
            if (!r) fail("NOT_FOUND", "Recap unavailable.");
            r!.reactions = r!.reactions.includes(actor.userId)
              ? r!.reactions.filter((uid) => uid !== actor.userId)
              : [...r!.reactions, actor.userId];
            break;
          }
        }
        row.version++;
        await tx.query(
          "UPDATE consumer.practice_rounds SET state=$2::jsonb,version=$3 WHERE id=$1",
          [id, JSON.stringify(s), row.version],
        );
        if (
          !["reason", "react", "recuse", "propose", "object"].includes(
            action.type,
          )
        )
          await syncReceipts(tx, row);
        return view(row, actor, membership);
      });
    },
    async receipts(actor: Principal) {
      return (
        await db.query<{ receipt: PracticeReceipt }>(
          "SELECT receipt FROM consumer.practice_receipts WHERE user_id=$1 ORDER BY receipt->>'createdAt' DESC LIMIT 200",
          [actor.userId],
        )
      ).rows.map((r) => r.receipt);
    },
    async preferences(actor: Principal) {
      return {
        notifications:
          (
            await first<{ notifications: boolean }>(
              db,
              "SELECT notifications FROM consumer.practice_preferences WHERE user_id=$1",
              [actor.userId],
            )
          )?.notifications ?? true,
      };
    },
    async setPreferences(actor: Principal, notifications: boolean) {
      await db.query(
        "INSERT INTO consumer.practice_preferences(user_id,notifications) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET notifications=EXCLUDED.notifications",
        [actor.userId, notifications],
      );
      return { notifications };
    },
  };
}
