# Official resolution: policy, runbook and feasibility

Owner: A. Applies to pools bound to a football-data.org rule (`market_resolutions`). Replay pools and creator-resolved pools are not touched.

## What the resolver does with each provider state

| Provider says | Resolver does |
|---|---|
| `FINISHED` with a regular-time score | Proposes YES/NO with the evidence hash in a memo |
| `FINISHED`, extra time or penalties, no regular-time score | Waits (15 min) rather than settling on full time |
| `POSTPONED`, `CANCELLED` | Proposes VOID, everyone refunded |
| Fixture date moved more than 12 h from the rule's kickoff | Proposes VOID ("Match rescheduled") |
| `IN_PLAY`, `PAUSED`, `EXTRA_TIME`, `PENALTY_SHOOTOUT` | Checks again in 3 min |
| `SUSPENDED` | 5-15 min, hourly after 4 h |
| `AWARDED` | Waits for a Sledge operator (hourly checks) |
| 404, 429, 5xx, timeout | Marks the resolution `failed` with the error, backs off, retries up to 40 times |
| Stored rule no longer matches its commitment hash | Refuses to propose, marks `failed` |

## Deadlines and escalation

- The pool's `resolve_by` is the hard limit. If nobody has proposed by then, the keeper voids the pool and everyone is refunded.
- The host queue (`/ops/queue`) shows an auto pool waiting on the provider as `waiting_for_source`, a provider outage as `source_unavailable`, and a keeper that is late as `keeper_behind`. Provider errors never count as a stopped keeper.
- Operators can decide a stalled auto pool with `POST /ops/pools/:id/arbitrate` (arbiter key). A disputed auto pool keeps its evidence-backed result after `DISPUTE_TIMEOUT_HOURS`.
- Frozen data: the rule is hashed at creation and the first 8 bytes are the on-chain `match_id`; the evidence and its SHA-256 are stored once, at proposal.

## Runbook: a pool is stuck waiting

1. `/ops/queue` shows the reason. `source_unavailable`: check `FOOTBALL_DATA_TOKEN` and football-data.org status; the resolver retries on its own.
2. A match that is `AWARDED`, or a provider that never publishes the score: decide it with the arbiter route, with a note.
3. If nothing is done, the pool voids and refunds at `resolve_by`.

## Feasibility: cricket and automatic parlay results

- **Cricket auto-resolution: not yet.** The only candidate checked is CricketData (cricketdata.org), whose free plan is reported at about 100 calls a day by third-party directories. Its own pricing page didn't confirm that, and none of the providers I found state whether free tiers allow commercial use. Other options (Sportmonks, Goalserve, RapidAPI) are paid or trial only. Decision needed: pick a provider and read its terms before building. Host resolution stays the fallback for cricket.
- **Automatic parlay results:** feasible once legs are bound to rules. Parlay legs are filled by the host today (`market_parlay_legs`). The resolver could fill legs whose rule is football and whose resolver is the relayer. It does not exist yet and needs a decision on legs the provider can't settle (leave the whole slip to the host).

## Provider selection: Overtime first

Checked 15 Dec: `GET api.overtime.io/overtime-v2/sports` answers without a key (league list, used by `economics/venue.ts`). Every markets endpoint answers `401 Invalid API key`. A source-labelled market catalog and sandbox quotes therefore need an approved API key, which the founder or A must request (see `docs/consumer/engineer-a/c0/C0_VENUES.md`). No golden market fixtures can be recorded before that.
