# Sledge handoff for Mani and the Engineer A agent

**13 December 2026** · [Engineer B handoff](ENGINEER_B.md) · [Combined two-wallet release test](../../COMBINED_TWO_WALLET_QA.md)

This replaces the 11 December release handoff. The immediate goal is a reliable Solana devnet pilot for cricket and football friend groups. Mani owns the backend release, chain and settlement operations, the combined hosted QA run, and external market integrations. Prathmesh owns the consumer experience, fixes found in QA, pilot recruitment and the separate Base prototype.

## Starting point

Start on the latest `main` of [backend](https://github.com/SledgeUp/sledge-backend) and [frontend](https://github.com/SledgeUp/sledge-frontend). Both production deployments for the Matchday competitions release completed, backend `f02df21` and frontend `fef1a80`. [Release details](../../MATCHDAY_COMPETITIONS.md)

| Already deployed or verified | Reference |
| --- | --- |
| Expanded Account, Google and wallet sign-in, linking, readable sessions, preferences, limits and privacy; replay creation disabled and replay counts separated | [Account](../../ACCOUNT_ROLLOUT.md), frontend `f973e50` / `3de94fc` |
| Collaborative Shared Slips with attributed picks, review, verified-wallet approvals, 6/4 funding and receipt recovery; `markets_0004_shared_parlay_workspace` applied | Backend `c27b277`, frontend `9d418a0` and subsequent Operations UI; Mani's 6/4 production baseline passed with Seed B/C |
| Transaction recovery, Shared Slip funding/receipt improvements, Host dashboard and Operator dashboard shipped in the frontend behind route availability | Frontend `8c1f0e7` / `1a4c6a3`, pinned to the agreed v1 contract at backend `57d6902`; production Operations routes pending PR #10 |
| Invite-to-first-prediction, Matchday Hub, Activity deep links, season standings, and the pool rematch and parlay reuse tools | [Matchdays](../../MATCHDAYS_API.md), [Activity](../../ACTIVITY_API.md); payout/refund Activity depends on Operations |
| Public group discovery/preview, share cards, private prediction stats and reusable Matchday templates | [Community growth](../../COMMUNITY_GROWTH.md) |
| RSVPs, in-app match and pool reminders, schedule updates and calendar export | [Participation](../../MATCHDAY_PARTICIPATION.md) |
| Matchday recap and full rematch, parlay proposals from existing group pools, recurring competitions and pilot funnels | [Competitions](../../MATCHDAY_COMPETITIONS.md) |

## 1. Finish Operations PR #10

At review, [PR #10](https://github.com/SledgeUp/sledge-backend/pull/10) was draft at `18b530f`. Its base contains Activity, standings and templates. It does not contain the RSVP or Matchday competitions commits from `main`. A trial merge found conflicts in `packages/consumer-api/src/migrations.ts` and `packages/consumer-contracts/src/index.ts`.

- Rebase on latest backend `main`. Keep `ops_0001_chain_transactions` alongside `social_0006_matchday_participation` and `social_0007_matchday_competitions` without changing applied SQL. Preserve both sets of contract exports, the API wiring and Activity's real-ledger tests. Confirm the merged app still wires participation, recap, competitions, workshops and the operator pilot endpoint.
- Keep the agreed v1 contract stable. Check `operationId`, `signature`, `expiresAt`, `action`, `checkAfter`, `nextAction`, `error.reason` and `error.details.pending` against the current frontend. For hosted smoke, preserve recovery of open operations after reload, same-transaction resume, idempotent sync, effects-based receipt recording, objection reasons, host queue, payout routes and operator access. Blink stakes and stream quick-bet creation remain receipt-checked under their existing paths.
- Reconcile the docs with the newest code. `18b530f` adds bounded discovery of earlier and externally sent claims, while `OPERATIONS_API.md` still says history starts at deploy and staging is next. State what history can actually be recovered. **Check notification timestamps before rollout.** The settlement path currently writes `paid_at=now()` and Activity sorts those rows by `paid_at`. Preserve actual on-chain paid time or explicitly suppress unread notices for historical imports. Add a test for an old claim and test that a fresh payout and refund each generate exactly one correct Activity notice, with the exact recipient, amount and explorer transaction, even after keeper retry or refresh.
- Run the full backend checks and a frontend test against the final v1 responses. Send B the final backend commit and any consumer contract/fixture changes for the dependency pin. Refresh the PR checklist with migrations, tested SHA, staging evidence and remaining blockers.
- Apply `ops_0001_chain_transactions` in production before the PR reaches `main`. Verify the checksum, merge and confirm Vercel production deploy. Confirm the intended keeper is writing fresh `keeper_runs`, has relayer headroom, and is writing settlement records visible to Activity. Use prior staging evidence as a baseline and refresh only when testing isolated failures or catching integration drift. Keep initialized older data and signed receipts intact.

## 2. Complete the release and original follow-up work

1. **Own the signed two-wallet run.** Execute the [combined checklist](../../COMBINED_TWO_WALLET_QA.md) once the backend is live. Capture payout, refund, dispute, pending recovery, approvals and audience permissions with the same release build. Use actual devnet signatures, ideally a 6/4 winning ticket in a pot with a losing ticket as well as an incomplete-share refund. Report pass/fail/blocked and return consumer UX defects to B.
2. **Finish keeper and on-call readiness.** Verify run cadence, deployment/database scope, alerts, relayer balance, RPC/provider degradation and recovery. An independent heartbeat check should catch a stopped keeper, since the keeper cannot announce its own outage. Keep failure drills, retries and pause/resume isolated. Document deployment rollback, restore ownership, and run one restore rehearsal into an isolated database. Supply exact evidence for payout/refund idempotency and an audit trail for operator arbitration and retries.
3. **Harden official resolution.** Cover delayed/postponed, cancelled and missing data, frozen rule/evidence, timeout policy and escalation to a host/operator. Keep the provider failure distinct from keeper failure. Keep replay pools off. Record whether cricket auto-resolution and automatic parlay results are feasible, with source coverage, quotas and permission to use the data. Host resolution is the current fallback.
4. **Finish the chain boundary with B.** Confirm the settlement reference binds chain, network, deployment/program, market or ticket, collateral and decimals and rules version when issued. Review Base Sepolia payout/refund evidence, differences in signing, finality and dispute behavior, and per-network pause/recovery semantics. B owns the Base adapter spike. Existing markets keep their original settlement reference.
5. **Own provider integrations as a separate workstream.** Start with the existing [venue notes](../engineer-a/c0/C0_VENUES.md) and `packages/consumer-api/src/economics/venue.ts`. Recheck Overtime and candidate providers against actual access, coverage of initial pilot sports, market status and resolution feeds, rate limits, attribution and data restrictions. Pick one provider for the first adapter and publish a short selection note and golden fixtures for B.
   - First deliver a read-only, source-labelled catalog with normalized IDs, questions, outcomes, deadlines, resolution rules/status, timestamps and source links. Cover stale data, unavailable sources, deduplication and rate-limit behavior. The default external action is a link to the source.
   - Next, document a quote and single-venue sandbox order/receipt design with price and amount limits, idempotency, partial fills, settlement, cancellation, and read-back after ambiguous orders. Keep execution gated until approved access, provider permission and tested reconciliation. Joint orders and custody need a separate design/approval and vault review. A group pool can refer to external data without assuming shared liquidity or turning multiple venues into one financial position.
   - Own provider accounts/credentials, backend adapters, data health and execution gates. B owns how discovery, provenance, consent and receipts appear in the consumer app. Do not make external markets a dependency of the Solana pilot.

## Deliver back to Prathmesh

- PR #10 merge and production deployment evidence, migration result, keeper/alerts proof and final contract SHA.
- Filled combined QA matrix, explorer signatures and balance changes, and open defects by owner.
- Resolution and restore runbooks, plus the first provider choice, contract fields and fixtures for frontend work.
