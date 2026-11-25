# B2 — native pools and competitions

**Date:** 25 November 2026 · **Branch:** `codex/consumer-b2` · **Status:** independent B2 implementation and sandbox walkthroughs complete; C2 reconciliation with A remains open.

## What is delivered

The consumer app now supports creating, joining, completing and reviewing native prediction rounds inside B1 groups. The entire flow runs in the authenticated application, with persistent PostgreSQL state. The independent B2 implementation is a **practice adapter**, not a financial service. It is explicitly enabled only for the sandbox environment; no blockchain transaction, deposit, redeemable credit or financial entitlement is created. B2 does not select the final economic rules on A's behalf.

| Screen | Flow |
|---|---|
| Explore | Browse discoverable open rounds and group context; join the group before accessing member-only details. |
| Groups → Prediction rounds | Host creates a pool or competition in a four-step wizard; preview and publish immutable terms, answer criteria, sources, dates, access, funding, participation minimum, resolution and dispute rules. |
| Pool | Choose Yes/No and a sample stake, review estimate and maximum loss, commit a pending entry and confirm; both side totals and cutoff state are visible. |
| Competition | Common questions, participant-funded or sponsored example, individual/team entry, answer revisions, each teammate's approval, roster snapshot and immutable lock. |
| Result & review | Close round, publish outcome/evidence, recuse or use backup, object, independent review, final/void result, then separate receipt credit/refund. |
| Recap | Final standings, reasons/reactions, consent-gated share link and next-round template. |
| My Predictions | Expand personal receipts, default All groups, filter by group, view stake, estimated and final gross, net, fee, answers, results, score and receipt state. Former members retain their own receipts but lose private room/round access. |
| Activity | Group-scoped transactional notifications with per-account preference; no new notifications to removed members. |

## Architecture and boundaries

- `consumer-contracts/src/practice.ts` provides validated, explicitly provisional DTOs. B1 principal/group/role/roster authorization remains authoritative for social access.
- `consumer-api/src/practice.ts` owns the isolated practice adapter, action transitions and read models; `practice-fixtures.ts` supplies bounded examples. Per-round writes lock and use transactions; quotes bind the principal, round version, expiry and one-time consumption. Answer edits clear approvals. Accepted receipts are personal and are not recalculated on a later roster or permission change.
- `consumer-api/src/db/practice-migrations.ts` adds `social_0002_practice` (`practice_rounds`, `practice_quotes`, `practice_receipts`, `practice_preferences`), leaving B1 migrations and financial schemas untouched. The API exposes the implementation under `/api/v1/practice/*` only when explicitly enabled by the sandbox composition. No new credentials are needed.
- The web owns rendering and user input, not economic calculation. `practice.tsx`, `practice-wizard.tsx` and `practice-round.tsx` call the typed API; actions use process feedback, and error states remain visible/retryable.
- Notification rows are persisted atomically in B1's existing inbox in the same transaction as the practice state. Delivery integration with the durable outbox is a C2/C4 task. Group visibility, role and receipt ownership checks are enforced server-side.

### Fixture limits (not production policy)

Pool examples use a fixed 48/40 snapshot and a 6 or 12 sample-credit entry, with zero fee. A 12-credit Yes example displays 20 gross, +8 net and 12 maximum loss; a No example displays 23 gross and +11 net. The snapshot is labeled separately from actual practice participation totals; it is not real liquidity or an authoritative pool payout. A one-sided/under-minimum or void round refunds confirmed example stakes, while an unconfirmed entry is cancelled.

Competition examples have at most four entries, 2–8 common questions, 100 sample credits per accepted participant-funded entry or a fixed free-entry 100-credit sponsor example. One point per correct answer, tied leaders split the example prize, single entrant owns 100%, two-person team has a fixed 60/40 example contribution and share. These are bounded fixture vectors, not support for arbitrary funded group sizes or allocations. The source resolver is simulated; hosts can advance sandbox time windows instead of waiting real hours. A named resolver/backup/reviewer is checked for distinct roles and excluded from participation. Sponsor examples do not originate real money.

### Run locally

Use the same isolated Supabase project, runtime role and ignored environment files from [B1](B1_IMPLEMENTATION.md). Keep the migration-owner DSN in the API environment and runtime DSN in the web environment. The shared sandbox project already has `social_0002_practice` applied and verified. For another isolated database, run `pnpm --filter @vertigo/consumer-api migrate` before launch. Set `CONSUMER_ENVIRONMENT=sandbox`, then:

```sh
pnpm consumer:dev
```

Open `http://localhost:3200` (the B1-approved Google and wallet redirects). Sign in, open a group you own, and select Create round. For a quick pool walkthrough use the Cricket template, pick Yes for 12 credits, review, commit, confirm, then simulate close with only one side and credit the refund. For a contest choose Football, individual, sponsored, minimum one, save and approve answers, lock, simulate close, publish fictional results, finalize the objection window and credit. Open My Predictions to inspect both receipts. For two accounts, create a team in B1 first and use the participant-funded competition; both teammates must approve the exact same revision before locking.

## Verification

- Embedded PostgreSQL integration tests run the full migrations and HTTP API. Five B2 scenarios cover pool review values, stale/consumed quote, confirmation, cutoff, disputes and reviewer access, receipt visibility after removal; one-sided refund and pending cancellation, preference opt-out; team revisions, two independent approvals, immutable lock, ties and allocated receipts; sponsor funding, named resolver recusal/backup, independent review and public-safe discovery; disabled practice routes outside sandbox. The eight B1 regression tests remain green.
- Real configured Supabase migration completed; authenticated desktop browser walked through two labeled rounds in private group `B2 QA - Practice rounds`. `B2 Cricket pool QA`: Yes 12-credit review, confirmed entry, one-sided close, credited refund and expandable personal receipt. `B2 Football contest QA`: individual sponsored entry, saved/approved/locked Yes/Yes/No answers, provisional fictional result, objection window finalization, standings 3/3, credited receipt showing 0 stake, 100 gross, +100 net, zero fee. No funds or onchain state were used. Both records remain available in the sandbox for review.
- B1's real two-account Google/MetaMask and private invite/removal walkthrough is already recorded. B2 tests cover multiple principals and team approvals directly at the API/DB boundary; the browser walkthrough used one signed-in account, not two simultaneous browsers.
- Final branch checks: `pnpm consumer:check` (all 13 integration tests, three package typechecks, Next production build), `pnpm exec vitest run` (130 tests in 20 files), `pnpm check:structure`, `pnpm check:compatibility`, and `git diff --check` all passed.

## C2 reconciliation with A

B2 is complete as an independent practice implementation. Joint C2 is **not** complete: no real financial ledger or chain adapter is implemented in these screens. Before swapping to the authoritative service, both engineers must freeze the economic and social interface; do not merge fixture math into the production ledger. Specifically:

1. A supplies exact validated terms, funding/fee/minimums, scoring/tie/void rules, pool estimate and commitment semantics, sponsor funding, and ownership/receipt read models, including failure and retry behavior.
2. Reconcile A's migration order, lock order and transaction-compatible B1 access/roster ports. Keep stable IDs and immutable economic terms/draft revisions. Move from practice confirmation to A's funding reservation/prepared action and verified receipt; keep pending, final and credited states distinct.
3. Replace fixture quote/credit/result simulation with server-authoritative API and durable settlement/reconciliation jobs. Integrate normalized assets, available/locked/pending balances, and actual amounts and fees. No offchain UI-generated real payout.
4. Run mixed A/B end-to-end: real test funding, both sides, actual stake/refund, two teams/tie, sponsor escrow, objection/recusal, delayed settlement, removed-member receipt access, no duplicate credit and exact conservation. Compare authoritative economic receipts to A's independent vectors. Test provider readiness separately before C3.

The practice adapter stays deliberately separate and disabled outside sandbox; it may be retained for onboarding exercises or retired after A's authoritative sandbox replaces it. Record any revised decisions in the decision log before final C2 sign-off.
