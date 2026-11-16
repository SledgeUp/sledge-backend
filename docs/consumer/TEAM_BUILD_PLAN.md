# Vertigo consumer product: two-engineer delivery plan

**Updated: 16 November 2026.** This is the active implementation handoff. It translates the [overall product plan](../VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md), not the original hackathon specification. Local regulatory constraints remain outside the agreed planning scope.

## Read and use these documents

1. Both engineers read this document and [shared boundaries](SHARED_CONTRACT.md).
2. A reads [Engineer A's brief](ENGINEER_A.md); the user reads [Engineer B's brief](ENGINEER_B.md).
3. Resolve the open items in the [decision log](DECISION_LOG.md). The overall plan's section 19 is the source for the decision requirements; the log records the eventual answers.
4. Give the assigned brief, shared contract and completed decisions to each coding agent. Each engineer owns granular design inside their boundary.

No implementation or integration removal is performed by these documents.

## 1. Agreed product direction

- Private groups of 5–15 friends around one recurring sports competition.
- First pilot uses free points with comparable starting balances and bounded seasons; no purchased top-ups, redemption or prizes in this experiment.
- Familiar account login, mobile-first invitations and no required wallet expertise, gas, NFT, partner credential or manual claim.
- Quantity-priced binary singles, followed by atomic two-/three-event bundles buying equal contingent quantities: 0 / x / 2x / 3x gross return before final display rounding. Prices differ, so spend allocation need not be equal.
- Platform-provided points backing; hosts do not select pricing depth or fund an engine.
- Named resolver and backup, evidence, objections and independent appeals. No participant-majority default.
- PostgreSQL ledger, server-authoritative pricing, automatic settlement and a repeatable group recap.
- Existing LOPMM implementation, contracts and evidence remain a separate legacy/research system with original position rights intact.
- Monetary stakes, onchain escrow, correlation-aware execution and subscription billing are later decisions, not hidden additions to this pilot.

## 2. Ownership: one owner per boundary

| Workstream | Owner | Other engineer's responsibility |
|---|---|---|
| **1inch/Aqua/SwapVM removal** | **Engineer A** | B applies reviewed shared-root/config changes and removes corresponding user-facing controls |
| **Uniswap v4 / Permit2 / hook routing removal** | **Engineer A** | B removes UI controls and stops calling legacy transaction builders |
| **World ID / IDKit / proof / voucher removal** | **Engineer B, the user** | A replaces the core's wallet/human-capacity assumptions with account/group/exposure checks |
| **ENS names / record publication / delegation removal** | **Engineer B** | A replaces the settlement domain's ENS signature/import assumptions with internal proposals and evidence |
| Standalone pricing and bundle arithmetic | A | B validates comprehension and renders authoritative amounts |
| Point accounts, house backing, ledger, reserves and reconciliation | A | B renders balances; cannot mutate them directly |
| Events, immutable rules, proposals, objections, appeals and automatic settlement | A | B supplies authenticated identity/group authorization and builds the screens |
| Authentication, profiles, groups, invites, memberships and visibility | B | A invokes the shared authorization port in its commands |
| Seasons | B owns membership/eligibility and UI; A owns economic initialization, limits and ranking calculation | Shared freeze of the season snapshot contract |
| Jobs and transactional outbox | A owns durable enqueue, processing, leases and settlement jobs | B owns delivery adapter, opt-outs, reminder presentation and recap/share UI |
| App and restricted support UI | B | A provides domain commands/read models; does not edit UI files |
| Shared types, API composition, root dependencies and deployment wiring | B is integration owner | A proposes changes through a small shared PR; no direct competing edits |
| Discovery, economic policy and pilot operations | Both | Name a human owner for each unresolved decision |

B remains responsible for backend identity/group services, not every backend file. A now owns backend market/ledger/settlement services rather than building another chain venue.

## 3. File boundaries

These are **proposed consumer paths**, not claims that new modules already exist. Use separate `packages/consumer-web` (Next.js) and `packages/consumer-api` (Hono) build entries, reusing pure existing components/utilities. This avoids compiling legacy chain imports into the new consumer app merely because both have routes in the same Next.js project. Keep the current web/API packages available for legacy operations; a feature flag alone does not isolate their dependencies. Close D06 and freeze path names before feature work.

| Owner | Files/modules they can change independently |
|---|---|
| A | New `packages/prediction-core/**`; `packages/consumer-api/src/markets/**`, `ledger/**`, `resolution/**`, `jobs/**`; `packages/consumer-api/src/db/market-migrations/**`; isolated core tests |
| B | New consumer app routes/components under `packages/consumer-web/src/**` and an agreed route entry; `packages/consumer-api/src/auth/**`, `groups/**`, `notifications/**`; `packages/consumer-api/src/db/group-migrations/**`; UI and authorization tests |
| B, by shared PR | `packages/consumer-contracts/**` (proposed), consumer database/authorization ports, consumer composition root and legacy `app.ts`/`factory.ts` only when isolation requires it, root/package manifests, lockfile, workspace/CI/deployment config, shared design and navigation files |
| A, legacy removal analysis | Venue adapters, legacy protocol client, pricing/engine contracts, adapter tests and scripts; isolate before deleting anything with historical/claim use |
| B, legacy removal analysis | `world.ts`, World routes/UI/IDKit styling, ENS API/UI/helpers and namespace configuration; isolate before deleting any pending workflow path |

B owns the migration runner and global migration ordering. B writes group/auth migrations; A writes market/ledger migrations. Use unique prefixes, dependency declarations and one merged manifest; no two agents edit a shared schema file or reorder a migration that has run.

## 4. Start gate and parallel work immediately available

**D01–D07 remain OPEN in the overall plan. This handoff does not close them.** Before production schema/feature implementation, record the competition/hosts, economic rules, backing/season configuration, resolution operators, privacy, providers/interfaces and team commitment. D08 must close before irreversible cleanup.

Both can begin now without inventing those decisions:

- A: inventory outstanding positions/votes and venue dependencies; derive independent single/bundle economic examples; simulate house budget/exposure choices; propose the pricing/ledger contract.
- B: map World/ENS dependencies; research provider options; prototype invite/group/position screens with visibly development-only fixtures; bring privacy and invitation options; recruit hosts.
- Together: close decisions, approve fixtures, choose account units/precision, freeze schema version 0.1 and define the first slice. Avoid pretending a fixture parameter is an approved economic default.

## 5. Shared contract freeze

The [shared document](SHARED_CONTRACT.md) defines the needed concepts, operations, transaction guarantees and error vocabulary. The first joint PR turns it into executable TypeScript schemas and deterministic fixtures. No agent privately invents a different API.

A supplies fixtures and negative economic scenarios; B integrates them into the shared package and HTTP/client contracts. Freeze status is recorded in DECISION_LOG.md. If either side needs a change, merge the interface change and fixture first, update both consumers, then proceed. Do not implement incompatible “temporary” payloads and postpone reconciliation until the last week.

## 6. Merge and collaboration procedure

1. Work in separate clones/worktrees with branches `codex/consumer-a-<slice>` and `codex/consumer-b-<slice>` (or the team's normal naming convention on the other agent).
2. Start from the same merged baseline and contract version. Review local changes before pulling; preserve uncommitted work and never force-push/reset someone else's work.
3. Keep each PR limited to one owned slice, with types, migrations, relevant tests, a manual scenario and operational impact. A's code does not require B's unfinished UI; B's pages run against the agreed fixtures until the real service is available.
4. Merge shared foundations first; then independent PRs can proceed in parallel. B owns app composition; A exports route/service factories and worker handlers without editing shared mounts.
5. Integrate the first working single-event loop by week 3. Re-run integration checks after economic or schema changes. End-of-project integration is explicitly not the plan.
6. A and B review each other's boundaries, especially access checks, rounding, transaction ordering and display versus payout consistency.
7. Keep production deploys intentional. The existing workflow deploys on main changes: isolate consumer environments and secrets before merging code that changes startup behavior. Do not replace the live legacy API by accident.

## 7. Milestones and acceptance evidence

| Milestone | Engineer A independently delivers | Engineer B independently delivers | Joint exit gate |
|---|---|---|---|
| M0: discovery/inventory | Venue/legacy inventory, economic examples and options | Identity/ENS inventory, clickable flow and provider/privacy options | D01–D07 closed; legacy cleanup pending D08 |
| M1: foundations | Pure pricing implementation/spike, ledger transaction design, market migrations | Shared package, auth/groups, group migrations, app shell and composition | Same database/units/ports; cross-group fixtures; no partner dependencies in consumer startup |
| M2: single-event slice | Quote → atomic buy → close → proposal → finalize → settlement | Invite → login → join → question → ticket → expanded position → result | Two real accounts complete the points loop in staging; no manual claims or fake success |
| M3: bundles and group loop | Atomic common-quantity bundles; scenario receipts; cancellation behavior; durable outbox | Bundle ticket/table; reasons, season views, recap, reminders and objections UI | Every 0/1/2/3-match example matches stored terms; first real group completes a round |
| M4: trustworthy pilot | Races, reserves, duplicate settlement, worker recovery and reconciliation | Privacy, mobile/accessibility, recovery, moderation and delivery failures | Restore/incident rehearsal, no cross-group leak, D08 closed before destructive retirement |
| M5: observe and improve | Economic/reliability fixes, host workload and dispute statistics | Funnel/retention analysis, host feedback, usability and recap improvements | Four-to-six-week observation per cohort; do not claim retention before enough time passes |

Use the overall eight-week calendar as a planning baseline, not as permission to omit gates. Late cohorts continue observation after week 8. Ship bundles within the initial pilot after singles pass, not as an indefinite post-pilot promise.

## 8. Integration removal is two coordinated changes

### A owns 1inch and Uniswap

Deliver a dependency inventory covering SDK imports/patches, Aqua strategy shipping, Extruction calls, router approvals, Permit2, hook/PoolManager/Universal Router configuration, venue selection, receipts and fork tests. Replace the consumer execution path with a server command and ledger transaction. There is no onchain execution in the points pilot.

A also removes core requirements for wallet addresses, capacity vouchers, NFT IDs and ENS-import arguments. B removes those providers themselves. Deleting only imports while leaving the old assumptions in the new service is not completion.

### B owns World and ENS

Deliver an inventory covering IDKit requests/proofs/status, World-specific session/binding assumptions, human identifiers/salts and signer configuration; ENS lookups, names, publication/signing, delegations, DNS encodings and namespace lifecycle. Replace consumer identity with account IDs, access with membership/roles, names with group IDs/slugs, and result publication with authenticated internal commands.

Do not rename World bypass identities into verified humans. Consumer accounts are not carried over from wallets automatically.

### Shared acceptance

A fresh consumer environment with no partner credentials, no RPC, no wallet extension and no contract submodules must complete login, join, quote, buy, propose, settle and recap. Enforce this in CI for the consumer build. The legacy environment may still need all those dependencies until retired.

B creates consumer-filtered install/build/test jobs and separate legacy jobs; root `pnpm -r` must not drag the legacy contract toolchain into consumer acceptance. The root removal/lockfile/deploy PR is B-owned; A supplies the venue dependency changes for that PR. Nothing is removed globally until an inventory proves it is unnecessary for the chosen legacy path.

## 9. What is preserved

- Existing research, arithmetic reference, ABI/signature documentation, deployment manifests, public receipts, QA reports, source/license notices and necessary legacy operations.
- Original purchased position terms, outstanding votes, namespace routing and any required claim access.
- Work not part of this request, including locally edited documents and generated artifacts.

Do not migrate vTEST, legacy point/NFT claims or World/ENS records into the new economy. Optional account linking later requires control of both identities; it is not email matching or an automatic wallet import.

## 10. Review checklist for each agent's PR

- Within owned paths; shared edits explicitly reviewed; no secrets in outputs.
- Uses approved shared schemas, units, decisions and fixtures; no fallback to fabricated prices or activity.
- Auth/group checks use the server principal; component pricing, funding and result inputs are never trusted from the browser.
- Relevant race/idempotency/authorization/economic tests pass, not only a successful demo path.
- Migration, rollout and recovery steps are documented. Already accepted trades cannot disappear on rollback.
- New UI is mobile/keyboard accessible and explains actual costs, contingent returns and net outcomes.
- Consumer code is independent of the four integrations; legacy access is preserved where still required.

## 11. Documentation cleanup performed with this handoff

Superseded active planning documents are removed: `CODEBASE_PLAN.md`, `COMPATIBILITY_PLAN.md`, `Vertigo ETHGlobal Mumbai Team Build Plan.md`, `Vertigo Engineer A Agent Brief.md`, and `Vertigo Engineer B Agent Brief.md`. Their active instructions are replaced by this plan and the two new briefs; historical versions remain in Git.

The original Parlay Pool source is retained as historical design provenance, clearly marked as inactive. Research, dated evidence, deployment/claims guidance, licenses, ENS schemas and operator records are not obsolete merely because the new consumer path is different. They remain available until the legacy system can actually be retired.

Repository navigation and links are updated to distinguish planned consumer work from implemented legacy behavior. No application, chain or configuration cleanup is authorized solely by this documentation deletion.
