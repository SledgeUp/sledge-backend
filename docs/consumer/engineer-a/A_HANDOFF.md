# Engineer A → Engineer B handoff: C1–C4 economics

**From:** A · **To:** B · **Date:** 1 December 2026 · **Interface version:** `economics-0.1`, plus fixtures `a-c0-economics-0.1`
**Where it lives:** `SledgeUp/sledge-consumer`, the one repository B works in for the app and the EVM side. It was first merged in `vertigo-archive` (PR #1) as our common baseline, then ported here with history (`cherry picked from` lines).

This closes Engineer A's brief ([ENGINEER_A.md](../ENGINEER_A.md)) as far as it can be closed without outside access. In short:
- **Done:** A1 and A2 (all of A's C1 and C2 items).
- **Delivered as gated interfaces:** A3. Overtime's API key and the vault audit are outside our control.
- **Delivered with evidence:** A4's ledger and settlement hardening. The operator support tooling is still open (see "Limits").

## 1. What you can build on today

| Brief item | Status | Where |
| --- | --- | --- |
| **A1:** pure `prediction-core` (allocation, rounding, scoring, ties, owner shares) | **Done.** Reproduces all 30 C0 golden fixtures exactly, with 3,000-case conservation sweeps | `packages/prediction-core` |
| **A1:** PostgreSQL ledger | **Done.** Double-entry and append-only. Balanced journals, locked in account-id order. No negative user, pot or fee accounts. Reconciliation is independent | `consumer-api/src/economics/ledger.ts` |
| **A1:** test funding | **Done.** 1,000 sandbox credits once per (user, epoch, asset); rejoining never re-grants | `POST /economics/grant` |
| **A1:** idempotent commands | **Done.** `UNIQUE(actor, key)` with a parameter hash. A replay returns the stored receipt; a changed payload returns 409 | `ledger.ts → command()` |
| **A1:** catalog from one venue | **Partial (honest).** Overtime's league list (Cricket, Soccer) is real and keyless. Markets, odds and proofs return 401 without an approved key, so they are reported unavailable rather than invented | `GET /economics/venue` |
| **A2:** native pari-mutuel pools | **Done.** Frozen terms with digest, a db-clock cutoff, stake limits, a resolver barred from positions, estimates from actual totals, and settlement via the core | `economics/pools.ts` |
| **A2:** competitions | **Done.** Common question set. Team entries come from your `lockRoster` snapshot; each member funds their own share (that is their consent). Answers stay private until close. Sponsor prefund and return; winner takes all with equal ties | `economics/contests.ts` |
| **A2:** resolution and durable jobs | **Done.** propose (with evidence) → objection window → dispute → independent reviewer → final; a silent resolver voids. Jobs are idempotent, use the db clock, and notify through your `notifyMember` | `economics/resolution.ts`, `economics/index.ts → drain()` |
| **A3:** external execution and joint ownership | **Gated.** A `VenuePort` exists, with an Overtime adapter. Execution reports `disabled`, with the reason, until the API key, Overtime's written terms and the vault audit arrive. Nothing is simulated as live | `economics/venue.ts` |
| **A4:** hardening | **Partial.** Covered: idempotency, conservation, repeated drains, refunds, a zero-mismatch reconciliation, the consumer isolation check, and the legacy inventory and claims proof (PR #46). Open: support tools and the restore rehearsal | tests below |

## 2. How to mount it (your composition root, already proposed on this branch)

```ts
import { createConsumerApi, economics, overtimeVenue } from "@vertigo/consumer-api";
const econ = economics({
  grantEpoch: Number(process.env.CONSUMER_GRANT_EPOCH ?? 1),
  venue: overtimeVenue({ apiKey: process.env.OVERTIME_API_KEY }),
});
createConsumerApi({
  ...,
  mountEconomics: process.env.CONSUMER_ENVIRONMENT === "sandbox" ? econ.mount : undefined,
  drainJobs: database && process.env.CONSUMER_ENVIRONMENT === "sandbox" ? () => econ.drain(database) : undefined,
});
```

`next.config.ts` adds `@vertigo/prediction-core` to `transpilePackages`. The migration `economics_0001_ledger_pools_contests` is appended to your runner manifest after `social_0003`; it grants `consumer_runtime` only the rights it needs, so journals and entries are insert-only. Every command opens one transaction and calls your ports inside it:
- `socialAccess.authorize`, with `group.read`, `market.publish` (hosts and owners) or `market.commit`;
- `socialAccess.lockRoster`;
- `notifyMember`.

## 3. Route map (`/api/v1`, JSON envelope `{ ok, data | error }`)

| Method and path | Who | Notes |
| --- | --- | --- |
| `GET /economics/balance` | member | `{ asset: "sandbox-credit", available, reserved, granted }` (minor-unit strings, 6 decimals) |
| `POST /economics/grant` | member | Idempotent per epoch |
| `GET /economics/receipts` | member | Signed changes to your available balance: grant, stake, payout, refund, sponsor |
| `GET /groups/:id/native-pools` · `POST /groups/:id/native-pools` | group read · host/owner | Body `nativePoolInput` |
| `GET /native-pools/:id` | group read | `NativePool`: totals, people per side, my entries, `can*` flags, proposal, settlement, `myResult` |
| `POST /native-pools/:id/quote` | group read | `{ side, stake }` → C0 estimate (`refund_if_unchanged` when the other side is empty) |
| `POST /native-pools/:id/stake` | `market.commit` | `{ side, stake, idempotencyKey }` → `{ receipt, pool }`. 403 resolver, 400 limits, 409 key reuse, 410 closed |
| `POST /native-pools/:id/actions` | per action | `close` · `propose {outcomes:[x], evidence}` (resolver) · `object {reason}` (participant, inside window) · `review {decision: uphold or void, evidence}` (reviewer) · `finalize` |
| `GET /groups/:id/contests` · `POST /groups/:id/contests` | group read · host/owner | Body `contestInput`. A free contest needs a sponsor; the sponsor is debited at publish |
| `GET /contests/:id` | group read | Other entries' answers are `null` until close |
| `POST /contests/:id/entries` | `market.commit` | `{ teamId?, teamVersion?, label, answers, idempotencyKey }`. Teams use `lockRoster`; the fee is split equally, with the remainder to the first members |
| `POST /contest-entries/:id/fund` | roster member | Pays your share. The entry locks when all members have funded before close |
| `POST /contests/:id/actions` | per action | As for pools; `outcomes` has one entry per question (`yes`, `no` or `void`) |
| `GET /economics/venue` | member | Overtime status: `catalog: leagues-only`, `execution: disabled` plus the reason |
| `POST /internal/jobs/drain` | job secret | Closes, finalizes and voids-if-silent, settles, then returns `reconciliation` |

DTOs live in `consumer-contracts/src/economics.ts`, a proposal for your shared-schema review.

**Replacing your practice adapter (your C2 item):**

| Your practice concept | Use instead |
| --- | --- |
| `practice_quotes` (fixed 6 or 12) | `POST /native-pools/:id/quote` with any stake within the limits |
| `commit-pool` / `confirm-pool` | `POST /native-pools/:id/stake`; there is no separate confirm, because the receipt is authoritative |
| `join-contest`, `answers`, `approve`, `lock` | `POST /contests/:id/entries`, then each member calls `POST /contest-entries/:id/fund`. Funding is the approval |
| `propose`, `object`, `review`, `finalize`, `expire`, `credit` | `/actions` plus the job drain; credit happens automatically at settlement |
| `sideTotals`, standings, receipts | `NativePool.totals`, `settlement.standings`, `/economics/receipts` |

## 4. Rules frozen in code (C0 defaults; change only through the decision log)

- **Pool payout:** `gross = stake + floor((L − fee) × stake / W)`. The fee comes from the losing side only, so a correct pick never loses money.
- **Pool refunds:** void, one-sided, below `minParticipantsPerSide`, or a silent resolver.
- **Rounding:** every split rounds down. The remainder goes to `rounding:sandbox-credit` and is always smaller than the number of recipients.
- **Competitions:**
  - void questions are dropped for everyone;
  - winner takes all, with equal tie splits;
  - the fee applies to entry fees only;
  - the sponsor is never charged and is returned on cancel;
  - owner weights are frozen at lock (contributions, or equal for a free entry);
  - unlocked entries are refunded at settlement.
- **Conflict of interest:** the resolver cannot stake or enter. The reviewer is the named member, or else any other owner or host, and never the resolver.

## 5. Evidence (`pnpm check` passes)

- `packages/prediction-core` (33 tests): every C0 pool, estimate, contest and joint fixture is `toEqual` to the golden JSON, plus seeded sweeps for conservation and split remainders.
- `consumer-api/src/economics.test.ts` (10 tests, real Hono routes on PGlite, your migration runner and your ports):
  1. a grant is issued once, and outsiders are blocked;
  2. the **Pavilion pool (P01) pays 50 / 30 / 20 exactly**, with a replayed key not double-debiting, a changed key returning 409, the resolver blocked, and the quote matching C0 E01;
  3. an objection is upheld by the reviewer;
  4. a one-sided pool is refunded through the drain, and a second drain does nothing;
  5. a dispute is voided by the reviewer and everyone is refunded;
  6. a team contest with two tied teams pays each member +50;
  7. a free three-way tie sends one micro-credit to rounding (C06);
  8. a contest below its minimum refunds entries and the sponsor (C04);
  9. the venue reports honestly;
  10. the ledger ends at zero mismatch (`sumOfAllBalances = 0`).
- Your 18 B1–B3 tests still pass. The isolation check covers 4 consumer packages and 825 dependency nodes, with no 1inch, Uniswap, World or ENS.

## 6. Limits and what is still open

1. **C3 execution** is blocked outside engineering: Overtime's API key, its written confirmation that escrow pooling is allowed, the vault contract and its audit, and legal review. Collaborative intents (consent digest, bounded quote envelope, reservation state machine) are specified in `c0/C0_ARCHITECTURE.md`; the reservation state machine is not built yet. Until then your B3 slips keep their honest `individual-fixture` mode.
2. **Catalog:** Overtime league data only, without a key.
3. **A4 operator tools** (stuck-intent console, correction workflow, restore rehearsal) are not built. The `drain` output carries reconciliation, so any mismatch shows up in each job run.
4. **Team shares:** team entry fees are split equally. Custom contribution splits (such as C01's 60/40) need a small input extension if we want them.
5. **Concurrency:** command transactions rely on row locks (`FOR UPDATE` on the pool or contest, then balances in account-id order). Serializable retries on 40001/40P01 should wrap `db.transaction` in your composition root for hosted Postgres; PGlite cannot exercise real contention.
6. **Solana:** the Sledge program (SledgeUp/sledge-protocol) implements the same pool and contest rules on-chain. These are the same C0 rules, so prediction-core is the shared reference for both chains.

## 7. Decisions for us both (decision log)

- Accept the economics-0.1 routes and DTOs as the C2 contract, or tell me what to change.
- Approve the composition-root edits. (The Vertigo-only `check-structure.mjs` does not exist in this repository; `prediction-core` is covered by the root `typecheck`, `test` and the isolation check.)
- Custom team contribution splits: needed for the pilot?
- Where the remaining C3 work lives once we move to SledgeUp: Base vault (`sledge-evm`) versus Solana first.
