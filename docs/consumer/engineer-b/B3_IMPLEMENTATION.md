# B3 — collaborative and individual prediction slips

**Date:** 28 November 2026 · **Branch:** `codex/consumer-b3` · **Baseline:** B2 merged on main (e6d9da2).

**Status:** independent B3 practice journeys implemented and verified. Joint C1/C2/C3 remain open. No provider, wallet payment, real funds, transferable position, real quote or joint economic ownership is claimed.

## Consumer journey

| Screen | What works |
|---|---|
| Explore | Open a sample market, select Yes/No and save a single prediction to an existing group or a new private personal workspace. Provider markets remain read-only; original source links appear if the catalog supplies one. |
| Groups → Collaborative slips | Create, invite active group members, search markets, add multiple picks per contributor, remove own picks and share a private link. Existing B1 access and authorship are preserved. A link never grants access. |
| Build | Combine catalog and own-group custom pool questions in a social draft. Duplicate and contradictory selections on the same market are rejected. Closed, changed, mixed-source, native-only or unsupported execution is blocked; drafts can still be saved as ideas. |
| Review | Creator starts a review of a specific revision. Each collaborator decides to participate or contribute picks only. Each participant independently chooses a sample budget, optional partial-fill consent and optional status sharing. Review shows exact questions, source, criteria version, cost, fee, example gross, maximum loss and expiry. |
| Approve and lock | Review terms are bound to the draft digest, frozen roster, individual quote digest and optimistic version. Only the participant can approve/decline/withdraw their own consent. Changed choices reset approvals; changed picks/roster invalidate review; all participants must approve before the creator locks. |
| Execution rehearsal | Each participant separately prepares a sample receipt, submits or cancels it before submission, and checks the same receipt. Simulated full, partial, no-fill and unknown responses are supported. Unknown cannot be cancelled or resubmitted as another order. |
| Results and My Predictions | Shared fixed outcomes, separate actual-example cost/gross/net/fee, expandable private receipts, default All groups. Own receipt recovery remains available after group removal; new submissions require active group/draft access. Other participants see status only when opted in, never budgets, receipts or amounts. |
| Activity | Preference-aware transactional inbox on review, lock and result. Authorized collaborators can copy a private slip link that survives login. |

## Technical boundary

- Reuses B1's `drafts`, `draft_revisions`, `draft_collaborators`, group membership and `socialAccess.lockDraft`. Locked practice selections cannot be edited/reassigned; use a new draft instead. Removing membership revokes access without rewriting a locked ticket.
- `consumer-contracts/src/parlay.ts` defines provisional DTOs and strict actions. `consumer-api/src/parlay.ts` owns the practice adapter. `consumer-web/src/features/parlay.tsx` renders server read models and controls. Catalog read is separate from action transactions; real catalog failure is not replaced with fixtures.
- Additive immutable migration `social_0003_parlay_practice` adds `consumer.parlay_reviews` and `consumer.parlay_receipts` with runtime-role grants, no financial schema or changes to existing migration checksums. One receipt per review and principal; locks follow group → draft → review → receipt. Review commands require a matching ID/version; approval also requires the exact quote digest. Receipt ownership is checked on all access and mutations.
- Routes: GET `/api/v1/parlay/drafts/:id`, POST `/api/v1/parlay/drafts/:id/actions`, GET `/api/v1/parlay/receipts`, POST `/api/v1/parlay/receipts/:id/actions`. Practice routes/UI require the explicit sandbox environment, while the B1 social draft remains available on its own. Health checks the additive migration.
- Background reads never replay a command and cannot overwrite a newer user action. The browser displays progress and retryable errors separately. Mutations use the existing authenticated server context, strict validation, same-origin writes and private/no-store responses.

### Bounded test rules (not product economics)

B1 drafts support up to 32 picks; the example adapter accepts up to eight selections from the fictional sample catalog and up to 32 collaborators. Fictional source questions roll forward as practice examples. Custom pool and external-source suggestions can be shared, but the adapter explicitly rejects executing them as a combined ticket. The one supported practice mode is **individual-fixture**. A shared draft is not a jointly owned position.

Each participant chooses 10 or 20 **non-redeemable sample credits**, zero fee. Fixed test vectors: 10 → 20 example gross on all correct; 20 → 40. Optional partial scenarios fill 5 → 10 or 10 → 20. All wrong/any miss loses the simulated filled amount; a void leg refunds the simulated filled amount. Quotes expire after 20 minutes or the earliest leg close, whichever comes first. These values are arbitrary test vectors, **not** odds, oracle results, liquidity, balances or a new pricing mechanism. Prepare does not reserve any real money. Before submission it can be cancelled. No-fill has zero cost; an unknown result stays unknown until the same stored sample receipt is checked. The fixed fictional outcomes are shared across tickets and immutable once published.

## Local run and smoke test

Existing B1 isolated Supabase environment and authentication are sufficient. Apply `pnpm --filter @vertigo/consumer-api migrate` using the API's ignored migration-owner environment. The existing isolated Supabase sandbox has already been migrated successfully. Use supported Node >=24 and repository pnpm version, set `CONSUMER_ENVIRONMENT=sandbox` and run `pnpm consumer:dev`; open http://localhost:3200.

Single-user: select the sample cricket 180 market in Explore, Yes, choose a group, build single prediction. Add Yes on both teams score. Start review, pick 10 sample credits, save, approve, lock. Prepare and choose Unknown response, submit sample ticket. Confirm it cannot be cancelled or resent; check ticket status to see Filled. Simulate final outcomes, then open My Predictions and expand receipt; expected 10 cost / 20 gross / +10 net / zero fee.

Two-user: add a verified second account to the same group with an ordinary B1 invite, then invite them into the slip. Each independently adds picks. Start review. Choose 10 and 20 credits (second permits partial fill). Check that lock fails before both approvals, decline and revise, approve updated terms, then lock. Each user prepares/submits their own separate ticket, first full and second partial; recheck, publish fixed outcomes and view separate receipts. In a second practice slip test removal after unknown submission and personal recovery via My Predictions. For privacy, verify participant status is only shared when opted in and outsider cannot see slip or receipts.

## Verification

- Authenticated Brave browser on the actual Supabase sandbox: single selection from Explore → two-leg draft (cricket 180 Yes and both teams score Yes) → 10-credit review and approval → immutable lock → prepare → unknown submission → same-receipt recheck → filled → simulated outcome → credited individual receipt. My Predictions showed 10 cost, 20 gross, +10 net, zero fee and both YES → YES outcomes. Reused the labeled B2 QA private group; sample receipt remains in the sandbox. No onchain transaction or external financial order occurred.
- Found and corrected a browser refresh/action race; verified lock and recovery after the correction. Read-only background refresh cannot block an action or replace its newer response.
- PostgreSQL API test scenarios cover two independent participants and picks, stale reviews and versions, inappropriate quote digests, declines, choice changes, lock immutability, individual ownership/idempotency, partial consent, other-owner denial and opted-in status; removed-member recovery with unknown execution; stale/expired/unsupported or mixed sources; single/void/no-fill/cancellation; custom group-pool scope. These multi-account tests are against actual embedded PostgreSQL; browser smoke used one account, not two concurrent human logins.
- Final checks: `pnpm consumer:check` — 18 API integration tests, three package typechecks and production build; repository `pnpm exec vitest run` — 135 tests across 20 files; `pnpm check:structure`, `pnpm check:compatibility` and `git diff --check` all passed.

## Reconcile with A at C3

1. Freeze actual supported provider modes and market identity/criteria, fees, quote expiry and permitted partials/legs. Do not treat the practice vectors as usable on a real provider.
2. Connect A's catalog/capabilities and account-link authorization; where unsupported, retain a social draft and the original-source link. No joint or multi-venue economic position unless provider and custody evidence validates it.
3. Replace the practice quote/approval/funding/receipt actions with A's prepared intent, quote, authorization and authoritative read models. A owns all actual allocation, reservation, fills, normalized assets and ledger settlement. Match revision/digest/roster inside the same transaction. Replace the simulated results/recheck with durable provider reconciliation; never assume unknown means failed.
4. Prove two-user supported execution, exact individual or joint ownership, stale quotes, onchain/venue confirmation, partial/no fill, recovery and payout reconciliation in the approved test environment. Record C3 final results and C4 release restrictions jointly.

Independent B4 quality, onboarding, moderation and analytics can proceed while waiting for the joint checkpoints. No production deployment, extra hosting subscription, legacy retirement or financial release was performed.
