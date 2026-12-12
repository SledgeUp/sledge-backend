// Fixture payloads for the operations contracts (operations.ts), so screens can be built before
// the routes exist. Addresses and signatures are random placeholders, not real accounts.
// Story: a 6/4 co-owned parlay ticket for 10 test USDC; the co-owner pays the 4 USDC share.
import {
  chainTxNextAction,
  type ApiErrorBody,
  type ChainTransaction,
  type ChainTxStatus,
  type HostQueue,
  type KeeperHealth,
  type NetworkControls,
  type OpsQueueItem,
  type PayoutRecord,
  type PreparedTransactionMeta,
  type SettlementRecord,
  type SettlementReference,
} from "./operations";
import type { MarketParlayPrepared } from "./markets";

const PROGRAM = "6r2eQFQed2DD9PzfgQ3cf5SUkQC5JS4tsfgLw1xkaQR3";
const USDC = { token: "CLtCRJ2tAqnGaVZ1hoFbVVrHKZ77nNkp4RvMypvnwm2F", symbol: "USDC", decimals: 6 };
const LEADER = "DMybRKiqrfsTrpLnpcjJ7rhGXoKtHVGpAVwaDDPeNFNS";
const CO_OWNER = "2hSKY4tGze6hHMF8zA5uhTG9cAA8epeTxpwCbJWfUb1S";
const CONTEST = "BptmPWbqj4Kw8ZQLJobaRs4BKCGQQsKvKRbWTfPGJdy4";
const ENTRY = "6AkUxjvADqYfcF4xV4XDHMf7SbaJZcwMiydfJN5F79pC";
const POOL = "Ey7qDvtgmmj3n3zJos6H7n2Vcnpz2oYckAwL1uuuxhgW";
const RELAYER = "B7BQE5sKKanVXthZJ9Dp7Wvjn8kGVDtYRef2UBk41g6A";
/** One wallet's Yes and No position accounts in the same pool (two separate entitlements). */
const POSITION_YES = "FtH6JCWMM4C4t6Q7WouGsLS32BX3mj47zWcZQmbwejrS";
const POSITION_NO = "8jLMNrTHc4cTti1hg2D2N9r4KP4ZtkGTJmrT3CRfc1Uf";
const OP = [
  "9be4a602-67e4-48d4-b1f8-d7591f8a1c66",
  "1e57e430-9137-433b-82db-90073844404c",
  "a9029f76-8fe3-4a31-b166-59e9a2c61dea",
  "14f7c717-f829-4a59-b31d-4a0bc4913c49",
] as const;
const SIG = [
  "PDkoan7hKqRWXjbAro6oNWz37Be78CPP3FVDcuJbw675MNHDNgenbEPHnZyjV8pp49DWJr9AgkaK526u5Msv18t",
  "666opRHvNExzwGmgwpnHNfgYYbeTQ2UMGmGHKKa2Pte9h3McxGbQSi1kDQihTPxpActskygdyFqxzFWrYQ37hNs6",
  "4XY2Zq3cZpTPG3Fq7fnmgcLwgyPKqvEGjK3xhLRdteJ8zHuB4GmY6KCT6FMmvX1tZf2XCGeCTTFGKFeB95s7x7mF",
  "4Tn7BC4NPG4fcM8wxzxC7ghE9HpXUfY42XFudvEhU8PpGqBkq8B1i7T9Dg3DKDA8GpNBADGdToMUFK9P1rz1CxMf",
  "5S5usPScrVbmLp66PKCBZiHFnjMbqn6TiByJAbC89oo1V3TDD4c5U4jb6xsMUfRnA6wYyLGeWv2eLNJe6GzfaXDQ",
  "2n8oDECFW4TuK9FbJXuh2TnaxawimJiRSwXkgHJqpK87d1VvSzUk58rdsL6Pxp8k4MdZ6LoGFkAmWKgV57drG5hU",
  "33qYWm3qGfHt2sjZh81Q91jyZGw1XAWaBNY4DCDkQwxAUrSp1YZV8qQABsa1K4zYv5bX2X2SvoraEaXGcbWLfYSJ",
  "3yZCnRTosHryYH2u4YruPwCDYvhKXkG7Kn3DgMT7GEQ39tGL2M8GrzBGFiyp5PbKpvaApdjvBHuo4xAfg88Heija",
  "2p1gn3GSUPJqW9TfLMbztmMavkvNfQVrQtrQrXyDdbrdF7YCv6CpURgUvWipbU75bSvAzbUJrCmbA3MN2ZyEPDMZ",
] as const;
const PARLAY_ID = "5b0c8f7e-2f3a-4d61-9a8e-0c1d2e3f4a5b";
const POOL_ID = "8d7e6f5a-4b3c-4d2e-8f1a-9b8c7d6e5f4a";
const GROUP_ID = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const tx = (s: string) => `https://explorer.solana.com/tx/${s}?cluster=devnet`;
const addr = (a: string) => `https://explorer.solana.com/address/${a}?cluster=devnet`;

export const ticketReference = {
  version: 1,
  chain: "solana",
  network: "devnet",
  deployment: PROGRAM,
  kind: "parlay",
  market: CONTEST,
  ticket: ENTRY,
  collateral: USDC,
  rules: "parlay:v1:9f2c4e1a7b3d5f6e8a0c2b4d6f8e1a3c5b7d9f0e2a4c6b8d0f1e3a5c7b9d1f2e",
} satisfies SettlementReference;

export const poolReference = {
  version: 1,
  chain: "solana",
  network: "devnet",
  deployment: PROGRAM,
  kind: "pool",
  market: POOL,
  ticket: null,
  collateral: USDC,
  rules: "pool:v1",
} satisfies SettlementReference;

const fund = (status: ChainTxStatus, over: Partial<ChainTransaction>): ChainTransaction => ({
  operationId: OP[0],
  signature: SIG[0],
  action: "parlay.fund",
  reference: ticketReference,
  resourceId: PARLAY_ID,
  wallet: CO_OWNER,
  amount: "4000000",
  status,
  nextAction: chainTxNextAction(status),
  message: "",
  reason: null,
  receiptId: null,
  transaction: null,
  explorerUrl: null,
  preparedAt: "2026-12-12T14:00:00.000Z",
  expiresAt: "2026-12-12T14:01:20.000Z",
  checkAfter: null,
  confirmedAt: null,
  recordedAt: null,
  ...over,
});

/** One fixture per status, for the co-owner's 4 USDC share. */
export const transactionFixtures = {
  prepared: fund("prepared", {
    message: "Waiting for your wallet. If you already approved it, we'll confirm it here.",
    transaction: "AQAAAA…(base64, relayer-signed)",
    checkAfter: "2026-12-12T14:00:05.000Z",
  }),
  submitted: fund("submitted", {
    message: "Your 4 USDC share is on its way. This usually takes a few seconds.",
    explorerUrl: tx(SIG[0]),
    checkAfter: "2026-12-12T14:00:07.000Z",
  }),
  confirmed: fund("confirmed", {
    message: "Your 4 USDC share is confirmed on Solana. We're adding it to your ticket.",
    explorerUrl: tx(SIG[0]),
    confirmedAt: "2026-12-12T14:00:06.000Z",
    checkAfter: "2026-12-12T14:00:21.000Z",
  }),
  recorded: fund("recorded", {
    message: "You paid your 4 USDC share.",
    explorerUrl: tx(SIG[0]),
    receiptId: "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f",
    confirmedAt: "2026-12-12T14:00:06.000Z",
    recordedAt: "2026-12-12T14:00:07.000Z",
  }),
  failed: fund("failed", {
    operationId: OP[1],
    signature: SIG[1],
    message: "Solana rejected this payment because the parlay had closed. Nothing was taken from your wallet.",
    reason: { code: "PROGRAM_ERROR", detail: "ContestClosed" },
    explorerUrl: tx(SIG[1]),
  }),
  expired: fund("expired", {
    operationId: OP[2],
    signature: SIG[2],
    message: "This payment was never sent, so nothing was taken. You can try again.",
    reason: { code: "BLOCKHASH_EXPIRED", detail: null },
  }),
  mismatch: fund("mismatch", {
    operationId: OP[3],
    signature: SIG[3],
    message: "We couldn't match this transaction to your share. Sledge is checking it; your funds are safe on Solana.",
    reason: { code: "EFFECT_MISMATCH", detail: "Funded amount 3000000, expected 4000000" },
    explorerUrl: tx(SIG[3]),
    confirmedAt: "2026-12-12T14:00:06.000Z",
  }),
} satisfies Record<ChainTxStatus, ChainTransaction>;

/** GET /transactions?open=1 after a refresh: one payment still being checked. */
export const openTransactionsFixture: ChainTransaction[] = [transactionFixtures.confirmed];

/** POST /parlays/:id/tickets/:entry/fund: the prepare response the wallet signs, with its operation. */
export const preparedShareFixture = {
  address: CONTEST,
  entry: ENTRY,
  transaction: "AQAAAA…(base64, relayer-signed)",
  faucet: false,
  operationId: OP[0],
  signature: SIG[0],
  expiresAt: "2026-12-12T14:01:20.000Z",
  action: "parlay.fund",
} satisfies MarketParlayPrepared & PreparedTransactionMeta;

export const hostQueueFixture = {
  asOf: "2026-12-14T19:00:00.000Z",
  counts: { needs_result: 2, objection_window: 1, disputed: 2, awaiting_payout: 1, complete: 1 },
  items: [
    {
      kind: "pool",
      id: POOL_ID,
      groupId: GROUP_ID,
      title: "Will India score 300+ in the first ODI?",
      reference: poolReference,
      state: "needs_result",
      since: "2026-12-14T17:30:00.000Z",
      dueAt: "2026-12-16T17:30:00.000Z",
      dueAction: "void_and_refund",
      resolver: "you",
      canPropose: true,
      proposed: null,
      objections: 0,
      payouts: null,
      delay: null,
      explorerUrl: addr(POOL),
    },
    {
      kind: "pool",
      id: "0f1e2d3c-4b5a-4968-8776-655443322110",
      groupId: GROUP_ID,
      title: "Arsenal beat Chelsea",
      reference: { ...poolReference, market: "66JtxmGZH6hrr4jADFsVYxfenumkNMS1u4H5oRbab92D" },
      state: "needs_result",
      since: "2026-12-14T17:30:00.000Z",
      dueAt: "2026-12-17T17:30:00.000Z",
      dueAction: "void_and_refund",
      resolver: "sledge",
      canPropose: false,
      proposed: null,
      objections: 0,
      payouts: null,
      delay: { reason: "waiting_for_source", message: "Waiting for the official result from football-data.org." },
      explorerUrl: addr("66JtxmGZH6hrr4jADFsVYxfenumkNMS1u4H5oRbab92D"),
    },
    {
      kind: "parlay",
      id: PARLAY_ID,
      groupId: GROUP_ID,
      title: "Match day duo",
      reference: { ...ticketReference, ticket: null },
      state: "objection_window",
      since: "2026-12-14T18:50:00.000Z",
      dueAt: "2026-12-14T19:50:00.000Z",
      dueAction: "finalize",
      resolver: "you",
      canPropose: false,
      proposed: null,
      objections: 0,
      payouts: null,
      delay: null,
      explorerUrl: addr(CONTEST),
    },
    {
      kind: "pool",
      id: "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e",
      groupId: GROUP_ID,
      title: "Will the toss winner bat first?",
      reference: { ...poolReference, market: "ASedALtuW8jfaxNzi93sfKnNxpXg4gDmCWp7otZGMhnn" },
      state: "disputed",
      since: "2026-12-14T16:10:00.000Z",
      // Creator-resolved: nothing happens automatically, so no deadline is promised.
      dueAt: null,
      dueAction: null,
      resolver: "you",
      canPropose: false,
      proposed: "yes",
      objections: 2,
      payouts: null,
      delay: { reason: "arbiter_review", message: "Two members objected. A Sledge operator will review the result." },
      explorerUrl: addr("ASedALtuW8jfaxNzi93sfKnNxpXg4gDmCWp7otZGMhnn"),
    },
    {
      kind: "pool",
      id: "5696d1be-aee9-4f42-8565-d23d29329e31",
      groupId: GROUP_ID,
      title: "Liverpool finish the day top of the table",
      reference: { ...poolReference, market: "BsdU6aRSdNM1JdRZgZg9KN9RAxac9MnFHsYf8vAPFcWg" },
      state: "disputed",
      since: "2026-12-14T15:00:00.000Z",
      // Auto-resolved: the dispute timeout applies, and the evidence-backed proposal stands.
      dueAt: "2026-12-15T15:00:00.000Z",
      dueAction: "proposal_stands",
      resolver: "sledge",
      canPropose: false,
      proposed: "no",
      objections: 1,
      payouts: null,
      delay: {
        reason: "arbiter_review",
        message: "A member objected. Sledge reviews it; without a decision by 15 Dec, 15:00 UTC, the official result stands.",
      },
      explorerUrl: addr("BsdU6aRSdNM1JdRZgZg9KN9RAxac9MnFHsYf8vAPFcWg"),
    },
    {
      kind: "pool",
      id: "3c4d5e6f-7a8b-4c9d-8e0f-2a3b4c5d6e7f",
      groupId: GROUP_ID,
      title: "Kohli scores a fifty",
      reference: { ...poolReference, market: "uBb8dgiaGf5k45FfNjo1HAYiHf6EyPpA2KBSVZjGoEW" },
      state: "awaiting_payout",
      since: "2026-12-14T18:40:00.000Z",
      dueAt: null,
      dueAction: null,
      resolver: "you",
      canPropose: false,
      proposed: "no",
      objections: 0,
      payouts: { due: 5, paid: 3, amountDue: "48500000", amountPaid: "29100000" },
      delay: { reason: "rpc_unavailable", message: "Solana was slow to respond. Payouts are retrying automatically." },
      explorerUrl: addr("uBb8dgiaGf5k45FfNjo1HAYiHf6EyPpA2KBSVZjGoEW"),
    },
    {
      kind: "pool",
      id: "4d5e6f7a-8b9c-4d0e-9f1a-3b4c5d6e7f8a",
      groupId: GROUP_ID,
      title: "Sri Lanka win the toss",
      reference: { ...poolReference, market: "Hak1hNh2yUiP11rfzFki3FPMQBUuMJ7ZURbH8uM3wQUA" },
      state: "complete",
      since: "2026-12-13T12:05:00.000Z",
      dueAt: null,
      dueAction: null,
      resolver: "you",
      canPropose: false,
      proposed: "yes",
      objections: 0,
      payouts: { due: 4, paid: 4, amountDue: "19400000", amountPaid: "19400000" },
      delay: null,
      explorerUrl: addr("Hak1hNh2yUiP11rfzFki3FPMQBUuMJ7ZURbH8uM3wQUA"),
    },
  ],
} satisfies HostQueue;

const keeperBase = {
  deployment: { environment: "production", commit: "c27b277" },
  network: "devnet",
  intervalSeconds: 15,
  relayer: { address: RELAYER, sol: 11.42, low: false },
  alerts: { channel: "team", lastSentAt: null },
} satisfies Partial<KeeperHealth>;

export const keeperHealthFixtures = {
  healthy: {
    ...keeperBase,
    state: "healthy",
    lastRunAt: "2026-12-14T19:00:00.000Z",
    lastSuccessAt: "2026-12-14T19:00:00.000Z",
    lastDurationMs: 2140,
    overdue: { proposals: 0, finalizations: 0, payouts: 0, receipts: 0 },
    failures: { rpc: 0, source: 0, program: 0, other: 0 },
    retrying: 0,
  },
  degraded: {
    ...keeperBase,
    state: "degraded",
    lastRunAt: "2026-12-14T19:00:00.000Z",
    lastSuccessAt: "2026-12-14T19:00:00.000Z",
    lastDurationMs: 8730,
    overdue: { proposals: 1, finalizations: 0, payouts: 2, receipts: 0 },
    failures: { rpc: 6, source: 2, program: 0, other: 0 },
    retrying: 2,
    relayer: { address: RELAYER, sol: 1.2, low: true },
    alerts: { channel: "team", lastSentAt: "2026-12-14T18:55:00.000Z" },
  },
  stopped: {
    ...keeperBase,
    state: "stopped",
    lastRunAt: "2026-12-14T18:41:15.000Z",
    lastSuccessAt: "2026-12-14T18:41:15.000Z",
    lastDurationMs: 1980,
    overdue: { proposals: 0, finalizations: 3, payouts: 9, receipts: 1 },
    failures: { rpc: 0, source: 0, program: 0, other: 0 },
    retrying: 0,
    alerts: { channel: "team", lastSentAt: "2026-12-14T18:42:00.000Z" },
  },
} satisfies Record<KeeperHealth["state"], KeeperHealth>;

const ticketEntitlement = {
  reference: ticketReference,
  resourceId: PARLAY_ID,
  title: "Match day duo",
  kind: "payout",
  position: ENTRY,
  side: null,
} as const;
const voidPool = {
  reference: { ...poolReference, market: "C5Ph2EdCVY4BMahRRUJZZehQ4h2CZweTwDkc6AUYR8nE" },
  resourceId: "4c58125d-de41-402c-88bc-3e62c35666b4",
  title: "Rain stops play before 20 overs",
  kind: "refund",
  memberIndex: null,
  recipient: CO_OWNER,
} as const;

/** Operators: the 6/4 ticket's two slots (one paid, one retrying) and a voided pool. */
export const settlementRecordFixtures = [
  {
    ...ticketEntitlement,
    id: "6f7a8b9c-0d1e-4f2a-8b3c-4d5e6f7a8b9c",
    memberIndex: 0,
    recipient: LEADER,
    expected: "5820000",
    paid: "5820000",
    status: "paid",
    signature: SIG[4],
    explorerUrl: tx(SIG[4]),
    paidAt: "2026-12-14T19:01:00.000Z",
    attempts: 1,
    lastError: null,
    updatedAt: "2026-12-14T19:01:00.000Z",
  },
  {
    ...ticketEntitlement,
    id: "7a8b9c0d-1e2f-4a3b-9c4d-5e6f7a8b9c0d",
    memberIndex: 1,
    recipient: CO_OWNER,
    expected: "3880000",
    paid: null,
    status: "retrying",
    signature: null,
    explorerUrl: null,
    paidAt: null,
    attempts: 2,
    lastError: "RPC timeout after 30 s",
    updatedAt: "2026-12-14T19:01:30.000Z",
  },
  {
    ...voidPool,
    id: "8b9c0d1e-2f3a-4b4c-8d5e-6f7a8b9c0d1e",
    position: POSITION_YES,
    side: "yes",
    expected: "4000000",
    paid: "4000000",
    status: "paid",
    signature: SIG[5],
    explorerUrl: tx(SIG[5]),
    paidAt: "2026-12-14T19:02:00.000Z",
    attempts: 1,
    lastError: null,
    updatedAt: "2026-12-14T19:02:00.000Z",
  },
] satisfies SettlementRecord[];

/**
 * What people see. Shared Slips and the parlay page (the leader's view of the 6/4 ticket: both
 * slots, the co-owner's marked mine: false), and market details and My Predictions (one wallet
 * that held both sides of a voided pool gets two separate refunds).
 */
export const payoutRecordFixtures = {
  ticket: [
    {
      ...settlementRecordFixtures[0]!,
      status: "paid",
      mine: true,
      message: "5.82 USDC paid to your wallet.",
    },
    {
      ...settlementRecordFixtures[1]!,
      status: "delayed",
      mine: false,
      message: "Payout is retrying automatically after a Solana delay.",
    },
  ],
  pool: [
    {
      ...settlementRecordFixtures[2]!,
      status: "paid",
      mine: true,
      message: "4 USDC refunded to your wallet.",
    },
    {
      ...voidPool,
      id: "9c0d1e2f-3a4b-4c5d-9e6f-7a8b9c0d1e2f",
      position: POSITION_NO,
      side: "no",
      expected: "1500000",
      paid: null,
      status: "due",
      mine: true,
      message: "1.50 USDC refund is on its way.",
      signature: null,
      explorerUrl: null,
      paidAt: null,
      updatedAt: "2026-12-14T19:02:00.000Z",
    },
  ],
} satisfies Record<string, PayoutRecord[]>;

export const opsQueueFixture: OpsQueueItem[] = [
  {
    ...hostQueueFixture.items[2]!,
    state: "awaiting_payout",
    since: "2026-12-14T19:00:00.000Z",
    dueAt: null,
    dueAction: null,
    payouts: { due: 2, paid: 1, amountDue: "9700000", amountPaid: "5820000" },
    delay: { reason: "rpc_unavailable", message: "Solana was slow to respond. Payouts are retrying automatically." },
    groupName: "India vs Sri Lanka · Dec 2026",
    failures: 3,
    lastError: "RPC timeout after 30 s",
    settlements: settlementRecordFixtures.slice(0, 2),
  },
];

export const networkControlsFixture = {
  network: "devnet",
  entriesPaused: false,
  note: null,
  changedAt: null,
} satisfies NetworkControls;

/** Error envelopes a screen branches on (HTTP status, then the body). */
export const errorFixtures = {
  reviewChanged: [409, { code: "CONFLICT", reason: "REVIEW_CHANGED", message: "This review changed. Open the latest slip." }],
  approvalMissing: [409, { code: "CONFLICT", reason: "APPROVAL_MISSING", message: "Ask everyone to approve the current slip." }],
  walletMismatch: [409, { code: "CONFLICT", reason: "WALLET_MISMATCH", message: "Connect the wallet you used to approve the slip." }],
  alreadyFunded: [409, { code: "CONFLICT", reason: "ALREADY_FUNDED", message: "You've already paid your share." }],
  marketClosed: [409, { code: "CONFLICT", reason: "MARKET_CLOSED", message: "This parlay is closed for entries." }],
  previousPending: [
    409,
    {
      code: "CONFLICT",
      reason: "PREVIOUS_PENDING",
      message: "Your last payment for this ticket is still being confirmed.",
      details: { pending: transactionFixtures.submitted },
    },
  ],
  limitExceeded: [403, { code: "FORBIDDEN", reason: "LIMIT_EXCEEDED", message: "This exceeds your 24-hour spending limit." }],
  coolingOff: [403, { code: "FORBIDDEN", reason: "COOLING_OFF", message: "Your cooling-off period is active." }],
  entriesPaused: [503, { code: "UNAVAILABLE", reason: "ENTRIES_PAUSED", message: "New entries are paused on devnet. Payouts and refunds continue." }],
  sharedParlaysDisabled: [503, { code: "UNAVAILABLE", reason: "SHARED_PARLAYS_DISABLED", message: "Shared parlays are being enabled. Try again shortly." }],
  txNotConfirmed: [400, { code: "INVALID_INPUT", reason: "TX_NOT_CONFIRMED", message: "That transaction is not confirmed for this ticket and wallet." }],
  resolverOnly: [403, { code: "FORBIDDEN", reason: "RESOLVER_ONLY", message: "Only the parlay's resolver can record results." }],
  operatorOnly: [403, { code: "FORBIDDEN", reason: "OPERATOR_ONLY", message: "Only Sledge operators can do this." }],
} satisfies Record<string, [number, ApiErrorBody]>;
