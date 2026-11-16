# Engineer A: consumer pricing, execution ledger and settlement

**Active brief, 17 November 2026. Hybrid direction confirmed; exact economics remain open.** You previously owned 1inch and Uniswap. You own their consumer-path removal and the new pricing/economic core. Read [team plan](TEAM_BUILD_PLAN.md), [shared contract](SHARED_CONTRACT.md), [decision log](DECISION_LOG.md) and [overall product plan](../VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md).

## Your outcome

A familiar application account can buy a funded points prediction, receive immutable payout terms and settle exactly once without any wallet, chain, venue, voucher or ENS dependency. Singles and two-/three-pick positions execute through the chosen coherent market architecture. At least one approved profile has genuine combination-dependent exposure, with exactly the scenario payouts purchased. An additive singles basket alone does not meet the launch requirement. The system remains financially reconcilable in points.

## Own and avoid

Own `packages/prediction-core` and consumer market, ledger, resolution and job modules described in the team plan. Own 1inch/Aqua/SwapVM/Uniswap removal analysis and isolated changes. B owns World, ENS, accounts/groups, the app, shared package/composition and global dependency/config edits. Do not independently rewrite `app.ts`, root manifests, lockfiles or shared types. Propose changes to B in a small shared PR.

You must remove wallet/human-voucher/NFT/ENS assumptions from your new domain even though B owns removal of those providers. Consumer authorization calls B's account/group/market-access ports inside the command transaction. Private social origin is separate from shared canonical economic ownership. Do not assume one engine, one grant or one reserve per group.

## A0 — Work available before the decision gate

1. Inventory every venue dependency: 1inch SDK/patches, Aqua shipping, Extruction, allowances, SwapVM transaction builders; Uniswap v4 hook, Universal Router, PoolManager, Permit2, venue toggles, scripts and fork tests.
2. Inventory deployed engines, unclaimed positions, unresolved events/votes and owner-controlled operations. Produce a dated legacy inventory without signing transactions or changing public state.
3. Lead D02: compare bounded full-joint LMSR with a suitable LOPMM implementation using the same supported states, priors, payoff vectors and flow. Bring an independent full-state reference, all-state cost/gross/net examples and documented consistency/capital/latency limits. Do not reuse the old probability-target adapter as a quantity order or treat TS/Solidity parity as independent validation.
4. Inventory initial probability/dependency data: availability, cost, permitted use, freshness, coverage and fallback. Pairwise correlations or separate odds are not a complete joint prior. Show equal-marginal/different-joint cases and logical impossibilities. No live quoting from invented correlations.
5. Lead D03 options: shared canonical books, economic epochs, global versus group-scoped spendable accounts, grant uniqueness, multi-group abuse, ranking attribution and rollover with open obligations. Simulate b, priors, caps and house liabilities; platform provisioning is not infinite backing.
6. Propose typed quote/receipt/state-machine shapes, ports, lock ordering and migrations. Disposable spikes are allowed; production schemas wait for D01–D07 closure.

## A1 — Bounded joint-pricing package

After D02 freeze, implement the selected pure versioned mechanism behind a narrow interface. **Full-joint LMSR versus a suitable LOPMM approach is not yet selected.** Read overall section 7 for weighted-prior reference formulas and required comparisons. The launch ceiling of three base binary events (at most eight states) is recommended, pending approval.

- Both singles and combinations derive from the same approved joint state. A marginal single does not get a separate inconsistent binary book. Recommended D02 restriction: one canonical book per base event per epoch; overlapping sets/cross-book exposure need a separate consistency design. Do not claim platform-wide coherence merely because each individual book normalizes.
- Store canonical event-set ID, allowed-state order, logical constraints, joint prior/model provenance, profile/version, exact quantity/vector, actual cost and maximum loss. Separate expected valuation from finite trade cost.
- Recommended profile family is partial payouts plus a strictly positive all-correct bonus. Exact coefficients and optional all-correct-only availability are D02, not agent choices. Linear equal-increment schedules are control fixtures only.
- Budget caps actual payment; it is not a guaranteed return. Conservative inverse pricing, stable arithmetic, numeric bounds, rounding/minimums and dust behavior need approved fixtures.
- No RPC, venue, wallet, ORM, server or UI dependency in pure math. Put approved model/data adapters in the market service, with auditable snapshots and freshness policy.
- No unsupported states, silent independence fallback, changing priors/state support under existing receipts or invented liquidity. Unsupported/stale models pause affected quoting.
- Preserve `lopmm-core` and all legacy payouts for research/replay. New claims need validation; old research bounds do not automatically apply.

Deliver the mechanism decision report, pure interfaces, independent golden examples, numeric policy, properties, benchmark script and documented limitations. Explicitly test equal marginals with different joint probabilities and the expected-price effect of a nonlinear payoff, without confusing finite impact with expectation.

## A2 — Ledger, accounts and backing

Implement double-entry/equivalent balanced transactional records for member grants, house seeding, purchases, refunds, settlement and exceptional correction. The chosen design must make balances and liabilities independently reconcilable.

- Implement approved D03 account/epoch scope; do not hard-code group-season accounts before it closes. Grants are explicit/unique. Shared books and multiple group memberships cannot create unlimited subsidy or duplicated reserve capacity.
- Group-local ranking/attribution is separate from spendable balances and shared book state. Define late joins, resets and open positions at rollover; B supplies approved eligibility inputs.
- Initialize house backing once per approved economic book/epoch, with idempotent funding entries. Join/season commands initialize only their approved account/grant eligibility; joining a group does not automatically duplicate house funding. B must not separately add a cached balance.
- Agree lock ordering and the atomic authorization callback. Recheck membership, season, close time, versions, balance, exposure and reserves under the command transaction.
- Debit member/credit counteraccount, update pricing, create positions, reserve liability, persist receipt and enqueue outbox together.
- Enforce `(actor, idempotencyKey)` uniqueness, parameter conflict detection and safe transaction retry. Reject insufficient backing rather than invent points.
- Provide indexes/read models for positions, economic activity and standings so B need not replay chain history or scan all positions on every request.

Acceptance: concurrent commands cannot overspend or oversubscribe house capacity; timeouts and retries do not duplicate orders; ledger, materialized balances and reserves agree after failures and restarts.

## A3 — Events and single-event slice

Own canonical event-set publication, templates, allowed states, frozen criteria/sources/models, close times and resolution lifecycle. B implements template-selection/request UI and the permission source. A enforces designated market-operator capabilities. A group host cannot fork/edit a shared traded question or independently override its result; arbitrary economic question creation is deferred.

Build quote → buy → immutable per-state position → close → canonical proposal → finalization → automatic credit. Singles run through the selected joint-book model from the start. Return safe structured errors, current status, exact amounts and versions through the agreed schemas. No claim button or chain transaction is necessary.

Test open/close boundary, source determination after close, delayed jobs, stale quotes, unauthorized host/resolver and losing/voided outcomes. The state version and rules version are separate. Finalizing an old proposal must not accept a newer changed payload silently.

## A4 — Genuine combination positions before pilot

- Accept two/three selected sides from the approved canonical event set and supported profile. Cross-book combinations or arbitrary event graphs are not implied.
- Build the actual payout vector; price it using authoritative joint state. Commit book changes, debit, reserves, position, receipt and outbox atomically. One joint claim need not decompose into independently priced legs.
- Bind actor/account/epoch, group/room attribution, state order, selections, model/profile/rules/pricing/state versions and expiry. Reject duplicates, contradictions, unsupported dependencies and closes under the approved policy.
- Return exact per-state gross/net table, maximum/minimum return, total cost and pending status. Zero all-wrong must be an actual contractual zero, not browser rounding.
- Implement the frozen joint cancellation policy. A component has no assumed separable purchase price. Whole-position refund versus immutable conditional averaging or another policy is a D02 decision with backing/adversarial tests.
- Partial result arrival cannot trigger guessed linear credits. Settle when policy permits; if any early fixed payout is approved, prove it cannot change and prevent double credit.
- A shared pick is an economic template reference; adaptation is a new authorized quote/order. Never reuse someone else’s price or transfer their balance.

Acceptance: every allowed state and selected-side permutation pays the immutable vector; same-marginal/different-joint examples show genuine combination sensitivity; singles and combinations meet the approved consistency tests; failed/racing commands leave no partial state. Joint cancel/void, model outages and two-group shared-book races are covered. Do not inherit a claim that more correlation means more user profit.

## A5 — Resolution, worker and reconciliation

Implement named resolver/backup, recusal, evidence, objections, reviewer decision, finalization and Void escalation. Use D04 timings; do not inherit hackathon 10-minute import windows or World electorate requirements. A privileged reviewer is not automatically every group host. Preserve a complete actor-attributed correction trail.

Own durable jobs: closing (in addition to request-time checks), finalization, joint-position settlement, reserve release, standings refresh and outbox dispatch leases. Jobs are retryable/idempotent, do not run only when a browser is open, and expose stuck/failed states to support. B implements email/in-app adapters and preferences; your transaction enqueues facts, not an external network call.

One canonical result feeds every group view. Expose provisional, disputed, final, awaiting-other-results and credited states. Provide reconciliation by account, book/epoch and house backing, including outstanding joint liabilities and completed settlements. An invariant breach pauses the affected market and alerts support. Demonstrate worker crash/restart, duplicate messages, conflicting finalizers, batch interruption and restored-database recovery.

## A6 — Remove your partner paths safely

1. Prove the consumer quote/buy/settle path imports no venue module and performs no RPC or signing.
2. Isolate legacy venue functionality required for the chosen archive/claim path. Preserve public receipts and tests as evidence.
3. Give B a precise manifest of dependency, patch, CI, script, submodule and environment removals needed globally.
4. Close D08 jointly. Only then merge deletions that would affect the legacy path. B integrates root/lock/deployment changes.
5. Do not rotate keys, unship strategies, withdraw reserves, upgrade beacons or change public venue state as part of a code cleanup.

## Required handoff to B

At each milestone provide: shared schema version, fixtures, route/service factory, migration dependencies, authorization capabilities, statuses/actions, supported failure codes, operational constraints, test commands and a runnable no-wallet scenario. Document the actual owner/semantics of each balance and return field. B should be able to finish screens without importing your service implementation.

## Completion checklist

- M2 real PostgreSQL singles use the chosen joint architecture; M3 joint profiles execute and settle exactly.
- Candidate/model evidence and D02/D03 decisions are recorded; joint support was not silently deferred to preserve the old timeline.
- Identity/group checks remain mandatory, but no World/ENS/venue/wallet requirement exists in the consumer core.
- Independent math examples, reserves, idempotency, concurrency and settlement tests pass.
- Worker/reconciliation and failed-command recovery work without browser activity.
- Legacy terms, rights, research and source attribution are intact.
- Changes stay in owned paths; shared edits are reviewed; no real-value rollout or unbounded mechanism scope is introduced.
