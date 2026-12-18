import { acceptingEntries } from "@vertigo/consumer-contracts";
import { expect, it } from "vitest";
import { progress } from "./ticket-progress";
import type { SharedParlayWorkspace } from "@vertigo/consumer-contracts";

function view() {
  return {
    draft: { revision: 2 },
    review: { owners: [{ userId: "a" }, { userId: "b" }] },
    approvals: { a: "A", b: "B" },
    parlay: { status: "open", closeAt: new Date(10000).toISOString() },
    ticket: {
      canFund: true,
      owners: [
        { wallet: "A", share: "6000000", funded: true, payout: null },
        { wallet: "B", share: "4000000", funded: false, payout: null },
      ],
    },
  } as unknown as SharedParlayWorkspace;
}
it("separates approval, in-flight funding and confirmed contributions", () => {
  const w = view();
  expect(progress(w, "b", new Set(), 1)).toMatchObject({
    next: "fund",
    funded: "6000000",
    revision: 2,
  });
  expect(progress(w, "b", new Set(["b"]), 1).next).toBe("check");
  expect(progress(w, "b", new Set(), 10000).next).toBe("closed");
  delete w.approvals.b;
  expect(progress(w, "b", new Set(), 1).next).toBe("approve");
});
it("waits for a confirmed claim and distinguishes a loss", () => {
  const w = view(),
    owner = w.ticket!.owners[0]!;
  owner.payout = "12000000";
  expect(progress(w, "a", new Set()).owners[0]?.state).toBe("owed");
  owner.paid = true;
  expect(progress(w, "a", new Set()).owners[0]?.state).toBe("paid");
  owner.payout = "0";
  expect(progress(w, "a", new Set()).owners[0]?.state).toBe("lost");
  w.ticketConflict = true;
  expect(progress(w, "a", new Set()).next).toBe("resolve");
});

it("closes at the exact instant, including when the indexer still says open", () => {
  const closeAt = new Date(1000).toISOString();
  expect(acceptingEntries({ status: "open", closeAt }, 999)).toBe(true);
  expect(acceptingEntries({ status: "open", closeAt }, 1000)).toBe(false);
  expect(acceptingEntries({ status: "final", closeAt }, 999)).toBe(false);
});
