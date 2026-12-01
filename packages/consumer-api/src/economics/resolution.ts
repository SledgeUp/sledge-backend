// Engineer A: one resolution state machine for native pools and competitions.
// open -> closed -> provisional (objection window) -> [disputed -> reviewer] -> final -> settled/refunded.
// Every transition reads the database clock, never the scheduler's.
import type { EconProposal, EconState, Principal, ResolutionAction } from "@vertigo/consumer-contracts";
import type { Tx } from "../db";
import { fail } from "./ledger";

export type Resolvable = {
  id: string;
  group_id: string;
  creator_id: string;
  resolver_id: string;
  reviewer_id: string | null;
  state: EconState;
  close_at: Date;
  determination_at: Date;
  proposal: EconProposal | null;
  terms: { objectionMinutes: number; reviewMinutes: number };
};
export type Outcomes = ("yes" | "no" | "void")[];

export async function dbNow(tx: Tx): Promise<Date> {
  return new Date((await tx.query<{ now: Date }>("SELECT now() AS now")).rows[0]!.now);
}

/** The named reviewer, or any other active owner/host when none was named. Never the resolver. */
export async function isReviewer(tx: Tx, row: Resolvable, userId: string): Promise<boolean> {
  if (userId === row.resolver_id) return false;
  if (row.reviewer_id) return row.reviewer_id === userId;
  const r = await tx.query(
    `SELECT 1 FROM consumer.memberships WHERE group_id=$1 AND user_id=$2 AND active AND role IN ('owner','host')`,
    [row.group_id, userId],
  );
  return r.rows.length > 0;
}

/**
 * Apply a resolution action. Returns the new state, proposal and (when final) the outcomes; the
 * caller persists them and settles in the same transaction.
 */
export async function resolve(
  tx: Tx,
  row: Resolvable,
  actor: Principal | null,
  action: ResolutionAction,
  ctx: { questions: number; isParticipant: (userId: string) => Promise<boolean> },
): Promise<{ state: EconState; proposal: EconProposal | null; final: Outcomes | null }> {
  const now = await dbNow(tx);
  let state = row.state;
  if (state === "open" && now >= row.close_at) state = "closed";
  const proposal = row.proposal ? { ...row.proposal, objections: [...row.proposal.objections] } : null;
  switch (action.type) {
    case "close":
      if (state !== "closed") fail("CONFLICT", "Entries are still open.");
      return { state, proposal, final: null };
    case "propose": {
      if (state !== "closed") fail("CONFLICT", state === "open" ? "Entries are still open." : "A result was already proposed.");
      if (!actor || actor.userId !== row.resolver_id) fail("FORBIDDEN", "Only the named resolver can propose the result.");
      if (action.outcomes.length !== ctx.questions) fail("INVALID_INPUT", `Provide ${ctx.questions} result(s).`);
      const until = new Date(now.getTime() + row.terms.objectionMinutes * 60_000);
      return {
        state: "provisional",
        proposal: {
          outcomes: action.outcomes,
          evidence: action.evidence,
          proposedBy: actor!.userId,
          proposedAt: now.toISOString(),
          objectionUntil: until.toISOString(),
          objections: [],
          review: null,
        },
        final: null,
      };
    }
    case "object": {
      if (state !== "provisional" || !proposal) fail("CONFLICT", "There is no result to object to.");
      if (now >= new Date(proposal!.objectionUntil)) fail("EXPIRED", "The objection window has closed.");
      if (!actor || actor.userId === row.resolver_id || !(await ctx.isParticipant(actor.userId)))
        fail("FORBIDDEN", "Only participants can object.");
      proposal!.objections.push({ by: actor!.userId, reason: action.reason, at: now.toISOString() });
      return { state: "disputed", proposal, final: null };
    }
    case "review": {
      if (state !== "disputed" || !proposal) fail("CONFLICT", "Nothing is under review.");
      if (!actor || !(await isReviewer(tx, row, actor.userId))) fail("FORBIDDEN", "Only the independent reviewer can decide.");
      proposal!.review = { by: actor!.userId, decision: action.decision, evidence: action.evidence, at: now.toISOString() };
      const final: Outcomes = action.decision === "uphold" ? proposal!.outcomes : proposal!.outcomes.map(() => "void");
      return { state: "final", proposal, final };
    }
    case "finalize": {
      if (state === "provisional" && proposal && now >= new Date(proposal.objectionUntil))
        return { state: "final", proposal, final: proposal.outcomes };
      const silentUntil = new Date(row.determination_at.getTime() + row.terms.reviewMinutes * 60_000);
      if ((state === "closed" || state === "disputed") && now > silentUntil)
        // Resolver or reviewer never acted: void and refund rather than guess.
        return { state: "final", proposal, final: Array.from({ length: ctx.questions }, () => "void") };
      return fail("CONFLICT", "Nothing can be finalized yet.");
    }
  }
}
