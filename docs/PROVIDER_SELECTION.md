# External market provider: selection note and sandbox design

Owner: Mani / A, including the catalog UI. Updated 15 Dec 2026. Read-only first; execution remains disabled.

## Choice: Overtime V2 first

Reasons are in `docs/consumer/engineer-a/c0/C0_VENUES.md` (reachable from India, native parlays, USDC on Base, permissionless contracts). Rechecked today against the live API:

| Check (15 Dec) | Result |
|---|---|
| `GET api.overtime.io/overtime-v2/sports` without a key | 200: 674 leagues, 387 soccer or cricket |
| Cricket leagues listed | 11: Indian Premier League, T20 Blast, ICC T20 World Cup, Big Bash (men and women), Major League Cricket, Pakistan Super League, International T20 and ODI (men), International T20 Women, Caribbean Premier League |
| Soccer | EPL, UEFA Champions League and others, with `matchResolveType: regular` (regular time) |
| Any markets endpoint (`/networks/:id/markets`) without a key | 401 `Invalid API key` |
| Rate limits, attribution rules, data restrictions | **Unknown until a key and its terms are in hand**; not assumed |

## What is built (read-only catalog)

`GET /economics/venue/catalog` returns `ExternalCatalog` (`consumer-contracts/src/economics.ts`):
- every league has a normalized id `overtime-v2:<id>`, sport, label, resolution feed and whether it settles on regular time, `drawAvailable`, `sourceUrl` and `fetchedAt`;
- `status` is `fresh`, `stale` (the venue stopped answering; last good read, with the time) or `unavailable` (never read);
- a rate limit (429) backs off for 60 s, other failures for 30 s, and the last read is served meanwhile;
- hidden rows, malformed rows, other sports and duplicate ids are dropped;
- `markets: { available: false }` and `action: "link"`: the only action is a link to the source.

Golden fixture for A’s catalog UI: `packages/consumer-api/src/economics/__fixtures__/overtime-sports.json`, a trimmed recording of the real response.

## Hosted catalog and consumer integration

The catalog currently mounts with the sandbox economics routes. The hosted service is testnet mode and a signed-out catalog request returned 401. A must mount read-only discovery independently of sandbox economics, define intended authentication, verify the testnet response and test the fresh, stale and unavailable states in the Rally app. The league fixture is available without the market API key.

## Gated until a key arrives (market catalog, then quotes)

1. **Apply for the Overtime API key** (its docs say keys go to teams showing "meaningful value"). Owner: Mani. No key exists today.
2. With a key, add `markets()` to the same port, mapping to `ExternalMarket`: normalized id, question, outcomes with odds and the quote timestamp, deadline, status, resolution rule, `sourceUrl`. Record golden fixtures from real responses, not from documentation.
3. Quote and sandbox order design:
   - Quote: leg ids and a stake in; price, maximum payout, fee, slippage bound and a short expiry out. Reject over the per-user and per-order limits before calling the venue.
   - Order: key on Sledge's `operationId` (idempotency); a retry of the same key never places a second order; Overtime's own `trade()` has no partial fills, so a failure leaves no position.
   - Ambiguous result (timeout after submit): read the chain by `operationId`/tx hash before any retry; never resubmit blind.
   - Settlement and cancellation come from the venue's contract state, read back and recorded, never inferred.
   - Optimism Sepolia is Overtime's testnet; whether it lists test markets is unknown until a key.
4. Execution stays off until approved access, written provider permission for pooled group tickets, and tested reconciliation. Joint tickets and any custody need the separate vault review.

External markets are not a dependency of the Solana pilot: if the venue is down, only the catalog degrades.
