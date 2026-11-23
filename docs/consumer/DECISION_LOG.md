# Consumer implementation decision log

**Updated: 22 November 2026.** Latest founder-approved direction is a community prediction marketplace with native participant-funded custom pools, collaborative venue-backed parlays and prediction competitions. It supersedes the 17 November joint-LMSR/LOPMM plan. The [overall plan](../VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md) and [team checkpoints](TEAM_BUILD_PLAN.md) are active; A's [previous discovery outputs](engineer-a/README.md) are evidence/archive, not open instructions for this MVP.

## Confirmed direction versus open implementation choices

- Confirmed: user-created custom markets, public/invite-only groups, cricket and football as an initial acquisition wedge (other appropriate topics allowed), external market participation, collaborative parlays, prediction competitions. Avoid original maker/house underwriting and per-parlay opposite-side liquidity as launch dependencies.
- Recommended defaults for review: native pari-mutuel pools; one common-question competition format; one existing venue for supported combos; explicit test economy then independently gated funded release; jointly held position where permitted, honest individually held tickets otherwise. No claim that external shared ownership or a real payment rail is already available.
- Deferred: full-joint LMSR/LOPMM and proprietary correlation research, arbitrary mixed-venue/custom-event fixed payouts, new market maker marketplace, native fixed-odds/sell-back, persistent group treasury, external portfolio execution. No mandate to preserve the previous linear payout ladder or 3-event bound in new design.
- Ownership unchanged for legacy removal: A 1inch/Uniswap; B World/ENS. A domain economics, market data/execution, ledger/settlement; B app/social/account, shared integration.
- Detailed D02–D07 decisions in earlier plans are reopened under this product. Preserve IDs and audit history; no freeze by old approval or existing fixture. D08 preserved.

## Open decisions

| ID / status | Required decision and recommendation to evaluate | Closure evidence / owner | Due |
|---|---|---|---|
| **D01 PARTIALLY CONFIRMED** | Cricket and football lead recruitment; other custom topics allowed. Choose specific competitions/events, three named host groups, recruitment channel, cadence and public content scope. | Real host interviews and prototype round, agreed first cohorts. Both; B leads. | C0 |
| **D02 OPEN — product mechanics/venue** | Native Yes/No distribution; minimum two-sided participation, no-winner/one-sided/void/refund, minor units, deterministic remainders, fee policy; competition common questions, entry/score/ties/void/prize split and team size; external venue/catalog/supported combo/leg limits. No native parlay underwriting. | A independent exact fixture/negative cases, B comprehension. Provider capability matrix and data/authorized test proof. Freeze minimum before schema; final C2 rules and C3 supported combo behavior before relevant slices. | C0; refine C1/C2 |
| **D03 OPEN — funding and ownership** | Choose sandbox denomination/grant policy; candidate real funding/custody/account and withdrawal flow, funding/commit limits, fee & sponsor pot, owner allocation/rounding. Joint single position only if approved provider supports collective custody/ownership; otherwise individually held venue orders or execution-disabled sandbox as explicitly decided. | A ledger and exposure/conservation fixtures; B auth/rail/account review; verify provider permissions and actual account lifecycle. Test per-participant consent, quote envelope, amended revision, short expiry/fill/partial/recovery, confirmed funding and actual proceeds. No funding on speculation. Both; A leads economics. | C0 minimum; C2 final execution model; funded gate |
| **D04 OPEN — resolution** | Supported official source or named independent resolver/backup, deadlines and reviewer/objection; source unavailable, draws/rain/postponement, corrections/void, contest dependency; external settlement from venue itself. | Named operational staff/source/cost, exact policy and test disputed/void cases. Both; A state machine, B role/evidence UX. | C0 policy/operators; C1 freeze |
| **D05 OPEN — access/privacy/moderation** | Open discoverable vs invite-only group/market, host/publisher/member/contributor/payer/resolver/reviewer actions, invitation rules, roster/change approval, share preview, visibility of financial positions and former-member receipt/support access. | Approved access matrix, negative group/quote/ownership tests and privacy/recovery flows. B leads. | C0 foundation; C2 draft/consent freeze |
| **D06 OPEN — providers and shared implementation** | Auth/Postgres/region/DB transaction strategy, stable IDs, consumer build separation, catalog/venue/funding adapter and worker choices, shared schemas/validators/fixture versions, migration manifest, credentials/recovery. | A adapter/ledger ports; B provider/platform integration; real DB and isolated deployment plan; lock order & retries. Both sign initial schema; follow phase freeze process. | C0; renew C1–C3 |
| **D07 OPEN — delivery and product evidence** | Engineer availability and budget (including venue/data, payment/security, support), stage gates and first cohorts, actual economic and user-success criteria, operational responsibilities and scope-cut owner. | Named owner for each issue and schedule commit; target activation/retention/quote success/conservation and clear fallback if providers blocked; 4–6-week cohort observation. Both. | C0; update at gates |
| **D08 OPEN — legacy retirement only** | Outstanding positions/votes and namespace/access, preserve minimal claim/resolve archive or legacy app, isolation plan and rollback. | A's 16 Nov snapshot is starting evidence, not current state; refresh affected items and audit World/ENS too; owners authorize any public/irreversible change individually. Preserve historical source/rights. Both; A venue/ledger; B World/ENS/access. | Before irreversible cleanup, not blocker to isolated consumer work |

C0 is a shared decision and implementation freeze, not required for discovery or disposable prototypes. Minimum executable schema decisions (asset/mode, identity/roles, resource IDs, economic types, ports, state/receipt and migrations) must close before C1. C1 must close native/competition detailed rules before C2. C2 must close supported parlay ownership/quote/order contract before C3. A pending provider obligation can remain conditional; both choose limited path instead of fabricating support. D08 does not block isolated work.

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
| C0 | NOT STARTED / NOT FROZEN | D01–D07 minimum decisions, provider capability/ownership alternatives, stack, approved schema/fixtures v0.1, migration/lock order, owners and budget |
| C1 | NOT STARTED | Merged SHA, two-user auth/group/catalog/ledger proof with real PostgreSQL, isolated build, native/contest rules freeze |
| C2 | NOT STARTED | Merged SHA, native and competition result/conservation proof, permissions/void, approved C3 provider/draft/consent/ownership contract |
| C3 | NOT STARTED | Merged SHA, actual supported provider evidence and ownership mode, recovery/settlement tests, explicit limitations, C4 release config |
| C4 | NOT STARTED | Merged SHA, release/QA/restore/reconciliation, user walkthroughs, operational roles, pilot label, outstanding funded prerequisites |
| Funded release | NOT AUTHORIZED | Selected and demonstrated custody/funding/provider permissions, real authorized lifecycle and reconciliation, limits/support/security and release approval |

Checkpoint table doesn't certify readiness simply because a date/milestone passes. Both reviewers record actual tests, scope/limitations, approved next version and merged commit. C4 closed-pilot MVP and real-value go-live are separate gates. A draft or simulation cannot close a live jointly funded position requirement. D08 before destructive retirement.

## Historical decisions retained

- **16 November 2026 D01:** user selected cricket and football; specific competition/hosts not selected.
- **17 November 2026:** founder confirmed social sports groups + recurring matchdays + genuine joint pricing; A delivered independent and joint pricing benchmarks and legacy/venue inventory, merged by 22 November at `2536c89`. This was valid evidence for the preceding plan, not an implemented consumer product. No exact mechanism/parameters were approved then.
- **22 November 2026 confirmed product direction:** proceed with custom pools, external venue-executed collaborative parlays and participant/sponsor-funded competitions. Rejected bespoke opposite-parlay liquidity as a default; don't depend on new external funding providers or platform underwriting to quote arbitrary combos. Use an existing supported venue where possible. Actual live funding/ownership route remains D03/D06; sports distribution remains D01. Retain previous research and original legacy rights, financial integrity and honest execution. Product scope choices are not dictated by local law in this plan; actual release prerequisites still need approval.

## Next independent tasks (Phase 0)

- A: stop expanding pricing research for MVP; read new brief, reuse inventories, produce native/contest distribution and failure cases, one-venue feasibility and ownership/rail evidence, ledger proposal.
- B: hosts and prototypes, login/DB/worker/rail/privacy, World/ENS inventory, shared interface draft.
- Meet at C0 and fill minimum decisions/fixtures, then develop in parallel as described in team plan. No code or deployment changes performed by these documents.
