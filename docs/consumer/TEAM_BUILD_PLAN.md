# Vertigo consumer MVP — two-engineer delivery and reconciliation plan

**Updated: 22 November 2026 · baseline `2536c89`.** Active handoff for the founder-approved community marketplace direction. The [overall product plan](../VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md) is the product specification. The earlier joint-LMSR/LOPMM product is superseded. Read [decision log](DECISION_LOG.md), [shared contract](SHARED_CONTRACT.md), [A brief](ENGINEER_A.md) and [B brief](ENGINEER_B.md) before coding. A's previously merged [discovery outputs](engineer-a/README.md) are retained; only relevant inventory, accounting and validation lessons carry forward.

## 1. The result both engineers are building

A customer can join or create a private/public group, publish a participant-funded native Yes/No pool, make or join a team prediction competition, and collaborate with friends on a supported venue parlay. A group is a social space, not a required liquidity pool. Native returns come from participant pots; competition rewards from committed entries or sponsor funds; actual parlays from a supported existing venue. Vertigo does not promise house liquidity or create an opposite-side market for each parlay. One venue, one simple native distribution and one simple competition format; no joint pricing research prerequisite.

The closed-pilot MVP uses a segregated sandbox/test economy and a real external catalog; actual funded capability is enabled only after the chosen provider and funding rail pass end-to-end checks. Joint ownership is preferred, with explicitly separate individual-ticket execution a candidate fallback. A shared draft is never reported as one executed position. See overall plan sections 5 and 8.

## 2. Ownership map

| Workstream | Owner | Integration boundary |
|---|---|---|
| **Removal of 1inch/Aqua/SwapVM and Uniswap v4/Permit2** | A | A delivers exclusion manifest; B integrates root/deploy config; no global removal before D08 |
| **Removal of World ID/IDKit and ENS** | B | A removes wallet/HumanID, NFT and ENS assumptions from new domain |
| Money/stake allocation and scoring core, native pool lifecycle and distribution | A | B renders authoritative units/receipts |
| Competition rules, economic entry/roster snapshot, answer lock, scoring/prizes | A | B owns teams/groups and invitations; A snapshots validated membership |
| Canonical event definitions, templates, venue catalog and source finalization | A | B owns market/round selection and creation/review screens |
| External provider feasibility, quote eligibility, order adapter and reconciliation | A | B provides provider/account connection and support UX; owns access policy composition |
| Funding/withdrawal adapter, balance, reservations, owner allocations, financial intent and approvals | A | B provides authenticated principal and financial consent UI; no client balance authority |
| Auth/account management, social groups/rooms, membership/roles, invites, profiles, team roster | B | A invokes B's authorized read/lock ports inside transactions |
| Collaborative draft editing, contributor invites, versioning, shares and attribution | B | A obtains immutable authorized draft/roster snapshot; owns executable quote/intent/actual ownership |
| Native result proposal/review/finalize, contest and external settlement, durable jobs | A | B supplies permissions, evidence access and support UI; A writes domain evidence refs and event outbox |
| All member/support UI, copy, privacy, moderation UX, notification delivery, product metrics | B | A supplies domain read models, error/status contract and committed economic events |
| Shared schema, route mounts, migrations runner, CI, dependency locks, deploy/secrets wiring | B integrates; both approve | A proposes typed changes and dependency requirements through reviewed shared PR; no parallel shared-file edits |
| Partner/host calls, provider approvals, economics, release decision | Both | Named owner for each item in decision log |

A does not write React or independently define auth. B does not create a second pricing/ledger/settlement implementation. A owns server-side market data as well as execution; B builds Explore against its fixtures. Draft edits do not debit or release money; A separately approves/reserves commitments on a content-addressed revision. A grouping UI cannot decide that an intent is filled or settled.

## 3. Proposed repository boundaries

These paths are proposed; baseline contains only the existing hackathon packages. Freeze exact path names at C0/C1. Separate consumer entry points avoid legacy packages being compiled or deployed merely because they share a repository.

| Owner | Owned paths / packages |
|---|---|
| A | `packages/prediction-core/**`; `packages/consumer-chain/**` (Base adapter and chain-specific contracts/tests); `packages/consumer-api/src/pools/**`, `contests/**`, `catalog/**`, `execution/**`, `funding/**`, `ledger/**`, `resolution/**`, `jobs/**`; `packages/consumer-api/src/db/market-migrations/**`; core/domain/adapter tests |
| B | `packages/consumer-web/**`; `packages/consumer-api/src/auth/**`, `groups/**`, `rooms/**`, `drafts/**`, `notifications/**`; `packages/consumer-api/src/db/social-migrations/**`; UI/auth/access tests |
| B, jointly reviewed | `packages/consumer-contracts/**` (types, validators, fixtures, API client); common DB/authorization ports; composition/route registry; migration runner/manifest; root manifests, lockfile, CI, environment templates and deploy config |
| A legacy inventory | Legacy protocol/client/venue code, tests and archived configuration analysis; no financial/public mutations |
| B legacy inventory | World/ENS/account UI and dependency analysis, archived access and namespace inventory; no public mutations |

A supplies economic migration dependencies and unique market migration prefix; B supplies social prefix and one ordered manifest. One migration runner, no conflicting schema files, no reordering applied migrations. B owns package manifest edits affecting both domains; A sends dependencies with reason/version. Neither publishes production or changes legacy secrets from a feature branch.

Consumer pure core must have no wallet/chain/venue, provider SDK, UI or DB imports. External venue clients live in A's catalog/execution/funding adapter modules. New consumer web talks to consumer API/shared types rather than importing domain internals. The consumer build/test entry cannot require Foundry or old partner credentials. Legacy deployed build remains separate.

## 4. Checkpoints and independent phases

Base Sepolia first, with replaceable blockchain ports for a future Solana adapter. A leads escrow/anchoring and chain reconciliation; B owns wallet UX, shared types and provider composition. Use the current framework stack and lowest-cost suitable managed infrastructure; record costs at C0. Prioritize the complete requested MVP within the two-week window. Start venue feasibility and chain design concurrently on day 1, build interfaces against fixtures, and run integration checks continuously. Commit and reconcile daily as well as at milestone gates.

Each phase is a two-track interval followed by a joint merge/reconciliation gate. Do not reserve the last week for integration. Each gate has a precise output and a contract version. C0 fixes minimum economic and technical assumptions; subsequent decisions must close before their relevant phase, not via silent code defaults. Start with `main` pulled at the current baseline.

```mermaid
flowchart TD
    Start[Pulled main and revised plans] --> A0[A: economics and venue feasibility]
    Start --> B0[B: research, prototype and provider/access options]
    A0 --> C0[C0 decide + freeze contract and fixtures]
    B0 --> C0
    C0 --> A1[A: ledger and data]
    C0 --> B1[B: auth, groups and app shell]
    A1 --> C1[C1 reconcile foundation]
    B1 --> C1
    C1 --> A2[A: pools, competitions and settlement]
    C1 --> B2[B: creation, entry and results UI]
    A2 --> C2[C2 reconcile native flow]
    B2 --> C2
    C2 --> A3[A: external execution and ownership]
    C2 --> B3[B: parlay collaboration and approvals UI]
    A3 --> C3[C3 reconcile supported execution]
    B3 --> C3
    C3 --> A4[A: resilience, reconciliation and legacy]
    C3 --> B4[B: QA, privacy, ops and pilot]
    A4 --> C4[C4 closed-pilot release gate]
    B4 --> C4
    C4 --> F[Separate funded release decision]
```

### Phase 0 — validate and freeze (days 1–2, 23–24 Nov)

**A independently:** read pulled A0 reports; preserve legacy and venue inventory. Produce independent payout vectors for native pools (two sides, ties/void/fees), contest prize allocation (teams/ties/roster/sponsor), ownership split and external failure scenarios; estimate funds needed and maximum obligations. Research one initial venue using official APIs (catalog, combo eligibility, quote/expiry/fills/settlement, permitted end-user and joint-account models). Read-only/sandbox only; do not assume builder APIs authorize pooled accounts. Compare a permitted individual-ticket fallback; write a capability matrix, proof artifacts, costs and open provider questions. Propose ledger, funding adapter and external state recovery ports. A's already merged algorithm benchmark is not the new deliverable.

**B independently:** prepare fixture groups and prototype native pools, competitions and collaborative drafts/consent with test data. Run internal walkthroughs; real host recruitment follows complete MVP. Bring login/DB/worker/rail/access options, privacy model, provider-account UX, candidate denomination and cash/data cost. Inventory ENS and World and identify existing deploy triggers. Propose mobile flow and social draft/roster schema.

**C0 joint gate:** record D01 fixture cohort and post-MVP recruitment, D02 native/prize basics + venue capability decision, D03 funding/accounts/ownership and platform exposure, D04 resolver timing and people, D05 visibility, D06 stack/ports/DB/fixtures and D07 timing/support. Explicitly choose supported sandbox/live path and fallback; if joint ownership still uncertain, mark it conditional and schedule proof before C3. Resolve all minimum fields required for C1 schema (denomination, environment, IDs, role/consent boundaries, ownership modes, funding state, result states). Both approve initial units, contract `0.1`, golden fixtures, route mounts, migration ordering, lock order, error codes and test commands. B merges the shared foundation PR first. Only approved scope proceeds; no real funds or new public contracts.

### Phase 1 — foundation and catalog (days 3–4, 25–26 Nov)

**A independently:**
- Shipped pure allocation/scoring library with independent golden tests, account/ledger and test funding/reservation, authoritative financial command skeleton, canonical event/source model and normalized real catalog ingestion.
- Provide stable route/service factories, schema dependencies, status read models and durable job interface; real DB transactions use B's approved principal and access port.
- Produce safe fixture provider and current catalog samples. No fake live trade.

**B independently:**
- Consumer package skeleton, managed-login session flow, group creation, public/invite-only access, invitation preservation, room/team and group roles; UI home/Explore/profile shell backed by fixtures.
- Own shared package, dependency/CI/worker config, DB connection/session and migration runner, composition mounts; supply negative access test fixtures.
- Create mobile list/detail with source status and clear test-asset labels; no World ID/ENS/wallet requirement or fake activity.

**C1 reconcile:**
- Merge A and B isolated changes on same shared contract. Clean consumer build/test with legacy credentials/submodules absent. Run real PostgreSQL two-user flow: create, invite, accept, grant/confirmed test funding, group sees authorized native/external catalog, outsider denied, reserve/release retries reconcile.
- Base adapter smoke test and alternate mock adapter conformance; verify normalized wallet/asset/receipt references and no imports of EVM SDKs from the pure product domain.
- Verify external catalog real data/read error and stale flags, B's principal and A's authorization callback in same transaction. Document local startup, migration/seed/recovery.
- Freeze C2 native/competition rules and UI fixtures (D02, D03, D04); no provider execution assumption needed. Version contract `0.2` if interfaces change; branch from reconciled main.

### Phase 2 — native markets and competitions (days 5–8, 27–30 Nov)

**A independently:** native publication, confirmed stakes, close/minimum checks, weighted pot returns/refund, contest configuration/entry/roster/answer lock, uniform scoring/prize distribution, result source/approval/dispute/void, worker and transactional settlement/outbox. Implement deterministic remainder, sponsor accounting if included, idempotency, reconciliation. Avoid full live odds engine, native sells and opposite-parlay pools.

**B independently:** complete native group create/wizard, side ticket with estimate and fees, competitor team join and answer flow, shared rules, result proposals/objections/review, expanded portfolio with exact receipt, standings/recap and next-round. Combine fixtures with role-aware UI and safe share previews. Prepare draft collaboration UX in owned files only, using current fixtures.

**C2 reconcile:**
- Real accounts create a native pool, different users enter both Yes/No; expected close, propose, dispute or finalize and auto-distribute match fixture. Demonstrate one-sided/void refund, concurrent spend and repeated settlement.
- Two teams with actual members predict the same set of native/external event references, freeze submissions, finalize tied or winning scores, settle exactly funded rewards. Verify sponsor pre-funding/return if enabled, no default house money, removed-member rights preserved.
- Invitee / outsider permissions and all monetary values verified against ledger. Each member sees their own receipt and correct group visibility.
- Freeze C3 draft-revision/approval, quote/capability/status, ownership and reconciliation interfaces after provider evidence. If access not established, select and record supported individual-ticket test path or keep execution disabled while developing sandbox; do not define an executable joint feature from a fake response. Branch from merged C2.

### Phase 3 — external execution and collaborative parlays (days 9–12, 1–4 Dec)

**A independently:**
- Finalize one chosen provider adapter: source IDs, rules, eligibility, actual quote/expiry, supported single/combo execution, verified account ownership/funding, acceptance, fill/status, cancel/no-fill/partial handling, settlement and reconciliation. Provider sandbox or permitted integration; no live custody without approval.
- Financial intent stores frozen draft and terms, funded contributions, each approval, ownership allocations, pending order and provider idempotency/recovery. Revalidate before commit, actual fill receipt, terminal payout distribution. Separate individual-ticket path if approved.
- Add deterministic adapter contract tests for timeout/ambiguous status, provider outage, duplicate webhooks/events, changed quote, wrong account, unsupported leg/mixed source and late/corrected settlement. Never fabricate a joint quote.

**B independently:**
- Collaborative draft creation, invite/contributor permissions, multi-author leg proposals/edits, revision lock/review, contributor vs financial-participant labels, expiry and eligibility.
- Contribution/consent screens, own-account connection, funds/quote review, pending/partial/failed recovery UX, results and positions. Shared links never transfer permission or old quote. Individual tickets and joint positions are visibly different.
- Deliver share cards, recap, notification preferences/adapters, event funnel measurements and mobile UX. No direct execution SDK in browser except explicitly required user-authorized provider connection; no secrets in client bundles.

**C3 reconcile:**
- Two distinct users contribute picks (more than one per person supported if provider allows), review same draft revision and approve using separate identities. Demonstrate edit invalidates approvals, contributor can decline stake, failure/quote expiry releases only provably unused funds, retry cannot duplicate fills.
- Actual provider-backed quote/execution evidence for supported single and combo routes under authorized environment; if joint execution supported, one ownership receipt and allocated proceeds; otherwise separately owned tickets with explicit labels and no joint financial claim. A deterministic sandbox receipt alone is not evidence of live support. If no actual execution route is available, C3's venue-backed objective remains open; both founders explicitly decide whether to continue a narrower native/contest pilot and parlay prototype while resolving access.
- Unsupported custom/mixed-venue combo shows a reason rather than a price; eligible custom questions still work in competition. Verify result/settlement sourced from actual execution.
- Record remaining live prerequisites, freeze release feature flags/config and C4 QA scenarios. Merge contract changes before both code merges.

### Phase 4 — MVP quality and rollout (days 13–14, 5–6 Dec)

**A independently:** economic/ledger and provider reconciliation reports, load/race tests, recovery after worker/DB/provider interruption, real source/dispute monitoring, backup restore, idempotent payout/refund tests, review funding/withdrawal strategy, new isolated consumer dependency audit; legacy claim inventory refresh and narrow preservation guide.

**B independently:** full mobile/desktop/accessibility QA, user walkthroughs, app navigation/payout copy/session and draft persistence, role/privacy/share tests, support/moderation UI, deployment/runbooks/analytics with test vs real provenance, host onboarding/feedback. Complete World/ENS consumer dependency exclusion. Coordinate legacy preservation and release with A.

**C4 reconcile and sign off:**
- Week-by-week runbook, validated C1–C3 end-to-end scenarios plus errors, no ledger mismatch or cross-group leakage, isolated build/restore and known provider limitations documented.
- Joint demo to unfamiliar users: create a group/custom pool, join, make team competition and group draft, actual supported approval/settlement route (or explicitly documented limitations); issue closed-pilot release notes.
- D08 only before any irreversible legacy deletion. Confirm operators and viable legacy claim/access; refresh the dated A inventory. Do not resolve/revoke/upgrade solely to clean source.
- **Funded release separately:** approve current provider/rail/account ownership, permissions, security and launch requirements; reconciled deposit → commit/order → settle → withdraw/refund in actual supported environment; funding caps, limits, support and rollback. If incomplete, deploy sandbox/closed pilot with real financial capability disabled. No claim that a jointly funded parlay is live unless proven.

Founder-approved target: full MVP by 6 December 2026 (14 days), with scope intact. Both engineers work in parallel and reconcile daily, using shared fixtures and staged merges at C0–C4. Report actual external dependencies immediately rather than silently cutting scope. Cohort observation of 4–6 weeks begins after the complete MVP. Keep real-value release evidence separate from software delivery.

## 5. Shared interface coordination

B owns executable `@vertigo/consumer-contracts`; A owns economic sample facts. Both agree the domain separation and golden errors in [shared contract](SHARED_CONTRACT.md), then merge a versioned contract PR before dependent work. Include examples for:
- native Yes/No, estimates, cancellation/refund, fee and remainder;
- contest team, equal question set, tie, void, funded sponsor, ownership;
- external catalog, stale/unavailable, unsupported combo;
- frozen draft versions, revision invalidation, different financial participants, one joint receipt vs individual tickets, quote expiry, pending/not filled and actual settlement;
- revoked invite, unauthorized host/resolver, other group and approved share.

B runs UI against those fixtures while A implements domain modules. Fixtures must have distinct development/test provenance. Do not add unreviewed alternate field names or duplicate endpoints. If a contract changes, submit schema + validators + fixtures and update both consumers before feature merge. Maintain a compatibility record (checkpoint, schema version, commit, DB migration order, tests, known limitations, sign-off).

## 6. Working method at every checkpoint

1. Both sync latest approved main. Use separate clones/worktrees and owned feature branches (e.g. `codex/consumer-a-c1`, `codex/consumer-b-c1`); never overwrite each other's local changes.
2. Each branch has small testable PRs. Shared changes are proposed in a separate reviewed interface PR with B as integration owner. A does not modify root lockfile/app composition concurrently with B.
3. Each owner submits implementation notes, fixture/schema version, migrations/dependencies, checks, manual reproduction, provider/operational limits and any unclosed decisions.
4. Review the diff and merge in order: shared contracts/migrations manifest → owned A/B modules in agreed dependency order → small integration fix PR. Use real DB and safe test environment; no force push or resetting someone else's work. Run changed tests and cross-boundary integration.
5. Record acceptance in decision log checkpoint table; both review financial/privacy/security errors. Freeze next interface version, branch again from reconciled commit. Plan changes require written agreement; not either agent inventing scope.
6. Consumer and legacy deployment remain distinct. Main historically triggered deployments; isolate new environment before wiring. Merge is not authority to broadcast legacy transactions or enable real-value mode.

## 7. What stays and what gets retired

A owns venue dependency replacement (economic pool/contest/official provider execution) and gives B the global dependency manifest. B owns World/ENS replacement (ordinary account identity, group ID/role, evidence-based resolution) and shared config. A's November 16 venue and legacy inventories are a starting point, not current onchain state. Legacy needs proven claim/vote path even where contract claim itself has no venue dependency. Preserve public receipts, original position terms, research, source licenses, tests and archive tooling; don't convert legacy accounts or vTEST into new balances. No global dependency deletion until inventory/D08, no private-key extraction into chat. The closed-pilot consumer must run without **all four** mandatory hackathon integrations; supported new external provider and funding connectors are intentional features.

## 8. Deliverables and acceptance checklist for A and B

- Every route checks account/role/resource/ledger conditions server-side; UI hides invalid actions for usability but does not authorize them.
- No platform underwriting, fake quotes, implicit guaranteed profit, arbitrary joint claim or unaudited payout; exact immutable terms and integer allocations agree end-to-end.
- No participating member's funds are spent without recorded consent; quote/consent revisions and external order IDs reconcile; no automatic worse fill.
- Native/contest money segregated; individual-ticket ownership separate from a group draft; no shared generic group wallet.
- Clear actual test/real asset, provider source/reliability, fixed vs estimate, result and credit states; core flow usable on phone, with recovery.
- Tests cover deterministic allocation, relevant concurrency/idempotency, partial failures, access, worker/recovery and legacy isolation. No test fixture or seeded activity reported as traction.
- Confirm checkpoint scope, reviewed shared change, integration command and known limitations. C4 is MVP scope, not the end of learning; report cohort results afterward.
