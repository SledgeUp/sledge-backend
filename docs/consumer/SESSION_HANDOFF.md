# Sledge — context handoff for coding agents

**Updated:** 15 December 2026. This is the shared starting point when moving between repository workspaces or fresh coding-agent sessions. Read the linked decisions and relevant owner brief; do not assume historical hackathon shortcuts are product requirements.

## Current release handoffs

Use the 15 December operations and pilot handoffs for current work, including the revised Overtime ownership and GitHub heartbeat issue policy. The C0–C4 and judging notes below are background.

- [Engineer A and agent](handoffs/ENGINEER_A.md)
- [Engineer B and agent](handoffs/ENGINEER_B.md)
- [Combined hosted two-wallet release test](../COMBINED_TWO_WALLET_QA.md)

## Repositories and ownership

| Repo | Purpose | Ownership / work |
|---|---|---|
| [sledge-frontend](https://github.com/SledgeUp/sledge-frontend) | Consumer UI and wallet UX | B |
| [sledge-backend](https://github.com/SledgeUp/sledge-backend) | API, shared schemas, database, economics, relayer, keeper and Blinks | A leads; B owns social and care work |
| [sledge-svm](https://github.com/SledgeUp/sledge-svm) | Anchor program and devnet IDL | A |
| [sledge-evm](https://github.com/SledgeUp/sledge-evm) | EVM contracts and future Base escrow | B |
| [vertigo-legacy](https://github.com/SledgeUp/vertigo-legacy) | Frozen ETHGlobal Mumbai system, legacy resolution and claims | Keep available; no new consumer feature work |
| [vertigo-archive](https://github.com/SledgeUp/vertigo-archive) | Original monorepo and PR history, EVM handoff reference | Read-only reference; no new feature PRs |

## Product and implementation status

Sledge (formerly Vertigo) is a social prediction market for friends. Groups may create native, participant-funded binary pools and sponsored/participant-funded competitions. Friends can build collaborative parlays; a shared draft is not financial ownership. No platform underwriting, fake quotes or cross-venue combined position without supported ownership. Cricket and football are our initial pilot, not a category restriction.

- B1: real Google/MetaMask sign-in, groups/invites/private permissions tested.
- B2: persisted pool/competition practice workflows implemented; authoritative integrations are still pending.
- B3: collaborative drafts, individual consent/review, immutable lock and explicit practice ticket recovery implemented. No live external execution.
- B4: original source patches recovered from the prior session and reconciled across the backend and frontend. See [B4 handoff](engineer-b/B4_IMPLEMENTATION.md).
- A economics handoff: [A_HANDOFF.md](engineer-a/A_HANDOFF.md). Sandbox ledger, native pools/contests and jobs are now in the backend. Base funded adapter and Overtime execution are incomplete.
- A Solana handoff: devnet pools, parlays, live rooms and streams are now in the active repositories. Verify deployed behavior with two accounts before release.

## Read before editing

1. [Overall product plan](../VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md).
2. [Team checkpoints](TEAM_BUILD_PLAN.md), [decision log](DECISION_LOG.md), [shared contract](SHARED_CONTRACT.md), [checklist](CHECKLIST.md).
3. [Engineer B](ENGINEER_B.md), [B1–B4 guides](engineer-b/README.md), [Engineer A](ENGINEER_A.md) and [C0 economics/architecture/venue documents](engineer-a/README.md).

## Current founder-approved priorities

Solana devnet hackathon first, Base and Overtime afterwards. Accept economics-0.1 as the candidate integration baseline subject to privacy, independent resolution, quote-review and ownership corrections. Equal team contribution default; optional unequal shares remain required. Apply for the Overtime API key separately, no live order or pooled custody without supported permissions and release evidence.

Review and merge the B4 backend PR first, then the frontend PR pinned to the backend schema commit. Test two legitimate accounts, mobile, private group scope, receipt provenance and settlement. Preserve separate environments and chain-neutral interfaces. No real-value launch.

## Working across repositories

Use separate local checkouts, separate branches and environment files. Before each task, confirm `pwd`, remote, branch, status, current upstream and the relevant cross-repo dependency version. Do not copy secrets into source or chat. Supply public configuration and transaction evidence only in docs/PRs; real credentials stay in the appropriate ignored env or credential manager. Keep shared decisions here and link to exact changes in other repos. Update the checklist and handoff with verified evidence at each reconciliation; a fresh coding-agent session should read those files instead of replaying every historical message.
