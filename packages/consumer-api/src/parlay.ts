import { createHash, randomUUID } from "node:crypto";
import {
  ConsumerError,
  type Catalog,
  type CatalogItem,
  type Draft,
  type Principal,
  type ParlayAction,
  type ParlayCapability,
  type ParlayChoice,
  type ParlayLeg,
  type ParlayQuote,
  type ParlayReceipt,
  type ParlayReceiptAction,
  type ParlayReview,
  type ParlayWorkspace,
  type PracticeTerms,
} from "@vertigo/consumer-contracts";
import type { Database, Tx } from "./db";
import { rate, socialAccess } from "./social";

// Explicit example vectors, not market odds or a real balance/reservation.
const vectors = {
  10: { full: 20, partialCost: 5, partialGross: 10 },
  20: { full: 40, partialCost: 10, partialGross: 20 },
} as const;
const fixtureResults: Record<string, "yes" | "no" | "void"> = {
  "cricket-180": "yes",
  "cricket-wickets": "no",
  "football-score": "yes",
  "football-goals": "no",
  "film-pick": "yes",
  "tech-launch": "void",
};
type Choice = Omit<ParlayChoice, "progress"> & {
  budget: 10 | 20 | null;
  allowPartial: boolean;
  shareProgress: boolean;
  consent: string | null;
};
type State = {
  title: string;
  groupId: string;
  ownerId: string;
  revision: number;
  digest: string;
  legs: ParlayLeg[];
  expiresAt: string;
  status: "collecting" | "locked" | "cancelled";
  participants: Choice[];
  outcomes: ("yes" | "no" | "void")[] | null;
};
type Row = { id: string; draft_id: string; version: number; state: State };
type ReceiptRow = { user_id: string; receipt: ParlayReceipt };
function fail(
  code: ConstructorParameters<typeof ConsumerError>[0],
  message: string,
): never {
  throw new ConsumerError(code, message);
}
const first = async <T extends Record<string, unknown>>(
  tx: Tx,
  sql: string,
  args: unknown[] = [],
) => (await tx.query<T>(sql, args)).rows[0];
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const members = (draft: Draft) =>
  [draft.ownerId, ...draft.collaboratorIds].sort();
const expired = (s: State) => Date.parse(s.expiresAt) <= Date.now();
const matches = (s: State, d: Draft) =>
  s.revision === d.revision &&
  s.digest === d.digest &&
  JSON.stringify(s.participants.map((p) => p.userId).sort()) ===
    JSON.stringify(members(d));
function assess(
  draft: Draft,
  catalog: Catalog,
): { capability: ParlayCapability; legs: ParlayLeg[] } {
  const unavailable = (reason: string) => ({
    capability: { supported: false, reason, mode: "read-only" as const },
    legs: [],
  });
  if (!draft.picks.length) return unavailable("Add at least one selection.");
  if (draft.picks.length > 8)
    return unavailable(
      "Practice execution supports at most eight selections. The draft can still be saved.",
    );
  if (new Set(draft.picks.map((p) => p.sourceId)).size !== 1)
    return unavailable(
      "Mixed sources cannot be executed as one position. Keep this as a shared draft.",
    );
  if (draft.picks.some((p) => p.sourceId === "vertigo-native-practice"))
    return unavailable(
      "Custom pools settle independently. These picks can be shared but cannot be executed together as a parlay.",
    );
  if (draft.picks.some((p) => !members(draft).includes(p.contributorId)))
    return unavailable(
      "Remove selections belonging to former collaborators before reviewing.",
    );
  const legs: ParlayLeg[] = [];
  for (const p of draft.picks) {
    const market = catalog.items.find(
      (m) =>
        m.id === p.marketId &&
        m.sourceId === p.sourceId &&
        m.criteriaVersion === p.criteriaVersion,
    );
    if (
      !market ||
      market.status !== "open" ||
      Date.parse(market.closeAt) <= Date.now()
    )
      return unavailable(
        "A selection is unavailable, closed or its criteria changed. Refresh the draft.",
      );
    legs.push({ ...p, market });
  }
  if (catalog.freshness === "stale")
    return unavailable(
      "The source catalog is stale. Refresh before reviewing.",
    );
  if (
    catalog.provenance !== "fixture" ||
    legs.some(
      (l) =>
        l.sourceId !== "vertigo-fixture" ||
        l.market.provenance !== "fixture" ||
        !(l.marketId in fixtureResults),
    )
  )
    return unavailable(
      "No executable provider is connected. These markets are read-only.",
    );
  return {
    capability: {
      supported: true,
      mode: "individual-fixture",
      reason:
        "Practice only: each participant rehearses a separate, individually owned ticket. No joint position or actual order.",
    },
    legs,
  };
}
function quote(row: Row, c: Choice): ParlayQuote | null {
  if (c.choice !== "participant" || !c.budget) return null;
  const v = vectors[c.budget];
  const terms = {
    budget: c.budget,
    fee: 0 as const,
    grossIfCorrect: v.full,
    partialCost: c.allowPartial ? v.partialCost : null,
    partialGrossIfCorrect: c.allowPartial ? v.partialGross : null,
    maximumLoss: c.budget,
    expiresAt: row.state.expiresAt,
  };
  return {
    ...terms,
    digest: hash([
      "b3-fixture-1",
      row.id,
      row.state.digest,
      row.state.participants.map((x) => [x.userId, x.choice]),
      c.userId,
      terms,
    ]),
  };
}
function clearApprovals(s: State) {
  for (const p of s.participants) {
    p.approval = "pending";
    p.consent = null;
  }
}
function status(row: Row, d: Draft): ParlayReview["status"] {
  if (row.state.status !== "collecting") return row.state.status;
  if (!matches(row.state, d)) return "stale";
  if (expired(row.state)) return "expired";
  return "collecting";
}
const latest = (tx: Tx, draftId: string) =>
  first<Row>(
    tx,
    "SELECT * FROM consumer.parlay_reviews WHERE draft_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE",
    [draftId],
  );
const receipts = async (tx: Tx, id: string) =>
  (
    await tx.query<ReceiptRow>(
      "SELECT user_id,receipt FROM consumer.parlay_receipts WHERE review_id=$1",
      [id],
    )
  ).rows;
async function view(
  tx: Tx,
  row: Row,
  d: Draft,
  actor: Principal,
): Promise<ParlayReview> {
  const records = await receipts(tx, row.id),
    s = row.state;
  const me = s.participants.find((p) => p.userId === actor.userId);
  return {
    id: row.id,
    draftId: row.draft_id,
    revision: s.revision,
    digest: s.digest,
    version: row.version,
    expiresAt: s.expiresAt,
    status: status(row, d),
    legs: s.legs,
    outcomes: s.outcomes,
    myQuote: me ? quote(row, me) : null,
    myShareProgress: me?.shareProgress ?? false,
    myReceipt: records.find((r) => r.user_id === actor.userId)?.receipt ?? null,
    participants: s.participants.map((p) => ({
      userId: p.userId,
      choice: p.choice,
      approval: p.approval,
      progress:
        p.userId === actor.userId ||
        (p.shareProgress && members(d).includes(p.userId))
          ? (records.find((r) => r.user_id === p.userId)?.receipt.status ??
            null)
          : null,
    })),
  };
}
async function save(tx: Tx, row: Row) {
  row.version++;
  await tx.query(
    "UPDATE consumer.parlay_reviews SET version=$2,state=$3::jsonb WHERE id=$1",
    [row.id, row.version, JSON.stringify(row.state)],
  );
}
async function notify(tx: Tx, row: Row, event: string, message: string) {
  const ids = row.state.participants.map((p) => ({
    id: randomUUID(),
    uid: p.userId,
  }));
  await tx.query(
    `INSERT INTO consumer.inbox(id,user_id,group_id,fact_id,message)
    SELECT r.id,r.uid,$1,$2,$3 FROM jsonb_to_recordset($4::jsonb) AS r(id uuid,uid uuid)
    JOIN consumer.memberships m ON m.group_id=$1 AND m.user_id=r.uid AND m.active
    LEFT JOIN consumer.practice_preferences p ON p.user_id=r.uid
    LEFT JOIN consumer.account_preferences ap ON ap.user_id=r.uid
    WHERE p.notifications IS DISTINCT FROM false AND ap.notifications IS DISTINCT FROM false ON CONFLICT(user_id,fact_id) DO NOTHING`,
    [
      row.state.groupId,
      "parlay:" + row.id + ":" + event,
      "Practice · " + message,
      JSON.stringify(ids),
    ],
  );
}
function finishReceipt(r: ParlayReceipt, outcomes: State["outcomes"]) {
  if (!outcomes || !["filled", "partial"].includes(r.status)) return;
  r.outcomes = outcomes;
  const refund = outcomes.includes("void");
  const won = outcomes.every((o, i) => o === r.legs[i]?.outcomeId);
  r.gross = refund
    ? r.actualCost!
    : won
      ? r.status === "partial"
        ? r.quote.partialGrossIfCorrect!
        : r.quote.grossIfCorrect
      : 0;
  r.net = r.gross - r.actualCost!;
  r.status = refund ? "refunded" : won ? "settled" : "lost";
}
async function saveReceipt(tx: Tx, r: ParlayReceipt) {
  r.updatedAt = new Date().toISOString();
  await tx.query(
    "UPDATE consumer.parlay_receipts SET receipt=$2::jsonb WHERE id=$1",
    [r.id, JSON.stringify(r)],
  );
}
async function currentDraft(tx: Tx, actor: Principal, id: string) {
  // Always lock the B1 group then B1 draft, then review, then receipt.
  const ref = await first<{ revision: number }>(
    tx,
    "SELECT revision FROM consumer.drafts WHERE id=$1",
    [id],
  );
  if (!ref) fail("NOT_FOUND", "Draft not found.");
  return socialAccess.lockDraft(tx, actor, id, ref.revision);
}
async function nativeMarkets(tx: Tx, draft: Draft): Promise<CatalogItem[]> {
  // Called only after the same transaction authorized access to this draft's group.
  const rows = (
    await tx.query<{
      id: string;
      state: { terms: PracticeTerms; status: string };
    }>(
      "SELECT id,state FROM consumer.practice_rounds WHERE group_id=$1 AND state->'terms'->>'kind'='pool' ORDER BY created_at DESC LIMIT 100",
      [draft.groupId],
    )
  ).rows;
  return rows.map(({ id, state }) => {
    const t = state.terms,
      q = t.questions[0]!;
    return {
      id,
      sourceId: "vertigo-native-practice",
      sourceLabel: "Group pool · practice",
      criteriaVersion: "1",
      title: q.title,
      category: t.category,
      description: `YES: ${q.yesCriteria}\nNO: ${q.noCriteria}\nSource: ${q.source}`,
      status:
        state.status === "open" && Date.parse(t.closeAt) > Date.now()
          ? "open"
          : "closed",
      provenance: "fixture",
      closeAt: t.closeAt,
    };
  });
}
export function parlayPractice(db: Database) {
  return {
    async read(
      actor: Principal,
      id: string,
      catalog: Catalog,
    ): Promise<ParlayWorkspace> {
      return db.transaction(async (tx) => {
        const d = await currentDraft(tx, actor, id);
        const row = await latest(tx, id);
        return {
          draft: d,
          nativeMarkets: await nativeMarkets(tx, d),
          capability: assess(d, catalog).capability,
          review: row?.state.participants.some((p) => p.userId === actor.userId)
            ? await view(tx, row, d, actor)
            : null,
        };
      });
    },
    async act(
      actor: Principal,
      id: string,
      action: ParlayAction,
      catalog: Catalog,
    ): Promise<ParlayWorkspace> {
      return db.transaction(async (tx) => {
        const d = await currentDraft(tx, actor, id),
          evaluation = assess(d, catalog),
          owner = d.ownerId === actor.userId;
        let row = await latest(tx, id);
        const result = async (r: Row) => ({
          draft: d,
          nativeMarkets: await nativeMarkets(tx, d),
          capability: evaluation.capability,
          review: await view(tx, r, d, actor),
        });
        if (action.type === "start") {
          if (!owner)
            fail("FORBIDDEN", "Only the draft creator can start a review.");
          if (d.revision !== action.revision)
            fail("CONFLICT", "Draft changed. Refresh first.");
          if (
            row &&
            (status(row, d) === "collecting" || row.state.status === "locked")
          )
            return result(row);
          if (!evaluation.capability.supported)
            fail("INVALID_INPUT", evaluation.capability.reason);
          if (members(d).length > 32)
            fail("INVALID_INPUT", "Practice supports up to 32 contributors.");
          await rate(tx, actor, "parlay-review", 30);
          const state: State = {
            title: d.name,
            groupId: d.groupId,
            ownerId: d.ownerId,
            revision: d.revision,
            digest: d.digest,
            legs: evaluation.legs,
            status: "collecting",
            outcomes: null,
            expiresAt: new Date(
              Math.min(
                Date.now() + 20 * 60_000,
                ...evaluation.legs.map((l) => Date.parse(l.market.closeAt)),
              ),
            ).toISOString(),
            participants: members(d).map((userId) => ({
              userId,
              choice: "undecided",
              approval: "pending",
              budget: null,
              allowPartial: false,
              shareProgress: false,
              consent: null,
            })),
          };
          row = { id: randomUUID(), draft_id: id, version: 1, state };
          await tx.query(
            "INSERT INTO consumer.parlay_reviews(id,draft_id,state) VALUES($1,$2,$3::jsonb)",
            [row.id, id, JSON.stringify(state)],
          );
          await notify(tx, row, "review", "A shared slip is ready for review.");
          return result(row);
        }
        if (!row || row.id !== action.reviewId)
          fail("CONFLICT", "Review changed. Refresh first.");
        const s = row.state,
          me = s.participants.find((p) => p.userId === actor.userId);
        if (!me) fail("FORBIDDEN", "You are not part of this review.");
        if (action.type === "prepare") {
          const existing = (await receipts(tx, row.id)).find(
            (r) => r.user_id === actor.userId,
          );
          if (existing) return result(row);
        }
        if (row.version !== action.version)
          fail("CONFLICT", "Review changed. Refresh before confirming.");
        if (action.type === "share") {
          me.shareProgress = action.shareProgress;
          await save(tx, row);
          return result(row);
        }
        if (action.type === "results") {
          if (!owner || s.status !== "locked")
            fail(
              "FORBIDDEN",
              "Only the creator can publish the fixed practice result after lock.",
            );
          if (s.outcomes) return result(row);
          // Ending the simulated event also ends new submissions; already-submitted orders still reconcile.
          s.outcomes = s.legs.map((l) => fixtureResults[l.marketId]!);
          for (const { receipt: r } of await receipts(tx, row.id)) {
            if (r.status === "reserved") {
              r.status = "cancelled";
              r.actualCost = 0;
              r.gross = 0;
              r.net = 0;
            }
            finishReceipt(r, s.outcomes);
            await saveReceipt(tx, r);
          }
          await save(tx, row);
          await notify(
            tx,
            row,
            "result",
            "The sample slip results are available.",
          );
          return result(row);
        }
        if (action.type === "prepare") {
          if (
            s.status !== "locked" ||
            s.outcomes ||
            expired(s) ||
            !evaluation.capability.supported
          )
            fail("EXPIRED", "This review cannot accept another ticket.");
          const q = quote(row, me);
          if (!q || me.approval !== "approved" || me.consent !== q.digest)
            fail("FORBIDDEN", "Approve your own quote first.");
          const now = new Date().toISOString();
          const r: ParlayReceipt = {
            id: randomUUID(),
            reviewId: row.id,
            draftId: id,
            groupId: d.groupId,
            title: s.title,
            revision: s.revision,
            digest: s.digest,
            legs: s.legs,
            quote: q,
            status: "reserved",
            scenario: null,
            actualCost: null,
            gross: null,
            net: null,
            fee: 0,
            outcomes: null,
            createdAt: now,
            updatedAt: now,
            provenance: "fixture",
            ownership: "individual",
          };
          await tx.query(
            "INSERT INTO consumer.parlay_receipts(id,review_id,user_id,receipt) VALUES($1,$2,$3,$4::jsonb)",
            [r.id, row.id, actor.userId, JSON.stringify(r)],
          );
          return result(row);
        }
        if (s.status !== "collecting")
          fail("CONFLICT", "The review is no longer editable.");
        if (action.type === "cancel") {
          if (!owner)
            fail("FORBIDDEN", "Only the creator can cancel a review.");
          s.status = "cancelled";
          clearApprovals(s);
        } else {
          if (
            status(row, d) !== "collecting" ||
            !evaluation.capability.supported
          )
            fail(
              "EXPIRED",
              "The review is stale or expired. Start another review.",
            );
          if (action.type === "choose") {
            if ((action.choice === "participant") !== (action.budget !== null))
              fail(
                "INVALID_INPUT",
                "Choose a sample budget only when participating.",
              );
            me.choice = action.choice;
            me.budget = action.budget;
            me.allowPartial =
              action.choice === "participant" && action.allowPartial;
            me.shareProgress = action.shareProgress;
            clearApprovals(s);
          } else if (action.type === "approve") {
            if (s.participants.some((p) => p.choice === "undecided"))
              fail(
                "CONFLICT",
                "Everyone must choose participant or observer first.",
              );
            const q = quote(row, me);
            if (!q) fail("INVALID_INPUT", "Observers do not approve tickets.");
            if (q.digest !== action.quoteDigest)
              fail("CONFLICT", "The quoted terms changed. Review again.");
            me.approval = "approved";
            me.consent = q.digest;
          } else if (action.type === "reject" || action.type === "withdraw") {
            me.approval = action.type === "reject" ? "rejected" : "pending";
            me.consent = null;
          } else if (action.type === "lock") {
            if (!owner)
              fail("FORBIDDEN", "Only the creator can lock the shared review.");
            const payers = s.participants.filter(
              (p) => p.choice === "participant",
            );
            if (
              !payers.length ||
              s.participants.some((p) => p.choice === "undecided") ||
              payers.some(
                (p) =>
                  p.approval !== "approved" ||
                  p.consent !== quote(row!, p)?.digest,
              )
            )
              fail(
                "CONFLICT",
                "Every participant must approve their exact quote before locking.",
              );
            s.status = "locked";
          } else fail("INVALID_INPUT", "Unsupported review action.");
        }
        await save(tx, row);
        if (action.type === "lock")
          await notify(
            tx,
            row,
            "locked",
            "The sample review is locked. Each participant can prepare their own ticket.",
          );
        return result(row);
      });
    },
    async listReceipts(actor: Principal): Promise<ParlayReceipt[]> {
      return (
        await db.query<{ receipt: ParlayReceipt }>(
          "SELECT receipt FROM consumer.parlay_receipts WHERE user_id=$1 ORDER BY receipt->>'createdAt' DESC LIMIT 100",
          [actor.userId],
        )
      ).rows.map((r) => r.receipt);
    },
    async receiptAction(
      actor: Principal,
      id: string,
      action: ParlayReceiptAction,
    ): Promise<ParlayReceipt> {
      return db.transaction(async (tx) => {
        // Recovery is personal, including after removal. It never opens private group content.
        const ref = await first<{
          review_id: string;
          group_id: string;
          draft_id: string;
        }>(
          tx,
          `SELECT r.review_id,d.group_id,d.id AS draft_id FROM consumer.parlay_receipts r
          JOIN consumer.parlay_reviews p ON p.id=r.review_id JOIN consumer.drafts d ON d.id=p.draft_id WHERE r.id=$1 AND r.user_id=$2`,
          [id, actor.userId],
        );
        if (!ref) fail("NOT_FOUND", "Receipt not found.");
        await tx.query(
          "SELECT id FROM consumer.groups WHERE id=$1 FOR UPDATE",
          [ref.group_id],
        );
        await tx.query(
          "SELECT id FROM consumer.drafts WHERE id=$1 FOR UPDATE",
          [ref.draft_id],
        );
        const row = await first<Row>(
          tx,
          "SELECT * FROM consumer.parlay_reviews WHERE id=$1 FOR UPDATE",
          [ref.review_id],
        );
        const found = await first<{ receipt: ParlayReceipt }>(
          tx,
          "SELECT receipt FROM consumer.parlay_receipts WHERE id=$1 AND user_id=$2 FOR UPDATE",
          [id, actor.userId],
        );
        if (!row || !found) fail("NOT_FOUND", "Receipt missing.");
        const s = row.state,
          r = found.receipt;
        if (action.type === "submit") {
          if (r.status !== "reserved") return r; // retry returns the same receipt, never a second ticket
          await socialAccess.lockDraft(tx, actor, ref.draft_id, s.revision);
          if (s.status !== "locked" || s.outcomes || expired(s))
            fail(
              "EXPIRED",
              "The sample quote expired. Cancel the unsubmitted ticket.",
            );
          if (action.scenario === "partial" && r.quote.partialCost === null)
            fail(
              "INVALID_INPUT",
              "Partial fill is outside your approved terms.",
            );
          r.scenario = action.scenario;
          r.status = action.scenario === "unknown" ? "unknown" : "submitted";
        } else if (action.type === "cancel") {
          if (r.status === "cancelled") return r;
          if (r.status !== "reserved")
            fail(
              "CONFLICT",
              "A submitted or unknown ticket cannot be cancelled or refunded by this action.",
            );
          r.status = "cancelled";
          r.actualCost = 0;
          r.gross = 0;
          r.net = 0;
        } else {
          if (r.status === "reserved" && (expired(s) || s.outcomes)) {
            r.status = "cancelled";
            r.actualCost = 0;
            r.gross = 0;
            r.net = 0;
          }
          if (r.status === "submitted" || r.status === "unknown") {
            if (r.scenario === "no-fill") {
              r.status = "no-fill";
              r.actualCost = 0;
              r.gross = 0;
              r.net = 0;
            } else if (r.scenario === "partial") {
              r.status = "partial";
              r.actualCost = r.quote.partialCost!;
            } else {
              r.status = "filled";
              r.actualCost = r.quote.budget;
            }
          }
          finishReceipt(r, s.outcomes);
        }
        await saveReceipt(tx, r);
        return r;
      });
    },
  };
}
