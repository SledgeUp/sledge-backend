import { describe, expect, it } from "vitest";
import { PublicKey } from "@solana/web3.js";
import { chainTxNextAction, chainTxStatuses, hostQueueStates, operationsFixtures as f } from "@vertigo/consumer-contracts";

const base58 = /^[1-9A-HJ-NP-Za-km-z]+$/;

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
      expect(t.signature).toMatch(base58);
    }
  });

  it("uses valid Solana addresses and consistent host queue counts", () => {
    const refs = [f.ticketReference, f.poolReference, ...f.hostQueueFixture.items.map((i) => i.reference)];
    for (const r of refs) for (const a of [r.deployment, r.market, r.collateral.token, ...(r.ticket ? [r.ticket] : [])]) expect(() => new PublicKey(a)).not.toThrow();
    for (const state of hostQueueStates)
      expect(f.hostQueueFixture.items.filter((i) => i.state === state).length).toBe(f.hostQueueFixture.counts[state]);
    for (const s of f.settlementRecordFixtures) expect(s.status === "paid").toBe(s.paid !== null && s.signature !== null);
  });
});
