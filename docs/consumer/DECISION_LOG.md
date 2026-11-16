# Consumer implementation decision log

**Updated: 16 November 2026. No decisions below have been closed by writing the delivery briefs.** Requirements and recommended starting answers are in [overall plan, section 19](../VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md#19-remaining-decisions-implementation-gate).

The product defaults in that plan are agreed planning direction. This log resolves their remaining details; it does not reopen sports groups, a free-points pilot or the removal ownership split on every PR.

| ID | Status | Required record before closure | Owner |
|---|---|---|---|
| D01 | OPEN | Competition, three actual hosts, recruitment channel, event cadence and discovery evidence | Both |
| D02 | OPEN | Quantity pricing, amount/share precision, exact bundle table, minimum order/fees, rules for rounding, duplicates/contradictions, cancellations, partial settlement and no-exit pilot | A economics; B comprehension |
| D03 | OPEN | Season dates, grants, late-join/ranking rules, b, house backing budget, exposure limits and depletion behavior with simulation | A + both |
| D04 | OPEN | Named resolver/backup/reviewer, sources, objection/escalation deadlines, postponement/tie/outage and provisional/final rules | Both; A state machine |
| D05 | OPEN | Member/invitee/removed-member visibility, invites, sharing and evidence policy | B + both |
| D06 | OPEN | Auth/Postgres/provider/region, session identity, transaction/authorization ports, migration ordering, worker/deployment separation and shared schema freeze | B platform; A ledger |
| D07 | OPEN | Weekly capacity, pilot cash budget, support responsibility, cohort dates, activation/repeat targets and scope decision-maker | Both |
| D08 | OPEN: before cleanup | Outstanding legacy rights/votes, retained archive/claim path, dependency inventory, retirement authorization and rollback | A; B identity/ENS and UX |

## Implementation gate

D01–D07 must have concrete recorded answers and both engineers' review before production schemas/features start. Research, clickable prototypes and disposable economic spikes can proceed. D08 closes before irreversible code/configuration/deployment cleanup, not before these documentation updates.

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
- Amount/share/probability units: TBD.
- Consumer deployment and legacy isolation: TBD.
- Reviewers/date: TBD.

## Pilot readiness is a separate gate

Closing this log authorizes an implementation direction, not a claim of demand or a release. Before pilot users: pass the end-to-end group loop, access checks, reserve and concurrency tests, recovery/backup rehearsal, visible result policy and operator staffing. Observe each cohort for four to six weeks; do not infer that duration from the calendar end date.
