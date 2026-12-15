# Operations API: transactions, payouts, host queue, keeper health (v1)

Agreed between Engineer A and Engineer B on 12 December 2026. Build screens against the fixtures; the routes go live at the staging checkpoint.

- Types: [`packages/consumer-contracts/src/operations.ts`](../packages/consumer-contracts/src/operations.ts)
- Fixtures: [`packages/consumer-contracts/src/operations-fixtures.ts`](../packages/consumer-contracts/src/operations-fixtures.ts), exported as `operationsFixtures` from `@vertigo/consumer-contracts`. A test keeps the fixtures consistent with the rules below.

From v1 on, any field change is announced to the other side, and lands in the types, the fixtures and this document together.

### Changes since the v0 proposal

| Change | Why |
|---|---|
| `operationId` (UUID) on `ChainTransaction` and `PreparedTransactionMeta`; routes are keyed by it. `signature` is nullable. | A Base adapter knows its transaction hash only after the wallet submits. On Solana, `signature` is always set. |
| `ChainTransaction.transaction` | Lets a closed wallet popup reopen the same transaction instead of waiting out `PREVIOUS_PENDING`. |
| `error.reason` and `error.details` on `Envelope`, `ConsumerError` and `request()` | The client used to drop `reason`. `details.pending` carries the waiting transaction. |
| `PayoutRecord`, plus user routes for payouts | Payouts and refunds appear in Shared Slips, market details and My Predictions. |
| `SettlementEntitlement`: a key per position and recipient slot | A shared ticket has several recipients, and one wallet can hold both Yes and No. |
| `HostQueueItem.dueAction`; `dueAt` follows the real policy | No deadline is promised for disputes that only an operator can settle. |
| Expiry is decided from chain state | `expiresAt` is for display only. |

## 1. Transactions and receipt recovery

### Operation ids

Every prepared transaction is an operation with a Sledge `operationId`. On Solana, the relayer signs first as fee payer, so the chain signature (the transaction id) is also known before the wallet signs. The server stores a row per operation and reconciles it against the chain in the keeper drain. A receipt is recovered after a refresh, a closed tab or a server restart without help from the browser.

### Statuses

| status | meaning | `nextAction` | example copy |
|---|---|---|---|
| `prepared` | Signed by the relayer, not seen on chain. | `wait` | "Waiting for your wallet. If you already approved it, we'll confirm it here." |
| `submitted` | Seen on chain, not confirmed yet. | `wait` | "Your 4 USDC share is on its way." |
| `confirmed` | Confirmed and checked; the receipt isn't stored yet (retrying). | `wait` | "Confirmed on Solana. We're adding it to your ticket." |
| `recorded` | Confirmed, checked and stored. Final. | `none` | "You paid your 4 USDC share." |
| `failed` | Landed, but the program rejected it. No collateral moved. Final. | `prepare_again` | "Solana rejected this payment because the parlay had closed. Nothing was taken." |
| `expired` | Can never land. Nothing moved. Final. | `prepare_again` | "This payment was never sent, so nothing was taken. You can try again." |
| `mismatch` | Confirmed, but the effect isn't what was prepared. An operator reviews it. Final. | `contact_support` | "We couldn't match this transaction to your share. Sledge is checking it." |

`chainTxNextAction(status)` is the single mapping from status to next action.

**The server is the only authority on status.**
- **Expiry comes from the chain, not the clock.** A transaction becomes `expired` only once the finalized block height has passed its blockhash's last valid height and the chain has no record of the signature. `expiresAt` is an estimate for display and polling.
- **An RPC outage changes nothing.** While the RPC can't answer, the transaction keeps its current waiting status with reason `RPC_UNAVAILABLE`, and the check is retried. It is never guessed as failed or expired.
- **Nothing failed is shown as confirmed.** `confirmed` and `recorded` require `meta.err == null` and a passing effect check (below).

### Client flow

1. The prepare route returns `MarketPrepared` or `MarketParlayPrepared`, plus `PreparedTransactionMeta`: `operationId`, `signature`, `expiresAt` and `action`. See `preparedShareFixture`.
2. As soon as the wallet returns, call `POST /transactions/:operationId/sync`. No separate "submitted" hint is needed.
3. After a refresh, restore pending payments with `GET /transactions?open=1`, then poll each one at its `checkAfter`.
4. If the wallet popup was closed and the transaction is still `prepared`, `transaction` holds the same relayer-signed bytes, so the wallet can be opened again.

### Routes

All three routes are available only to the user who prepared the operation; anyone else gets `404`.

| route | returns | notes |
|---|---|---|
| `GET /transactions/:operationId` | `ChainTransaction` | Reads the stored row, and checks the chain first once `checkAfter` has passed, so polling makes progress. On Solana, the signature is also accepted in place of the operation id. |
| `POST /transactions/:operationId/sync` | `ChainTransaction` | Checks the chain now and records the receipt if it is confirmed. Idempotent; concurrent calls settle on one result. |
| `GET /transactions?open=1` | `ChainTransaction[]` | The caller's `prepared`, `submitted` and `confirmed` operations from the last 24 hours. |

`POST /pools/:id/receipts` and `POST /parlays/:id/receipts` keep working, now with the same effect checks. Existing receipts keep their wallet and network ownership.

**Objection reasons.** `POST /pools/:id/object` and `POST /parlays/:id/object` accept an optional `reason` (up to 300 characters) when preparing, so the reason is kept even if the receipt is recovered by the server. Sending `reason` on the receipt call still works.

**Not tracked.** Blink stakes (no Sledge session) and stream quick-bet pool creation don't create operations. Their receipts still pass the effect checks below.

### One pending operation per action (`PREVIOUS_PENDING`)

A second transaction is never prepared for the same logical action while one is still waiting. The database enforces this with a unique index over the action key, restricted to waiting statuses, so two concurrent prepares can't both succeed.

| action | key |
|---|---|
| `pool.stake` | pool, wallet, side |
| `parlay.ticket` | ticket (entry) |
| `parlay.fund` | ticket, wallet |
| `pool.propose`, `parlay.propose` | market |
| `pool.object`, `parlay.object` | market, wallet |
| `pool.create`, `parlay.create` | the new market address (always unique) |

The second prepare returns `409 CONFLICT` with reason `PREVIOUS_PENDING`, and `error.details.pending` holds that waiting `ChainTransaction`. Take the user straight to its status; it carries `transaction` if the wallet needs to be opened again.

### Effect checks before recording

| action | recorded only if |
|---|---|
| `pool.stake` | The tx has this program's `stake` instruction for the pool and wallet. Its `Staked` event matches the prepared side and amount, and the pool vault rose by exactly that amount. |
| `parlay.ticket` | The tx has `create_entry` (leader = wallet) and `fund_entry` (member = wallet) for this ticket, and the contest vault rose by exactly `shares[0]`. |
| `parlay.fund` | The tx has `fund_entry` (member = wallet) for this ticket, and the contest vault rose by exactly this member's share. |
| `pool.create`, `parlay.create` | The tx has `create_pool` / `create_contest` for this address, with creator = wallet. |
| `*.propose`, `*.object` | The tx has the matching instruction for this market, signed by the wallet. |

The check never trusts the client: instructions are decoded from the confirmed transaction, and amounts come from events and token balances. If a check fails, a tracked operation becomes `mismatch` and goes to the operator queue. An untracked receipt request gets `400` with reason `TX_EFFECT_MISMATCH`.

### Spending limits

The 24-hour usage for the daily limit is computed as follows:
- **Prepared stakes, tickets and shares count** at the amount the server prepared.
- **Nothing moved, nothing counts:** operations that end `failed` or `expired` drop out.
- **Older receipts** (from before tracking, or with no prepared row) count at their verified amount.

A recorded receipt never adds to an amount that was already counted. The limit check runs when preparing and again under the account row lock, as before.

### Pauses (agreed)

A network pause blocks every new entry, including a co-owner's share of a ticket whose leader already paid.
- **If entries resume before close,** the remaining co-owners can pay.
- **If they don't,** the ticket never locks, and every funded owner is refunded by the normal settlement.
- **What keeps working during a pause:** receipts, sync, pending transactions, results, objections, payouts and refunds. Screens should explain the pause and keep showing all of these.

## 2. Payouts and refunds

### Entitlements

A **settlement entitlement** is one recipient's claim in a settled market, with one record per position and recipient:
- **Pools:** a position account is per wallet *and* side, so a wallet that holds Yes and No has two records.
- **Parlays:** one record per co-owner slot (`memberIndex`, where 0 is the leader) on each ticket.

Each record holds:
- `recipient`: the wallet that owned the position when it was issued;
- `expected`: computed from chain state with the program's own formula;
- `paid`: read from the `Claimed` / `MemberPaid` event;
- `signature` and `explorerUrl` of the payout transaction.

Repeated or concurrent keeper runs update the same record. Positions with nothing to pay (a losing side) are never shown to people.

### Routes for people (`PayoutRecord`)

| route | who sees what | used in |
|---|---|---|
| `GET /pools/:id/payouts` | The caller's own entitlements in this pool. | market details |
| `GET /parlays/:id/payouts` | Every slot of the tickets the caller co-owns (other owners' slots have `mine: false`). | parlay page, Shared Slips (filter by `reference.ticket`) |
| `GET /account/payouts` | The caller's own entitlements, newest first (100 at most). | My Predictions |

"Own" follows the original position owner: the account that linked the recipient wallet, or that recorded the position's receipt. It doesn't depend on current group membership.

`PayoutRecord.status`:
- `due`: the keeper pays it on its next runs.
- `paid`: the payout confirmed.
- `delayed`: the keeper is retrying, or Sledge is checking it. `message` says which.

Hosts see only totals, in the host queue. Operators see `SettlementRecord`, which has the keeper's detailed status, attempts and last error.

### `paidAt` and payouts found in chain history

`paidAt` is the **block time of the claim transaction**, not the time Sledge recorded it. Claims are permissionless, so a payout can land without this keeper: another keeper, a person, or a send whose confirmation timed out. The reconciler finds those in the position's chain history and records them with their real time.

**What the reconciler backfills.** It runs in every keeper drain, up to 40 pool positions and 40 ticket slots per run, until nothing is left. It covers markets in this deployment's database that are closed and final on chain:
- **Pools:** every wallet and side with a stake receipt (`market_receipts`).
  - Position still open: a `due` record with the exact stake from chain. The keeper then pays it.
  - Position closed: the `Claimed` event is looked up in the position's last 50 transactions and recorded as `paid`, with that transaction's amount, signature and block time.
- **Parlay tickets:** every co-owner slot with a ticket or fund receipt.
  - Slot not yet claimed: `due`.
  - Slot already claimed (its bit in `claimedMask`): the `MemberPaid` event from the ticket's history.
- **Losing positions** get a zero record, hidden from people, so they aren't checked again.

**What it can't backfill:**
- **Positions without a receipt in this database.** Blink stakes record no receipt. While such a position is open, the keeper still pays it and records it as usual, because the keeper reads positions from chain. If it was claimed before deploy, it has no record.
- **Markets from another deployment's database.**
- **Markets whose pool or contest account no longer exists on chain.**
- **Claims missing from history.** If the claim isn't in the history window, the record stays `retrying` ("Paid outside this keeper; looking for the payout transaction.") and is checked again every few minutes. An operator can retry it from the queue.

**Activity notices.** Each record gives its recipient one notice, keyed by the record (`payout:<id>:pending`, then `payout:<id>:paid`). Retries, repeat keeper runs and reconciliation update the same record, so they never add a second notice.

A payout whose claim landed **before the ledger went live on that database** (before `ops_0001_chain_transactions` was applied) is history. It appears in Activity at its real date, already read, so a backfill raises no unread notices. A payout found later that landed after go-live is a normal unread notice: news to its recipient.

## 3. Host queue

`GET /groups/:groupId/host-queue` returns a `HostQueue` for group pools and parlays. Stream quick bets are left out (agreed); they are still in operator monitoring. Owners and hosts can read it; members get `403`. Completed items stay listed for 7 days.

`dueAt` is the next deadline that the chain or the keeper actually enforces, and `dueAction` says what happens then:

| state | `dueAt` | `dueAction` |
|---|---|---|
| `needs_result` | `resolveBy` | `void_and_refund` |
| `objection_window` | When the window closes. | `finalize` |
| `disputed`, auto-resolved pool | Dispute timeout (`DISPUTE_TIMEOUT_HOURS`, 24 by default). | `proposal_stands` |
| `disputed`, creator-resolved pool or any parlay | Not set (`null`). | Not set (`null`): an operator decides; never promise a time. |
| `awaiting_payout`, `complete` | Not set (`null`). | Not set (`null`). |

`delay` explains a hold-up with one of these reasons:
- `waiting_for_source`
- `source_unavailable`
- `keeper_behind`
- `rpc_unavailable`
- `relayer_low`
- `arbiter_review`

Hosts never see arbiter actions, other groups, raw errors or retry counts. `resolver` is `you` when one of the viewer's wallets is the resolver; `canPropose` is true only then, and for parlays only once every leg has a result.

## 4. Operators

These routes are available only to operators (`CONSUMER_OPERATOR_USER_IDS`). Everyone else gets `403` with reason `OPERATOR_ONLY`. They cover all markets, including stream quick bets.

| route | returns |
|---|---|
| `GET /ops/keeper` | `KeeperHealth` |
| `GET /ops/queue` | `OpsQueueItem[]`: the host queue fields, plus failures, the last error and the settlement records. |
| `POST /ops/settlements/:id/retry` `{ note }` | `SettlementRecord`. Only `due`, `retrying` or `failed` records can be retried; the actor and note are logged. |
| `GET/POST /ops/networks/:network/controls` `{ entriesPaused, note }` | `NetworkControls` |
| `GET /ops/disputes`, `POST /ops/*/arbitrate` | Unchanged. |

Keeper health:
- **States.** `stopped` means no run for three intervals. `degraded` means more than 3 failures in the last hour, overdue work, or a low relayer balance.
- **Run log.** Every keeper run is logged (duration, work done, failures). Failures are split into `rpc`, `source`, `program` and `other`.
- **Overdue work.** Receipts waiting more than 5 minutes, unpaid settlements older than 5 minutes, finalizations past their deadline by two keeper intervals, and auto-resolved results whose provider keeps failing.
- **Alerts.** At most once per state change, posted to `OPS_ALERT_WEBHOOK_URL` (Discord-style `{ content }`). `alerts.channel` reads `team webhook` or `not configured`. A stopped keeper can't alert about itself: that alert fires when `/ops/keeper` is read, or when the keeper runs again.

Operator queue and actions:
- **Queue scope.** `/ops/queue` covers markets from the last 30 days (up to 300 pools and 300 parlays) that need attention or have unpaid records. Stream quick bets are included, and their `groupName` ends in `· stream`. It is cached for 15 seconds.
- **Retries.** `/ops/settlements/:id/retry` needs a `note` (3–300 characters). It first looks for a payout that already landed on chain, then pays it if none did. Records that are `paid` or `mismatch` answer `409`.
- **Pauses.** Pausing blocks pool and parlay creation, stakes, tickets (solo and shared), co-owner shares, stream bet creation and Blink stakes. Each pause, resume and retry is logged with the operator and note.

## 5. Settlement reference

Every transaction, queue item and payout carries a `SettlementReference`:
- `chain`, `network` and `deployment`;
- `kind`, `market` and `ticket`;
- `collateral`;
- `rules`: `pool:v1`, or `parlay:v1:<legsHash>`.

An issued position keeps its reference after a redeploy or a rules change. Base Sepolia uses the same shape, with its own `operationId` flow (see section 1).

## 6. Errors

Error responses keep the shape `{ ok: false, error: { code, message, reason?, details? } }`, with the nine existing codes and HTTP statuses.
- **Client.** `request()` throws a `ConsumerError` carrying `code`, `message`, `reason` and `details`.
- **What to branch on.** Branch on `reason`; for everything else, show `message`.
- **Examples.** `errorFixtures` has one envelope per reason.

| reason | code | when |
|---|---|---|
| `SHARED_PARLAYS_DISABLED` | `UNAVAILABLE` | The shared-slip migration isn't applied yet. |
| `REVIEW_CHANGED` | `CONFLICT` | The slip review number moved. |
| `APPROVAL_MISSING` | `CONFLICT` | Not every co-owner approved the current review. |
| `WALLET_MISMATCH` | `CONFLICT` | The wallet isn't the one approved for this share. |
| `MARKET_CLOSED` | `CONFLICT` | Entries are closed. |
| `STAKE_OUT_OF_RANGE` | `INVALID_INPUT` | The stake is below the pool's minimum or above its maximum. The message states the range. |
| `ALREADY_FUNDED` | `CONFLICT` | This share is already paid. |
| `LIMIT_EXCEEDED` | `FORBIDDEN` | The 24-hour spending limit would be exceeded. |
| `COOLING_OFF` | `FORBIDDEN` | The cooling-off period is active. |
| `ENTRIES_PAUSED` | `UNAVAILABLE` | The network is paused for new entries. |
| `PREVIOUS_PENDING` | `CONFLICT` | `details.pending` is the waiting transaction. |
| `TX_NOT_CONFIRMED` | `INVALID_INPUT` | The receipt's transaction isn't confirmed (yet). |
| `TX_EFFECT_MISMATCH` | `INVALID_INPUT` | It confirmed, but it doesn't do what this receipt claims. |
| `RESOLVER_ONLY` | `FORBIDDEN` | Only the market's resolver can do this. |
| `OPERATOR_ONLY` | `FORBIDDEN` | Only operators can do this. |

## 7. Auth summary

| resource | who |
|---|---|
| `/transactions*` | The user who prepared the operation (others get `404`). |
| `/pools/:id/payouts`, `/account/payouts` | The position's original owner. |
| `/parlays/:id/payouts` | Co-owners of the ticket. |
| `/groups/:id/host-queue` | Group owner and hosts. |
| `/ops/*` | Operators. |
| Prepare, fund and approve | A signed-in member, with a wallet linked to their own account on that network. Each owner signs only their own share. |

## 8. Deploying

Environment variables (API):

| variable | default | |
|---|---|---|
| `OPS_ALERT_WEBHOOK_URL` | unset | Team channel webhook for keeper alerts: a Discord or Slack incoming webhook (the message is sent as both `content` and `text`). |
| `KEEPER_INTERVAL_SECONDS` | `15` | The keeper schedule, for "stopped" detection. |
| `SLEDGE_DEPLOYMENT` | from `VERCEL_ENV` | `production`, `staging` or `local`, shown in keeper health and alerts. |


- **Order.** Run `pnpm migrate` (`ops_0001_chain_transactions`) **before** deploying the API. Without it, prepare routes answer `503 UNAVAILABLE` ("Sledge is being upgraded"); reads are unaffected. The migration is additive, so the current production code runs fine on the migrated database.
- **Stopped-keeper alert.** The keeper alerts on its own state changes, but it can't report that it has stopped. The public root `/health` includes `keeper: { state: "running" | "stopped", lastRunAt, lastSuccessAt, intervalSeconds }`; `stopped` means no run for three intervals.
  - `.github/workflows/keeper-heartbeat.yml` reads production and staging `/health` every 5 minutes from GitHub Actions, outside Vercel and Supabase. GitHub may run it late, so expect detection within roughly 5–20 minutes.
  - On a stopped or unreachable keeper it opens one issue labelled `keeper-heartbeat` and posts to the repository secret `OPS_ALERT_WEBHOOK_URL`. On recovery it closes the issue and posts again.
  - Run it by hand from Actions, with "test" ticked to post a test message.
- **Payout history.** After deploy, the reconciler backfills settled markets from their receipts and chain history (section 2, "`paidAt` and payouts found in chain history"). Imported payouts keep their claim time. Those paid before `ops_0001` was applied show in Activity already read.

## 9. Implementation order (Engineer A)

Steps 1–6 are implemented on this branch (12 Dec), and the PGlite tests pass. Step 7 (staging) is next.

1. **Migration `ops_0001_chain_transactions`** (additive only):
   - `chain_transactions`, with a partial unique index on the action key;
   - `settlement_records`, unique per position and recipient slot;
   - `keeper_runs`;
   - `network_controls`.

   Rollback means redeploying the previous commit; the tables are then simply unused.
2. **Prepare routes** record operations and return `PreparedTransactionMeta`; `PREVIOUS_PENDING` is enforced.
3. **Sync, GET, the open list and the reconciler** in the keeper drain.
4. **Effect checks** for tracked operations and the receipt routes, plus the spending-limit usage fix. Covered by PGlite tests.
5. **Settlement records** from the keeper, and the payout routes.
6. **Keeper health, alerts, the host queue, ops routes and network controls.**
7. **Staging**, then the first staging merge checkpoint.

## Found while mapping the current flow (fixed in step 4, on this branch)

- **Fund receipts can be inflated.** `POST /parlays/:id/receipts` with `kind: "fund"` accepts any confirmed transaction that the wallet signed and that touches the ticket, once the wallet's funded bit is set. An objection transaction, or a crafted one, could record the share again.
- **That inflation reaches the limit display.** `authorizedAmount()` adds recorded stake and parlay receipts to funding authorizations, so an inflated receipt raises the displayed usage. It can't bypass a limit; it can only overstate usage.
- **Pool and parlay `create` receipts** use the same loose check. A crafted transaction touching an unconfirmed market's address could mark it confirmed and post its chat card. The market would still read as `pending` from chain.
