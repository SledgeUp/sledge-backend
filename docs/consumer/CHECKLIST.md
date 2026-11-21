# Consumer rebuild: shared work checklist

**Tracking document for both engineers. Last updated 21 November 2026 (repository state at `2536c89`).** Tick an item in the same PR that delivers it and link the evidence. A tick records delivered work only. It does not close a decision: decisions close in [DECISION_LOG.md](DECISION_LOG.md), with both engineers' review.

Owners: **A** = Engineer A (pricing, ledger, settlement, 1inch/Uniswap removal), **B** = Engineer B (app, identity, groups, World/ENS removal, shared integration), **Both** = joint. Scope and wording follow [TEAM_BUILD_PLAN.md](TEAM_BUILD_PLAN.md), [ENGINEER_A.md](ENGINEER_A.md), [ENGINEER_B.md](ENGINEER_B.md) and [SHARED_CONTRACT.md](SHARED_CONTRACT.md). If this file and those disagree, the plans win; fix this file.

## Where we are

- **Direction:** hybrid, confirmed 17 November (social cricket/football groups, matchday rooms, genuinely joint-priced predictions, free points, server ledger).
- **Decisions:** D01 partly confirmed; D02–D08 **open**. Shared contract **not frozen**. No consumer package exists yet.
- **Allowed now:** research, prototypes, disposable spikes and inventories. Production schemas and features wait for D01–D07. Destructive legacy cleanup waits for D08.

## Done

- [x] **A** Venue dependency inventory (1inch, Aqua, SwapVM, Uniswap v4, Permit2): [VENUE_DEPENDENCY_INVENTORY.md](engineer-a/VENUE_DEPENDENCY_INVENTORY.md) (#42)
- [x] **A** Read-only legacy inventory at Sepolia block 12147718: [LEGACY_INVENTORY_2026-11-16.md](engineer-a/LEGACY_INVENTORY_2026-11-16.md) (#42)
- [x] **A** Independent-markets economics, kept as a labelled control baseline: [D02 examples](engineer-a/D02_PRICING_EXAMPLES.md), [D03 simulation](engineer-a/D03_BACKING_SIMULATION.md), [core contract v0](engineer-a/PROPOSED_CORE_CONTRACT.md) (#42)
- [x] **A** D02 mechanism benchmark, full-joint LMSR versus LOPMM, parity-checked against `lopmm-core`. Covers equal-marginal/different-joint evidence, an impossible-state example and cancellation candidates: [D02_JOINT_MECHANISM_REPORT.md](engineer-a/D02_JOINT_MECHANISM_REPORT.md) (#43, #44)
- [x] **Both** Hybrid direction confirmed; D01 sports (cricket, football) confirmed ([decision log](DECISION_LOG.md))

## 1. Decisions to close (implementation gate)

D02 and D03 are coupled: close them together. Record each item using the decision-log template.

- [ ] **D01 — Both:** specific competitions per sport · first three real hosts · recruitment channel · round cadence · discovery evidence
- [ ] **D02 — A (economics), B (comprehension):**
  - [ ] Mechanism (A recommends bounded full-joint LMSR, at most 3 events / 8 states per book)
  - [ ] Payout profile and coefficients (`a·m + h·1[all correct]`); whether all-correct-only also ships
  - [ ] Prior source and freshness; behaviour when the model is missing or stale (pause quoting)
  - [ ] Units, precision, minimum order, fees, rounding
  - [ ] Rejection rules: duplicate, contradictory and impossible selections
  - [ ] Cutoff, partial results, early credit (A recommends whole-position settlement after all results are final)
  - [ ] Joint cancellation rule (A recommends conditional averaging with the purchase-time price frozen in the receipt)
- [ ] **D03 — A + Both:** shared canonical books and epochs · global versus group-scoped spendable accounts · grant uniqueness and multi-group abuse · season, ranking, late joins, rollover with open positions · b and priors · backing budget, exposure caps, depletion behaviour (with simulations)
- [ ] **D04 — Both (A designs the state machine):** named resolver, backup and reviewer · exact sources, access and cost · objection and escalation windows · football draws, cricket rain/no-result, postponement, corrections, outages · provisional versus final display
- [ ] **D05 — B + Both:** visibility matrix (members, invitees, removed members, outsiders) · shared prices versus private holdings, reasons and evidence · invite expiry and limits · share/adapt previews · caches and metadata
- [ ] **D06 — B (platform), A (ledger/model):** auth, Postgres, provider and region · stable IDs · account/epoch/market/group access ports · transaction model and lock order · migration ordering · worker and deployment isolation · schema and fixture freeze
- [ ] **D07 — Both:** weekly engineering, recruitment and support capacity · cash, data and model budget · re-estimated schedule (provisionally 8–10 build weeks after closure) · cohort dates · comprehension, retention, combination-use and stop targets · scope decision-maker
- [ ] **D08 — A (B for identity/ENS and UX), before any destructive cleanup:** see section 6

## 2. M0 — decide and test (work available now)

**Engineer A**

- [ ] Prior and dependency data inventory for cricket and football: availability, cost, permitted use, freshness, coverage, fallback. Separate odds or pairwise correlations are not a joint prior.
- [ ] All-state profile examples for a range of candidate (a, h) values, for 2- and 3-pick selections, as input to B's comprehension tests
- [ ] Strategic-void simulation comparing whole refund and conditional averaging
- [ ] D03 shared-book simulation: epochs, global versus group accounts, grant uniqueness, multi-group abuse, ranking attribution, rollover, b and priors, backing for rare states
- [ ] Revised core contract for joint per-state positions: quote, receipt, state machine, ports, lock order, migrations (replaces core contract v0)
- [ ] Bring the D02 recommendation list and the D03 options to the decision meeting

**Engineer B**

- [ ] World inventory: IDKit, proofs and signing, routes, bindings, human salts, optional-verification flags, capacity signer, badges, env/CI
- [ ] ENS inventory: normalisation and lookups, squad engine checks, resolver and records, typed signatures, delegation roles, publish/import screens, API routes, helper package, DNS and namespace config
- [ ] Shared startup files where venue and identity changes overlap, so one coordinated root change can be made
- [ ] Recruit cricket and football hosts (D01)
- [ ] Prototypes with visibly development-only fixtures: invitation, matchday room, related-pick ticket, share/adapt, expanded receipt, recap
- [ ] Comprehension tests comparing singles, the additive control and a genuine joint position; record voluntary preference
- [ ] D05 privacy options and D06 provider options, including account recovery, hosting, backup, durable jobs, shared-price versus private-data visibility, global versus group accounts, grant and ranking attribution, epoch rollover

**Both**

- [ ] Decision meeting(s): close D01–D07 and record them in the decision log
- [ ] Approve fixtures; choose account units and precision

## 3. Shared contract freeze (M1 entry)

- [ ] **B** Executable schemas with runtime validation in the shared package (`@vertigo/consumer-contracts`, proposed)
- [ ] **A** Deterministic economic fixtures from the independent reference (see [SHARED_CONTRACT.md §8](SHARED_CONTRACT.md)):
  - singles through the joint book
  - 2/3-pick nonlinear profiles over all outcomes
  - equal-marginal, different-joint cases
  - impossible states
  - changed quote, profile or state
  - insufficient backing
  - stale or unsupported model
  - partial and final results
  - each cancellation case
  - rounding and dust
  - duplicate commands
  - cross-group races
  - multi-group grants and epoch rollover
  - the additive basket, labelled as a control only
- [ ] **B** Auth/group fixtures: invites (valid, revoked, expired), two private groups on one canonical book, outsider share preview, fresh-quote adaptation, removed member, host denied canonical mutation, right and wrong operator/resolver/reviewer, multi-group eligibility, opted-out reminder, redacted profile
- [ ] **Both** Freeze record in the decision log: package version, decision-log revision, migration strategy, mechanism/profile/model, account/epoch scope, precision, fixture version, both reviewers

## 4. Build milestones (after the gate)

### M1 — foundations

- [ ] **A** `packages/prediction-core`: chosen pure mechanism, versioned, with golden tests reproducing the reference fixtures; no RPC/SDK/wallet/ORM/UI imports
- [ ] **A** Canonical market, model and epoch migrations; ledger migrations (`market_*` prefix)
- [ ] **B** Shared package, accounts, groups and rooms, app shell, composition root, migration runner and manifest
- [ ] **Both** One schema, economic topology, authorization/transaction ports, migration order and fixture suite

### M2 — singles integration

- [ ] **A** Shared-book single quote → atomic buy → close → canonical proposal → finalisation → automatic credit
- [ ] **A** Idempotency `(actor, key)`, `QUOTE_CHANGED`, `db_now() < closesAt` checked in the transaction, insufficient-backing rejection
- [ ] **B** Invite → login → join → room → single ticket → receipt → result UI
- [ ] **Both** Two real accounts on PostgreSQL with no partner services; singles use the same joint-book model as combinations

### M3 — hybrid integration

- [ ] **A** Approved nonlinear 2/3-pick vectors with atomic shared-book execution, reserves, cancellation and final settlement
- [ ] **A** Durable jobs (close, finalise, settle, reserve release, standings, outbox leases)
- [ ] **B** Related picks, profile and exact scenario table, share/adapt with a fresh quote, pending-result UI, recap and next round
- [ ] **Both** Nonadditive exposure and joint sensitivity demonstrated; vector, UI and credits match exactly; first genuine group round

### M4 — pilot readiness

- [ ] **A** Economic, concurrency and recovery tests; worker crash and restart; reconciliation report that pauses a market on breach
- [ ] **B** Private/shared access tests, mobile and accessibility, support UI, standings, delivery failures
- [ ] **Both** Full release and restore rehearsal; no fabricated results; D08 closed before destructive cleanup

### M5 — evaluate

- [ ] **A** Model, quote, cost and operations evidence
- [ ] **B** Cohort retention, voluntary combination use, sharing, host effort, revenue tests
- [ ] **Both** Observe each cohort for 4–6 weeks, then make an explicit continue, narrow or pivot decision

## 5. Partner removal from the consumer path

**A — 1inch and Uniswap**

- [x] Dependency inventory and global removal manifest ([inventory](engineer-a/VENUE_DEPENDENCY_INVENTORY.md); manifest not to be applied before D08)
- [ ] Consumer execution is a server command plus a ledger transaction (no chain, RPC or signing)
- [ ] Core domain has no wallet addresses, capacity vouchers, NFT IDs or ENS-import arguments
- [ ] Proof that the consumer quote/buy/settle path imports no venue module (import-graph check in CI)
- [ ] Hand the precise dependency, patch, submodule, CI, script and env removals to B's shared PR (after D08)

**B — World and ENS**

- [ ] Account ID plus group/exposure policy replaces World bindings and human IDs; no "verified" badge
- [ ] IDKit, proofs, signing keys and badges removed from consumer routes
- [ ] Stable group IDs/slugs replace ENS routing; A's proposal/evidence commands replace ENS outcome publication
- [ ] Coordinated root/lock/CI/env removal, combining A's venue manifest with B's identity changes

**Both — acceptance**

- [ ] A fresh consumer environment with no partner credentials, RPC, wallet extension or contract submodules completes login → join room → quote singles and joint picks → buy → share/adapt at a fresh quote → propose → settle → recap, enforced in CI
- [ ] Consumer CI jobs are separate from legacy jobs (root `pnpm -r` does not pull the contract toolchain into consumer acceptance)

## 6. Legacy system (D08)

From the [legacy inventory](engineer-a/LEGACY_INVENTORY_2026-11-16.md). All open positions are held by the team or its seeded demo wallets; vTEST has no value.

- [ ] **Both** Decide: resolve or void the 91 events past close (89 need the operator key), unblocking 136 positions
- [ ] **Both** Decide what happens to the 3 vote records that were opened and never used (one, Mumbai event 4, can never finalise)
- [ ] **Both** Decide whether a claim path and a read-only explorer stay online, and for how long
- [ ] **Both** Key custody: one operator EOA controls both beacons, factory, registry, gate, vote resolver and hook; decide multisig, transfer or retirement
- [ ] **A** If the legacy API stays up: drop the `LiveService.ready()` Aqua-router gate on positions and claims, and move the one-line `rpcList` import so the API stops loading the 1inch SDK (see the venue inventory)
- [ ] **B** ENS: check outstanding votes before any routing change; do not let a needed name lapse
- [ ] **Both** Rotate or revoke credentials that were shared in chat during the hackathon (Vercel tokens, keys) before any commercial environment

## 7. Housekeeping

- [ ] Delete merged branches `codex/consumer-a-a0` and `codex/consumer-a-d02-joint`
- [ ] Keep this checklist current: tick items in the PR that delivers them, and update "Last updated"
