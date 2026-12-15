# Sledge handoff for Prathmesh and the Engineer B agent

**15 December 2026** · [Engineer A handoff](ENGINEER_A.md) · [Combined two-wallet release test](../../COMBINED_TWO_WALLET_QA.md)

The pilot uses Solana devnet test USDC, with cricket and football as the initial cohort and a broader social prediction product vision.

## Shipped

Account settings, Google/wallet login and linking, private groups, invitations, Matchday Hub, Shared Slips with unequal ownership, operation recovery, settlement/Activity, host/operator dashboards, rematches, recurring competitions, standings, RSVP/calendar/reminders, share cards, parlay proposals and pilot funnels are deployed. Operations PR #10 went live at `7c14354` and frontend is pinned to its v1 contract. Earlier isolated and seed-wallet tests passed; the combined signed QA remains pending.

Rally is live, with **Predict with your people.** on the landing and Explore screens. Frontend `4abfc30`, docs `f9a76c4`, org profile `3db5b4e`, backend custom-domain CORS fix `b4f9d8c`. Live desktop/mobile market-feed checks passed. GitHub org avatar awaits owner upload. Start from current main in each repo.

## Next work

1. Execute desktop/mobile combined release QA with A using two verified wallets. A owns signed evidence, operator actions and backend/keeper proof. B executes browser steps, records UX failures and fixes consumer issues. Cover both themes, the canonical domain auth callback and invite intent, group permissions, shared prize/refund, payment interruption/recovery, disputes, Activity, account, Matchdays and repeat-use/pilot cases. See the full checklist.
2. Reconcile the frontend contract pin and error messages. `MARKET_CLOSED` already has explicit UI copy and `STAKE_OUT_OF_RANGE` falls back to the backend message. Verify both and stake bounds against the newer contract; test transaction recovery and settlements after compatibility changes. Keep the existing operator health and GitHub heartbeat issue approach. External notification setup is outside the plan.
3. Base: [the Yes/No and co-owned parlay prototypes already passed a 53-transaction Base Sepolia contract-level rehearsal](https://github.com/SledgeUp/sledge-evm/blob/aeb1cbe431bc0deb38ebb7c348e0567b96b48901/docs/BASE_SEPOLIA_REHEARSAL.md), including 12/8 payout and 6/4 refund. Share the evidence with A. Proposed pilot decisions for joint confirmation are to retain the existing objection window/separate arbiter, with refund on undecided dispute or missed proposal, and to record the wallet-returned hash via an authenticated POST against operationId. Independently verify chain, sender, contract, effect, amount and finality. Add durable log reconciliation for interrupted submissions/replacements and key each observed effect by chain/hash/log index. Make pending/final/refund states resumable, isolate Base collateral and controls, and complete the integrated Base Sepolia adapter/browser rehearsal. Review dispute parity with A.
4. After Solana release sign-off, recruit the first groups and support their first/second Matchdays; review consented invite conversion, funding completion, return rate and settlement. Exclude internal/seeded/replay activity from actual pilot metrics.

## Ownership

A owns the entire Overtime workstream, including catalog and availability UI, source links, provider key and permissions, feed/quote implementation, execution gates and reconciliation. B reviews consistency with Rally and the social UX. The native Solana pilot remains independent. B owns Base integration; A reviews shared chain/reference and settlement requirements.
