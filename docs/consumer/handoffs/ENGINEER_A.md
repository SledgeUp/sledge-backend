# Sledge handoff for Mani and the Engineer A agent

**15 December 2026** · [Engineer B handoff](ENGINEER_B.md) · [Combined two-wallet release test](../../COMBINED_TWO_WALLET_QA.md)

The immediate goal is a reliable Solana devnet pilot for friend groups. Mani owns backend, settlement operations, the complete combined hosted QA run and Overtime end to end, including its catalog UI. Prathmesh owns the broader consumer experience, follow-up UI fixes, pilot recruitment and isolated Base integration.

## Release state

Operations PR #10 merged at `7c14354` and the production database migrations were applied. The v1 frontend pin, history backfill, paid-time attribution, Activity/ledger, transaction recovery and operator interfaces are live. Groups, shared slips, Matchdays, account features, reminders, standings, rematches, parlay proposals, recurring competitions and pilot metrics are deployed. Their combined signed QA is still pending.

Rally is live on [the app](https://sledge.live), [docs](https://sledgeup.mintlify.site) and [GitHub](https://github.com/SledgeUp). Frontend `4abfc30`, docs `f9a76c4`, org profile `3db5b4e`. Backend `b4f9d8c` fixed CORS and write guards for the custom and Vercel production domains. Live desktop/mobile checks confirmed 19 pools and 3 parlays. The org avatar requires an owner upload. Start from the latest main in each repo.

| Work | Status |
| --- | --- |
| Operations PR #10 | Live and verified in earlier settlement runs. Combined release evidence outstanding. |
| Keeper PR #12 | Health and independent GitHub heartbeat implemented. Workflow is active; no runs recorded at review. PR #18 (slow healthy runs marked stopped) is open. |
| Stake limits PR #13 | Live. B checks UI errors and bounds. |
| Football policy PR #14 | Live. Official data and failure-case verification remains in QA. Cricket auto-resolution and automatic parlay results remain unshipped. |
| Restore PR #15 | Staging restore into local Postgres passed. Production backup scheduling/retention and hosted restore remain open. |
| Chain boundary PR #16 | Deployment reference corrected. Future second collateral/rules versions and integrated Base adapter need review. |
| Overtime PR #17 | League catalog and fixture implemented. Hosted testnet mounting, catalog UI, market access, quotes and execution remain open. |

## Remaining A responsibilities

1. Own the [combined signed QA matrix](../../COMBINED_TWO_WALLET_QA.md). Run the desktop/mobile browser checklist with two verified wallets, perform necessary operator actions, verify ledger and keeper results and record explorer signatures, raw balances and defects. Mani can sign wallet prompts with step-by-step instructions from his agent. Send failed consumer cases to B for fixes; any participation from B in the full hosted run is separate from this ownership. Cover the full checklist, particularly a nontrivial 6/4 shared prize and incomplete-share refund, permissions, dispute/retry, pending recovery, Activity, recurring Matchdays and consented pilot metrics. Earlier seed-wallet and staging runs are useful baseline evidence.
2. Complete keeper and on-call readiness. Use the operator dashboard, public health and GitHub heartbeat issues. External team-channel notification setup is outside the pilot scope. Verify scheduled Actions execution and issue creation/closure in an isolated outage/recovery drill. Finish PR #18, report the 1,000-wallet rehearsal results (backlog, failures, duplicates, conservation), and decide/implement production backup and restore readiness with the database owner.
3. Own Overtime entirely. Own the API key, access terms, provider adapter, market/odds and quote feeds, receipt/reconciliation and execution gates, **and the external catalog UI**. The existing catalog handler mounts inside the sandbox-only economics branch; hosted testnet access remains unproven (signed-out request returned 401). Expose read-only discovery without enabling sandbox credits, define intended auth, test hosted availability and fresh/stale/unavailable UI using the fixture. Keep source labels and links, preserve native Solana features, and use Rally styling. Actual execution stays gated on approved access, provider permission, reconciliation and vault review. [Provider note](../../PROVIDER_SELECTION.md)
4. Review Base with B. [The existing Base Sepolia contract evidence](https://github.com/SledgeUp/sledge-evm/blob/aeb1cbe431bc0deb38ebb7c348e0567b96b48901/docs/BASE_SEPOLIA_REHEARSAL.md) includes payout and refund for both native prototypes, 53 successful transactions. Review dispute semantics and timeout/refund policies, transaction identity/finality, stored deployment/collateral/rules and per-network controls. B owns the isolated Base app adapter.

Deliver the signed checklist with receipts and balances, final scale report and heartbeat evidence, backup/restore plan and implementation status, and Overtime hosted/catalog/UI progress. Provide backend changes with compatible shared contract exports.
