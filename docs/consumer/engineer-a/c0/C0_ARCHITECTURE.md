# C0 architecture: funding, ownership, ledger and settlement

**Owner:** A · **Date:** 1 December 2026 · **Status:** proposal for the joint C0 freeze (D03, D04, D06). It builds on B's [platform design](../../engineer-b/C0_PLATFORM_DESIGN.md) and [social contract](../../engineer-b/C0_SOCIAL_CONTRACT.md) and keeps B's stack: Supabase PostgreSQL, Hono under Next, the `pg` transaction port, one migration runner and a cron-driven job drain. The economic rules are in [C0_ECONOMICS.md](C0_ECONOMICS.md), the venue choice in [C0_VENUES.md](C0_VENUES.md), and the typed interfaces in [proposed-economics.ts](proposed-economics.ts).

## 1. Decisions proposed

| # | Proposal |
|---|---|
| A1 | Three server-controlled environments: `sandbox` (ledger credits, the closed-pilot default), `testnet` (Base Sepolia escrow with a test token) and `live` (Base USDC, gated separately). Every balance, receipt and fixture carries its environment, and they never mix. |
| A2 | The PostgreSQL ledger is the source of truth for sandbox money. For testnet and live it **mirrors** finalized chain events, never the other way round. |
| A3 | Native pots and contest funds live in one Base escrow contract with per-pool and per-contest accounting, not in a platform omnibus wallet. Pool claims are computed on-chain with the same round-down rule as the ledger. |
| A4 | External individual tickets are **non-custodial**: the user's own wallet or account executes, and we record a reference, never a spendable balance. |
| A5 | A joint venue position exists only through a vault contract that holds the ticket, and only where the venue technically allows it and its terms permit it. Otherwise joint mode is disabled and the UI offers individual tickets. Proposed venue: **Overtime V2 on Base**. There, our vault can call `trade()` and own the ticket (verified in source). Joint mode stays gated on Overtime's API key, its written terms confirmation and a vault audit ([C0_VENUES.md](C0_VENUES.md)). |
| A6 | Isolation is READ COMMITTED plus explicit row locks in one total order. An idempotency row is inserted first, and there is never network I/O inside a transaction. |
| A7 | A owns the job and outbox tables. B's cron calls `drainJobs()`. Every deadline is enforced inside commands; jobs only move state forward eventually. |

## 2. Environments and assets

| Environment | Asset | Funding | Settlement | Used for |
|---|---|---|---|---|
| `sandbox` | `sandbox-credit` (scale 6, non-redeemable) | One grant of 1,000 per `(user, epoch, asset)` from `issuance:sandbox-credit` | Ledger postings only | Closed pilot, C1–C4 walkthroughs |
| `testnet` | Test ERC-20 on Base Sepolia (chain 84532), scale 6 | User wallet → escrow contract; credited after finality | Escrow claims; ledger mirrors the events | C1 chain smoke test, funded-path rehearsal |
| `live` | Native USDC on Base (8453) | Same as testnet | Same as testnet | Only after the funded-release gate |

The client never chooses the environment. It comes from the deployment config (`CONSUMER_ENVIRONMENT`, as B already does) and is stamped on every command. Old Sepolia identities and vTEST are not migrated.

## 3. Native funds: custody and chain design

**Sandbox (pilot):** a commit is one local transaction, `user:available → pool:pot`. No chain is involved. The chain adapter is still used for B's wallet proof and is smoke-tested on Base Sepolia at C1.

**Testnet and live: a `VertigoEscrow` contract on Base** (A designs and tests it; deployment is a separate approval):
- `openPool(poolId, termsDigest, closeAt, feeBps, creatorShareBps, creator, resolver)` is called by the operator at publish. The terms digest anchors the frozen rules.
- `commit(poolId, side, amount, commandId)` transfers USDC from the user, after `approve` or `permit`. It reverts after `closeAt` and records `stake[user][side]`.
- `postOutcome(poolId, outcome, resultDigest)` is callable only by the resolver role, after B and A's off-chain proposal, objection and review flow reaches `final`. Outcome `void`, a one-sided pool or an unmet minimum means refund.
- `claim(poolId)` pays `stake + floor((L − fee) × stake / W)`. This is the same formula and rounding as fixture P01–P10, so the ledger and the chain agree to the unit. Fees go to the treasury and the creator. Rounding dust is swept after a claim deadline.
- Contests use `enter(contestId, amount)` and `sponsor(contestId, amount)`, then `postAllocation(contestId, merkleRoot, total)`. Scoring depends on locked answers held off-chain, so the operator posts an allocation whose total must equal `pot − fee − rounding`. Members then claim with a proof.
- **Trust model, stated plainly:** Vertigo cannot move escrowed funds except under the posted rules. The resolver role still decides outcomes, and contest allocations are posted by the operator but can be recomputed by anyone from the published inputs. An anchor hash alone is not custody.

**Finality policy:** testnet credits at the `safe` head, live at the L1 `finalized` tag. Observations are unique per `(chain, txHash, logIndex)` and are never credited twice. A reorged observation is reversed only if it was never credited, which is why we wait for finality before crediting.

## 4. Ownership models

| Product | Who owns what | Our record |
|---|---|---|
| Native pool | Each `(user, side)` position; settlement per position | Entry receipts (stake) plus one settlement receipt per position |
| Competition | The entry (individual or team); team prize split by weights frozen at lock | Roster snapshot, contributions and weights copied at entry; removal from the group never changes them |
| External individual ticket | The user's own venue account or wallet | Order and position references, observed fills and settlement; **no ledger balance** |
| External joint position | The vault contract holds the ticket; owners hold claims weighted by used funds (fixtures J01–J06) | Intent, approvals, reservation, vault and venue references; allocation by actual proceeds |

On Overtime, a ticket can't be transferred after purchase, so the vault itself must call `SportsAMMV2.trade()`. There are no partial fills: the call either fills inside the slippage bounds or reverts, and on revert every contributor withdraws in full. Anyone can trigger resolution and the payout lands in the vault, so the vault attributes it from ticket state, not from the caller. Tickets must be claimed within 90 days.

Nobody can spend another member's funds. A team or joint commitment needs each member's own funding command or signature. A host never holds others' keys or credentials.

## 5. Ledger

### 5.1 Accounts

One account per `(kind, owner, asset)`. Balances are signed integers in minor units.

| Kind | Owner | May go negative | Purpose |
|---|---|---|---|
| `user_available` | user | no | Spendable (sandbox credits or mirrored finalized deposits) |
| `user_reserved` | user | no | Held for an intent or team entry awaiting other approvals |
| `pool_pot` | pool | no | Confirmed stakes until settlement |
| `contest_entry_pot` / `contest_sponsor` | contest | no | Entry fees and prefunded sponsor money, kept separate |
| `fees_platform` / `fees_creator` | platform / creator | no | Fee income after settlement |
| `rounding` | platform | no | Round-down remainders (always below one unit per recipient) |
| `issuance` | sandbox | **yes** | Source of sandbox grants; balance = −(credits issued) |
| `chain_clearing` | chain and contract | **yes** | Mirror of escrow custody; −balance must equal the contract's token balance |
| `venue_clearing` | venue | **yes** | Counterparty for joint positions; balance = cost − proceeds, reconciled against the venue |

### 5.2 Posting rules (each row is one balanced transaction)

| Command | Debit (−) | Credit (+) |
|---|---|---|
| Sandbox grant | `issuance` | `user_available` |
| Pool commit (sandbox) | `user_available` | `pool_pot` |
| Pool commit (chain, on finalized event) | `chain_clearing` | `pool_pot` |
| Pool settle / refund | `pool_pot` (to zero) | winners' or refunded users' `user_available`, `fees_*`, `rounding` |
| Contest entry / sponsor | `user_available` | `contest_entry_pot` / `contest_sponsor` |
| Contest settle / cancel | both contest accounts (to zero) | owners' `user_available`, `fees_*`, `rounding` (or the sponsor on cancel) |
| Intent reserve | `user_available` | `user_reserved` |
| Intent fill | `user_reserved` (used) | `venue_clearing` (filled cost), `rounding` |
| Release unused | `user_reserved` | `user_available` |
| Intent settle | `venue_clearing` (proceeds) | owners' `user_available`, `rounding` |

Fixtures L01–L04 in `c0-fixtures.json` list these postings line by line for P01, P04, P03 and J02.

### 5.3 Invariants and reconciliation

- Every transaction sums to zero per asset. This is enforced by a deferred constraint trigger and checked again by the reconciliation job.
- Non-negative accounts never go below zero. This is a `CHECK` on the balance row, which is updated in the same transaction as the entries.
- After settlement, `pool_pot`, both contest accounts and `user_reserved` for that intent are exactly zero.
- Reconciliation checks, run by a job and on demand:
  - Σ balances = 0 per asset;
  - each pot equals Σ confirmed stakes until it settles;
  - `−chain_clearing` equals the escrow's on-chain balance;
  - `venue_clearing` equals the venue statement.
- On a mismatch, affected commands are frozen and an operator case is opened. There is never a balancing entry.
- Corrections are new compensating transactions. Receipts are never edited.

## 6. Persistence (A migrations, prefix `market_`)

Proposed tables, added to B's single manifest after `social_0003`:

| Table | Key columns and constraints |
|---|---|
| `assets` | `asset_id` PK, kind, scale, rail_id, environment, chain/token or provider refs |
| `ledger_accounts` | `account_id` PK, kind, owner_ref, asset_id; UNIQUE(kind, owner_ref, asset_id); `allow_negative` |
| `ledger_balances` | `account_id` PK, `balance numeric(78,0)`, version; CHECK(allow_negative OR balance ≥ 0) |
| `ledger_transactions` / `ledger_entries` | tx_id, command_id UNIQUE, kind, ref; entries (tx_id, line) with non-zero amount; deferred sum-zero trigger |
| `commands` | command_id, actor_user_id, operation, idempotency_key, request_hash, status, result; UNIQUE(actor, operation, key) |
| `sandbox_grants` | PK(user_id, epoch, asset_id) → one grant |
| `events` | event_id, version, source (native or provider), provider ids, terms, criteria version, close and determination times; UNIQUE(provider_id, provider_market_id, version) |
| `pools`, `pool_entries`, `pool_settlements` | terms jsonb + digest, status, version; entries with seq, side, stake, status; settlement UNIQUE(pool_id) |
| `contests`, `contest_entries`, `contest_answers`, `contest_settlements` | roster snapshot, contributions and weights; answer revisions and approvals; lock_seq; settlement UNIQUE(contest_id) |
| `result_proposals`, `result_objections`, `result_reviews`, `result_versions` | evidence refs, deadlines, conflicted-role checks; one final version per (event, version) |
| `intents`, `intent_participants`, `external_orders`, `external_positions` | terms digest, bounds, approvals; client_order_id UNIQUE; venue refs |
| `chain_observations` | UNIQUE(chain, tx_hash, log_index), finality, credited_tx_id |
| `jobs`, `outbox` | job: kind, ref, dedupe_key UNIQUE, run_after, attempts, lease_owner, lease_until, state; outbox: fact kind, group scope, recipients, delivered_at |

## 7. Commands, idempotency and lock order

Every money-moving route is a command `{ idempotencyKey, ...input }`. It runs one short transaction, in this **total order**:

1. Insert into `commands` (actor, operation, key, request hash). On conflict with the same hash, return the stored receipt; with a different hash, return `IDEMPOTENCY_CONFLICT`.
2. B's ports, in B's order: principal eligibility → group → membership → roster or draft (`socialAccess.authorize`, `lockRoster`, `lockDraft`).
3. The A resource row (`pools` / `contests` / `intents`) `FOR UPDATE`, checking `expectedVersion`, status and **the database clock** against the deadline.
4. Every `ledger_balances` row the posting touches, `FOR UPDATE` in ascending `account_id`.
5. Insert entries, ledger transaction, receipts, outbox facts and follow-up jobs. Bump versions.

A serialization or deadlock error (`40001` / `40P01`) retries the whole command up to 3 times with the same key. External calls (chain, venue) happen only after commit, from a job that holds a lease. A timeout never means "failed": the job queries the venue or chain by its stored client ID before any retry or release.

## 8. Resolution, settlement and jobs

- **Native result (D04):** the named resolver proposes after `determinationAt` (deadline +24 h; the backup takes over after that). Affected participants may object for 24 h, and the independent reviewer decides within 48 h. A missed deadline or missing evidence means void and refund. A resolver, backup or reviewer with a position in the pool or contest gets `CONFLICTED_ROLE`. Venue results come from the venue and are never overridden by a group.
- **Settlement** happens once per pool or contest (UNIQUE settlement row), after the result is `final` or `voided`. It is one transaction: lock the resource, lock balances in order, post, write receipts and outbox facts.
- **Job kinds:**
  - `pool.close` and `contest.lock` at the cutoff (commands also refuse late entries);
  - `result.deadline` (proposal, objection and review windows);
  - `pool.settle` and `contest.settle`;
  - `chain.observe` (cursor-based, finality-gated);
  - `intent.expire`, `intent.reconcile` and `venue.settlement`;
  - `ledger.reconcile`.
- **Job mechanics:** dedupe key per (kind, ref, version). A worker claims a small batch under a short lock, sets a lease, does the I/O outside the transaction, then commits the result idempotently. Retries use backoff, and failures go to a dead-letter queue with an operator case.
- **Notifications:** outbox facts are written in the same transaction as the money; B delivers them with membership filtering (`notifyMember`).

## 9. Module boundary and interfaces

[`proposed-economics.ts`](proposed-economics.ts) defines Zod inputs and read models for accounts, pools, contests, results, catalog extensions and C3 intents. It also defines the ports (`SocialAccess`, `ChainPort`, `VenuePort`) and the factory B's composition already expects:

```ts
const econ = createEconomics({ db, social: socialAccess, environment, now, chain, venue, notify });
createConsumerApi({ ..., mountEconomics: econ.mount, drainJobs: econ.drainJobs, readPublicCatalog: econ.readPublicCatalog });
```

Routes follow B's sketch (§4 of the social contract): `/accounts`, `/pools`, `/pools/:id/stake-review`, `/pools/:id/commit`, `/contests`, `/contests/:id/entries`, `/entries/:id/{fund,answers,approve,lock}`, `/events/:id/proposals`, `/proposals/:id/{objections,review}`, and C3's `/execution/*` and `/intents/*`.

Two proposed changes to shared types:
1. Error envelope gains an optional `reason` (domain code), `retryable` and `requestId` beside B's HTTP-level `code`.
2. `catalogItem` gains venue, market ID, outcomes, observed price (display only), freshness and a capability object. `executionEnabled` moves from a catalog-wide `false` literal to a per-item capability.

To typecheck the proposal against `consumer-contracts`' zod and types, run `node_modules/.bin/tsc -p docs/consumer/engineer-a/c0`.

## 10. Legacy exclusion (1inch / Uniswap and the rest)

- The consumer packages already have **no** dependency on 1inch, SwapVM, Uniswap, Permit2, World ID, ENS or any legacy workspace package.
- [`check-consumer-isolation.mjs`](check-consumer-isolation.mjs) proves it, and should be wired into consumer CI by B. It follows `@vertigo/*` workspace dependencies, source imports, the installed tree (823 nodes today) and env templates.
- Pointed at the legacy `@vertigo/api` as a negative test, it reports 62 violations.
- Legacy claim and resolve paths stay as documented in [VENUE_DEPENDENCY_INVENTORY.md](../VENUE_DEPENDENCY_INVENTORY.md). PR #46 removes the venue code from the live hackathon app while keeping claims. No global deletion before D08.

## 11. C1 plan and what A needs from B

C0 is overdue, so the plan is compressed:
- **C1 (by 2 December):**
  - `packages/prediction-core`: TypeScript allocation and scoring, reproducing `c0-fixtures.json` exactly;
  - `market_0001` migrations (assets, ledger, commands, grants, events);
  - the sandbox grant and balance routes;
  - catalog ingestion from the chosen venue;
  - the job table and drain.
- **C2 (by 4 December):** pools, contests, results and settlement behind `createEconomics`, replacing B's practice adapter screen by screen.
- **C3 (5–6 December):** Overtime adapter. The keyless game catalog comes first; quotes and individual non-custodial tickets once the API key arrives. The joint vault is written and tested against Optimism Sepolia, but stays disabled until the API key, Overtime's terms confirmation and an audit are in place. Without a key, C3 ships drafts plus an honest execution-disabled state.

From B:
1. Approve or adjust these shapes at C0.
2. Append `market_*` migrations to the manifest.
3. Wire `createEconomics` into the composition.
4. Accept the error-envelope and catalog extensions.
5. Add `check-consumer-isolation.mjs` to consumer CI.
