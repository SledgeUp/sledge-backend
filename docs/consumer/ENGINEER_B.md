# Engineer B / user: consumer app, identity, groups and World/ENS removal

**Active brief, 17 November 2026. Hybrid direction confirmed; exact economics remain open.** You previously owned World ID and ENS. You own their consumer-path removal and the new account/group experience. Read [team plan](TEAM_BUILD_PLAN.md), [shared contract](SHARED_CONTRACT.md), [decision log](DECISION_LOG.md) and [overall plan](../VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md).

## Your outcome

A friend opens an invitation, joins a private group/matchday room, makes single or genuinely combination-dependent predictions, shares/adapts views at fresh quotes, understands exact payouts, receives automatic credit and returns for another round. None of that requires wallet expertise, World verification, ENS, token minting, venue selection or a manual claim. A supplies the economic engine; the app shows its actual terms rather than inventing a nicer table.

## Own and avoid

Own consumer UI, account/session/profile, group/room/invite/membership/share-access services and notification delivery. Own World/ENS removal. You are integration owner for the shared schema/client package, API composition, root manifests/lockfile, migration manifest and deployment wiring. A proposes changes there; you merge them after both reviews.

Do not implement another pricing model in React, mutate balances in group/profile services, directly write A's event/ledger tables or duplicate its settlement worker. A's domain uses your authorization port inside transactions, so design that interface together before features diverge.

Read applicable `packages/web/AGENTS.md` / `packages/admin/AGENTS.md` and installed framework documentation before touching those apps. This brief does not override repository instructions.

## B0 — Work available before the decision gate

1. Inventory World: IDKit SDK/signing/proof flows, request/status/verification routes, world bindings, human salts, optional-verification flags, capacity signer configuration, badges and environment/CI assumptions.
2. Inventory ENS: name normalization/lookups, squad engine checks, resolver/records, typed signatures, delegation roles, publication/import screens, API routes, helper package, DNS and namespace secrets/configuration.
3. Identify shared startup files where venue and identity changes overlap. Own one coordinated root change, not simultaneous A/B edits.
4. Recruit D01 cricket/football hosts and prototype invitation, matchday room, related-pick/profile ticket, share/adapt, expanded receipt and recap. Compare singles, additive control and genuine joint exposure; record comprehension and voluntary preference. The additive format is not the approved launch product. Use clearly development-only fixtures; do not present them as real activity.
5. Bring D05 privacy and D06 provider options, plus account recovery, hosting, backup and durable-job requirements. Bring shared-price versus private-social-data visibility, global/group account alternatives, grant/ranking attribution and epoch rollover options. Record choices rather than assuming a provider or unique-human identity.

## B1 — Shared schemas, auth and group foundation

Integrate A's economic examples with your auth/group fixtures into the shared package. Agree runtime validation, exact units, event-set/market/epoch/room IDs, profile/scenario order, prior/rule versions, route names, market/account/group auth ports, pagination and error semantics. Freeze together before independently building screens/services.

- Managed login and stable internal user ID. No mandatory wallet, World badge or proof. Preserve invitation state across login and recovery; do not leak invite tokens through analytics.
- Session expiry/reload/account switching behave predictably. Server validates the identity and derives roles; browser IDs are not authorization.
- Groups are private social spaces, not separately funded books by default. Implement D05 at reads/writes: shared canonical definitions/aggregate prices have an approved access policy; holdings, reasons, room membership and evidence do not become public through a market ID.
- Host, market operator, member, resolver and reviewer capabilities differ. Hosts attach approved markets/templates to rooms; they cannot edit a canonical traded question or override its result.
- Invites have hashed unguessable tokens, expiry, revocation, usage limits and atomic acceptance; retries cannot produce duplicate membership or grants.
- Removed members cannot read new private content or trade. Legacy record visibility and support/deletion behavior follow the approved policy.
- Implement D03 season/epoch/account/eligibility topology only after approval. Grant commands call A’s transactional initialization; multiple group joins cannot multiply subsidized spending or double-count a position in standings. Never credit balances independently.
- Implement a transaction-compatible group authorization port for A. Test membership removal racing a command; do not pass a stale role snapshot as permanent authority.

Acceptance: two accounts join the same invited group, a third cannot enumerate/read it, expired/revoked links recover clearly, and no consumer account is labeled World-verified by bypass.

## B2 — Single-event consumer screens

Use new consumer entry points and separate environment configuration; do not silently reinterpret the existing live/fixture mode as a consumer backend. Mount A's exported modules without asking it to edit app composition.

Build:

1. Invitation preview, familiar login and explicit join.
2. Group home and matchday room: relevant matches, picks needing attention, authorized friends’ predictions, closing times, provisional results and recap. One vocabulary distinguishes group (people), room (matchday interaction), market (economic state) and position (purchased claim). No global globe/seeded feed.
3. Approved template selection/market request for hosts; restricted canonical publication UI for operators, with exact criteria/source/times/resolver and preview. Use A’s commands; no per-group cloned book or arbitrary question editor at launch.
4. Ticket with side, spend, actual cost, possible return, net and expiry. A quote change requires a fresh review; no automatic worse fill.
5. Expanded prediction detail with fixed purchased payouts, source/rules and proposed/final/credited status.
6. Result and objection flows, support/reviewer UI and automatic settlement feedback. Do not call a credit “claimable” if the server has already credited it.

Show recoverable pending and failed states throughout. Keep visible action notifications, loading/partial-read labels, clear empty states, keyboard controls and a usable narrow-screen layout. Do not convert service errors into fake positions or successful balances.

## B3 — Joint predictions and the social loop

- Use A’s approved two-/three-pick API, profile IDs and all-state fixtures. The launch product includes genuine joint exposure, not just an equal-quantity singles basket.
- Related picks come from supported canonical sets. Do not let a UI multi-select imply any arbitrary cross-event combination can be priced. Unsupported/impossible picks explain the restriction and preserve valid work.
- Recommend one partial format with a real all-correct bonus; exact values and whether a second all-correct-only format ships remain D02. No payout editor or client-side economic model.
- Show spend, gross return and net result. All-wrong is zero under the approved profile; receiving a partial payout can still mean a net loss. Never market correlated picks as guaranteed higher returns.
- Display A’s exact scenario vector. Correct-count summaries require identical returns within each bucket; otherwise show explicit rows, up to eight states for proposed launch sets. Explain why an impossible state is excluded without changing state indexing.
- Show known/provisional/final component results while the joint position remains pending under A’s policy. No assumed per-leg refund, early credit or sell-back. Cancellation terms are visible before purchase and match the receipt.
- Share/adapt links reference the market/selections/profile and approved public-safe context. Recipients authenticate, choose their own budget and obtain a fresh quote; no transfer of the original quote, balance or price. Treat a shared link as untrusted input.
- Build reasons/reactions, season standings, recap and the next-round action. No shared group wallet or full messenger. Cross-group shared prices do not authorize access to another group’s members, positions or reasons.
- Share previews, storage, metadata and cached pages obey D05; price changes may reflect aggregate activity, which must not be described as completely secret.
- Own notification preferences, quiet hours and delivery adapters. A enqueues facts and runs jobs; you deliver authorized links idempotently.
- Instrument committed singles/joint purchases separately from clicks, plus comprehension, profile use, adaptation, voluntary invitations and group retention. Exclude fixtures/developers/seeded wallets and do not equate points activity with paid demand.

## B4 — Remove World and ENS from the consumer path

1. Replace World-specific account/binding/humanId requirements with application account ID plus group/exposure policies. Preserve ordinary authentication and abuse checks.
2. Remove IDKit requests, proofs, signing keys, staging/Sandbox styles and badges from consumer routes. The correct outcome is no provider requirement, not a universal “verified” badge.
3. Replace ENS-based group routing with stable IDs/slugs and membership. Replace ENS outcome publication/import with A's proposal/evidence/review commands.
4. Remove consumer delegation/name/resolver screens, normalizers and protocol imports after their replacements work. Retain historical records/schema/routing needed by actual legacy votes.
5. Keep World/ENS bindings and evidence out of consumer signup migration. Do not match email to wallet or convert bypass identities into people. Preserve necessary private records only under the explicit legacy/retention plan.
6. Coordinate global root/lock/CI/env removal with A's 1inch/Uniswap manifest. Do not delete shared signing or RPC settings from the legacy deployment while claims/votes still need them.
7. Prove a clean consumer installation and main flow run without any World, ENS, chain or venue variables, packages or wallet extension. The legacy app has a separate build/operating path if it remains online.

Do not revoke real ENS roles, change routing/ownership, let a needed name expire or rotate live credentials merely because an import is unused. D08 and the actual owners govern those external changes.

## B5 — Quality, support and rollout

- Negative access tests across groups, hosts/members/resolvers, removed users and share previews; treat caches and storage as part of the privacy boundary.
- End-to-end invitation → room → single/joint pick → exact receipt → share/adapt/fresh quote → final result → credit → recap using real PostgreSQL. Integrate singles early; genuine combinations must pass before hybrid pilot.
- Test two groups viewing the same canonical book while private data stays isolated; multi-group membership, removed users, late joins and economic epoch rollover follow approved fixtures.
- Handle changed/expired quote, insufficient backing/points, duplicate submission, partial service outage, model/prior outage, unsupported combinations, pending joint settlement, resolver absence and disputed result without losing user work.
- Account recovery/deletion/export and restricted support UI; no arbitrary hidden balance-edit or early-result override button.
- Configure isolated consumer environments and provider secrets; preserve legacy startup/deploy paths until D08 retirement. Understand existing main-triggered deploy automation before changing it.
- Prepare rollout, rollback, incident/support and backup instructions with A. Reverting a frontend must not reset settled ledger records.

## Required handoff to A

Provide the validated principal and group-access interface, migration dependencies, capability matrix, season eligibility commands, evidence access/storage boundary, notification adapter contract, app/client schema version and negative auth fixtures. A must be able to run authenticated service tests without launching your UI or importing an identity provider SDK into its pure math package.

## Completion checklist

- A real invited account reaches its first prediction without partner/wallet setup.
- User-facing amounts/actions match A’s immutable joint vectors and state machine; no invented linear payout ladder.
- Rooms, fresh-price adaptation and repeated matchday flow work; singles-only is not called hybrid complete.
- Group privacy is enforced in backend access and sharing, not only hidden buttons.
- World/ENS required paths are gone from the consumer graph, not merely hidden.
- No mandatory host liquidity funding, manual claim or subscriptions in the free-points pilot.
- Real group loop, mobile/keyboard QA, recovery, permissions and opted-out delivery tests pass.
- Shared edits reviewed; legacy entitlements and local user work preserved.
