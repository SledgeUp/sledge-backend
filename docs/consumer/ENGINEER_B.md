# Engineer B / user: consumer app, identity, groups and World/ENS removal

**Active brief, 16 November 2026.** You previously owned World ID and ENS. You own their consumer-path removal and the new account/group experience. Read [team plan](TEAM_BUILD_PLAN.md), [shared contract](SHARED_CONTRACT.md), [decision log](DECISION_LOG.md) and [overall plan](../VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md).

## Your outcome

A friend opens an invitation on their phone, signs in with a familiar method, joins, predicts, understands the purchased payout, receives a result/credit and returns for another round. None of that requires wallet expertise, World verification, ENS, token minting, venue selection or a manual claim. A supplies the economic engine; the app shows its actual terms rather than inventing a nicer table.

## Own and avoid

Own consumer UI, account/session/profile, group/invite/membership/visibility services and notification delivery. Own World/ENS removal. You are integration owner for the shared schema/client package, API composition, root manifests/lockfile, migration manifest and deployment wiring. A proposes changes there; you merge them after both reviews.

Do not implement another pricing model in React, mutate balances in group/profile services, directly write A's event/ledger tables or duplicate its settlement worker. A's domain uses your authorization port inside transactions, so design that interface together before features diverge.

Read applicable `packages/web/AGENTS.md` / `packages/admin/AGENTS.md` and installed framework documentation before touching those apps. This brief does not override repository instructions.

## B0 — Work available before the decision gate

1. Inventory World: IDKit SDK/signing/proof flows, request/status/verification routes, world bindings, human salts, optional-verification flags, capacity signer configuration, badges and environment/CI assumptions.
2. Inventory ENS: name normalization/lookups, squad engine checks, resolver/records, typed signatures, delegation roles, publication/import screens, API routes, helper package, DNS and namespace secrets/configuration.
3. Identify shared startup files where venue and identity changes overlap. Own one coordinated root change, not simultaneous A/B edits.
4. Recruit D01 hosts and prototype the invitation, group home, single/bundle ticket and expanded position flows. Use clearly development-only fixtures; do not present them as real activity.
5. Bring D05 privacy and D06 provider options, plus account recovery, hosting, backup and durable-job requirements. Record human choices rather than assuming a provider or a social identity is unique.

## B1 — Shared schemas, auth and group foundation

Integrate A's economic examples with your auth/group fixtures into the shared package. Agree runtime validation, exact units, IDs, route names, auth/transaction ports, pagination and error semantics. Freeze together before independently building screens/services.

- Managed login and stable internal user ID. No mandatory wallet, World badge or proof. Preserve invitation state across login and recovery; do not leak invite tokens through analytics.
- Session expiry/reload/account switching behave predictably. Server validates the identity and derives roles; browser IDs are not authorization.
- Groups private by default. Host, member, resolver and reviewer capabilities are separate; implement the D05 visibility matrix at reads and writes.
- Invites have hashed unguessable tokens, expiry, revocation, usage limits and atomic acceptance; retries cannot produce duplicate membership or grants.
- Removed members cannot read new private content or trade. Legacy record visibility and support/deletion behavior follow the approved policy.
- Season eligibility/grant commands call A's transactional account initialization; never credit a points balance independently.
- Implement a transaction-compatible group authorization port for A. Test membership removal racing a command; do not pass a stale role snapshot as permanent authority.

Acceptance: two accounts join the same invited group, a third cannot enumerate/read it, expired/revoked links recover clearly, and no consumer account is labeled World-verified by bypass.

## B2 — Single-event consumer screens

Use new consumer entry points and separate environment configuration; do not silently reinterpret the existing live/fixture mode as a consumer backend. Mount A's exported modules without asking it to edit app composition.

Build:

1. Invitation preview, familiar login and explicit join.
2. Group home: questions needing a pick, closing soon, provisional results and recap. No global globe/seeded trading feed as the primary experience.
3. Template-based question creation with exact criteria/source/times/resolver and preview. Use A's event commands; economic terms freeze after the first accepted prediction.
4. Ticket with side, spend, actual cost, possible return, net and expiry. A quote change requires a fresh review; no automatic worse fill.
5. Expanded prediction detail with fixed purchased payouts, source/rules and proposed/final/credited status.
6. Result and objection flows, support/reviewer UI and automatic settlement feedback. Do not call a credit “claimable” if the server has already credited it.

Show recoverable pending and failed states throughout. Keep visible action notifications, loading/partial-read labels, clear empty states, keyboard controls and a usable narrow-screen layout. Do not convert service errors into fake positions or successful balances.

## B3 — Bundles and the social loop

- Implement a two-/three-selection ticket using A's bundle API and approved fixtures. All selections belong to the same group/season and pass A's duplicate/contradiction checks.
- Explain equal contingent quantity, zero all-wrong and per-match return; distinguish gross payout from profit. Do not imply equal spending or correlation-aware prices.
- Show component and whole-bundle states. A controls whether a resolved component credits before the rest; do not choose that behavior in the UI.
- Add reasons/reactions where useful, member standings, a post-result recap and a path to the next round. Avoid building a full chat app.
- Share previews and invitation pages reveal only approved content. Never expose private balances, identities or evidence to outsiders through OG metadata or cached pages.
- Own notification preferences, opt-outs, quiet hours and delivery adapters. A inserts committed outbox events and runs jobs; you consume/deliver them idempotently and preserve authorization on links.
- Instrument the approved funnel with environment/provenance. Economic events come from committed receipts, not Buy clicks. Exclude fixtures, developers and seeded testnet wallets from consumer traction.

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
- End-to-end mobile invitation → prediction → result → automatic credit → recap using A's real staging API and PostgreSQL. Add bundles only after singles are working end to end.
- Handle changed/expired quote, insufficient backing/points, duplicate submission, partial service outage, pending settlement, resolver absence and disputed result without losing user work.
- Account recovery/deletion/export and restricted support UI; no arbitrary hidden balance-edit or early-result override button.
- Configure isolated consumer environments and provider secrets; preserve legacy startup/deploy paths until D08 retirement. Understand existing main-triggered deploy automation before changing it.
- Prepare rollout, rollback, incident/support and backup instructions with A. Reverting a frontend must not reset settled ledger records.

## Required handoff to A

Provide the validated principal and group-access interface, migration dependencies, capability matrix, season eligibility commands, evidence access/storage boundary, notification adapter contract, app/client schema version and negative auth fixtures. A must be able to run authenticated service tests without launching your UI or importing an identity provider SDK into its pure math package.

## Completion checklist

- A real invited account reaches its first prediction without partner/wallet setup.
- User-facing amounts/actions match A's immutable receipts and state machine.
- Group privacy is enforced in backend access and sharing, not only hidden buttons.
- World/ENS required paths are gone from the consumer graph, not merely hidden.
- No mandatory host liquidity funding, manual claim or subscriptions in the free-points pilot.
- Real group loop, mobile/keyboard QA, recovery, permissions and opted-out delivery tests pass.
- Shared edits reviewed; legacy entitlements and local user work preserved.
