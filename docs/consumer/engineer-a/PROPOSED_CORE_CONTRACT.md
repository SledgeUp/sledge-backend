# Proposal: pricing, ledger and resolution shapes for the shared freeze

> **ARCHIVED PRODUCT RESEARCH (22 November 2026):** The 22 November marketplace direction also supersedes the joint-model plan referenced below. Use the [current shared contract](../SHARED_CONTRACT.md); retain this proposal only as historical reference for economic, transaction and job lessons.

> **SUPERSEDED BASELINE (21 November 2026).** Written for the 16 November plan of independent binary markets with equal-quantity bundles. The user confirmed the **hybrid direction** on 17 November ([decision log](../DECISION_LOG.md)): genuine joint-priced combinations, shared canonical books, and a full-joint LMSR versus LOPMM benchmark for D02. Units, state machine, idempotency, lock-order and job sections are still useful input. Group-season accounts, per-leg bundle components, per-component refunds and the binary-only pricing interface are superseded by joint per-state positions on shared books. Keep it as a **control fixture** only (the brief now calls linear equal-step payouts a control). The joint-mechanism work replaces it for D02/D03.

**Engineer A, A0 item 5, 16 November 2026. Status: PROPOSAL for the joint schema freeze. Not frozen, not implemented.** B owns `@vertigo/consumer-contracts` and composition; this document is A's input to that PR. Names, URLs and fields change only by agreement. Open D02–D04/D06 items are marked **(Dxx)** rather than decided here.

## 1. Units (D02, D06)

| Type | Wire form | Proposal |
|---|---|---|
| `Points` | integer string of minor units | 1 point = 100 minor units (candidate; D02) |
| `Shares` | integer string of share steps | 1 share step = 1 point minor unit, so a winning share pays exact minor units |
| `Probability` | integer string, 1e18 = 1 (WAD) | Display only; never used to compute a charge |
| `Depth` | `Points` | Per market; frozen into the season economic snapshot |

All authoritative arithmetic happens server-side, in a pure package (`@vertigo/prediction-core`), on bigint or Decimal. JS `number` is never used for economic values.

## 2. Pure pricing interface (`@vertigo/prediction-core`)

```ts
interface MarketBook { depth: Points; scoreNo: Shares; scoreYes: Shares; pricingVersion: 'binary-lmsr-1' }
type Side = 'yes' | 'no';

quoteSingle(book: MarketBook, side: Side, order: { shares: Shares } | { budget: Points }): {
  shares: Shares; chargeExact: string; charged: Points; priceBefore: Probability; priceAfter: Probability; nextBook: MarketBook
}
quoteBundle(books: MarketBook[], legs: { marketIndex: number; side: Side }[], order: { shares: Shares } | { budget: Points }): {
  shares: Shares;                                  // common quantity x
  components: { charged: Points; nextBook: MarketBook }[];
  total: Points; scenarios: { correct: boolean[]; gross: Points; net: Points }[]
}
worstCaseLoss(book: MarketBook, openingPrice: Probability): Points   // R2: b·ln(1/p0), rounded up
exactLiability(sold: { yes: Shares; no: Shares }, collected: Points): Points  // R3
```

No RPC, SDK, wallet, ORM, server or UI import. Reference oracle: `docs/consumer/engineer-a/economics/reference.py`. Its fixtures (`d02-examples.json`) become the package's golden tests.

## 3. Event state machine (D04 for durations)

```
Draft ──publish──▶ Open ──close (time)──▶ Closed ──propose──▶ Proposed ──window ends, no objection──▶ Final ──settle──▶ Settled
                                             │                    │objection
                                             │                    ▼
                                             │                 Disputed ──reviewer──▶ Final
                                             │                    └──escalation deadline──▶ Voided
  Draft/Open ──cancel──▶ Cancelled (refund all)          Closed/Proposed ──void──▶ Voided (refund per D02)
```

- `rulesVersion` is frozen at publish (criteria, source, close time, resolver, backup, windows). `stateVersion` changes with every trade and transition. They are separate.
- Trades are accepted only when `status = Open` **and** `db_now() < closesAt`, checked in the trade transaction, so a late close job cannot allow late trades.
- `finalize(proposalId, proposalVersion)` rejects any proposal that is no longer current.
- The resolver must not hold a position: the trade command rejects trades by the event's resolver, and `propose` requires recusal to the backup when the resolver already holds one.

## 4. Quote and receipt

```ts
interface Quote {
  quoteId; schemaVersion; pricingVersion; actor: UserId; groupId; seasonId;
  legs: { eventId; side: Side; rulesVersion; stateVersion }[];
  shares: Shares; components: { eventId; charged: Points; priceBefore; priceAfter }[];
  total: Points; maxLoss: Points;                      // = total (no fee, no exit)
  scenarios: { correct: boolean[]; gross: Points; net: Points }[];
  expiresAt;                                           // short, e.g. 30 s (D02)
}
interface BuyCommand { quoteId; idempotencyKey: string; acceptedTotal: Points }
interface Receipt {
  receiptId; commandId; actor; groupId; seasonId; createdAt; total: Points;
  bundleId?: BundleId; positions: PositionId[]; ledgerTxId; balanceAfter: Points;
}
interface Position {
  positionId; bundleId?; eventId; side: Side; shares: Shares; paid: Points;
  payoutIfRight: Points;   // = shares × 1 point
  rulesVersion; pricingVersion; settlement: 'open' | 'won' | 'lost' | 'refunded'; settledAt?
}
```

The receipt and positions are immutable; settlement only appends status and ledger entries. A bundle's scenario table is always derived from its stored component positions.

## 5. Ledger (D06 provider; design owned by A)

Double-entry, append-only, scoped to a group-season. Proposed accounts:

| Account | Normal side | Meaning |
|---|---|---|
| `member:<user>:available` | credit | Spendable points |
| `house:<season>:backing` | credit | Platform-provisioned backing (explicit grant entries only) |
| `market:<event>:pool` | credit | Points paid into a market |
| `grant:<season>` | debit (source) | Origin of member grants and house provisioning, so totals always reconcile to explicit issuance |

Entry types: `GRANT`, `HOUSE_PROVISION`, `BUY` (member → market pool), `SETTLE_WIN` (market pool [+ house backing] → member), `SETTLE_LOSS_SWEEP` (market pool remainder → house), `REFUND` (market pool → member), `CORRECTION` (incident-referenced, actor-attributed). Every transaction balances to zero. Materialized balances are a cache, rebuilt and checked by reconciliation.

**Reserve:** `market_risk(event)` holds sold shares per side and collected points. Before commit, the trade checks `Σ R3(open markets in season) + R3 delta ≤ house backing available` (D03). If the check fails, it returns `INSUFFICIENT_BACKING`.

## 6. Ports

```ts
interface DbSession { /* one transaction; provided by B's composition */ }
authorizeGroup(tx: DbSession, userId, groupId, capability: 'member' | 'host' | 'resolver' | 'reviewer'): Promise<void>  // B implements; throws NOT_A_MEMBER / FORBIDDEN
seasonSnapshot(tx, seasonId): Promise<{ status; depth; grant; caps; openingPolicy }>                                   // B membership, A economics
enqueueOutbox(tx, event: { type; groupId; refId; payload }): Promise<void>                                             // A writes, B delivers
```

A calls `authorizeGroup` **inside** each command transaction, never only at the HTTP edge.

## 7. Trade transaction and lock order (proposal; needs both reviews)

1. `SELECT … FOR UPDATE` on the membership row (via `authorizeGroup`), then the season row.
2. Market rows, **sorted by eventId** (deterministic, which prevents deadlocks between bundles).
3. The member account row.
4. The season house/reserve row.
5. Re-price from the locked books. Compare with the quote: same legs, same state versions, `total ≤ acceptedTotal`, otherwise `QUOTE_CHANGED`. Check `Open`, `db_now() < closesAt`, balance, per-market cap, open-exposure cap and reserve.
6. Insert ledger transaction and entries, update books, `stateVersion++`, insert positions, receipt and outbox row. Commit.

Idempotency: `UNIQUE(actor, idempotency_key)` on commands, storing a hash of the parameters. The same key with the same hash returns the stored receipt; a different hash returns `IDEMPOTENCY_CONFLICT`. Isolation: row locks with version checks in READ COMMITTED, no serializable retries. Use one strategy only (D06 confirms).

## 8. Jobs (A owns; B owns delivery)

| Job | Trigger | Idempotency key |
|---|---|---|
| close | `closesAt` reached (a request-time check also applies) | eventId + rulesVersion |
| finalize | objection window ends without dispute | proposalId + proposalVersion |
| settle-position | event Final/Voided | positionId (unique settlement row) |
| reserve-release | after a market is fully settled | eventId |
| standings-refresh | after settlement commits | seasonId + ledger sequence |
| outbox-dispatch | outbox row inserted | outbox id with lease and attempts |

Jobs use leases with attempt counts. Failed or stuck jobs are visible to support. Reconciliation (ledger sum = 0 per season, materialized balances = ledger, reserves = recomputed R3, every final market fully settled) pauses an affected market on breach.

## 9. Migration sketch (market prefix, B orders globally)

`market_0001_events`, `market_0002_books_and_risk`, `market_0003_ledger`, `market_0004_positions_bundles_receipts`, `market_0005_commands_idempotency`, `market_0006_proposals_objections`, `market_0007_jobs_outbox`. These depend on B's `group_*` migrations for users, groups, memberships and seasons. Production schemas wait for D01–D07; a disposable spike may use them earlier.

## 10. Wallet, voucher, NFT and ENS assumptions removed from the core

No Ethereum address is used as a user or group ID; no capacity voucher, World human ID or signer; no NFT id or `transferFrom`; no ENS name, signed outcome import or resolver contract; no `venueMode`, router, hook or RPC. Identity is `userId`. Access comes from `authorizeGroup`. Positions are database rows. Results go through authenticated `propose` / `object` / `decide` commands.
