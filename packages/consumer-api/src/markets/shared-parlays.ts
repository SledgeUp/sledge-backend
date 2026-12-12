import type {
  Draft,
  Principal,
  SharedParlayAction,
  SharedParlayReview,
} from "@vertigo/consumer-contracts";
import type { Tx } from "../db";
import { sharedParlayReady, socialAccess, notifyMember } from "../social";
import { fail } from "./util";
import { picksToMask } from "./parlay-math";
import type { ChainEntry } from "./solana/chain";

type WorkspaceRow = {
  parlay_id: string;
  review_number: number;
  review: SharedParlayReview | null;
  approvals: Record<string, string>;
  entry_address: string | null;
};
type ParlayTerms = {
  id: string;
  group_id: string;
  close_at: Date;
  entry_fee: string;
  leg_count: number;
  legs_hash: string;
  max_team: number;
  confirmed_at: Date | null;
  cluster: string;
  program_id: string;
};
export function draftAudience(draft: Draft) {
  return [draft.ownerId, ...draft.collaboratorIds];
}
export function approvedReview(draft: Draft, workspace: WorkspaceRow) {
  const review = workspace.review;
  if (!review) return null;
  // A broadcast ticket retains its immutable review after membership changes.
  if (workspace.entry_address) return review;
  const ids = draftAudience(draft);
  return review.revision === draft.revision &&
    review.digest === draft.digest &&
    review.owners.length === ids.length &&
    review.owners.every(({ userId }, i) => userId === ids[i])
    ? review
    : null;
}
export function matchesEntry(
  entry: ChainEntry,
  parlayAddress: string,
  review: SharedParlayReview,
  approvals: Record<string, string>,
) {
  return (
    entry.contest === parlayAddress &&
    entry.label === review.label &&
    entry.leader === approvals[review.owners[0]!.userId] &&
    entry.picks === picksToMask(review.picks) &&
    entry.members.length === review.owners.length &&
    review.owners.every(
      ({ userId, share }, i) =>
        entry.members[i] === approvals[userId] && entry.shares[i] === share,
    )
  );
}
export async function readWorkspace(tx: Tx, actor: Principal, id: string) {
  if (!(await sharedParlayReady(tx)))
    fail("UNAVAILABLE", "Shared parlays are being enabled. Try again shortly.", { reason: "SHARED_PARLAYS_DISABLED" });
  const draft = await socialAccess.readDraft(tx, actor, id);
  const workspace =
    (
      await tx.query<WorkspaceRow>(
        "SELECT * FROM consumer.shared_parlay_workspaces WHERE draft_id=$1",
        [id],
      )
    ).rows[0] ?? null;
  return { draft, workspace };
}

function labelOf(name: string) {
  let label = "";
  for (const char of name) {
    if (Buffer.byteLength(label + char) > 32) break;
    label += char;
  }
  return label.trim() || "Shared ticket";
}

function openTerms(
  terms: ParlayTerms | undefined,
  draft: Draft,
  network: string,
  program: string,
) {
  if (
    !terms ||
    terms.group_id !== draft.groupId ||
    terms.cluster !== network ||
    terms.program_id !== program ||
    !terms.confirmed_at
  )
    return fail("NOT_FOUND", "Choose a confirmed parlay from this group.");
  if (new Date(terms.close_at).getTime() <= Date.now())
    fail("CONFLICT", "This parlay is closed for entries.");
  return terms;
}
async function getTerms(tx: Tx, id: string) {
  return (
    await tx.query<ParlayTerms>(
      "SELECT id,group_id,close_at,entry_fee::text,leg_count,legs_hash,max_team,confirmed_at,cluster,program_id FROM consumer.market_parlays WHERE id=$1",
      [id],
    )
  ).rows[0];
}

export async function changeWorkspace(
  tx: Tx,
  actor: Principal,
  id: string,
  action: SharedParlayAction,
  network: string,
  program: string,
) {
  const { draft, workspace } = await readWorkspace(tx, actor, id);
  const isOwner = draft.ownerId === actor.userId;
  if (workspace?.entry_address)
    fail("CONFLICT", "Funding has started. The approved slip is locked.");
  if (action.action === "choose") {
    if (!isOwner)
      fail("FORBIDDEN", "Only the slip creator can choose the parlay.");
    if (workspace) {
      if (workspace.parlay_id === action.parlayId) return;
      fail(
        "CONFLICT",
        "This slip already has a parlay. Start a new slip to choose another.",
      );
    }
    if (draft.picks.length)
      fail("CONFLICT", "Use a new shared slip for an on-chain parlay.");
    const terms = openTerms(
      await getTerms(tx, action.parlayId),
      draft,
      network,
      program,
    );
    if (terms.max_team < 2)
      fail("INVALID_INPUT", "This parlay only accepts solo tickets.");
    await tx.query(
      "INSERT INTO consumer.shared_parlay_workspaces(draft_id,parlay_id) VALUES($1,$2)",
      [id, action.parlayId],
    );
    return;
  }
  if (!workspace)
    return fail("CONFLICT", "Choose a parlay before editing the shared slip.");
  const terms = openTerms(
    await getTerms(tx, workspace.parlay_id),
    draft,
    network,
    program,
  );
  const sourceId = "sledge-parlay:" + terms.id;
  if (action.action === "pick") {
    if (action.index >= terms.leg_count)
      fail("INVALID_INPUT", "That leg is not part of this parlay.");
    const marketId = String(action.index);
    const picks = draft.picks
      .filter((p) => p.sourceId !== sourceId || p.marketId !== marketId)
      .map(({ contributorId: _, ...pick }) => pick);
    if (action.outcome !== null)
      picks.push({
        sourceId,
        marketId,
        criteriaVersion: terms.legs_hash,
        outcomeId: action.outcome,
      });
    await socialAccess.reviseDraft(tx, actor, id, action.revision, picks);
    return;
  }
  if (action.reviewNumber !== workspace.review_number)
    fail("CONFLICT", "This review changed. Reload to see the latest slip.");
  if (action.action === "review") {
    if (!isOwner)
      fail("FORBIDDEN", "Only the slip creator can send it for approval.");
    if (action.revision !== draft.revision)
      fail("CONFLICT", "This slip changed. Reload before starting a review.");
    const ids = draftAudience(draft);
    if (ids.length < 2 || ids.length > terms.max_team)
      fail(
        "INVALID_INPUT",
        `Invite between 1 and ${terms.max_team - 1} co-owners.`,
      );
    // Group membership updates acquire the group lock before the draft lock.
    const active = (
      await tx.query(
        "SELECT 1 FROM consumer.memberships WHERE group_id=$1 AND active AND user_id=ANY($2::uuid[])",
        [draft.groupId, ids],
      )
    ).rows.length;
    if (active !== ids.length)
      fail("CONFLICT", "A co-owner left this group. Review the participants.");
    const byUser = new Map(
      action.shares.map((owner) => [owner.userId, owner.share]),
    );
    if (
      action.shares.length !== ids.length ||
      byUser.size !== ids.length ||
      ids.some((userId) => !byUser.has(userId))
    )
      fail("INVALID_INPUT", "Set exactly one share for each co-owner.");
    const owners = ids.map((userId) => ({
      userId,
      share: byUser.get(userId)!,
    }));
    if (
      owners.reduce((total, owner) => total + BigInt(owner.share), 0n) !==
      BigInt(terms.entry_fee)
    )
      fail("INVALID_INPUT", "The shares must add up to the ticket price.");
    const picks = Array.from(
      { length: terms.leg_count },
      (_, index) =>
        draft.picks.find(
          (p) =>
            p.sourceId === sourceId &&
            p.marketId === String(index) &&
            p.criteriaVersion === terms.legs_hash &&
            ids.includes(p.contributorId),
        )?.outcomeId,
    );
    if (draft.picks.length !== terms.leg_count || picks.some((p) => !p))
      fail(
        "INVALID_INPUT",
        "Pick Yes or No on every leg before sending for approval.",
      );
    const review: SharedParlayReview = {
      revision: draft.revision,
      digest: draft.digest,
      picks: picks as SharedParlayReview["picks"],
      owners,
      label: labelOf(draft.name),
    };
    await tx.query(
      "UPDATE consumer.shared_parlay_workspaces SET review_number=review_number+1,review=$2::jsonb,approvals='{}'::jsonb WHERE draft_id=$1",
      [id, JSON.stringify(review)],
    );
    for (const userId of draft.collaboratorIds)
      await notifyMember(tx, {
        userId,
        groupId: draft.groupId,
        factId: `shared-parlay:${id}:${workspace.review_number + 1}`,
        message: `${draft.name} is ready for your approval.`,
      });
    return;
  }
  if (
    !approvedReview(draft, workspace)?.owners.some(
      (o) => o.userId === actor.userId,
    )
  )
    fail(
      "CONFLICT",
      "The picks or participants changed. Ask the creator to send a new review.",
    );
  const approvals = { ...workspace.approvals };
  if (action.action === "approve") {
    await socialAccess.authorizeWallet(tx, actor, {
      namespace: "solana",
      network,
      address: action.wallet.address,
    });
    if (action.wallet.network !== network)
      fail("INVALID_INPUT", "Choose a wallet on this parlay's network.");
    approvals[actor.userId] = action.wallet.address;
  } else delete approvals[actor.userId];
  await tx.query(
    "UPDATE consumer.shared_parlay_workspaces SET approvals=$2::jsonb WHERE draft_id=$1",
    [id, JSON.stringify(approvals)],
  );
}
