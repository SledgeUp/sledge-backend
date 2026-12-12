# Engineer A — consumer economics, market data, execution and settlement

For the current production and pilot assignment, see the [13 December Engineer A handoff](handoffs/ENGINEER_A.md). The original MVP plan follows.

**Active brief: 22 November 2026.** Start from pulled `main` at `2536c89` or the agreed reconciled checkpoint commit. Read [product plan](../VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md), [team checkpoints](TEAM_BUILD_PLAN.md), [shared contract](SHARED_CONTRACT.md) and [decision log](DECISION_LOG.md). You own the new economic/domain backend and removal of 1inch/Aqua/SwapVM and Uniswap v4/Permit2 from the new consumer path.

## Your outcome

A legitimate application account can participate in a user-created pool, join a team prediction competition, and execute a compatible individual or collaborative venue combination. Every accepted position or entry has a funded economic obligation, immutable terms and exact reconciled receipt. Group participation and actual financial ownership are independent. No required World/ENS/NFT/legacy execution path. No platform-funded house, custom parlay opposite-side market or proprietary correlation-price model in MVP.

**Prior A0 work:** your merged [venue inventory](engineer-a/VENUE_DEPENDENCY_INVENTORY.md) and [legacy inventory](engineer-a/LEGACY_INVENTORY_2026-11-16.md) remain useful. The joint mechanism report in Git history, D02/D03 examples and previous proposed core contract remain historical research/control fixtures. Do not port them as MVP economics. Reuse decimal/integer exactness, invariants, failure discipline, resolution and transaction design with provenance.

## Boundaries

Own `packages/prediction-core` and consumer API modules `pools`, `contests`, `catalog`, `execution`, `funding`, `ledger`, `resolution`, `jobs` and economic migrations/tests. B owns consumer web, identity, groups/rooms/team membership, draft editing and revision access, sharing, delivery, shared schemas and root/CI/deploy wiring. Propose shared changes; do not concurrently edit package manifests/lockfile/route registry or write B's auth logic. B owns one transaction-compatible access/roster/draft port; invoke inside your commands. Your service is sole monetary authority.

An account ID is not a wallet address. A group is not an economic account. A draft is not a position. A provider market ID is not a native pool ID. Distinguish sponsor, participant, creator and venue account. Keep native and external assets/receipts separate; no internal balance mirroring external cash as simultaneously spendable.

## A0 — C0 deliverables before production feature work

1. Review latest main and refresh only legacy inventory portions needed for planning; no broadcast, changes to contract routing or signing. Provide a consumer dependency exclusion manifest and legacy claim/read/resolve dependency list for B.
2. Implement **disposable** independent reference examples for suggested v1 pari-mutuel pool, finite competition pot, prize/owner allocation, rounding/fee policy, one-sided/invalid/no entry/refund, sponsor funds and return. Use exact integer/rational math; demonstrate every unit reconciles. Bring alternative rules with tradeoffs, explicit example amounts, limits and decisions (D02/D03), not a new LMSR benchmark.
3. Compare candidate external venue paths based on current official docs and read-only/sandbox access: coverage for cricket/football and other relevant markets, actual API access/auth/product capability, supported combo collections/leg cap, quote expiry, price/quantity/fee/fill and void rules, settlement, data costs, user accounts, attribution. [Polymarket builders](https://docs.polymarket.com/programs/builders/overview) documents routed orders; [Kalshi RFQ](https://docs.kalshi.com/getting_started/rfqs) documents supported combo quotes. These alone do not establish joint-account permission.
4. For the preferred provider, document whether a supported route can execute **one** jointly held position, how actual beneficial ownership/funding/withdrawal would be represented, who signs/approves, how each allocation receives funds, and whether a separate individual-ticket fallback is supported. Ask provider directly if unclear; avoid unsafe pooling or personal credentials. Test data access and safe sandbox quote/settlement statuses where possible; report actual observations and limits. No real order or funding in discovery without explicit approval.
5. Deliver Base-first, replaceable chain adapter and ledger/rail architecture. Prefer USDC for funded use and separate Base Sepolia test assets; isolate EVM contracts, RPC/signing and receipt reconciliation behind shared ports. Propose native escrow/anchoring authority and validate custody/funding separately from external venue accounts. Compare test credits, approved real settlement rails, per-user/asset segregation and external account custody; specify accounting equations, state machine, actual external receipt and timeout recovery. No synthetic price or expected proceeds as spendable assets. Collaborate with B on auth/funding UX and permissions.
6. Supply typed contract/fixtures, route proposal, access ports, migration/transaction requirements and mock adapters for B. Freeze C0 before coding production schemas; discrete prototype spikes may proceed now.

C0 outcome: agreed mechanisms, units and supported/conditional ownership modes, candidate venue and safe plan to prove C3, no mandatory maker recruitment. If provider cannot fulfill true joint ownership, report precisely; don't hide this with a fixture or shared ticket labels.

## A1 — foundation, C1

- Pure `prediction-core`: integer minor-unit payout allocation, deterministic remainder, pot conservation, competition scoring/prize rank/tie, financial owner shares. No DB/RPC/UI/provider imports. Review precision when calculating proportional splits; round only according to published rule and reconcile leftovers. Deliberately avoid arbitrary payout authoring or bespoke odds creation.
- PostgreSQL ledger: balanced append-only entries, available/reserved/pending positions, explicit test issuance, native pot/sponsor/fee/payable ledgers, per-account/asset/rail/environment. Materialized views reconcile independently. Actor/idempotency and immutable financial receipts.
- Test funding adapter, confirmed/reserved/failed/cancelled/read states, account initialization without duplicate grants on rejoin. No live deposit functionality until provider/rail model and release gate. Propose supported adapter ports before coding dependents.
- Canonical event templates, native vs provider references, real catalog from one venue, paginated normalized reads, original terms/status/freshness. Use public read API within limits, preserve provenance and don't merge lookalike titles. Mark stale/unsupported rather than invent fallback odds. Separate source read and trade capability.
- Export route/service factories. B mounts them and owns DB transaction session/ordered migrations; A writes only market migrations and passes dependencies. Ensure group and market access checked under command lock or equivalent isolation.

**C1 evidence:** two real PostgreSQL accounts, authenticated access via B, actual catalog results plus stale read cases, one-time test issuance, reserve/release/duplicate command tests and zero mismatch. No legacy venue credential/toolchain requirement.

## A2 — native pools, competitions, result workers; C2

### Native pool

Draft/publish immutable terms, validated group/market access and supported resolver; creator is not automatically a market maker. Before first entry freeze event/rules, fee, denomination, min opposite participation, cutoff and void policy. Authoritative stake command with fresh review/version and exact actual reservation; estimates update from actual pool totals. Only confirmed locked contributions count.

Default pari-mutuel allocation: winners split funded pot in proportion to eligible stakes; zero winners, one-sided, below threshold, cancelled/void cases follow agreed refund; no unmatched payout or hidden backer. No guaranteed quote. Explicit sponsor model only for agreed prefunded contest rewards. Verify stake conservation and deterministic tie/dust/rounding; every financial receipt contains actual committed stake and final return in typed units.

### Competition

Use same question set and scoring rules for all; deadlines/cutoff, fixed entry, one authorized snapshot per account/team, approved member roster and funding attribution; deny unauthorized substitution/duplicate entries and predictions post-lock. A owns economic entry/answer lock, group team identity membership belongs to B. Ask B's authorized roster port and freeze immutable answers/payout shares. Handle no entrants, sponsor prepay/return, cancellation/void thresholds, ties, unique settlement and actual net return. No cross-player opposite bet, fake multiplier or platform top-up. Keep selected questions compatible with source rules.

### Resolution and durable jobs

Implement native event authoring, close, result proposal, evidence reference, provisional/dispute/reviewer/timeout/final/void and correction trails. Resolve source definition/version exactly once, authorize independent non-conflicted resolver/backup; creator exposure requires recusal. Treat external market authoritative result/adjustment as provider fact; never overwrite using a group vote. Same event version can settle multiple products under their own frozen rules. Jobs are resumable/idempotent, query time at command regardless of scheduler delay. A inserts transactional outbox; B delivers notifications. No external calls while holding DB transaction lock. Worker failures must surface in support/recovery.

**C2 evidence:** with B's real UI, 60/40-style pool winner and one-sided/void/refund; two teams, tied score and expected allocations; sponsor (if enabled) fully funded; conflict/objection and delayed job; restored ledger matches all positions. Close D02–D04 outstanding detailed rules before merging. Reconciliation covers each pot and asset, no double spend/credit. Provide exact fixtures from independent calculations.

## A3 — external execution and joint ownership; C3

Implement only the verified single venue (or explicitly gated alternate). Do not import third-party SDK into pure core. Keep eligibility, quote, account context, provider quantity/fees and official settlement behind adapter. A curated provider catalog is not an entitlement to trade. Preserve venue exact semantics and rate limits.

- Validate B's authorized draft revision and ordered picks, source/cutoff, contradictions/duplication, combo eligibility and executable cap. Don't multiply standalone odds. Refuse unsupported cross-venue or native legs.
- Freeze economic intent with participants, contribution caps, owner weights, currency, expiry, price/gross-return bounds, allowed fee/partial policy, exact terms digest and actual quote ID/version. Each funding owner approves their own terms; contributor role alone is not authorization. Changes to content/participants or worse terms require reapproval; provider quote refresh can use a specifically approved bounded envelope, never silent unlimited approval.
- Funding reservation atomic locally; external action is a durable state machine and may survive requester timeout. Use official provider idempotency/order lookup semantics when available; persist intent/reserve before submit. On ambiguous response, query status/reconcile before retry or fund release. Release only unused/cancelled confirmed reservations; reconcile unexpected partial fill, no double order/refund. Freeze affected operations on mismatch.
- Joint route only if provider/rail explicitly supports funded collective beneficial ownership. One economic position with immutable allocation; ownership based on actual executed funding terms. A group cannot spend another member's funds or use their keys. Individual route has one provider order/receipt per owner; different fills/payouts allowed, no fake joint position.
- Follow actual provider position and settlement, validate actual confirmed proceeds/fees; allocate according to accepted terms exactly once. Do not re-price or settle from predicted leg odds. Pending/reconciliation statuses visible.
- Sandbox execution mock must expose test provenance and simulate failure paths; no claim live combo works based on fake data. If provider access unavailable, preserve collaborative draft plus honest execution-disabled/test route and notify checkpoint owners. If separate-ticket path works, prove exact distinct ownership.

**C3 evidence:** two users provide multiple picks and consent to exact same revision; changed/expired quote, refused participant, failed funding/order/partial fill, idempotent timeout/retry, unsupported combos tested; provider-backed proof in authorized env and recorded mode. One funded joint receipt and proportional payout only if supported, otherwise explicit individual receipts. No native bespoke joint pool or RFQ liquidity marketplace.

## A4 — C4 hardening, operations and legacy

- Run pure/integration/DB race, reserve conservation, score/prize/ownership rounding, repeated refunds/credits, stale and partial events, duplicate callbacks, unknown order and worker retry/recovery tests. Reconcile confirmed deposits, holds, native/contest liabilities, actual provider positions/proceeds, fees, payouts/refunds/withdrawals per asset. Report mismatch and pause affected commands; no arbitrary balancing entry.
- Provide support tools for stuck intent, evidence dispute, approved correction, failed delivery, rebuild of materialized balances, operator audit. Rehearse restore and post-restore reconciliation. Define operator/worker metrics and limits.
- Test consumer builds without 1inch, SwapVM, Uniswap, old RPC, wallet, World or ENS environment. New provider integration is explicit and isolated. Send B updated manifest for root/CI/config; no deletion of archival dependency before D08.
- Coordinate [legacy inventory](engineer-a/LEGACY_INVENTORY_2026-11-16.md) refresh, access/claims and archive guide. No forced retirement, no transfers/keys or contract state change as cleanup. Preserve original terms and source/license notices.
- Real-value launch is separate: demonstrate supported fund/execute/settle/refund/withdraw paths and reconciliation only under approved actual funding/ownership/provider configuration. Security/capital/support review and release approval. Keep live flags off until gate.

## Checkpoint handoff to B

Deliver C0 on 24 November, C1 on 26 November, C2 on 30 November, C3 on 4 December and C4 on 6 December. At each checkpoint provide interface version, fixtures and negative cases, factories/services/route map, migration list/requirements, example requests and actual receipts, supported authentication/market/funding modes, eligibility/errors, test steps and limitations. B can develop against fixtures without importing your services; integrate every checkpoint through real API/DB and compare actual results to fixtures. Record remaining human/provider decisions in decision log. Do not promise entire platform scope from partial sandbox success.

**Completion:** closed-pilot native/competition flows work, supported external individual/group-building route accurate, joint ownership claimed only if verified; no platform underwriting, leaked money, fake prices or partner requirements in new consumer path; legacy intact. A2/A3 are independent slices after C1/C2 merges, not a late big-bang handoff.
