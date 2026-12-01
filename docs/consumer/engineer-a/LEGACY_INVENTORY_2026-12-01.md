# Legacy Vertigo Sepolia inventory refresh, 1 December 2026

This refresh of the [16 November inventory](LEGACY_INVENTORY_2026-11-16.md) was requested in B's review of PR #46. It confirms that every outstanding legacy position still has a working resolution path and a working claim path after the 1inch, Uniswap, ENS and globe removal. It recommends no D08 outcome. Raw data: [legacy-inventory-2026-12-01.json](legacy-inventory-2026-12-01.json).

## Snapshot and method

| Field | Value |
| --- | --- |
| Chain | Ethereum Sepolia (11155111) |
| Snapshot block | 12251266 |
| Block time | 2026-12-01 16:12:00 UTC |
| Block hash | `0x104669b0dc0538ec3c76fc795b4f2c41401ebaed256b72d34e7909eabf712e46` |

- **Strictly read-only.** Nothing was signed or broadcast, and no key was read.
  - Engine, event, reserve and balance reads are pinned to the snapshot block.
  - Per-position records were read at the latest block, a few seconds later. There was no activity in between.
- **Resolution paths** were checked with `eth_call` simulation, once for every unresolved event that an open position depends on:
  - the event's resolver: `resolve`, or `SquadVoteResolver.finalize` for vote-resolved events;
  - the engine owner: `closeAndResolve`.

  Void is used as the simulated outcome only to prove the call succeeds. It is not a recommendation.
- **Claim paths** were checked by simulating `claim(positionId)` from the current holder of every claimable position.
- **Reproduce:**
  ```sh
  RPC=$SEPOLIA_RPC_URL pnpm --filter @vertigo/protocol-client exec tsx scripts/legacy-inventory.ts docs/consumer/engineer-a/legacy-inventory-2026-12-01.json
  ```

## Headline numbers (unchanged since 16 November)

| Measure | 16 Nov (block 12147718) | 1 Dec (block 12251266) |
| --- | --- | --- |
| Engines | 14 | 14 |
| Position NFTs minted | 182 | 182 |
| Open positions | 158 | 158 |
|   claimable now, payout > 0 | 19 | 19 |
|   claimable now, zero payout | 3 | 3 |
|   waiting on an unresolved event past close | 136 | 136 |
| Sold / claimed | 19 / 5 | 19 / 5 |
| Defined events / resolved / unresolved past close | 104 / 13 / 91 | 104 / 13 / 91 |
| Reserved (= maximum open liability) | 1,236.83 vTEST | 1,236.83 vTEST |

Nothing has traded, resolved or been claimed since 16 November.

## Every outstanding position keeps a resolution and claim path

The 136 waiting positions depend on **68 distinct unresolved events**. **All 68 have a working resolution path, and every one has two.**

| Engine | Unresolved events behind open positions | Resolver path | Owner override (`closeAndResolve`) |
| --- | --- | --- | --- |
| Mumbai | 2 (events 6, 7) | `resolve` by operator: 2/2 pass | operator: 2/2 pass |
| Tokyo / Cannes / New York / Lisbon | 6 / 7 / 6 / 3 | `resolve` by operator: all pass | operator: all pass |
| HackMoney / Internet Pulse / Culture Club | 5 / 5 / 5 | `resolve` by operator: all pass | operator: all pass |
| Bengaluru / Singapore / Dubai | 7 / 7 / 6 | `resolve` by operator: all pass | operator: all pass |
| ETH Mumbai | 8 | `resolve` by operator: 8/8 pass | operator: 8/8 pass |
| praxxandraxxclub | 1 (event 0) | `SquadVoteResolver.finalize` by **anyone**: passes (returns Void) | `0x0345…34A0`: passes |

**Claims:** all 22 claimable positions (19 winning, 3 zero-payout; 11 on Public, 11 on Mumbai) simulate `claim` successfully from their holders. Once an event resolves, the positions depending on it use the same `claim` call, and the engine pays only from its reserves.

**Effect of the ENS removal:** none on any position.
- The ENS outcome import (`proposeFromEns`) was only ever a way to open a vote proposal. Every vote's proposal window closed on 6 November, and the resolver logs contain no `ProposedFromEns` event, so it was not a live path before this PR.
- The paths that remain (`resolve`, `closeAndResolve`, `finalize` and `claim`) are engine and resolver calls that don't touch ENS.
- The product still exposes them:
  - admin portal **Events** (resolve, or owner override);
  - web **voting** (finalize);
  - web **positions** (claim).

**Effect of the World change:** reads and claims no longer depend on World ID (see validation below). The capacity gate only ever restricted buying.

## Workflow validation against the Sepolia deployment (PR #46 branch, no World config)

The API ran in live mode with only `VERTIGO_MODE`, `RPC_URL` and a database path. Every `WORLD_*`, `CAPACITY_*` and `HUMAN_ID_SALT` variable was absent, and `src/validate-legacy.ts` refuses to run if any of them is set.

| Workflow | How | Result |
| --- | --- | --- |
| Config | `GET /api/config` | `mode: live`, `protocolReady: true` |
| Squads | `GET /api/live/squads` | 14 squads / 14 engines |
| Markets | `GET /api/live/market` for all 14 engines | All 200. Events load (13 resolved overall) and `tradingOpen: false` |
| Activity | `GET /api/live/activity` for all 14 engines, then paging back into 5–9 Nov | All 200. History loads: trades, claims and resolutions appear in the older pages |
| Voting | `GET /api/live/vote` for Mumbai 3 and 4 and praxxandraxxclub 0 | All three read; finalizable state matches the inventory (Mumbai 4 is the known stale record) |
| Portfolio | `readPortfolio`, the code behind `/api/live/portfolio`, for all 13 holders of open positions | 158 / 158 open positions shown, 0 failed squads, and claimable counts match per holder |
| Claims | Simulated every claim the portfolio offers, from the holder | 22 / 22 pass |
| Resolution | Simulated `resolve` / `closeAndResolve` / `finalize` per unresolved event | 68 / 68 events have a path (table above) |

Reproduce: `RPC_URL=$SEPOLIA_RPC_URL pnpm --filter @vertigo/api exec tsx src/validate-legacy.ts docs/consumer/engineer-a/legacy-inventory-2026-12-01.json`, from a shell without World variables.

## Remaining limitations (for D08)

- **Operator key:** 89 of the 91 unresolved events, including every operator-resolved event behind an open position, still need the operator key `0xcF32…6a5E` to resolve. praxxandraxxclub event 0 needs `0x0345…34A0` to override, but anyone can finalize it to Void.
- **Stale vote record:** Mumbai event 4's vote record stays Open forever. The event was resolved directly, and that is harmless.
- **Zero-payout positions:** the three zero-payout positions keep their reserve until someone claims them.
- **D08 is still open:** the outcome policy for the 91 events, key custody and the claim deadline are unchanged from the 16 November document.
