# Matchday Hub and targeted invitations

Matchdays extend group rooms with a schedule, shared picks, and standings. The standings read on-chain results through the existing Solana adapter.

## Data and API

Matchdays require migration `social_0002_matchdays`. It creates `consumer.matchdays` (schedule and nullable score reference), `matchday_parlays` (explicitly linked published contests), and `matchday_calls` (opt-in prediction side). Existing group rooms, pools, invites and parlays are unmodified. Existing rooms can be scheduled without moving their pools or chat. No new chain deployments.

Request/response types are exported by `@vertigo/consumer-contracts/src/matchdays.ts`.

| Route (under /api/v1) | Access and behavior |
| --- | --- |
| GET /groups/:groupId/matchdays | Active members only; schedule and linked confirmed pool/parlay IDs. |
| GET /groups/:groupId/matchdays/standings?season=YYYY | Active members only. Returns the selected season, available years, scored matchday and pool counts, and ranked member totals. Omit `season` for the current UTC year. |
| POST /groups/:groupId/matchdays | Owner/host; creates a room or adopts `existingRoomId` in the same group; optional existing confirmed group parlay IDs. |
| PATCH /groups/:groupId/matchdays/:roomId | Owner/host; same input plus expected `version`; stale edits are rejected. |
| GET /groups/:groupId/matchdays/:roomId/calls | Active members; `{shared, eligible}`. `shared` contains only explicit shared sides and names, no amounts or wallets; `eligible` contains only the viewer's own one-sided confirmed receipt for open pools. |
| POST /groups/:groupId/matchdays/:roomId/calls | Active member; `{poolId,side:"yes"|"no"|null}`. One shared call per user/pool; validates same-group/room, open time, and prior recorded stake receipt on that one side. Null withdraws publication, even after close (also removes that call from rankings). |
| GET /groups/:groupId/matchdays/:roomId/score | Active members; existing cached football-data.org match read, or null when unavailable. No score is guessed from the scheduled time. |

The input is `{name,description,sport,startsAt,score,parlayIds}`. `sport` is football, cricket, or other; `startsAt` is UTC ISO, displayed in local time. `score` is null or a provider/ref pair for the selected fixture. Cricket scores reuse the existing public Explore feed by exact provider ID; there is no new cricket API or score resolution. An unavailable provider shows no score. Neither the display score nor the ranking changes on-chain resolution.

Matchday results rank the shared calls on that matchday. Season standings score explicit shared calls from active members across all the group’s matchdays starting in the selected UTC calendar year. Each final Yes/No pool counts once per person. Proposals, disputes, voids, and private picks are excluded. Accuracy ranks first, then the number of scored picks. Members tied on both share a rank. Withdrawing a shared call or removing a member takes their applicable picks out of future standings reads. The response contains aggregate counts and display names. Payouts and stakes remain in private receipts.

## Invitations

Existing 43-character hashed expiring group invitation tokens, their consumption and revocation are unchanged. Frontend links add optional navigation hints in the fragment: `/app#invite=<token>&to=pool&id=<uuid>&side=no`, or `to=room|parlay|draft`. The group membership is accepted by the existing API, then the target must be read with that session and belong to the accepted group. Links never grant access to a private draft or market on their own. Before sign-in and membership acceptance, the invite preview exposes only the existing group name; public pool previews come only from the public Explore list.

## Standings rollout

- Release the backend endpoint first, then the frontend. Standings use the existing `social_0002_matchdays` migration and Solana configuration. There is no new migration or dependency on Operations.
- Run the local backend Matchday suite and the frontend season standings browser check. Hosted checks are deferred to the combined QA run. During that run, share a confirmed call, verify it is counted only once its result is final, hide it, and confirm the board updates.
