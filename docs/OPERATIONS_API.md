# Operations API: transaction recovery, host queue, keeper health (proposal v0)

Engineer A, 11 December 2026. This is the "before parallel implementation" checkpoint deliverable from the beta handoff. Engineer B and Agent B can build screens against the fixtures now. The routes don't exist yet, so nothing here is live.

- Types: [`packages/consumer-contracts/src/operations.ts`](../packages/consumer-contracts/src/operations.ts)
- Fixtures: [`packages/consumer-contracts/src/operations-fixtures.ts`](../packages/consumer-contracts/src/operations-fixtures.ts), exported as `operationsFixtures` from `@vertigo/consumer-contracts`.

Field names can change until both of us agree on them. Every change updates the types and the fixtures together, and a typecheck keeps the two in step.

## 1. Transaction status and receipt recovery

### Why the server can recover receipts on its own

The relayer signs every prepared transaction first, as fee payer. On Solana, the first signature is the transaction id, so we know the id **before the wallet signs**. The API will store a row for every prepared transaction, keyed by that signature. A background job then reconciles each row against the chain. A receipt is recovered after a refresh, a closed tab or a server restart without any help from the browser.

### Statuses

| status | what it means | `nextAction` | example copy |
|---|---|---|---|
| `prepared` | Signed by the relayer; not seen on chain; blockhash still valid. | `wait` | "Waiting for your wallet. If you already approved it, we'll confirm it here." |
| `submitted` | Seen on chain, not confirmed yet. | `wait` | "Your 4 USDC share is on its way." |
| `confirmed` | Confirmed and checked; receipt not recorded yet (retrying). | `wait` | "Confirmed on Solana. We're adding it to your ticket." |
| `recorded` | Confirmed, checked and stored. Final. | `none` | "You paid your 4 USDC share." |
| `failed` | Landed, but the program rejected it. No collateral moved. Final. | `prepare_again` | "Solana rejected this payment because the parlay had closed. Nothing was taken." |
| `expired` | Blockhash expired before it landed. Nothing moved. Final. | `prepare_again` | "This payment was never sent, so nothing was taken. You can try again." |
| `mismatch` | Confirmed, but the signer, account, token or amount isn't what was prepared. An operator reviews it. Final. | `contact_support` | "We couldn't match this transaction to your share. Sledge is checking it." |

`chainTxNextAction(status)` in the contracts is the single mapping from status to next action, and both sides use it.

**Rule: never offer a second transaction for the same action while one is waiting.** A `prepared` transaction may already be in a wallet's outbox. Prepare routes will return `409 CONFLICT` with reason `PREVIOUS_PENDING` until the earlier transaction is `expired` or `failed`. That takes at most about 90 seconds after the blockhash expires. This is how a slow confirmation is kept from turning into a double payment.

A chain failure is never shown as confirmed. `confirmed` and `recorded` are set only after `getTransaction` returns `meta.err == null` and the effect check below passes.

### Routes

All three routes are available only to the user who prepared the transaction. Anyone else gets `404`.

| route | returns | notes |
|---|---|---|
| `GET /transactions/:signature` | `ChainTransaction` | Reads the stored row. It may also check the chain if `checkAfter` has passed. |
| `POST /transactions/:signature/sync` | `ChainTransaction` | Checks the chain now and records the receipt if it is confirmed. Idempotent. Call it right after the wallet returns, and on page load for every open transaction. Concurrent calls serialize on the row. |
| `GET /transactions?open=1` | `ChainTransaction[]` | The actor's `prepared`, `submitted` and `confirmed` transactions from the last 24 hours. Used for the "we're still checking your payment" banner after a refresh. |

Every prepare response (`MarketPrepared` and `MarketParlayPrepared`) also gains `signature`, `expiresAt` and `action` (`PreparedTransactionMeta`), so the client can follow the transaction without decoding it.

The current `POST /pools/:id/receipts` and `POST /parlays/:id/receipts` routes keep working and become thin wrappers around `sync`. Old receipts and their wallet and network ownership stay as they are.

### Effect checks before recording

Today a receipt is recorded once the transaction is "confirmed, signed by this wallet, touches this account", plus a parsed `Staked` event for stakes. The new check looks at the instruction and the token movement:

| action | recorded only if |
|---|---|
| `pool.stake` | The program's `Staked` event for this pool has `owner = wallet` and the prepared side and amount. |
| `parlay.ticket` | The tx contains `create_entry` and `fund_entry` for this entry, and the leader's funded bit is set. The wallet's USDC account fell by `shares[0]`, net of any faucet top-up in the same tx. |
| `parlay.fund` | The tx contains `fund_entry(entry, member = wallet)`, the member's funded bit is set, and the wallet's USDC fell by `shares[i]`. |
| `pool.create` / `parlay.create` | The tx contains `create_pool` / `create_contest` for the prepared address, and the account exists. |
| `*.propose` / `*.object` | The tx contains the matching instruction for this market, signed by the wallet. |

If a check fails, the transaction goes to `mismatch` and is sent to the operator queue.

### Funding guards (unchanged behaviour, now in the rehearsal)

- **Own share only.** A person authorizes and pays only their own share, from a wallet linked to their own account. The leader can't fund a co-owner's share, and nobody can pay a share twice.
- **Account limits.** The daily limit and cooling-off period apply per person, to their own share, both when the transaction is prepared and under the row lock in `reserveFunding`.
- **Pauses.** A network pause (section 4) blocks new entries. It never blocks receipts, results, objections, payouts or refunds.

## 2. Host queue

`GET /groups/:groupId/host-queue` returns a `HostQueue`, with one item per pool or parlay in the group. Owners and hosts can read it; members get `403`. Completed items stay listed for 7 days.

| state | derived from | `dueAt` |
|---|---|---|
| `needs_result` | Closed on chain and not proposed. | `resolveBy`: after this time the event voids and everyone is refunded. |
| `objection_window` | Proposed, and the window is still open. | When the window closes. |
| `disputed` | Disputed on chain. | The dispute timeout (24 hours). |
| `awaiting_payout` | Final, with payouts or refunds still due. | Not set (`null`). |
| `complete` | Final, with everything paid or refunded. | Not set (`null`). |

`delay` explains why an item is held up: `waiting_for_source`, `source_unavailable`, `keeper_behind`, `rpc_unavailable`, `relayer_low` or `arbiter_review`. The message is safe to show to a host. Hosts never see arbiter actions, other groups, raw errors or retry counts.

## 3. Operators

These routes are available only to operators (`CONSUMER_OPERATOR_USER_IDS`); everyone else gets `403` with reason `OPERATOR_ONLY`.

| route | returns |
|---|---|
| `GET /ops/keeper` | `KeeperHealth` for this deployment. |
| `GET /ops/queue` | `OpsQueueItem[]` across groups: the host queue fields, plus failures, the last error and the settlement records. |
| `POST /ops/settlements/:id/retry` `{ note }` | `SettlementRecord`. Retries only eligible records (`due`, `retrying` or `failed`); the actor and note are logged. |
| `GET/POST /ops/networks/:network/controls` `{ entriesPaused, note }` | `NetworkControls`. |
| `GET /ops/disputes`, `POST /ops/*/arbitrate` | Unchanged. |

### Keeper health

- **States.** `stopped` means no run for three intervals. `degraded` means failures, overdue work or a low relayer balance in the last hour.
- **Failure types.** Failures are split into `rpc`, `source`, `program` and `other`, so a provider outage isn't mistaken for a stopped keeper.
- **Alerts.** Alerts go to the existing team channel, at most once per state change.

### Payout ledger

The program already prevents double payment: each claim closes the position account, so a second claim fails. What we don't have is an off-chain payout ledger.

Each `SettlementRecord` will hold:
- the **original recipient wallet**;
- the **expected amount**, computed from chain state;
- the **paid amount**, read from the program's `Claimed` and `MemberPaid` events.

Because records are keyed by the position, repeated or concurrent keeper runs update the same record.

## 4. Settlement reference and network controls

Every transaction, queue item and settlement record carries a `SettlementReference`. Its fields are:
- `chain`, `network` and `deployment` (program id or contract address);
- `kind`, `market` and `ticket`;
- `collateral` (token, symbol, decimals);
- `rules`: `pool:v1`, or `parlay:v1:<legsHash>`.

**An issued position keeps its recorded reference** after a redeploy or a rules change. Base Sepolia uses the same shape, with `chain: "base"` and `network: "base-sepolia"`.

`entriesPaused` applies per network. It blocks `pool.create`, `pool.stake`, `parlay.create`, `parlay.ticket` and `parlay.fund`, returning `503 UNAVAILABLE` with reason `ENTRIES_PAUSED`. Receipt reading and syncing, results, objections, arbitration, payouts and refunds keep running.

## 5. Errors

The envelope stays `{ ok: false, error: { code, message } }`, with the existing nine codes and HTTP statuses. A new optional field, `error.reason`, is a stable sub-code for the cases a screen branches on:

- `SHARED_PARLAYS_DISABLED`
- `REVIEW_CHANGED`
- `APPROVAL_MISSING`
- `WALLET_MISMATCH`
- `MARKET_CLOSED`
- `ALREADY_FUNDED`
- `LIMIT_EXCEEDED`
- `COOLING_OFF`
- `ENTRIES_PAUSED`
- `PREVIOUS_PENDING`
- `TX_NOT_CONFIRMED`
- `TX_EFFECT_MISMATCH`
- `RESOLVER_ONLY`
- `OPERATOR_ONLY`

For any other error, show `message`. `errorFixtures` has an example envelope for each reason.

## 6. Auth summary

| resource | who |
|---|---|
| `/transactions*` | The user who prepared the transaction (others get `404`). |
| `/groups/:id/host-queue` | Group owner and hosts. |
| `/ops/*` | Operators. |
| Prepare, fund and approve | A signed-in member, with a wallet linked to their own account on that network. Each owner signs only their own share. |

## 7. Implementation plan (Engineer A)

1. **Migration `ops_0001_chain_transactions`**, additive only:
   - `chain_transactions`, keyed by signature, with the reference, status, reason, `last_valid_block_height` and timestamps;
   - `settlement_records`, unique per position and kind;
   - `keeper_runs`;
   - `network_controls`.

   All tables get `consumer_runtime` grants. Rollback means redeploying the previous commit; the new tables are then simply unused, and nothing is dropped.
2. **Prepare routes** write a `chain_transactions` row and return `PreparedTransactionMeta`.
3. **Sync, GET and the open list**, plus a reconciler in the keeper drain. It uses batched `getSignatureStatuses`, a per-tick budget, and RPC errors are kept separate from real failures.
4. **Effect checks** (section 1). Integration tests on PGlite cover:
   - duplicate and concurrent sync;
   - a confirmed transaction with a missing receipt after a restart;
   - an expired blockhash;
   - a program error;
   - a crafted transaction that touches the entry.
5. **Settlement records, keeper health, alerts, host queue and the ops routes.**
6. **Staging**, then the first staging merge checkpoint.

## Found while mapping the current flow

- **Fund receipts can be inflated** (fixed in step 4). `POST /parlays/:id/receipts` with `kind: "fund"` accepts any confirmed transaction that the wallet signed and that touches the entry account, as long as the wallet's funded bit is already set. A second such transaction (an objection, or a crafted transaction that lists the entry) would record another receipt with the same share. Only the off-chain portfolio and stats are affected; on-chain money and daily limits aren't, because limits use funding authorizations.
- **Pool `create` receipts** use the same loose check, so a crafted transaction touching an unsigned pool's address could mark it confirmed and post its card in chat. The pool would still read as `pending` from the chain.
- **`markets_0004_shared_parlay_workspace` was not applied on hosted** as of 11 Dec, 16:30 UTC. Shared slips answer `503 UNAVAILABLE` until it is. The code checks for the migration first, so nothing else is affected.

## Questions for Engineer B

1. **Paused funding.** Should a co-owner be able to fund their share after a pause, for a ticket whose leader already paid? As written, the pause blocks it, and the ticket refunds at close.
2. **Sync timing.** Is calling `POST /transactions/:signature/sync` right after the wallet returns fine, or do you want the prepare route to accept a `submitted` hint?
3. **Host queue scope.** Should it include stream quick bets, or only group pools and parlays? As written, stream bets are left out.
