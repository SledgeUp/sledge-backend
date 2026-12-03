# Consumer implementation decision log

**Updated: 23 November 2026.** Latest founder-approved direction is a community prediction marketplace with native participant-funded custom pools, collaborative venue-backed parlays and prediction competitions. It supersedes the 17 November joint-LMSR/LOPMM plan. The [overall plan](../VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md) and [team checkpoints](TEAM_BUILD_PLAN.md) are active; A's [previous discovery outputs](engineer-a/README.md) are evidence/archive, not open instructions for this MVP.

## Confirmed direction versus open implementation choices

- Confirmed: user-created custom markets, public/invite-only groups, cricket and football as an initial acquisition wedge (other appropriate topics allowed), external market participation, collaborative parlays, prediction competitions. Avoid original maker/house underwriting and per-parlay opposite-side liquidity as launch dependencies.
- Recommended defaults for review: native pari-mutuel pools; one common-question competition format; one existing venue for supported combos; explicit test economy then independently gated funded release; jointly held position where permitted, honest individually held tickets otherwise. No claim that external shared ownership or a real payment rail is already available.
- Deferred: full-joint LMSR/LOPMM and proprietary correlation research, arbitrary mixed-venue/custom-event fixed payouts, new market maker marketplace, native fixed-odds/sell-back, persistent group treasury, external portfolio execution. No mandate to preserve the previous linear payout ladder or 3-event bound in new design.
- Ownership unchanged for legacy removal: A 1inch/Uniswap; B World/ENS. A domain economics, market data/execution, ledger/settlement; B app/social/account, shared integration.
- Founder preferences are approved for D01–D07; engineering contracts/evidence remain open. Preserve IDs and audit history. D08 remains open.

## Founder decisions approved — 23 November 2026

| ID | Approved product decision | Engineering detail remaining |
|---|---|---|
| D01 | Cricket and football for first user testing; product supports expansion across all categories. Founder recruits three groups once the complete consumer MVP is ready. | Select pilot fixtures now, actual named hosts and interviews after MVP. |
| D02 | Variable-payout participant-funded native pools, team competitions and venue-backed parlays. Public-market creators should eventually receive a disclosed share of transaction fees. | Exact fees/split, payout fixtures, venue capability and joint ownership. |
| D03 | Crypto-native first; USDC preferred for first funded version; segregated test credits/test assets during development. | Actual custody, denomination precision, funding rail, reservations, approved provider ownership and settlement. |
| D04 | Creator selects supported resolution method at creation; independent dispute review. | Exact rules, operator roles, time windows and evidence. |
| D05 | Public and private groups; individual control over sharing. | Resource visibility and role matrix, private receipt access. |
| D06 | EVM first on Base. Chain anchoring and execution must be replaceable; future Solana version is an explicit architecture goal. Engineers select low-cost infrastructure. | Base testnet adapter, custody and contract/anchor design, access and shared schema freeze; future Solana adapter. |
| D07 | Full agreed MVP in two weeks, target 6 December 2026; both engineers can commit substantial time. Minimize cost; no fixed budget specified. | Actual provider access, daily ownership, checkpoint evidence, cost estimates and release prerequisites. |

Founder product choices D01–D07 are approved. The following table tracks remaining engineering work and evidence; no further founder preference is necessary for routine implementation choices. C0 remains open until both engineers freeze the minimum executable contracts. Recruitment and cohort observation occur after the complete MVP; they do not delay implementation.

## B0 follow-up — 23 November 2026

Founder confirmed the existing Vercel team is Hobby/free and the consumer app will offer **wallet and Google sign-in**, with a wallet proof required for crypto commitments rather than joining or social actions. These inputs are settled; no paid resource approved or provisioned.

B has completed the [C0 research and design handoff](engineer-b/README.md). Proposed Supabase (PostgreSQL, Auth, private Storage, Cron) and a single same-origin Next/Hono app, local development first, Railway Pro for hosted team testing subject to spend approval. Estimate $0 local, $20–30/month small hosted test MVP, $45–60+/month initial funded hosting, excluding chain/venue/data and security costs. See the platform doc for assumptions and primary sources. Chain-neutral asset/accounts/transaction ports, identity and group/draft/roster access, resolution-role proposal, migration/worker design and legacy isolation are submitted for joint review. A's economics, provider evidence, chain custody, final locks/state schemas and joint C0 approval are still outstanding.

## A0 follow-up — 1 December 2026

A has delivered the [C0 inputs](engineer-a/README.md#c0-deliverables-1-december-2026-for-joint-review) for joint review. Nothing is frozen until both engineers sign the C0 record. No transaction, order, account or provider contact was made.

- **D02 economics:**
  - Proposed v0.1 rules are in [C0 economics](engineer-a/c0/C0_ECONOMICS.md): pari-mutuel pools with the fee taken from the losing side only (pilot 0), at least 1 participant per side, winner-takes-all competitions with equal tie splits, and team and joint owner weights frozen at lock.
  - Every payout, refund and split rounds down; the remainder goes to a disclosed rounding account.
  - Exact independent [fixtures](engineer-a/c0/economics/c0-fixtures.json) (`a-c0-economics-0.1`) reproduce all of B's illustrative numbers. A 3,000-case seeded property run shows exact conservation.
- **D03 / D06 funding and ledger:** the [architecture](engineer-a/c0/C0_ARCHITECTURE.md) proposes:
  - three environments: sandbox credits (scale 6, a 1,000 grant once per epoch), Base Sepolia test token, and gated live USDC;
  - a double-entry PostgreSQL ledger that mirrors finalized chain events;
  - one Base escrow contract for native pots, with on-chain claims using the same rounding;
  - non-custodial individual venue tickets;
  - a total lock order, idempotent commands and A-owned jobs and outbox;
  - typed [interfaces](engineer-a/c0/proposed-economics.ts) for B to merge into `consumer-contracts`.
- **Venue:** [Overtime V2 on Base](engineer-a/c0/C0_VENUES.md) is proposed. It is the only venue with Base USDC, permissionless native parlays, cricket and football leagues, and terms that don't name India. Its `trade()` makes the caller the ticket owner (verified in source), so a vault contract can hold one ticket for several contributors.
  - Rejected: Kalshi (no trading for others; India restricted), Polymarket (approved-builder combos, custodial omnibus, Polygon, reported Indian block), Azuro (paused), SX Bet (no contract owners), Limitless (no cricket, no packs).
- **Open external dependencies:**
  - Overtime API key, which needs approval;
  - Overtime's written confirmation that an escrow may buy for several users;
  - test markets on Optimism Sepolia (Overtime has no Base Sepolia);
  - founder and legal review of a group-betting escrow before the funded release.
- **1inch / Uniswap isolation:** consumer packages have none of the four hackathon integrations. [`check-consumer-isolation.mjs`](engineer-a/c0/check-consumer-isolation.mjs) proves it (823 installed nodes) and is proposed for consumer CI.

## Remaining engineering decisions

| ID / status | Required decision and recommendation to evaluate | Closure evidence / owner | Due |
|---|---|---|---|
| **D01 APPROVED; cohort pending** | Cricket and football first-user tests; category-agnostic product. Select representative fixture events now. | B recruits named hosts after MVP and records observed use. | C4 / post-MVP |
| **D02 APPROVED direction; engineering open** | Native Yes/No distribution; minimum two-sided participation, no-winner/one-sided/void/refund, minor units, deterministic remainders, fee policy with eventual public creator fee share; competition common questions, entry/score/ties/void/prize split and team size; external venue/catalog/supported combo/leg limits. No native parlay underwriting. | A independent exact fixture/negative cases, B comprehension. Provider capability matrix and data/authorized test proof. Freeze minimum before schema; final C2 rules and C3 supported combo behavior before relevant slices. | C0; refine C1/C2 |
| **D03 APPROVED direction; engineering open** | USDC preferred for funded use; crypto-native first; choose sandbox denomination/grant policy and Base custody/account/withdrawal flow, funding/commit limits, fee & sponsor pot, owner allocation/rounding. Joint single position only if approved provider supports collective custody/ownership; otherwise individually held venue orders or execution-disabled sandbox as explicitly decided. | A ledger and exposure/conservation fixtures; B auth/rail/account review; verify provider permissions and actual account lifecycle. Test per-participant consent, quote envelope, amended revision, short expiry/fill/partial/recovery, confirmed funding and actual proceeds. No funding on speculation. Both; A leads economics. | C0 minimum; C2 final execution model; funded gate |
| **D04 APPROVED direction; engineering open** | Supported official source or named independent resolver/backup, deadlines and reviewer/objection; source unavailable, draws/rain/postponement, corrections/void, contest dependency; external settlement from venue itself. | Named operational staff/source/cost, exact policy and test disputed/void cases. Both; A state machine, B role/evidence UX. | C0 policy/operators; C1 freeze |
| **D05 APPROVED direction; engineering open** | Open discoverable vs invite-only group/market, host/publisher/member/contributor/payer/resolver/reviewer actions, invitation rules, roster/change approval, share preview, visibility of financial positions and former-member receipt/support access. | Approved access matrix, negative group/quote/ownership tests and privacy/recovery flows. B leads. | C0 foundation; C2 draft/consent freeze |
| **D06 APPROVED direction; engineering open** | Base EVM adapter with future Solana extension, auth/Postgres/region/DB transaction strategy, stable IDs, consumer build separation, catalog/venue/funding adapter and worker choices, shared schemas/validators/fixture versions, migration manifest, credentials/recovery. | A adapter/ledger ports; B provider/platform integration; real DB and isolated deployment plan; lock order & retries. Both sign initial schema; follow phase freeze process. | C0; renew C1–C3 |
| **D07 APPROVED; delivery details open** | Two-week full-MVP target (6 December), substantial engineering availability, cheapest suitable infrastructure; no fixed spend ceiling agreed. | Daily checkpoint owner and cost estimate; target activation/retention/quote success/conservation; 4–6-week cohort observation after launch. Both. | C0; update at gates |
| **D08 OPEN — legacy retirement only** | Outstanding positions/votes and namespace/access, preserve minimal claim/resolve archive or legacy app, isolation plan and rollback. | A's 16 Nov snapshot is starting evidence, not current state; refresh affected items and audit World/ENS too; owners authorize any public/irreversible change individually. Preserve historical source/rights. Both; A venue/ledger; B World/ENS/access. | Before irreversible cleanup, not blocker to isolated consumer work |

C0 is a shared technical freeze. Minimum executable schema decisions (asset/mode, identity/roles, resource IDs, economic types, chain adapter, state/receipt and migrations) must close before dependent C1 work. C1 closes native/competition rules before C2; C2 closes the parlay contract before C3. Provider access is an external dependency that may affect the target date; pursue it immediately and keep the agreed MVP scope. D08 does not block isolated work.

## Decision record template (copy for closure)

- Decision ID / date / status:
- Exact approved choice and supported mode:
- Why / alternatives rejected:
- Numeric configuration/units/limits or provider restrictions:
- Evidence (examples, research or observed test):
- A impact:
- B impact:
- Schema/fixture version / migration:
- Both reviewers:
- Conditions that reopen and next checkpoint:

Record D02/D03 product rules and ownership together. No temporary assumption in code becomes financial policy. Update matching overall/brief/shared sections in same PR.

## Checkpoint reconciliation record

| Gate | Status | Required record before proceeding |
|---|---|---|
| C0 | FOUNDER INPUTS RECORDED / NOT FROZEN | D01–D07 minimum decisions, provider capability/ownership alternatives, stack, approved schema/fixtures v0.1, migration/lock order, owners and budget |
| C1 | B1 AUTH/GROUP VERIFIED; JOINT OPEN | Merged SHA, two-user auth/group/catalog/ledger proof with real PostgreSQL, isolated build, native/contest rules freeze |
| C2 | B2 PRACTICE VERIFIED; JOINT OPEN | Merged SHA, native and competition result/conservation proof, permissions/void, approved C3 provider/draft/consent/ownership contract |
| C3 | B3 PRACTICE VERIFIED; JOINT OPEN | Merged SHA, actual supported provider evidence and ownership mode, recovery/settlement tests, explicit limitations, C4 release config |
| C4 | NOT STARTED | Merged SHA, release/QA/restore/reconciliation, user walkthroughs, operational roles, pilot label, outstanding funded prerequisites |
| Funded release | NOT AUTHORIZED | Selected and demonstrated custody/funding/provider permissions, real authorized lifecycle and reconciliation, limits/support/security and release approval |

Checkpoint table doesn't certify readiness simply because a date/milestone passes. Both reviewers record actual tests, scope/limitations, approved next version and merged commit. C4 closed-pilot MVP and real-value go-live are separate gates. A draft or simulation cannot close a live jointly funded position requirement. D08 before destructive retirement.

## Historical decisions retained

### Founder decisions after A's handoff — 1 December 2026

The founder accepted the following recommendations for Sledge. These are approved directions, **not** evidence that the joint gates have passed.

- D02–D05: Accept A's `economics-0.1` handoff as the integration baseline. Before the shared C2 interface is frozen, correct reviewer conflicts (no financial exposure), scope private financial read models, reconcile explicit stake review/version acknowledgement, and validate cancellation/refund, independent resolution and former-member receipt access. The prior B2 practice adapter remains a labeled rehearsal until replaced by authoritative reads.
- D02/D03: Equal team contributions remain the default; optional unequal contributions are part of the intended MVP and must be individually approved and frozen with ownership weights. Preserve the independent 60/40 fixture, deterministic rounding and funding conservation.
- D06: Solana devnet is the immediate hackathon priority; Base remains an intended separately replaceable adapter afterwards. Do not rewrite social identities, group IDs, economic references or shared schemas around a single chain. Non-redeemable sandbox credits, devnet test tokens and future real assets remain isolated.
- D03/C3: Apply for Overtime's API access in parallel; a venue API key is not permission to execute, custody pooled money, or imply joint ownership. The authenticated quote/intent/reservation/reconciliation implementation, supported ownership evidence and any necessary vault/audit are still open.
- D08: PR #46's merged legacy cleanup and refreshed inventory preserve resolution and claim paths. Archiving repositories does not authorize resolving events, moving reserves, revoking names or destroying access. Outstanding obligations remain accessible.

Source: [A's economics handoff](engineer-a/A_HANDOFF.md). The sandbox implementation is now in sledge-backend. The Base funded adapter and external execution remain open; C1–C4 joint sign-off is still pending.

- **16 November 2026 D01:** user selected cricket and football; specific competition/hosts not selected.
- **17 November 2026:** founder confirmed social sports groups + recurring matchdays + genuine joint pricing; A delivered independent and joint pricing benchmarks and legacy/venue inventory, merged by 22 November at `2536c89`. This was valid evidence for the preceding plan, not an implemented consumer product. No exact mechanism/parameters were approved then.
- **22 November 2026 confirmed product direction:** proceed with custom pools, external venue-executed collaborative parlays and participant/sponsor-funded competitions. Rejected bespoke opposite-parlay liquidity as a default; don't depend on new external funding providers or platform underwriting to quote arbitrary combos. Use an existing supported venue where possible. Actual live funding/ownership route remains D03/D06; sports distribution remains D01. Retain previous research and original legacy rights, financial integrity and honest execution. Product scope choices are not dictated by local law in this plan; actual release prerequisites still need approval.

## Next independent tasks (Phase 0)

- A: stop expanding pricing research for MVP; read new brief, reuse inventories, produce native/contest distribution and failure cases, one-venue feasibility and ownership/rail evidence, ledger proposal.
- B: fixture prototypes, login/DB/worker/crypto wallet/privacy, World/ENS inventory, shared interface draft with replaceable chain references. Recruit hosts after complete MVP.
- Meet at C0 and fill minimum decisions/fixtures, then develop in parallel as described in team plan. No code or deployment changes performed by these documents.

## A handoff for C1–C4 (1 December 2026)

A delivered `economics-0.1` on `codex/consumer-a-c1-c4` ([handoff](engineer-a/A_HANDOFF.md)):
- `prediction-core`, which matches every C0 fixture exactly;
- the sandbox ledger, grants, native pools, competitions, resolution and jobs, mounted through `mountEconomics` and `drainJobs` behind B's access ports;
- the Overtime venue port, honestly gated.

**For joint review:**
1. The economics-0.1 routes and DTOs as the C2 contract.
2. B-owned edits proposed on the branch: the composition root, `next.config.ts` and `check-structure.mjs`.
3. Custom team contribution splits.
4. Where the C3 vault work lives after the move to SledgeUp.

C3 execution stays blocked on the Overtime API key, written terms confirmation, the vault audit and legal review. Nothing here changes D01–D08.

