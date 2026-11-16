# Consumer implementation decision log

**Updated: 17 November 2026. Hybrid direction CONFIRMED by the user; D01 partly confirmed; D02–D07 remain OPEN.** Requirements and recommended starting answers are in [overall plan, section 19](../VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md#19-remaining-decisions-implementation-gate).

The confirmed product direction is private sports groups + recurring matchdays/seasons + genuinely joint-priced predictions. This supersedes the earlier independent-singles/equal-increment bundle default. Familiar login, the free-points experiment, server ledger and removal ownership remain planning defaults. This confirmation does not approve an exact mechanism, profile, data provider or economic topology.

| ID | Status | Required record before closure | Owner |
|---|---|---|---|
| D01 | PARTIALLY CONFIRMED | Cricket and football confirmed by the user. Specific competitions, three actual hosts, recruitment channel, cadence and discovery evidence remain open | Both |
| D02 | OPEN | Full-joint LMSR vs suitable LOPMM; bounded event sets; coherent prior/dependency source; profile and all-correct bonus; budget/quantity units, precision/minimums/fees; duplicates/impossible states; cutoff, joint cancellation and partial-result/early-credit policy | A economics/model; B comprehension |
| D03 | OPEN | Shared canonical books/epochs; global-per-epoch vs group account scope; grant uniqueness/multi-group abuse; season/ranking/late joins and rollover/open positions; b/priors, backing budget, exposure and depletion simulations | A + both |
| D04 | OPEN | Named canonical resolver/backup/reviewer; exact sources and access/cost; objection/escalation timing; football draws, cricket rain/no-result, postponement/corrections/outages and joint settlement effects | Both; A state machine |
| D05 | OPEN | Private group/room holdings/reasons/evidence vs shared definitions/aggregate prices; invitee/removed access; share/adapt preview and reveal timing; caches/metadata/access matrix | B + both |
| D06 | OPEN | Auth/Postgres/model-data/provider/region; stable IDs and account/epoch/market/group access ports; transactions/lock order/migrations; worker and deployment isolation; schema/fixture freeze | B platform; A ledger/model |
| D07 | OPEN | Engineering/recruitment/support capacity, cash/data/model budget, re-estimated schedule, cohort dates, comprehension/retention/combination-use/stop targets and scope decision-maker | Both |
| D08 | OPEN: before cleanup | Outstanding legacy rights/votes, retained archive/claim path, dependency inventory, retirement authorization and rollback | A; B identity/ENS and UX |

## Implementation gate

D01–D07 must have concrete recorded answers and both engineers' review before production schemas/features start. Research, clickable prototypes and disposable economic spikes can proceed. D02 and D03 are coupled and should close together. The old eight-week additive-bundle estimate is superseded; 8–10 build weeks after closure is a provisional range to re-estimate from the spike, with full cohort observation afterward where needed. D08 closes before irreversible code/configuration/deployment cleanup, not before these documentation updates.

## Decision entry template

Copy this below for each closed item. Update the matching status/answer in the overall plan’s section 19 in the same PR, so the two sources never disagree:

- ID / date / status:
- Decision and why:
- Alternatives rejected:
- Numeric configuration and units, if applicable:
- Evidence: interview, example, simulation or prototype link:
- Impact on A:
- Impact on B:
- Schema/fixture version affected:
- Accepted by both engineers:
- Conditions that would reopen it:

## Shared contract freeze

- Status: NOT FROZEN.
- Approved schema/fixture version: TBD.
- Database/migration strategy and lock order: TBD.
- Mechanism, joint profile, allowed states, model/prior and data policy: TBD (D02).
- Shared-book/account/grant/epoch topology and rollout: TBD (D03/D06).
- Amount/share/probability units: TBD.
- Consumer deployment and legacy isolation: TBD.
- Reviewers/date: TBD.

## Pilot readiness is a separate gate

Closing this log authorizes an implementation direction, not a claim of demand or a release. Before pilot users: pass the end-to-end group loop, access checks, reserve and concurrency tests, recovery/backup rehearsal, visible result policy and operator staffing. Observe each cohort for four to six weeks; do not infer that duration from the calendar end date.

## D01 partial decision — 16 November 2026

- Confirmed by the user: support both cricket and football in the pilot.
- Keep one common group, points and prediction system; sport-specific templates and result criteria do not require separate products.
- Not yet decided: specific competition(s) per sport, first three hosts, acquisition channel and round cadence.
- Pilot group-count targets are total across both sports, not automatically doubled.
- D01 remains partially open. This is not evidence that hosts have been recruited or that all implementation gates are closed.

## Product direction decision — 17 November 2026

- **CONFIRMED by the user:** proceed with the hybrid approach recommended in the strategy discussion: social sports groups + recurring matchday interaction + genuinely priced combination exposure.
- Cricket and football remain confirmed. Original correlation/combinations vision is a core launch requirement again, not a deferred research feature.
- **Superseded:** independent equal-quantity singles baskets as the sole combination product; mandatory 0/x/2x/3x launch payout; blanket correlation deferral; per-leg-cost refund and per-group-liquidity assumptions; old additive-only delivery estimate.
- **Recommended, still open:** at most three base binary events/book; one partial profile with an all-correct bonus; benchmark full-joint LMSR vs suitable LOPMM; shared canonical books and private groups; common pre-match cutoff; exact profile, priors, cancel policy, account topology and numbers need D02–D03 approval.
- A owns models/math/canonical markets/ledger/settlement and 1inch/Uniswap removal. B owns app/auth/groups/rooms/sharing/privacy and World/ENS removal; B coordinates shared interfaces/root wiring.
- Retained defaults: free-points discovery/pilot, familiar accounts, server-authoritative execution, automatic credit and preserved legacy entitlements. This does not authorize money handling or public contract/ENS changes.
- Local law/regulations remain outside current product criteria. Economic, security and privacy tests remain product requirements.
- This entry does not mark D02–D07 closed, the shared schema frozen, implementation complete or the market validated. Both engineers still review the detailed decisions before production feature work.
