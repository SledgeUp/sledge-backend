# Matchday Hub and targeted invitations

Independent feature branch: `feature/social-invites-matchday`. This work extends group rooms; it does not change Solana settlement, ticket funding, the keeper, or payout math. Merge after reconciling the small `app.ts`, `migrations.ts`, and consumer-contract exports changes with operations PR #10. Preserve both additive migrations.

## Data and API

Apply `pnpm migrate` using the ordinary migration-owner DSN before enabling these routes. New migration: `social_0002_matchdays`. It creates `consumer.matchdays` (schedule and nullable score reference), `matchday_parlays` (explicitly linked published contests), and `matchday_calls` (opt-in prediction side). Existing group rooms, pools, invites and parlays are unmodified. Existing rooms can be scheduled without moving their pools or chat. No new chain deployments.

Request/response types are exported by `@vertigo/consumer-contracts/src/matchdays.ts`.

| Route (under /api/v1) | Access and behavior |
| --- | --- |
| GET /groups/:groupId/matchdays | Active members only; schedule and linked confirmed pool/parlay IDs. |
| POST /groups/:groupId/matchdays | Owner/host; creates a room or adopts `existingRoomId` in the same group; optional existing confirmed group parlay IDs. |
| PATCH /groups/:groupId/matchdays/:roomId | Owner/host; same input plus expected `version`; stale edits are rejected. |
| GET /groups/:groupId/matchdays/:roomId/calls | Active members; `{shared, eligible}`. `shared` contains only explicit shared sides and names, no amounts or wallets; `eligible` contains only the viewer's own one-sided confirmed receipt for open pools. |
| POST /groups/:groupId/matchdays/:roomId/calls | Active member; `{poolId,side:"yes"|"no"|null}`. One shared call per user/pool; validates same-group/room, open time, and prior recorded stake receipt on that one side. Null withdraws publication, even after close (also removes that call from rankings). |
| GET /groups/:groupId/matchdays/:roomId/score | Active members; existing cached football-data.org match read, or null when unavailable. No score is guessed from the scheduled time. |

The input is `{name,description,sport,startsAt,score,parlayIds}`. `sport` is football, cricket, or other; `startsAt` is UTC ISO, displayed in local time. `score` is null or a provider/ref pair for the selected fixture. Cricket scores reuse the existing public Explore feed by exact provider ID; there is no new cricket API or score resolution. An unavailable provider shows no score. Neither the display score nor the ranking changes on-chain resolution.

The frontend computes friendly accuracy rankings from explicitly shared calls and chain-derived final pool summaries (void/unfinalized results excluded). This is not a payout leaderboard or a competition with prizes; hiding a call also removes it from the ranking. Existing market detail and receipt endpoints remain authoritative for the user's payouts. Other participants' financial amounts are never exposed.

## Invitations

Existing 43-character hashed expiring group invitation tokens, their consumption and revocation are unchanged. Frontend links add optional navigation hints in the fragment: `/app#invite=<token>&to=pool&id=<uuid>&side=no`, or `to=room|parlay|draft`. The group membership is accepted by the existing API, then the target must be read with that session and belong to the accepted group. Links never grant access to a private draft or market on their own. Before sign-in and membership acceptance, the invite preview exposes only the existing group name; public pool previews come only from the public Explore list.

## Release checklist

- Merge/reconcile with PR #10; apply both outstanding migrations on isolated staging before deploying API.
- Run the new backend test and the existing social/operations suites. Confirm MATCHDAY score provider is the same configured `FOOTBALL_DATA_TOKEN` (no new secret). Cricket uses existing Explore.
- Test a real two-wallet session on staging (expiring link, Google return, wallet sign-in, stake, explicit sharing, chat and resolution). Verify payout references and removal behavior; browser fixture tests are not evidence of a live payment.
- Deploy API before frontend. Both branches must be merged to activate scheduled matchdays; the frontend degrades to the existing rooms/pools if the new endpoint is not available. Keep migrations additive and never roll back by deleting room data.
