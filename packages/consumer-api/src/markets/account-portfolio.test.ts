import { expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import type { ParsedTransactionWithMeta } from "@solana/web3.js";
import type { ChainPool } from "./solana/chain";
import { poolPayout, performance, walletTransfers } from "./account-portfolio";
const p = {
  status: "final",
  settlement: "settled",
  outcome: "yes",
  feeBps: 200,
  yesTotal: "6000000",
  noTotal: "4000000",
} as ChainPool;
it("uses the exact integer winner payout, zero losing payout and refunds the stake", () => {
  expect(poolPayout(p, "yes", 3000000n)).toBe(4960000n);
  expect(poolPayout(p, "no", 2000000n)).toBe(0n);
  expect(poolPayout({ ...p, settlement: "refundVoid" }, "no", 2000000n)).toBe(
    2000000n,
  );
  expect(poolPayout({ ...p, status: "proposed" }, "yes", 3000000n)).toBeNull();
});
it("separates accuracy from wins, excludes refunds from win rate and orders the streak by finalization", () => {
  expect(
    performance([
      { category: "Cricket", correct: 1, total: 1, at: 2, won: true },
      { category: "Cricket", correct: 0, total: 1, at: 1, won: false },
      { category: "Parlays", correct: 2, total: 3, at: 3, won: null },
    ]),
  ).toMatchObject({
    correct: 3,
    total: 5,
    wins: 1,
    decisions: 2,
    streak: 1,
    categories: [
      { name: "Cricket", correct: 1, total: 2 },
      { name: "Parlays", correct: 2, total: 3 },
    ],
  });
});
it("separates a faucet mint and stake in the same transaction, excludes failed and other-mint transfers", () => {
  const ata = Keypair.generate().publicKey,
    mint = Keypair.generate().publicKey.toBase58(),
    key = ata.toBase58();
  const tx = {
    transaction: {
      message: { accountKeys: [{ pubkey: ata }], instructions: [] },
    },
    meta: {
      err: null,
      preTokenBalances: [{ accountIndex: 0, mint }],
      postTokenBalances: [],
      innerInstructions: [
        {
          instructions: [
            {
              program: "spl-token",
              parsed: {
                type: "mintTo",
                info: { destination: key, mint, amount: "50000000" },
              },
            },
            {
              program: "spl-token",
              parsed: {
                type: "transfer",
                info: { source: key, destination: "vault", amount: "5000000" },
              },
            },
            {
              program: "spl-token",
              parsed: {
                type: "transferChecked",
                info: {
                  destination: key,
                  mint: "wrong",
                  tokenAmount: { amount: "120" },
                },
              },
            },
            {
              program: "spl-token",
              parsed: {
                type: "transfer",
                info: { source: "other", destination: "other2", amount: "100" },
              },
            },
          ],
        },
      ],
    },
  } as unknown as ParsedTransactionWithMeta;
  expect(walletTransfers(tx, key, mint)).toEqual([
    { kind: "Test USDC top-up", amount: "50000000" },
    { kind: "Sent", amount: "-5000000" },
  ]);
  expect(
    walletTransfers({ ...tx, meta: { ...tx.meta!, err: "failed" } }, key, mint),
  ).toEqual([]);
});
