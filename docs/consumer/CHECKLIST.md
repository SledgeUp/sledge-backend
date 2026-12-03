# Consumer MVP checklist

Updated 1 December 2026. Track delivered work against the [team plan](TEAM_BUILD_PLAN.md) and [decision log](DECISION_LOG.md). Record evidence and joint approval at each checkpoint.

## C0 — decisions and interface freeze

- [x] A: [venue dependency inventory](engineer-a/VENUE_DEPENDENCY_INVENTORY.md) and [legacy snapshot](engineer-a/LEGACY_INVENTORY_2026-11-16.md).
- [x] Both: community marketplace direction approved; cricket and football recruitment focus.
- [x] Founder: cricket/football initial tests, all categories roadmap, crypto-first, creator fee share, Base-first replaceable chain architecture, two-week target and low-cost infrastructure.
- [x] B: [C0 handoff](engineer-b/README.md): platform proposal, access/roles and data boundary, three synthetic scenarios, clickable prototype and World/ENS inventory. Fixture/state checks completed; browser/user research and executable schema freeze pending.
- [ ] B: recruit first three hosts after complete MVP.
- [x] A: exact pooled stake/refund, competition scoring/tie/prize and owner-share fixtures. ([C0 economics](engineer-a/c0/C0_ECONOMICS.md), [fixtures](engineer-a/c0/economics/c0-fixtures.json); proposal pending joint freeze)
- [ ] A: verify one venue's catalog, quotes, execution, settlement and joint versus individual ownership. (Research done: [Overtime V2 on Base](engineer-a/c0/C0_VENUES.md) proposed, vault-held joint ticket verified in source. Live quotes and execution need Overtime's approved API key.)
- [ ] Both: finalize engineering details for funding/ownership, resolution, privacy, provider, infrastructure and shared contract under approved D01–D07.
- [ ] Both: freeze [shared contract](SHARED_CONTRACT.md), runtime schemas, ledger/access ports, fixtures, migration and test strategy.

## C1 — foundation

- [x] A: ledger, test funding, canonical events, catalog, allocation/scoring core. ([A handoff](engineer-a/A_HANDOFF.md): `prediction-core` reproduces all C0 fixtures; double-entry ledger with reconciliation; one-time sandbox grants; Overtime league catalog, markets need the API key)
- [ ] A: Base Sepolia chain adapter and normalized funding/settlement receipt contract, with chain-specific implementation isolated from the core.
- [x] B: independent consumer app shell, accounts, groups, rooms, teams, invites, drafts, provisional access ports, API composition and PostgreSQL migration runner. ([B1 guide](engineer-b/B1_IMPLEMENTATION.md))
- [x] B: Google and MetaMask sign-in against hosted Supabase. The second account accepted a one-use private group invite, saw the private room, lost access after removal and could not reuse the invite. ([B1 verification](engineer-b/B1_IMPLEMENTATION.md#verification))
- [ ] Both: two accounts, real database, catalog freshness, authorization, funding/reservation and isolated build.

## C2 — native pools and competitions

- [x] A: publication, participant-funded pools, competition entries/scoring, resolution, settlement and refunds. ([A handoff](engineer-a/A_HANDOFF.md) §3–5: routes, rules and 10 PGlite route tests)
- [x] B: independent sandbox creation and entry screens, team roster/answers, results, receipts, sharing and support. PostgreSQL and authenticated browser walkthroughs passed ([B2 implementation and verification](engineer-b/B2_IMPLEMENTATION.md)).
- [ ] B: replace practice adapter with A's approved economic read models, prepared actions, asset balances, authoritative receipts and jobs at integration.
- [ ] Both: end-to-end pool and contest, one-sided/void/tie cases, conservation and dispute/access tests; freeze C3 execution contract.

## C3 — collaborative and external execution

- [ ] A: supported venue eligibility, quotes/orders, financial intent, consent, allocation, actual receipts and reconciliation. (Gated: `VenuePort` + Overtime adapter report `execution: disabled` until API key, terms confirmation and vault audit; joint allocation in `prediction-core`)
- [x] B: independent sandbox collaborative slips, individual/social participation, exact review and approval, lock, individual ticket preparation, tracking, outcome/receipt and recovery; [B3 evidence](engineer-b/B3_IMPLEMENTATION.md).
- [ ] B: integrate A's provider account authorization, eligibility, authoritative quotes, funding and execution/receipt interfaces. Jointly owned execution only if proven supported.
- [ ] Both: provider-backed execution evidence, distinct joint or individual ownership labels, stale quotes, no fill/partial fill, ambiguous submission, unsupported combos and actual settlement. Record unavailable capabilities explicitly.

## C4 — closed-pilot release

- [ ] A: economic/concurrency, worker, provider failure and reconciliation tests; recovery. (Partial: idempotency, conservation, repeated drains, zero-mismatch reconciliation; operator tools and restore rehearsal open)
- [x] B: independent mobile/accessibility, privacy, moderation, onboarding, deployment configuration and cohort-measurement implementation preserved and ported. [B4 evidence](engineer-b/B4_IMPLEMENTATION.md). Joint acceptance and authenticated hosted walkthrough remain open.
- [ ] Both: integrated release checks and support/restore rehearsal; 4–6-week cohort observation.
- [ ] Both: separate funded release approval after actual provider/rail and ownership lifecycle evidence.

## Legacy isolation

- [x] A: exclude 1inch and Uniswap from consumer dependencies. (Verified by [check-consumer-isolation.mjs](engineer-a/c0/check-consumer-isolation.mjs); B to wire into consumer CI)
- [ ] B: exclude World and ENS from consumer dependencies; integrate shared root configuration.
- [ ] Both: D08, refresh outstanding positions/votes and verify claim/resolution access before irreversible cleanup.
- [ ] Both: retain required legacy operational paths until retirement is agreed.
