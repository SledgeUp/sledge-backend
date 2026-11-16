# Engineer A: consumer pricing, execution ledger and settlement

**Active brief, 16 November 2026.** You previously owned 1inch and Uniswap. You own their consumer-path removal and the new pricing/economic core. Read [team plan](TEAM_BUILD_PLAN.md), [shared contract](SHARED_CONTRACT.md), [decision log](DECISION_LOG.md) and [overall product plan](../VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md).

## Your outcome

A familiar application account can buy a funded points prediction, receive immutable payout terms and settle exactly once without any wallet, chain, venue, voucher or ENS dependency. A two-/three-event bundle buys equal contingent quantities and displays actual 0 / x / 2x / 3x gross returns, subject only to the defined final rounding. The system remains financially reconcilable in points.

## Own and avoid

Own `packages/prediction-core` and consumer market, ledger, resolution and job modules described in the team plan. Own 1inch/Aqua/SwapVM/Uniswap removal analysis and isolated changes. B owns World, ENS, accounts/groups, the app, shared package/composition and global dependency/config edits. Do not independently rewrite `app.ts`, root manifests, lockfiles or shared types. Propose changes to B in a small shared PR.

You must remove wallet/human-voucher/NFT/ENS assumptions from your new domain even though B owns removal of those providers. Consumer authorization calls B's group-access port inside the command transaction.

## A0 — Work available before the decision gate

1. Inventory every venue dependency: 1inch SDK/patches, Aqua shipping, Extruction, allowances, SwapVM transaction builders; Uniswap v4 hook, Universal Router, PoolManager, Permit2, venue toggles, scripts and fork tests.
2. Inventory deployed engines, unclaimed positions, unresolved events/votes and owner-controlled operations. Produce a dated legacy inventory without signing transactions or changing public state.
3. Prepare D02 examples from an independent reference, including shares versus cost, all bundle outcomes, mixed prices, rounding and Void behavior. Do not reuse the old probability-target adapter as though it were a quantity order.
4. Simulate D03 options for season budget, b, grants, caps and house liabilities; make the required backing visible. Platform provisioning is not infinite backing.
5. Propose typed quote/receipt/state-machine shapes, ports, lock ordering and migrations. Disposable spikes are allowed; production schemas wait for D01–D07 closure.

## A1 — Standalone pricing package

After freeze, implement pure binary LMSR pricing under an explicit version. Reuse reviewed integer arithmetic with attribution where appropriate. Support quote by budget/quantity according to D02; a budget caps actual payment, not the return.

- Store contingent shares, actual cost and payout vector; expose gross return and net separately.
- No RPC, SDK, wallet, ORM, server or UI dependency in the math package.
- Stable log/exp, numeric bounds, exact units and conservative rounding; reject infeasible or dust commands clearly.
- Independent golden examples and properties for bounds, repeat purchases, fixed historic terms, sums and cancellation. TS/Solidity agreement alone is not independent validation of a new economic path.
- Preserve `lopmm-core` for research/replay. You are not instructed to rewrite old NFTs or make new claims of correlation pricing.

Deliver exported pure interfaces, approved example fixtures, unit/property tests and a short numeric policy. A new mechanism requires its own validation rather than inheriting the old research paper's claims.

## A2 — Ledger, accounts and backing

Implement double-entry/equivalent balanced transactional records for member grants, house seeding, purchases, refunds, settlement and exceptional correction. The chosen design must make balances and liabilities independently reconcilable.

- All accounts are scoped to the approved group-season; point grants are explicit. Unranked/late eligibility follows B's season membership policy.
- Initialize economic accounts and house backing idempotently as part of approved season/join commands. B must not separately add a cached balance.
- Agree lock ordering and the atomic authorization callback. Recheck membership, season, close time, versions, balance, exposure and reserves under the command transaction.
- Debit member/credit counteraccount, update pricing, create positions, reserve liability, persist receipt and enqueue outbox together.
- Enforce `(actor, idempotencyKey)` uniqueness, parameter conflict detection and safe transaction retry. Reject insufficient backing rather than invent points.
- Provide indexes/read models for positions, economic activity and standings so B need not replay chain history or scan all positions on every request.

Acceptance: concurrent commands cannot overspend or oversubscribe house capacity; timeouts and retries do not duplicate orders; ledger, materialized balances and reserves agree after failures and restarts.

## A3 — Events and single-event slice

Own event drafts/publishing, immutable rules, closing and resolution lifecycle. B implements the authoring UI and group-host permission source. A enforces that permission and rule locking at the authoritative boundary.

Build quote → buy → stored position → close → proposal → finalization → automatic credit. Return safe structured errors, current status, exact amounts and versions through the agreed schemas. No claim button or chain transaction is necessary.

Test open/close boundary, source determination after close, delayed jobs, stale quotes, unauthorized host/resolver and losing/voided outcomes. The state version and rules version are separate. Finalizing an old proposal must not accept a newer changed payload silently.

## A4 — Bundles before the initial pilot

- Buy common payout quantity x on two/three selected sides. Sum each market's real cost under the total budget; allocations are not necessarily equal.
- Commit all components, reserves and receipt atomically. Lock markets in deterministic order.
- Store stable component/scenario indexing; reject duplicate and directly contradictory selections using the approved validation policy.
- Expose each component's purchased quantity, cost and status, plus whole-bundle maximum/contingent/net table.
- Implement partial settlement and void/refund behavior exactly as D02 says. Do not invent full-bundle sell-back or recreate a legacy indivisible NFT.
- Validate one/two/three correct outcomes, mixed Yes/No selections, different component prices, dust, changed state in one component and a failure after pricing another component.

Acceptance: the stored shares, table and actual credits agree for every scenario; any rejected leg leaves the whole command uncommitted. Zero matches truly pays zero, not just zero in the UI.

## A5 — Resolution, worker and reconciliation

Implement named resolver/backup, recusal, evidence, objections, reviewer decision, finalization and Void escalation. Use D04 timings; do not inherit hackathon 10-minute import windows or World electorate requirements. A privileged reviewer is not automatically every group host. Preserve a complete actor-attributed correction trail.

Own durable jobs: closing (in addition to request-time checks), finalization, per-position settlement, reserve release, standings refresh and outbox dispatch leases. Jobs are retryable/idempotent, do not run only when a browser is open, and expose stuck/failed states to support. B implements email/in-app adapters and preferences; your transaction enqueues facts, not an external network call.

Provide a reconciliation command/report with ledger totals, house backing, outstanding liabilities and completed settlements. An invariant breach pauses the affected market and alerts support. Demonstrate worker crash/restart, duplicate messages, conflicting finalizers, batch interruption and restored-database recovery.

## A6 — Remove your partner paths safely

1. Prove the consumer quote/buy/settle path imports no venue module and performs no RPC or signing.
2. Isolate legacy venue functionality required for the chosen archive/claim path. Preserve public receipts and tests as evidence.
3. Give B a precise manifest of dependency, patch, CI, script, submodule and environment removals needed globally.
4. Close D08 jointly. Only then merge deletions that would affect the legacy path. B integrates root/lock/deployment changes.
5. Do not rotate keys, unship strategies, withdraw reserves, upgrade beacons or change public venue state as part of a code cleanup.

## Required handoff to B

At each milestone provide: shared schema version, fixtures, route/service factory, migration dependencies, authorization capabilities, statuses/actions, supported failure codes, operational constraints, test commands and a runnable no-wallet scenario. Document the actual owner/semantics of each balance and return field. B should be able to finish screens without importing your service implementation.

## Completion checklist

- M2 real PostgreSQL single-event loop works; M3 bundles follow the approved economic contract.
- Identity/group checks remain mandatory, but no World/ENS/venue/wallet requirement exists in the consumer core.
- Independent math examples, reserves, idempotency, concurrency and settlement tests pass.
- Worker/reconciliation and failed-command recovery work without browser activity.
- Legacy terms, rights, research and source attribution are intact.
- Changes stay in owned paths; shared edits are reviewed; no real-value rollout or extra mechanism scope is introduced.
