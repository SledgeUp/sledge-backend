# Sledge handoff for Prathmesh and the Engineer B agent

**13 December 2026** · [Engineer A handoff](ENGINEER_A.md) · [Combined two-wallet release test](../../COMBINED_TWO_WALLET_QA.md)

This replaces the 11 December release handoff. Sledge's pilot stays on Solana devnet with test USDC. The objective is to get friend groups from invite to first prediction and back for a second match.

## Shipped

- Account settings, Google sign-in/linking, readable sessions, consent/privacy and preferences. Google fresh sign-in and existing wallet-account linking passed in production.
- Shared Slip collaboration, approval revision flow, unequal shares, funding lock and receipt UX. Mani's Seed B/C devnet baseline passed after `markets_0004_shared_parlay_workspace`.
- Transaction recovery and user settlement surfaces, Host dashboard and Operator dashboard. The frontend already handles feature availability. Full live operation and payout evidence requires backend PR #10.
- Targeted invites and first prediction, Matchday Hub, actionable Activity, pool rematches and reusable parlay formats, opt-in season standings, group discovery, share cards, private performance and reusable Matchday templates.
- RSVP, deadline and schedule reminders, calendar export, Matchday recap and full rematch, collaborative parlay proposals from group pools, recurring competitions and operator-only pilot journeys.

The latest feature deployments are backend `f02df21` and frontend `fef1a80`. Previous suites cover local desktop/mobile, API rules and simulated receipts. Hosted feature testing is deferred to the combined run. [Frontend](https://github.com/SledgeUp/sledge-frontend) · [Backend](https://github.com/SledgeUp/sledge-backend)

## Next work

1. **Integrate the final Operations contract.** Use Mani's reconciled backend SHA to check the current v1 pin, update it where needed and re-run the Operations fixture and legacy fallback suites. Verify pending state uses `nextAction`, an existing operation survives reload, locked Shared Slips show the reason, and payout labels and links match authoritatively recorded entitlements. Matchday rematch and parlay proposal create receipts should still link exactly once after recovery.
2. **Triage combined QA defects.** Mani and his agent own and run the signed checklist and capture explorer evidence. B maintains the test fixtures and fixes frontend, account, permissions-display, mobile/accessibility and deep-link issues. Cover the happy path in both themes and validate fixes with the failed test case. Backend receipt, keeper and operator defects stay with Mani. Report any unresolved release blockers jointly.
3. **Prepare the pilot.** After the combined run passes, recruit initial cricket and football friend groups and support their first and second Matchdays. Observe invite conversion, fully funded co-owned tickets, qualified group returns, time to first prediction and payout/refund success. Keep public, seeded, replay and internal-run data out of pilot counts through enrollment and consent. Preserve separate account and wallet ownership when checking opt-outs.
4. **Keep Base as an isolated integration spike.** B owns wallet UX and the adapter spike against the existing Base Sepolia Yes/No and unequal-share parlay prototypes. Use their signed payout/refund cases, exercise wrong network, pending/duplicate/restart recovery and share differences with A. Keep the beta Solana deployment independent and use the immutable per-market settlement reference.
5. **Integrate external markets after A supplies a provider contract.** A owns provider research, credentials, feeds, adapter, receipts and all execution/settlement gates. B owns source labels and links, stale data states, discovery and a signed-action UI when sandbox execution is approved. Start with read-only discovery. Design a single-venue execution experience only when A has bounded permissions, reliable status reconciliation and fixtures. Leave native group pools and Shared Slips independently usable.

## Checkpoints

| Gate | Mani / A | Prathmesh / B |
| --- | --- | --- |
| Operations release | Rebase PR #10, migrate, deploy, verify ledger and keeper | Check final API/fixture pin and consumer recovery compatibility |
| Combined signed QA | Run both wallets, record transaction evidence and keeper results | Fix frontend defects, maintain browser fixtures and verify fixes |
| Pilot | Operational support, alerts and dispute policy | Recruit groups, observe two Matchdays and review consented metrics |
| External adapter | Pick provider, document access and publish discovery contract | Integrate catalogue UI and click-through after fixture handoff |
| Base spike | Validate neutral settlement reference and ops boundaries | Implement isolated Base Sepolia adapter and wallet flow |
