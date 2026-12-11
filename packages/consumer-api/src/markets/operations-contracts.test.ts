import { describe, expect, it } from "vitest";
import { PublicKey } from "@solana/web3.js";
import {
  chainTxNextAction,
  chainTxStatuses,
  ConsumerError,
  hostQueueStates,
  operationsFixtures as f,
} from "@vertigo/consumer-contracts";

const base58 = /^[1-9A-HJ-NP-Za-km-z]+$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe("operations contract fixtures", () => {
  it("covers every transaction status with the agreed next action", () => {
    for (const status of chainTxStatuses) {
      const t = f.transactionFixtures[status];
      expect(t.status).toBe(status);
      expect(t.nextAction).toBe(chainTxNextAction(status));
      expect(t.message.length).toBeGreaterThan(0);
      // Only statuses that wait carry a time to check again.
      expect(t.checkAfter === null).toBe(t.nextAction !== "wait");
      // A receipt exists only once recorded; nothing final-and-failed claims confirmation.
      expect(t.receiptId !== null).toBe(status === "recorded");
      if (status === "failed" || status === "expired") expect(t.confirmedAt).toBeNull();
      expect(t.operationId).toMatch(uuid);
      // The resumable transaction is only offered while it can still land.
      expect(t.transaction !== null).toBe(status === "prepared");
      expect(t.signature).toMatch(base58);
    }
    const ids = Object.values(f.transactionFixtures).map((t) => t.operationId);
    // The same operation moves through prepared → recorded; distinct operations differ.
    expect(new Set(ids).size).toBe(4);
    expect(f.preparedShareFixture.operationId).toBe(f.transactionFixtures.prepared.operationId);
  });

  it("uses valid Solana addresses and consistent host queue counts", () => {
    const refs = [f.ticketReference, f.poolReference, ...f.hostQueueFixture.items.map((i) => i.reference)];
    for (const r of refs) for (const a of [r.deployment, r.market, r.collateral.token, ...(r.ticket ? [r.ticket] : [])]) expect(() => new PublicKey(a)).not.toThrow();
    for (const state of hostQueueStates)
      expect(f.hostQueueFixture.items.filter((i) => i.state === state).length).toBe(f.hostQueueFixture.counts[state]);
  });

  it("only promises a deadline when the chain or keeper enforces one", () => {
    for (const item of f.hostQueueFixture.items) {
      expect(item.dueAt === null).toBe(item.dueAction === null);
      if (item.state === "needs_result") expect(item.dueAction).toBe("void_and_refund");
      if (item.state === "objection_window") expect(item.dueAction).toBe("finalize");
      if (item.state === "disputed") expect(item.dueAction).toBe(item.resolver === "sledge" && item.kind === "pool" ? "proposal_stands" : null);
      if (item.state === "awaiting_payout" || item.state === "complete") expect(item.dueAt).toBeNull();
    }
  });

  it("keys entitlements per position and recipient slot", () => {
    const all = [...f.settlementRecordFixtures, ...f.payoutRecordFixtures.ticket, ...f.payoutRecordFixtures.pool];
    for (const s of all) {
      expect(s.status === "paid").toBe(s.paid !== null && s.signature !== null && s.paidAt !== null);
      expect(() => new PublicKey(s.position)).not.toThrow();
      expect(() => new PublicKey(s.recipient)).not.toThrow();
      // Pools carry a side, parlay tickets a co-owner slot; never both.
      expect(s.reference.kind === "pool").toBe(s.side !== null && s.memberIndex === null);
      expect(s.reference.kind === "parlay").toBe(s.side === null && s.memberIndex !== null);
    }
    const key = (s: (typeof all)[number]) => `${s.position}:${s.memberIndex ?? "-"}`;
    for (const list of [f.settlementRecordFixtures, f.payoutRecordFixtures.ticket, f.payoutRecordFixtures.pool])
      expect(new Set(list.map(key)).size).toBe(list.length);
    // Same wallet, both sides of one pool: two refunds.
    const [yes, no] = f.payoutRecordFixtures.pool;
    expect(yes!.recipient).toBe(no!.recipient);
    expect(yes!.reference.market).toBe(no!.reference.market);
    expect(yes!.side).not.toBe(no!.side);
  });

  it("carries the pending operation with PREVIOUS_PENDING through ConsumerError", () => {
    const [status, body] = f.errorFixtures.previousPending;
    expect(status).toBe(409);
    const error = new ConsumerError(body.code, body.message, { reason: body.reason, details: body.details });
    expect(error.reason).toBe("PREVIOUS_PENDING");
    expect(error.details?.pending?.operationId).toBe(f.transactionFixtures.submitted.operationId);
    expect(error.toBody()).toEqual(body);
    expect(new ConsumerError("NOT_FOUND", "Not found.").toBody()).toEqual({ code: "NOT_FOUND", message: "Not found." });
  });
});
