import type { SharedParlayWorkspace } from "@vertigo/consumer-contracts";

type Snapshot = NonNullable<SharedParlayWorkspace["progress"]>;
export function progress(
  w: SharedParlayWorkspace,
  viewer: string,
  checking: Set<string>,
  now = Date.now(),
): Snapshot {
  const { parlay, review, approvals, ticket, draft } = w;
  const open =
    !!parlay && parlay.status === "open" && Date.parse(parlay.closeAt) > now;
  let funded = 0n;
  const owners = (review?.owners ?? []).map(
    ({ userId }): Snapshot["owners"][number] => {
      const wallet = approvals[userId];
      const share = wallet
        ? ticket?.owners.find((o) => o.wallet === wallet)
        : undefined;
      if (share?.funded) funded += BigInt(share.share);
      const state = share?.funded
        ? share.payout === null
          ? "funded"
          : BigInt(share.payout) === 0n
            ? "lost"
            : share.paid
              ? "paid"
              : "owed"
        : checking.has(userId)
          ? "checking"
          : !open
            ? "missed"
            : !wallet
              ? "review"
              : ticket
                ? "unfunded"
                : "approved";
      return { userId, state };
    },
  );
  const me = owners.find((o) => o.userId === viewer)?.state;
  const next = w.ticketConflict
    ? "resolve"
    : checking.has(viewer)
      ? "check"
      : !parlay
        ? "choose"
        : me === "lost" || me === "paid" || me === "owed"
          ? "receipt"
          : !open
            ? "closed"
            : !review
              ? "review"
              : me === "review"
                ? "approve"
                : w.canLaunch
                  ? "launch"
                  : me === "unfunded" && ticket?.canFund
                    ? "fund"
                    : "wait";
  return {
    revision: draft.revision,
    funded: String(funded),
    owners,
    next,
    asOf: new Date(now).toISOString(),
  };
}
