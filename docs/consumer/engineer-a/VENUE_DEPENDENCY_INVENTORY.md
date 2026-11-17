# Venue dependency inventory: 1inch (Aqua, SwapVM) and Uniswap v4

**Date:** 16 November 2026
**Source commit:** `cc2be3a` (clean working tree when inventoried)
**Owner:** Engineer A (A0 item 1, input to A6 and D08)
**Status:** Read-only inventory. Nothing in this document has been removed, changed or applied.

## Summary

- Both venues are confined to three places: `packages/contracts` (Solidity sources, submodules, scripts, tests), `packages/protocol-client` (SDK-backed transaction builders) and the legacy apps that call them (`packages/api` `LiveService`, `packages/web` live trading, `packages/admin` venue switch). `packages/lopmm-core`, `packages/interfaces`, `packages/design`, `packages/ens`, `packages/bots` and `packages/cre` contain no venue code.
- npm: two direct packages (`@1inch/aqua-sdk@0.3.0`, `@1inch/swap-vm-sdk@0.4.0`) plus two transitive ones (`@1inch/sdk-core@0.1.2`, `@1inch/byte-utils@3.1.9`), all reached only through `@vertigo/protocol-client`. There is no Uniswap npm package. Uniswap v4 periphery, Universal Router and Permit2 are used through hard-coded Sepolia addresses and hand-encoded calldata. No v4-periphery submodule exists.
- Solidity: four venue submodules (`aqua`, `swap-vm`, `solidity-utils`, `v4-core`, plus v4-core's three nested submodules). `LopmmEngine` and `VertigoFactory` import Aqua/SwapVM types directly, so every engine test, script and future engine upgrade compiles the 1inch sources.
- **Claims do not need a venue.** `LopmmEngine.claim` (lines 510–527) uses only engine, positions and lens state. **Sells and new trades do need a venue**: Aqua `extruction()` or the Uniswap hook's `tradeFromHook`/`sellFromHook`.
- **Riskiest coupling:** the legacy claim and read paths load the 1inch SDK and depend on the Aqua router. `@vertigo/protocol-client/engine` imports `@1inch/swap-vm-sdk` at module top level and re-exports `uniswap.ts` and `sell.ts`. `buildClaimTransaction`, `readPositionsOf`, `rpcList` and `createEngineReadClient` sit behind that import. `LiveService.ready()` checks `router.AQUA() == aquaRegistry` before it serves market, positions or claim data, and before vote or activity reads.
- No consumer package exists yet, so nothing is currently on a consumer path. Every row marked "Consumer path" below lists imports that the future `packages/consumer-web`, `packages/consumer-api` and `packages/prediction-core` must not take.

### Classification key

| Label | Meaning |
|---|---|
| **Consumer path** | Must never be imported or required, directly or transitively, by `consumer-web`, `consumer-api` or `prediction-core`. Almost every item here is also one of the other three classes. This column says what the consumer must avoid. |
| **Legacy-required** | Needed until D08 for existing positions (claims, sells), the read-only explorer, voting and admin operations on live Sepolia contracts. |
| **Removable after D08** | Can be removed globally only after D08 authorizes legacy retirement. Root manifests, lockfile, CI and deploy changes are applied by **Engineer B** in the shared PR. A supplies the list (see the manifest section). |
| **Evidence/archive** | Keep permanently: receipts, licences, docs, deployment manifests, and tests kept as proof. |

Rows can have more than one label. The primary label comes first.

---

## 1. Root manifests, pins, patches, lockfile

| Path | What it does | Venue | Classification | Notes |
|---|---|---|---|---|
| `package.json` (root) | No venue packages. Scripts: `contracts:build` (`forge build`), `contracts:test`, `lint` (runs `check:compatibility` and `forge fmt --check --root packages/contracts`), `build` = `pnpm -r --if-present build`, `test` = `vitest run && pnpm -r --if-present test` | Both (indirect) | Consumer path; Removable after D08 (B) | `pnpm -r build` runs `@vertigo/contracts` `forge build`. `pnpm -r test` runs `forge test` and the protocol-client SDK tests. A fresh root `pnpm check` therefore needs Foundry, all submodules and the patched 1inch SDK. |
| `pnpm-workspace.yaml` lines 9–10 | `patchedDependencies: "@1inch/swap-vm-sdk@0.4.0": patches/@1inch__swap-vm-sdk@0.4.0.patch` | 1inch | Legacy-required; Removable after D08 (B) | The patch is declared in `pnpm-workspace.yaml`, **not** `package.json`. Root `package.json` has no `pnpm` field. |
| `patches/@1inch__swap-vm-sdk@0.4.0.patch` (13 lines) | Changes `@1inch/byte-utils/dist/constants` to `constants.js` in `dist/index.mjs` so it resolves under Node ESM | 1inch | Legacy-required; Removable after D08 (B); Evidence (licence notice) | `THIRD_PARTY_NOTICES.md` lines 19–23 record this modification. Keep the notice while the patched SDK ships anywhere. |
| `pnpm-lock.yaml` line 7–8 (`patchedDependencies` hash), lines 189–194 (protocol-client importer), 241–265 (package resolutions), 2540–2570 (snapshots) | Lockfile entries for `@1inch/aqua-sdk@0.3.0`, `@1inch/swap-vm-sdk@0.4.0(patch_hash=d6a8…7573)`, `@1inch/sdk-core@0.1.2`, `@1inch/byte-utils@3.1.9`, and `viem@2.48.4` (lines 2335, 5295) used as the SDK's peer | 1inch | Removable after D08 (B regenerates) | Do not hand-edit. Regenerate with `pnpm install` after the manifest change. |
| `dependency-pins.json` `git` | SHAs for `lib/aqua` b51f3b6…, `lib/swap-vm` 32c687c…, `lib/solidity-utils` 29043f2…, `lib/v4-core` e50237c…, `lib/forge-std` 8e40513… | Both | Legacy-required; Removable after D08 (B) | `forge-std` is not a venue dependency. Keep it while any Foundry code remains. |
| `dependency-pins.json` `npm.packages/protocol-client/package.json` | Pins `@1inch/aqua-sdk` 0.3.0, `@1inch/swap-vm-sdk` 0.4.0, `viem` 2.48.4 | 1inch | Legacy-required; Removable after D08 (B) | `viem` 2.48.4 is pinned because of the SDK. Whether it can be unified with 2.57.16 after removal is untested. |
| `dependency-pins.json` `sdkPatch` | Path to the SDK patch. `check-compatibility.mjs` line 9 asserts it is tracked | 1inch | Removable after D08 (B) | |
| `dependency-pins.json` `solidity` | Compiler and optimizer settings, including the "pinned SwapVM Yul optimizer sequence" | 1inch (origin) | Legacy-required | Needed to rebuild the deployed engine bytecode reproducibly. Not removable while the engine source is kept buildable. |
| `.npmrc` | `save-exact`, `engine-strict`. No venue settings | none | none | No `postinstall`/`prepare` hooks exist in any manifest (checked all 12). |

## 2. Git submodules and Foundry configuration

| Path | What it does | Venue | Classification | Notes |
|---|---|---|---|---|
| `.gitmodules` `packages/contracts/lib/aqua` → github.com/1inch/aqua | Aqua registry sources (`IAqua`, `Aqua`) | 1inch | Legacy-required; Removable after D08 (B); Consumer path | Imported by engine, factory, spike, scripts and tests. |
| `.gitmodules` `packages/contracts/lib/swap-vm` → github.com/1inch/swap-vm | SwapVM v1.0.2 (`ISwapVM`, `VM.sol`, `MakerTraits`, `TakerTraits`, `AquaSwapVMRouter`) | 1inch | Legacy-required; Removable after D08 (B); Consumer path | `DeployEngine.s.sol` deploys `AquaSwapVMRouter`. |
| `.gitmodules` `packages/contracts/lib/solidity-utils` → github.com/1inch/solidity-utils | 1inch utility library | 1inch | Legacy-required; Removable after D08 (B) | **No direct Vertigo import.** Needed only because `aqua/src/*.sol` and `swap-vm/src/*.sol` import `@1inch/solidity-utils/...`. Remove together with aqua and swap-vm. |
| `.gitmodules` `packages/contracts/lib/v4-core` → github.com/Uniswap/v4-core | v4-core v4.0.0 (`IPoolManager`, `IHooks`, `Hooks`, `PoolKey`, `PoolId`, `Currency`, `BeforeSwapDelta`, `StateLibrary`) | Uniswap | Legacy-required; Removable after D08 (B); Consumer path | Has three **nested** submodules (`lib/forge-std`, `lib/openzeppelin-contracts`, `lib/solmate`). They are not initialized locally, but CI clones them because it uses `submodules: recursive`. Repo licences: `licenses/BUSL_LICENSE`, `licenses/MIT_LICENSE`. All imported files are MIT. |
| `.gitmodules` `packages/contracts/lib/forge-std` | Foundry test library | none | Legacy-required | Not a venue. Keep while any Foundry project remains. |
| `packages/contracts/remappings.txt` | `aqua/`, `@1inch/aqua/`, `swap-vm/`, `@1inch/solidity-utils/`, `@uniswap/v4-core/` (plus forge-std, OZ) | Both | Legacy-required; Removable after D08 (B) | `check-compatibility.mjs` lines 38–41 assert all of these except `@uniswap/v4-core/`. Gap: the v4-core remapping is not checked. |
| `packages/contracts/foundry.toml` | `libs = ["lib"]`, compiler settings, `fs_permissions` read-write to `../../deployments` (scripts write the manifest) | Both (indirect) | Legacy-required | No venue-specific keys. Writing to the manifest is how venue rollout receipts were recorded. |
| `packages/contracts/lib/README.md` | Describes Aqua, SwapVM and solidity-utils pins | 1inch | Evidence/archive | Does not mention v4-core. |
| `packages/contracts/package.json` | `build: forge build`; `test: pnpm --filter @vertigo/protocol-client fixtures:lopmm && forge test` | Both (indirect) | Consumer path; Removable after D08 (B) | Root `pnpm -r` picks it up. This is how a root build "drags the contract toolchain" in. |
| `.vercelignore` lines 22–27 | Excludes `packages/contracts/lib/`, `out/`, `cache/`, `broadcast/` from Vercel uploads | Both | Legacy-required | Vercel builds do not need submodules. They do install the whole workspace, which includes `@1inch/*`. |

## 3. Solidity sources (`packages/contracts/src`)

| Path | What it does | Venue | Classification | Notes |
|---|---|---|---|---|
| `src/engine/LopmmEngine.sol` line 1 | SPDX `LicenseRef-Degensoft-SwapVM-1.1` | 1inch | Evidence/archive (licence) | The engine carries the SwapVM licence. Consumer code must not copy from this file. Use the MIT `src/lopmm/*` or `packages/lopmm-core` with attribution instead. |
| `LopmmEngine.sol` lines 7–10 | Imports `IAqua`, `ISwapVM`, `SwapQuery`/`SwapRegisters`, `MakerTraitsLib` | 1inch | Legacy-required | Any rebuild or upgrade of the engine implementation needs the aqua and swap-vm submodules. |
| `LopmmEngine.sol` lines 36–37, 114–137 | `EXTRUCTION_OPCODE = 0x20`. Storage: `aqua`, `router`, `strategyHash`, `venueMode`, `uniswapHook` | Both | Legacy-required | **Beacon-proxy storage.** A future implementation must never delete or reorder these slots. Removing venue code from an upgrade is a storage-layout change, not a cleanup. |
| `LopmmEngine.sol` lines 153–188 (`initialize`) | Calls `positions.setApprovalForAll(aqua, true)` (line 181) and `strategyHash = aqua.ship(router, abi.encode(order()), tokens, amounts)` (line 187) | 1inch | Legacy-required | Every engine, including factory-created squads, ships an Aqua strategy when it is created. Do not `dock`/unship as part of cleanup (ENGINEER_A A6.5). |
| `LopmmEngine.sol` lines 193–199 (`order()`) | Builds the SwapVM order: `useAquaInsteadOfSignature`, program = Extruction opcode + engine address | 1inch | Legacy-required | `readEngine` in the client reads this to build trades and sells. |
| `LopmmEngine.sol` lines 320–327 (`setVenue`) | Owner sets `venueMode` (0 = 1inch, 1 = Uniswap, 2 = both) and `uniswapHook` | Both | Legacy-required (admin op) | Public venue state. Do not change it as part of code cleanup. |
| `LopmmEngine.sol` lines 329–367 (`extruction`) | SwapVM Extruction entry. Only `router` may call. Reverts if `venueMode == 1` | 1inch | Legacy-required | This is the 1inch trade and sell path. |
| `LopmmEngine.sol` lines 369–379 (`tradeFromHook`), 381–390 (`sellFromHook`) | Uniswap hook entry points. Only `uniswapHook` may call. Revert if `venueMode == 0` | Uniswap | Legacy-required | This is the Uniswap trade and sell path. |
| `LopmmEngine.sol` line 418 (`_sell`) | `collateral.forceApprove(address(aqua), refund)` on the Aqua sell branch | 1inch | Legacy-required | |
| `LopmmEngine.sol` lines 510–527 (`claim`), 213–236 (`resolve`/`closeAndResolve`), 530 (`withdrawExcess`) | Claim, resolution and treasury | none | Legacy-required | **No venue dependency.** Claims keep working with no router, Aqua or hook interaction. |
| `src/adapters/uniswap/VertigoUniswapHook.sol` (212 lines) | v4 hook. `beforeSwap` routes buys (exact-in) and sells (exact-out) into the engine. Owner ops: `setRouter`, `registerEngine`, `transferOwnership` | Uniswap | Legacy-required; Consumer path | Imports 7 v4-core files (lines 4–10). Trusts the Universal Router `msgSender()`. Live hook `0xDeC8…E888`. The previous hook `0x0047…E888` still exists but no engine uses it. |
| `src/squads/VertigoFactory.sol` lines 1, 11, 67–68, 87–101, 183–184 | SwapVM licence. Stores `aqua`/`router`. Passes them to `engine.initialize` in `createSquad` (line 139) | 1inch | Legacy-required | Any new legacy squad depends on the official Aqua registry (via strategy shipping). |
| `src/spike/AquaSmokeApp.sol`, `AquaSmokeVault.sol` | Synthetic Aqua smoke contracts (Aqua-Source-1.1 licence) | 1inch | Evidence/archive; Removable after D08 | Not part of the live engine path. |
| `src/spike/VertigoTestCollateral.sol` | Test collateral (vTEST), MIT | none | Legacy-required | Not a venue, but the live collateral. |
| `src/engine/VertigoPositions.sol`, `src/lopmm/*` (incl. `LopmmEngineLens.sol`), `src/registry`, `src/settlement`, `src/identity` | Positions NFT, pure pricing, sell lens, registry, voting, gate | none | Legacy-required | All MIT and venue-free. `VertigoPositions.sol` line 10 only has a comment about the SwapVM output leg. |

## 4. Solidity tests (`packages/contracts/test`)

Every test that imports `LopmmEngine` or `VertigoFactory` compiles Aqua and SwapVM, even when it is about voting or ENS.

| Path | What it does | Venue | Classification | Notes |
|---|---|---|---|---|
| `test/integration/SwapVMCompatibility.t.sol` | Stock router settlement and quote, plus SDK calldata parity against `test/fixtures/sdk-v1.0.2.json` | 1inch | Evidence/archive | The fixture is generated by `protocol-client/test/sdk-fixture.mjs`. |
| `test/integration/AquaSmoke.t.sol` | Smoke-app tests plus `AquaSepoliaForkTest` (fork at block 12,070,394, `SEPOLIA_RPC`) | 1inch | Evidence/archive | |
| `test/integration/LopmmEngine.t.sol` | Engine on local Aqua and router. `LopmmEngineMainnetForkTest` (line 591, official router `0x1111…0De`, `MAINNET_RPC_URL`/`MAINNET_FORK_BLOCK`), `LopmmEngineSepoliaForkTest` (line 607) | 1inch | Legacy-required (regression for the live engine); Evidence | Also covers claims, Void and reserves, which do not depend on a venue but run through the Aqua fixture. |
| `test/integration/LopmmSell.t.sol` | Aqua sell-back tests, `testUniswapOnlyModeBlocksAquaSells` | 1inch | Legacy-required; Evidence | |
| `test/integration/UniswapHookFork.t.sol` | Sepolia fork (`SEPOLIA_RPC`): Universal Router buy and sell, both-mode, venue switch authorization, pool or liquidity rejection | Both | Legacy-required; Evidence | Also imports SwapVM to exercise Aqua on the same fork. |
| `test/integration/EngineClientParity.t.sol` + `test/fixtures/engine-client.json` | Byte parity between the TS SDK builders and Solidity encoders | 1inch | Legacy-required; Evidence | |
| `test/integration/AdminControls.t.sol`, `GradedTargets.t.sol`, `SquadFactory.t.sol`, `SquadVoting.t.sol`, `SquadVotingEns.t.sol`, `SquadVotingEnsFork.t.sol`, `Upgrades.t.sol` | Admin, graded, factory, voting, ENS and upgrade tests built on a local Aqua and router fixture | 1inch (fixture only) | Legacy-required | The voting and ENS tests are B-relevant but still need the aqua and swap-vm submodules to compile. |
| `test/integration/LopmmParity.t.sol`, `test/unit/LopmmPricing.t.sol`, `test/unit/CapacityGate.t.sol`, `test/integration/EnsPermissionFork.t.sol` | Pure pricing parity, gate, ENS permission fork | none | Legacy-required | Venue-free. They would still build without the venue submodules. |

## 5. Solidity scripts (`packages/contracts/script`)

All of these send live transactions when run with `--broadcast`. None should be run as part of cleanup.

| Path | What it does | Venue | Classification | Notes |
|---|---|---|---|---|
| `DeployEngine.s.sol` | Deploys a stock `AquaSwapVMRouter` (line 56) bound to the official registry, engine and positions behind beacons. Writes `aquaRegistry`/`router` to the manifest (lines 158–159) | 1inch | Evidence/archive; Removable after D08 | SwapVM licence. Its output is the live deployment. |
| `DeployUniswapVenue.s.sol` | `STEP=upgrade` deploys the venue-aware engine implementation. `STEP=hook` mines a CREATE2 salt, deploys the hook, trusts Universal Routers `0x3A9D…F98b` and `0x7E4f…43f3`, registers pools. Hard-codes PoolManager `0xE03A…3543` (lines 24–27) | Uniswap | Evidence/archive; Removable after D08 | |
| `DeploySell.s.sol` | Upgrades engine and positions to the sell-capable implementation and keeps `venueMode` (lines 28, 40) | Both | Evidence/archive | |
| `CreateEthMumbaiSquad.s.sol` | Creates the Mumbai squad, `hook.registerEngine` (line 67), `setVenue(1, hook)` (line 70) | Uniswap | Evidence/archive | |
| `PopulateMarkets.s.sol` | Adds events and registers engines with the hook (lines 82–83) | Uniswap | Evidence/archive; Legacy-required if markets are still added | |
| `DeployAquaSmoke.s.sol` | Smoke contracts against the registry | 1inch | Evidence/archive; Removable after D08 | |
| `DeployGradedTargets.s.sol`, `CreateHackathonSquads.s.sol`, `UpgradeAdmin.s.sol`, `SetupEnsVoteEvent.s.sol` | Engine upgrades, squad creation, admin or ENS setup | 1inch (compile-time via engine/factory imports; the latter three are SwapVM-licensed) | Legacy-required (admin ops) | Need the aqua and swap-vm submodules to compile. |
| `DeployVoting.s.sol`, `UpgradeVotingEns.s.sol` | Voting resolver deploy and upgrade | none | Legacy-required | `UNIVERSAL_RESOLVER` there is ENS, not Uniswap. |
| `packages/contracts/broadcast/**` (11 script folders, **gitignored, local only**) | Foundry broadcast receipts, including venue rollouts | Both | Evidence/archive | Exists only on this machine. See open question 3. |

## 6. `packages/protocol-client`

### Package exports and module graph

| Export (`package.json`) | File | Loads 1inch SDK at import? | Venue | Classification | Notes |
|---|---|---|---|---|---|
| `"."` | `src/index.ts` | No (type-only import of `@vertigo/interfaces`) | none | Legacy-required (web HTTP client) | Venue-free in code. **Installing the package still installs `@1inch/*` and `viem@2.48.4`**, so the consumer must not depend on the package at all, not even for `ApiError`/`createClient`. |
| `"./aqua"` | `src/aqua.ts` (35 lines) | Yes (line 1) | 1inch | Removable after D08; Evidence | `buildAquaSwapTransaction` (token-pair plumbing). Only `test/aqua.test.mjs` uses it. |
| `"./engine"` | `src/engine.ts` (431 lines) | **Yes (line 2)** | Both (barrel) | Legacy-required; Consumer path | Re-exports `amount.js`, `voting.js`, `activity.js`, **`uniswap.js`, `sell.js`** (lines 425–431). Venue-free helpers live here too: `buildClaimTransaction` (181), `readPosition`, `rpcList` (408), `createEngineReadClient` (414), `readSquads`, `buildCreateSquadTransaction`. Importing any of them loads the SDK. |
| `"./abi"` | `src/abi.ts` (generated) | No | Both (data) | Legacy-required; Evidence | Includes `vertigoUniswapHookAbi` (line 6322) and the venue functions in `lopmmEngineAbi`. Generated by `scripts/write-abis.mjs` from `packages/contracts/out`. |
| `"./history"` | `src/history.ts` | No | none | Legacy-required | Imports `/abi` and `lopmm-core` only. |

### Source files

| Path | What it does | Venue | Classification | Notes |
|---|---|---|---|---|
| `src/engine.ts` lines 2, 121–175 | SDK `Order`, `SwapVMContract`, `TakerTraits`. `buildTradeTransaction`, `buildQuoteCall` (router swap and quote), `buildApproveTransaction(collateral, router, …)` | 1inch | Legacy-required | `EngineSnapshot` (187–233) reads `router`, `strategyHash`, `order()`. |
| `src/amount.ts` lines 12–24, 285–306 | `quoteByAmount`, `buildAmountTrade` (approve to router plus router trade). `readPositionsOf`, `readSquadMeta` | 1inch | Legacy-required | `readPositionsOf` (explorer and claims) is venue-free logic but imports `engine.js`. |
| `src/sell.ts` (221 lines) | `quoteSell`, `buildAquaSell` (95), `buildUniswapSell` (146, V4 `SWAP_EXACT_OUT_SINGLE`+`TAKE_ALL`), `readSale` | Both | Legacy-required (if sell-back stays) | Line 1 SDK import. Line 13 imports `UNISWAP_SEPOLIA`, `V4_SWAP`. |
| `src/uniswap.ts` (204 lines) | `UNISWAP_SEPOLIA` {poolManager, universalRouter, permit2} (22–26), `VenueMode`/`VENUE_LABELS`, `readVenue`, `buildSetVenueTransaction` (unused by apps), `encodeV4SwapInput`, `buildUniswapTrade` (Permit2 approvals plus Universal Router `V4_SWAP`), `readUniswapAllowances` | Uniswap | Legacy-required | No Uniswap npm dependency. Everything is hand-encoded. |
| `src/fresh-book-fixtures.json` | Fixture books | none | Legacy-required | **Hidden coupling:** `packages/api/src/fixture-provider.ts` line 16 imports it by relative path (`../../protocol-client/src/…`), which bypasses package boundaries. |
| `src/voting.ts`, `activity.ts`, `log-range.ts` | Voting, ENS outcome typed data, activity | none | Legacy-required | Venue-free, but only reachable via `./engine`. |

### Scripts and tests

| Path | What it does | Venue | Classification | Notes |
|---|---|---|---|---|
| `scripts/seed-activity.mjs` | Real trades on live engines with demo wallets. Can rotate the gate signer temporarily. Uses `buildAmountTrade`, `buildUniswapTrade`, `buildAquaSell`, `buildUniswapSell`, Permit2 | Both | Removable after D08; Evidence | Sends live transactions. Do not run during cleanup. |
| `scripts/demo-trade.mjs`, `demo-vote.mjs` | Live or anvil trade and vote demos through the router (`buildAmountTrade`) | 1inch | Removable after D08; Evidence | |
| `scripts/demo-sell.mjs` | Buy and sell on both venues (venueMode 2) | Both | Removable after D08; Evidence | Produced the `sell.liveTrades` receipts. |
| `scripts/e2e-uniswap-fork.mjs`, `e2e-sell-fork.mjs` | Anvil-fork end-to-end tests of Uniswap buy and sell and Aqua sell | Both | Evidence/archive | `FORK_RPC`, `ANVIL_BIN`, `DEPLOYER_PRIVATE_KEY` (fork only). |
| `scripts/write-abis.mjs` | Generates `src/abi.ts`, including `VertigoUniswapHook` | Uniswap (data) | Legacy-required | `--check` is skipped when Foundry output is missing. |
| `scripts/check-ens-digest.mjs` | ENS digest check | none | Legacy-required (B) | |
| `test/sdk-fixture.mjs` (imports `@1inch/swap-vm-sdk` and `@1inch/aqua-sdk`), `test/aqua.test.mjs`, `test/engine-fixture.mjs`, `test/engine.test.mjs`, `test/amount.test.mjs` | SDK fixture generation and parity | 1inch | Legacy-required; Evidence | `fixtures:write` writes `packages/contracts/test/fixtures/sdk-v1.0.2.json`. |
| `test/uniswap.test.mjs` | Uniswap calldata encoding | Uniswap | Legacy-required; Evidence | |
| `package.json` `test` script | `pnpm build && write-abis --check && node --test` | 1inch (SDK must be installed and patched) | Legacy-required | Root `pnpm -r test` runs it. |

## 7. `packages/api` and `packages/api-host`

| Path | What it does | Venue | Classification | Notes |
|---|---|---|---|---|
| `src/live.ts` lines 14–38 | Imports `buildAmountTrade`, `buildQuoteCall`, `readVenue`, `buildUniswapTrade`, `quoteSell`, `buildAquaSell`, `buildUniswapSell`, `UNISWAP_SEPOLIA`, `Venue`, plus venue-free readers, from `@vertigo/protocol-client/engine` | Both | Legacy-required; Consumer path | `LiveManifest` requires `router` and `aquaRegistry` (lines 49, 54). |
| `src/live.ts` lines 150–246 (`ready`) | Checks the manifest, then `router.AQUA() == manifest.aquaRegistry` (lines 194–209), the capacity signer and ENS | 1inch | Legacy-required | **Hidden coupling:** `market` (248), `selection` (328), `quote` (353), `positions` (544, which returns `buildClaimTransaction`), `sell` (632), and `activity.ts`:48, `voting.ts`:72, `ens-outcomes.ts`:54 all call `ready()`. If the Aqua router check fails, claims and votes stop being served even though claims need no venue. |
| `src/live.ts` lines 313–318 (`market`) | Returns `snap` (router, strategyHash, encodedOrder) and `venue` {mode, venues, hook} | Both | Legacy-required (read-only explorer) | |
| `src/live.ts` lines 382–500 (`quote`) | Venue chosen from onchain `venueMode`. Uniswap: `buildUniswapTrade` plus ERC-20→Permit2 and Permit2→Universal Router approvals (lines ~424–441). 1inch: `buildAmountTrade` plus `buildQuoteCall` (453–470). Also requires a World capacity voucher | Both | Legacy-required (new legacy trades) | Removable after D08 if new legacy trades are frozen. |
| `src/live.ts` lines 622–695 (`sell`) | `quoteSell` then `buildUniswapSell` or `buildAquaSell`. Spender is the engine or the router | Both | Legacy-required (if sell-back stays) | |
| `src/live.ts` lines 697–707 (`mint`) | vTEST mint calldata | none | Legacy-required | Not a venue. Listed because it is a chain/wallet op on the same route surface. |
| `src/app.ts` line 32 | `import { rpcList } from "@vertigo/protocol-client/engine"` | 1inch (transitive) | Legacy-required; Consumer path | **Hidden coupling:** a 6-line string helper loads the 1inch SDK whenever `createApp` is imported, **even in fixture mode**. |
| `src/app.ts` lines 251–294 | Routes `/api/live/market`, `/selection`, `/quote`, `/confirm`, `/sell` (271), `/portfolio`, `/positions`, `/mint` (291) | Both | Legacy-required | B owns `app.ts`. A proposes any isolation change via shared PR. |
| `src/app.ts` lines 71–74 + `src/rpc-proxy.ts` | Read-only Sepolia JSON-RPC proxy at `/api/rpc` (eth_call, getLogs etc.), used by web (`web/src/lib/rpc.ts`) and admin | none (chain) | Legacy-required; Consumer path | Not venue-specific, but carries every venue read the browsers make. The consumer must not mount it. |
| `src/factory.ts` lines 1–4 | Imports `createEngineReadClient`, `capacityGateAbi` from `/engine`. Imports `deployments/11155111.json` | 1inch (transitive) | Legacy-required; Consumer path | `@vertigo/api/factory` is the package's only export, consumed by `api-host`. |
| `src/activity.ts`:4, `src/voting.ts`:15, `src/ens-outcomes.ts`:20, `scripts/check-voting-fork.mts`:24, `scripts/create-community-events.mts`:22 | Import voting, activity and ENS helpers from `/engine` | 1inch (transitive) | Legacy-required | B's voting and ENS paths load the SDK. |
| `src/live.test.ts` (33 venue references) | Unit tests for venue selection, approvals and sells | Both | Legacy-required; Evidence | |
| `src/live-check.ts`, `src/live-proof-check.ts` (`routerStaticCheck`) | Manual live checks through `LiveService` | 1inch (transitive) | Evidence/archive | Read `../../.env`. Not opened here. |
| `src/fixture-provider.ts` line 16 | Relative-path import of `protocol-client/src/fresh-book-fixtures.json` | none | Legacy-required | Example of a cross-package relative import that a package-level check would miss. |
| `packages/api/package.json` | Depends on `@vertigo/protocol-client`, `@vertigo/lopmm-core`, `viem` | 1inch (transitive install) | Legacy-required; Consumer path | |
| `packages/api-host/next.config.ts` | `transpilePackages` includes `@vertigo/api`, `@vertigo/protocol-client`, `@vertigo/lopmm-core` | Both (bundled) | Legacy-required | The Vercel API bundle contains the 1inch SDK. |
| `packages/api-host/src/app/api/[...path]/route.ts` | `createConfiguredApp` from `@vertigo/api/factory` | 1inch (transitive) | Legacy-required; Consumer path | The consumer API must not be hosted by reusing this route. |

## 8. `packages/web` and `packages/admin`

| Path | What it does | Venue | Classification | Notes |
|---|---|---|---|---|
| `web/src/features/live-trading.tsx` line 35 | Inline `permit2Abi` (allowance) | Uniswap | Legacy-required | |
| `web/src/features/live-trading.tsx` lines 354–410 (`buy`) | Uniswap: ERC-20 and Permit2 allowance checks, then sends the approval transactions from the API. 1inch: `eth_call` quote, allowance to `market.router`, approve, quote again | Both | Legacy-required (new trades); Removable after D08 | |
| `web/src/features/live-trading.tsx` lines 446–480 (`sell`), 1153 | Position `getApproved` for the spender (router or engine), sends the sale. Labels "via Uniswap v4" / "via 1inch Aqua" | Both | Legacy-required (if sell-back stays) | |
| `web/src/features/squads.tsx` lines ~690–735 | `approve` + `createSquad` on the factory | 1inch (onchain only: factory ships an Aqua strategy) | Legacy-required | No venue import in the UI. |
| `web/src/**` other imports of protocol-client | `createClient`/`ApiError` (root), `/abi` (`squads.tsx`, `lib/squad-events.ts`), `/history` (`lib/event-history.ts`) | none at module level | Legacy-required | The web bundle does not import `/engine` or `/aqua`. `web/package.json` still installs `@1inch/*` transitively. |
| `web/next.config.*` | `transpilePackages` includes `@vertigo/protocol-client` | none | Legacy-required | |
| `admin/src/components/Venues.tsx` (215 lines) | `VENUES` labels "1inch · Aqua · SwapVM" / "Uniswap · v4 hook", `setVenueTx` → `engine.setVenue(mode, hook)` from the owner wallet, bulk apply, pool table | Both | Legacy-required (admin op); Removable after D08 | Builds its own calldata. The client's `buildSetVenueTransaction` is unused. |
| `admin/src/components/AdminConsole.tsx` lines 12, 16, 21, 160 | "Venues" tab and description | Both | Legacy-required | |
| `admin/src/components/Dashboard.tsx` lines 10, 150, 182, 308–310 | Venue column and `VenueSwitch` | Both | Legacy-required | |
| `admin/src/lib/config.ts` lines 9, 13, 22–28 | `addresses.router`, `uniswapHook`, `poolManager`, `uniswapPools` from `deployments/11155111.json` | Both | Legacy-required | |
| `admin/src/lib/data.ts` lines 44–46, 165–174 | `loadVenue`: reads `venueMode` and `uniswapHook` per engine | Both | Legacy-required | |
| `admin/src/app/globals.css` lines 856–910 | `.venue-switch` styles | Both | Removable after D08 | Cosmetic. |
| `admin/src/components/Squads.tsx` lines 51–78, `System.tsx` (mint, `withdrawExcess`) | Factory funding, `createSquad`, vTEST mint, treasury | none (factory ships Aqua onchain) | Legacy-required | Wallet ops, not venue imports. |
| `admin/package.json` | `@vertigo/protocol-client`, `@walletconnect/ethereum-provider`, `viem` | 1inch (transitive install) | Legacy-required | |

## 9. Pure and other packages

| Package | Venue dependency | Classification | Notes |
|---|---|---|---|
| `packages/lopmm-core` | **None.** No runtime dependencies (enforced by `check-structure.mjs`: `lopmm-core` must have 0 deps). README lines 3, 38 only mention Aqua and SwapVM | Legacy-required; reusable with attribution | Pure WAD LOPMM. Not the consumer LMSR (`prediction-core` is new per SHARED_CONTRACT). |
| `packages/interfaces` | None for venues. **Wallet and chain coupling:** `Engine.address/chainId`, `Quote.engineAddress/chainId/stateVersion/mask/side`, `Position.owner: Address`, `transactionHash`, `CapacityVoucher {poolId, humanId, wallet, …}` + `capacityTypes`, `SEPOLIA_CHAIN_ID`, `Config.world/ens` | Legacy-required; Consumer path | The consumer must use the proposed `@vertigo/consumer-contracts`, not these types (SHARED_CONTRACT line 9). |
| `packages/design` | None (`three`, d3, topojson only) | Reusable | Safe for consumer-web. |
| `packages/ens` | None for venues (ENS only, B) | Legacy-required (B) | |
| `packages/bots` | Source is an empty boundary (`export {}`), but **`package.json` depends on `@vertigo/protocol-client`** | Removable after D08 (dependency only) | Root `pnpm -r build` builds it. It installs `@1inch/*` transitively for no use. |
| `packages/cre` | None (depends on `@vertigo/interfaces` only) | Not venue-related | CRE is deferred. |

## 10. CI, root scripts, deployment workflow

| Path | What it does | Venue | Classification | Notes |
|---|---|---|---|---|
| `.github/workflows/ci.yml` | `actions/checkout` **`submodules: recursive`** (clones 1inch aqua, swap-vm, solidity-utils, Uniswap v4-core and v4-core's nested forge-std/OZ/solmate), `foundry-toolchain v1.9.0`, `pnpm install --frozen-lockfile` (applies the SDK patch), `pnpm check` | Both | Legacy-required (legacy job); Removable after D08 (B) | A single job. The consumer job must not inherit these steps. |
| `.github/workflows/deploy.yml` | Vercel deploy of API (`api-host`), App (`web`), Admin. No submodules | Both (bundled via protocol-client) | Legacy-required | The API and admin bundles contain venue code. Consumer projects need separate Vercel projects or paths (B). |
| `scripts/check-compatibility.mjs` | Line 9: SDK patch is tracked. Lines 10–15: every `dependency-pins.json` git SHA matches and is clean (aqua, swap-vm, solidity-utils, v4-core, forge-std). Lines 16–23: installed `@1inch/*` versions. Lines 38–41: venue remappings. Lines 43–45: patched SDK text in `packages/protocol-client/node_modules`. **Lines 49–51: asserts `ci.yml` contains the Node and Foundry versions** | Both | Legacy-required; Removable after D08 (B edits) | Runs in `pnpm lint`, so it fails without submodules and the installed SDK. **Coupling:** dropping Foundry from `ci.yml` breaks this check. |
| `scripts/check-structure.mjs` | Hard-coded package list (lines 8–20), requires `packages/contracts/foundry.toml` (line 61) | none (structural) | Legacy-required (B) | New consumer packages must be added here by B. The Foundry-file requirement ties the structure check to the contract project. |
| `scripts/check-upstream.mjs` | `git fetch` and report only | none | none | |
| `scripts/deploy/README.md` | Placeholder | none | none | |

## 11. Environment variables (`.env.example` names only; no values read)

| Variable | Used by | Venue | Classification | Notes |
|---|---|---|---|---|
| `AQUA_REGISTRY_ADDRESS` | **Nothing in code** (only `.env.example` line 28; scripts hard-code the registry) | 1inch | Removable after D08 (B) | Dead variable. The code uses the manifest key `aquaRegistry`. |
| `SWAPVM_ROUTER_ADDRESS` | **Nothing in code** (`.env.example` line 31) | 1inch | Removable after D08 (B) | Dead variable. The code uses the manifest key `router`. |
| `MAINNET_RPC_URL`, `MAINNET_FORK_BLOCK` | `LopmmEngine.t.sol` line 595 (`forkOrSkip`) | 1inch | Evidence (optional fork test) | Only `MAINNET_RPC_URL` is in `.env.example`. |
| `SEPOLIA_RPC`, `SEPOLIA_FORK_BLOCK` | Aqua, engine and Uniswap fork tests, **and** the ENS fork tests (B) | Both + ENS | Legacy-required | Shared with B. Not removable from venue analysis alone. |
| `STEP` | `DeployUniswapVenue.s.sol` | Uniswap | Removable after D08 | Not in `.env.example`. |
| `DEPLOYER_PRIVATE_KEY`, `MANIFEST_PATH` | All deploy scripts, e2e fork scripts | Both + others | Legacy-required | Admin operations. Never print. |
| `FORK_RPC`, `ANVIL_BIN`, `SEED_RPC`, `TRADER_PRIVATE_KEY`, `WALLETS`, `ROUNDS`, `ROUND_OFFSET`, `SELL_SHARE`, `PARLAY_SHARE`, `FUND_ETH`, `LEGS` | protocol-client demo, seed and e2e scripts | Both | Removable after D08 | Not in `.env.example`. |
| `RPC_URL`, `RPC_PROXY_ORIGINS`, `NEXT_PUBLIC_SEPOLIA_RPC` | API `LiveService` and RPC proxy, admin reads | Chain (carries venue reads) | Legacy-required; Consumer path | The consumer acceptance environment must have none of these (TEAM_BUILD_PLAN §8). |
| `ENGINE_ADDRESS`, `CAPACITY_GATE_ADDRESS`, `CAPACITY_SIGNER_PRIVATE_KEY`, `USDC_ADDRESS`, `FACTORY_ADDRESS`, `CHAIN_ID`, `NEXT_PUBLIC_CHAIN_ID` | Legacy engine/gate | Not venue-specific | Legacy-required (A/B) | Listed so the consumer env template omits them. |

## 12. Deployment manifest `deployments/11155111.json` (venue keys)

Evidence/archive in full. The legacy API (`factory.ts`, `live.ts`) and admin (`config.ts`) read these keys at runtime, so they are also Legacy-required. **Do not delete or rename keys before D08, and keep them afterwards as receipts.**

| Key | Content | Venue | Read by |
|---|---|---|---|
| `aquaRegistry` | `0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a` (official Sepolia Aqua) | 1inch | `live.ts` `ready()` |
| `router` | `0xf24f3ddF…79b0` (redeployed stock AquaSwapVMRouter v1.0.2) | 1inch | `live.ts`, `admin/config.ts` |
| `strategyHash` | Public engine's shipped strategy | 1inch | evidence |
| `upstream.aqua`, `upstream.swapVm` | Upstream pins | 1inch | evidence |
| `uniswap.{hook, poolManager, universalRouter, permit2, engineVenueImplementation, engineUpgrade, pools (12), liveTrades, transactions (11: hook deploy, 2×setRouter, 7×registerEngine, Mumbai setVenue(2)), note}` | v4 rollout | Uniswap | `admin/config.ts` (hook, poolManager, pools) |
| `venueSplit` (2026-11-07) | Tokyo, Bengaluru, Singapore, Dubai set to `venueMode 1`. Mumbai stays 2. The others stay 0 | Both | evidence |
| `sell.{hook, lens, engineImplementation, positionsImplementation, liveTrades.{uniswap, oneinch}, note}` | Sell-back rollout. The note says previous hook `0x0047…E888` has no venue | Both | evidence |
| `firstTrade`, `demoActivity*`, `transactions`, `hackathonSquads`, `citySquads`, `ethMumbai` | Trade and squad receipts (venue implied) | Both | evidence |
| `deployments/local-11155111.json`, `local-dryrun.json` (untracked, local) | Also contain `aquaRegistry`, `router`, `strategyHash` | 1inch | local only |

## 13. Documentation, licences and evidence (keep; not removal targets)

| Path | Content | Classification |
|---|---|---|
| `docs/1inch/` (`README.md`, `EXPLAINER.md`, `LIVE_INTEGRATION.md`, `SOURCE_INDEX.md`, `SOURCES.json`, `OPCODES.v1.0.2.json`, `COMPATIBILITY_RESULTS.json`, `evidence-sepolia-2026-11-05.json`) | 1inch integration explainer, sources, opcode table, compatibility and live evidence | Evidence/archive |
| `docs/uniswap/` (`INTEGRATION.md`, `LIVE_INTEGRATION.md`, `public-venue-trades-sepolia.json`, `venue-status-sepolia.json`) | Uniswap v4 integration and live receipts | Evidence/archive |
| `FEEDBACK.md` (290 lines) | Uniswap v4 developer feedback (prize submission) | Evidence/archive |
| `THIRD_PARTY_NOTICES.md` | Degensoft SwapVM/Aqua notice ("Powered by SwapVM — © Degensoft Ltd 2025"), pins and licence paths for Aqua, SwapVM, solidity-utils, forge-std, OZ, Aqua SDK, SwapVM SDK, viem. SDK patch modification notice | Evidence/archive (licence obligation). **No Uniswap v4-core entry** (see open question 4) |
| `docs/SELL.md`, `docs/SPIKE.md`, `docs/STATUS.md`, `docs/HOW_VERTIGO_WORKS.md`, `docs/REUSED_COMPONENTS.md`, `docs/COMMUNITY_EVENTS.md`, `docs/VERTIGO_RESEARCH.md`, `docs/README.md`, `docs/protocol/{DESIGN,PRICING,SOLIDITY_PRICING}.md`, `docs/qa/GRADED_RECONCILIATION.md`, `docs/live/*.json` | Venue descriptions and live receipts | Evidence/archive |
| `README.md`, `REPO_STRUCTURE.md`, `Parlay Pool ETHGlobal Mumbai Build Plan.md`, `deployments/README.md`, `packages/contracts/README.md`, `packages/contracts/{script,src/*,test/*}/README.md`, `packages/protocol-client/README.md`, `packages/lopmm-core/README.md` | Venue mentions in package and repo docs | Evidence/archive (update wording later; do not delete) |
| SPDX headers `LicenseRef-Degensoft-SwapVM-1.1` (`LopmmEngine.sol`, `VertigoFactory.sol`, `DeployEngine.s.sol`, `UpgradeAdmin.s.sol`, `CreateHackathonSquads.s.sol`) and `LicenseRef-Degensoft-Aqua-Source-1.1` (`AquaSmokeApp.sol`, `AquaSmokeVault.sol`, `DeployAquaSmoke.s.sol`) | Licence obligations for SwapVM- and Aqua-derived code | Evidence/archive. Must remain while these files exist. Consumer code must not copy from them |
| Submodule licence files (`lib/aqua/LICENSES/Aqua-Source-1.1.txt`, `lib/swap-vm/LICENSES/SwapVM-1.1.txt`, `lib/v4-core/licenses/{BUSL,MIT}_LICENSE`, `lib/solidity-utils/LICENSE`) | Upstream licences | Evidence/archive. If submodules are removed after D08, keep the notices that still apply to retained derived files |

---

## Hidden couplings and accidental pulls

1. **`/engine` barrel loads the SDK for venue-free helpers.** `protocol-client/src/engine.ts` line 2 imports `@1inch/swap-vm-sdk`, and lines 425–431 re-export `uniswap.js` and `sell.js`. `buildClaimTransaction`, `readPositionsOf`, `rpcList`, `createEngineReadClient`, `readSquads`, the voting and activity helpers and `ensOutcomeTypedData` cannot be imported without loading the 1inch SDK.
2. **The legacy API loads the SDK in every mode.** `api/src/app.ts` line 32 (`rpcList`) and `api/src/factory.ts` lines 1–4 import from `/engine`, so even `VERTIGO_MODE=fixture` evaluates the SDK. `api-host` bundles it (`transpilePackages`).
3. **Claims are gated on the Aqua router.** `LiveService.ready()` (lines 194–209) requires `router.AQUA()` to equal `aquaRegistry`. The positions and claim response (line 544) and the voting, activity and ENS reads call it. Onchain, `claim()` has no venue dependency. The coupling is only in the API.
4. **Sells depend on venue mode.** On Uniswap-only engines (`venueSplit`: Tokyo, Bengaluru, Singapore, Dubai), Aqua sells revert (`VenueDisabled`). On 1inch-only engines, Uniswap sells revert. Keeping legacy sell-back means keeping the venue that each engine is set to. Changing `venueMode` is public state, which A6.5 forbids as part of cleanup.
5. **Engine upgrades need venue sources.** `LopmmEngine` imports Aqua and SwapVM types and stores venue slots behind a beacon. Any legacy fix or upgrade still compiles aqua, swap-vm and solidity-utils (and v4-core if the hook interface is rebuilt). Removing the submodules freezes the engine source.
6. **Squad creation ships an Aqua strategy.** The factory (`createSquad` → `engine.initialize` → `aqua.ship`) makes every new legacy squad depend on the official Aqua registry. This applies to admin `Squads.tsx`, web `squads.tsx` and `CreateHackathonSquads.s.sol`.
7. **Installs pull venue packages through workspace dependencies.** `web`, `admin`, `api` and `bots` all depend on `@vertigo/protocol-client`, so installing any of them installs `@1inch/*` and `viem@2.48.4`, and `pnpm install` applies the SDK patch. `bots` has no code but still declares the dependency.
8. **Root recursive scripts pull the contract toolchain.** `pnpm -r --if-present build` and `test` include `@vertigo/contracts` (`forge build` / `forge test`) and protocol-client (SDK build and tests). `pnpm lint` runs `check:compatibility` (submodule SHAs, installed SDK, patch text) and `forge fmt`. CI checks out with `submodules: recursive`.
9. **`check-compatibility.mjs` pins `ci.yml` to Foundry.** Lines 49–51 assert that the workflow contains the Node and Foundry versions, so splitting CI changes this script as well.
10. **Shared types carry wallet assumptions.** `@vertigo/interfaces` has address-typed `Position.owner`, `Quote.engineAddress/chainId/stateVersion/mask/side`, `CapacityVoucher.wallet/humanId`, and `capacityTypes`. `LiveService.quote` also requires a World capacity voucher. These are B's providers, but A's new domain must not adopt these shapes.
11. **The RPC proxy and manifest JSON imports are chain surfaces.** `/api/rpc` (`rpc-proxy.ts`) and direct imports of `deployments/11155111.json` (`api/factory.ts`, `api/live-check.ts`, `api/live-proof-check.ts`, `admin/lib/config.ts`) are chain and venue surfaces that a consumer package might copy by accident.
12. **Relative cross-package import.** `api/src/fixture-provider.ts` line 16 imports `../../protocol-client/src/fresh-book-fixtures.json`. Package-manifest checks alone would not detect a consumer doing the same.
13. **Receipts that exist only locally.** `packages/contracts/broadcast/` (gitignored) holds rollout receipts that exist only on this machine.

---

## Global removal manifest for Engineer B's shared PR

> **NOT TO BE APPLIED BEFORE D08 IS CLOSED.** This list is input for a later shared PR. Applying any item now would break the live legacy system's builds, claims-serving API, sells, admin operations or CI. Each item assumes D08 has decided to retire the corresponding legacy path. Items marked "conditional" depend on the D08 outcome (see open questions 1, 2 and 9).

**npm and lockfile (B):**
1. `packages/protocol-client/package.json`: remove `@1inch/aqua-sdk` `0.3.0` and `@1inch/swap-vm-sdk` `0.4.0`. Transitive packages that disappear: `@1inch/sdk-core@0.1.2`, `@1inch/byte-utils@3.1.9`. Conditional: re-evaluate the `viem` `2.48.4` pin (it exists for the SDK).
2. Before step 1, remove or split the SDK-importing modules: `src/aqua.ts`, the SDK parts of `src/engine.ts` (`buildTradeTransaction`, `buildQuoteCall`, `swapArgs`), `src/sell.ts` (`buildAquaSell`), `buildAmountTrade` in `src/amount.ts`, and `test/sdk-fixture.mjs`, `test/aqua.test.mjs`, the SDK parts of `test/engine-fixture.mjs` and `test/amount.test.mjs`. Remove the `"./aqua"` export and the `fixtures:write` script. Uniswap: `src/uniswap.ts` builders, `buildUniswapSell`, `test/uniswap.test.mjs` (conditional on sell-back retirement).
3. `packages/bots/package.json`: drop the unused `@vertigo/protocol-client` dependency.
4. `pnpm-workspace.yaml`: remove the `patchedDependencies` entry for `@1inch/swap-vm-sdk@0.4.0`.
5. Delete `patches/@1inch__swap-vm-sdk@0.4.0.patch`. Keep the `THIRD_PARTY_NOTICES.md` paragraph in history, or mark it historical.
6. Regenerate `pnpm-lock.yaml` with `pnpm install` (do not hand-edit). Expected removals: `patchedDependencies` header and the four `@1inch/*` packages.
7. `dependency-pins.json`: remove the `npm["packages/protocol-client/package.json"]` 1inch entries and `sdkPatch`. Remove `git` entries for `lib/aqua`, `lib/swap-vm`, `lib/solidity-utils`, `lib/v4-core` (keep `lib/forge-std` and `solidity` while any Foundry code remains).

**Submodules and Foundry (B applies; A confirms the Solidity side):**
8. `git submodule deinit` + `git rm` for `packages/contracts/lib/aqua`, `lib/swap-vm`, `lib/solidity-utils`, `lib/v4-core` (and its nested `lib/forge-std`, `lib/openzeppelin-contracts`, `lib/solmate`). Update `.gitmodules`.
9. `packages/contracts/remappings.txt`: remove `aqua/`, `@1inch/aqua/`, `swap-vm/`, `@1inch/solidity-utils/`, `@uniswap/v4-core/`.
10. Prerequisite (A): either freeze `LopmmEngine.sol`, `VertigoFactory.sol`, `VertigoUniswapHook.sol`, `spike/Aqua*`, the venue tests and the scripts as archived, non-built sources, or remove them. Never deploy an engine implementation that deletes venue storage slots.

**CI and scripts (B):**
11. `.github/workflows/ci.yml`: legacy job keeps `submodules: recursive` and Foundry until retirement. The consumer job uses `submodules: false` and no Foundry (can be done before D08 as an addition, not a removal). After D08, drop the venue submodules from the legacy job.
12. `scripts/check-compatibility.mjs`: remove line 9 (patch tracked), the venue SHAs from the lines 10–15 loop (driven by `dependency-pins.json`), the `@1inch/*` checks (lines 16–23, driven by pins), the remapping assertions on lines 38–41, the SDK patch text checks on lines 43–45, and line 51 (Foundry in `ci.yml`) if Foundry leaves CI.
13. Root `package.json`: `contracts:build`, `contracts:test`, and the `forge fmt --check` part of `lint`. Keep these while Foundry code remains. Make root `build`/`test` exclude `@vertigo/contracts` and `@vertigo/protocol-client` from consumer runs (filters) rather than deleting them.
14. `packages/contracts/package.json` `test` script (`fixtures:lopmm` + `forge test`): unchanged unless the contract project is retired.
15. `scripts/check-structure.mjs`: drop `packages/contracts/foundry.toml` from required paths only if the contract project is retired.

**Environment (B, `.env.example`):**
16. Remove `AQUA_REGISTRY_ADDRESS` and `SWAPVM_ROUTER_ADDRESS` (both unused in code). Remove `MAINNET_RPC_URL` if the mainnet Aqua fork test is retired. Keep `SEPOLIA_RPC` while ENS fork tests remain (B).
17. Undocumented script variables that go away with their scripts: `STEP`, `FORK_RPC`, `ANVIL_BIN`, `SEED_RPC`, `TRADER_PRIVATE_KEY`, `WALLETS`, `ROUNDS`, `ROUND_OFFSET`, `SELL_SHARE`, `PARLAY_SHARE`, `FUND_ETH`, `LEGS`, `MAINNET_FORK_BLOCK`.

**Application code (B removes UI and controls; A supplies the builders list):**
18. `packages/api/src/live.ts`: venue imports (lines 20–21, 31–37), `quote` venue branches (382–500), `sell` (622–695), the `router.AQUA()` readiness check (194–209, conditional: replace with a venue-free readiness check if claims remain served). `LiveManifest.router/aquaRegistry` become optional. `app.ts` routes `/api/live/quote`, `/api/live/sell`. Replace the `rpcList` import on `app.ts` line 32 with a venue-free source.
19. `packages/web/src/features/live-trading.tsx`: `permit2Abi`, Uniswap and 1inch approval branches in `buy`, `sell` and labels (conditional on sell-back).
20. `packages/admin`: `components/Venues.tsx`, the Venues tab in `AdminConsole.tsx`, `VenueSwitch` and the venue column in `Dashboard.tsx`, the `uniswap*` and `router` fields in `lib/config.ts`, `loadVenue` in `lib/data.ts`, `.venue-switch` CSS.
21. Deploy (`deploy.yml`, Vercel projects): no venue-specific steps. The legacy API and admin projects keep bundling protocol-client until retired.

**Never in this PR:** deployment manifest keys, `docs/1inch/**`, `docs/uniswap/**`, `FEEDBACK.md`, `THIRD_PARTY_NOTICES.md`, SPDX headers on retained files, receipts, onchain state (no `dock`, no `setVenue`, no hook `setRouter`, no reserve withdrawals, no beacon upgrades, no key rotation).

---

## Consumer isolation checklist

The goal is to prove that `packages/consumer-web`, `packages/consumer-api` and `packages/prediction-core` (plus the proposed `packages/consumer-contracts`) import none of the items above, and perform no RPC or signing (ENGINEER_A A6.1).

1. **Manifest allowlist (static, CI).** Script that reads each consumer `package.json` and fails on any of: `@vertigo/protocol-client`, `@vertigo/api`, `@vertigo/api-host`, `@vertigo/interfaces`, `@vertigo/contracts`, `@vertigo/ens`, `@vertigo/bots`, `@vertigo/web`, `@vertigo/admin`, `@1inch/*`, `@uniswap/*`, `viem`, `ethers`, `wagmi`, `@walletconnect/*`, `@reown/*`, `@worldcoin/*`. Use an allowlist for `@vertigo/*` (`@vertigo/design`, `@vertigo/consumer-contracts`, `@vertigo/prediction-core`; `@vertigo/lopmm-core` only if explicitly approved). Extend `check-structure.mjs` (B) the way it already enforces `lopmm-core` having zero deps.
2. **Resolved dependency graph.** `pnpm --filter "./packages/consumer-*..." --filter "./packages/prediction-core..." list --depth Infinity --json`, then assert that no package name matches `^@1inch/`, `^@uniswap/`, `^viem$`, `^@vertigo/(protocol-client|api|interfaces|ens|contracts)$`. This catches transitive pulls such as `bots` → protocol-client.
3. **Source import grep, including relative paths.** In CI, fail on matches inside `packages/{consumer-web,consumer-api,prediction-core,consumer-contracts}/`:
   `rg -n -e "@1inch/" -e "@uniswap/" -e "@vertigo/(protocol-client|api|interfaces|ens)" -e "from ['\"]viem" -e "\.\./(\.\./)*(protocol-client|contracts|api|web|admin|ens)/" -e "deployments/[0-9]+\.json" -e "permit2|universalRouter|poolManager|aquaRegistry|strategyHash|setVenue|extruction" -i`.
   The relative-path pattern covers the `fixture-provider.ts` style of import.
4. **Lint rule.** `no-restricted-imports` (or dependency-cruiser) with the same patterns, so editors flag violations before CI.
5. **Built-output scan.** After `next build` (consumer-web) and the consumer-api bundle, grep `.next/` and `dist/` for `swap-vm-sdk`, `@1inch`, `SwapVMContract`, `TakerTraits`, and the addresses `0x000000000022D473030F116dDEE9F6B43aC78BA3` (Permit2), `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543` (PoolManager), `0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b` (Universal Router), `0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a` (Aqua), `0xf24f3ddF08e8B7aE13cC58f1210065eCa95179b0` (router), `0xDeC8924f6668e00bFa6114823F13f9B9F42AE888` (hook). Any hit fails.
6. **Fresh-environment acceptance job (B owns the workflow, A supplies the assertions).** `actions/checkout` with `submodules: false`. No `foundry-toolchain` step. `pnpm install --frozen-lockfile --filter "./packages/consumer-*..." --filter "./packages/prediction-core..."`. Assert that `packages/contracts/lib/*` is empty and `node_modules/.pnpm/@1inch*` does not exist. No `RPC_URL`, `SEPOLIA_RPC`, `NEXT_PUBLIC_SEPOLIA_RPC`, `DEPLOYER_PRIVATE_KEY`, `CAPACITY_SIGNER_PRIVATE_KEY` or `WORLD_*` in the env. Run login → join → quote → buy → propose → settle → recap against real PostgreSQL. Do not run root `pnpm check` or `pnpm -r` in this job.
7. **Runtime no-RPC guard.** In consumer tests, install a `fetch`/`undici` interceptor that fails any request whose JSON body has `"jsonrpc"` or whose host matches known RPC providers, and assert that no module named `viem` is loaded (`process.moduleLoadList` / a loader hook).
8. **Prediction-core purity.** Same rule as `lopmm-core`: zero runtime dependencies, enforced in `check-structure.mjs`.
9. **Regression guard on shared packages.** If consumer-web reuses `@vertigo/design`, keep the existing check that `design` has no `@vertigo/*` dependency (`check-structure.mjs` line 47).

---

## Open questions (for D08 and B)

1. **Legacy sell-back after the pilot starts?** Claims need no venue, but sells need the engine's configured venue: Aqua router plus SDK builders, or the Uniswap hook plus Universal Router plus Permit2. If D08 keeps sell-back, both venues stay Legacy-required (venue modes differ per engine and must not be changed). If D08 is claim-only, the trade and sell builders, approval UI and venue switch can be retired first.
2. **API readiness check.** Should the legacy API keep gating positions, claims and votes on `router.AQUA() == aquaRegistry`? A venue-free readiness check would keep claims served even if the Aqua router became unreadable. This is a change to `live.ts`, and needs B's shared-PR review because it sits on `app.ts` routes.
3. **Local-only receipts.** `packages/contracts/broadcast/` and `deployments/local-*.json` are untracked. Should they be archived before any cleanup? They may contain operator addresses and transaction data. They should not contain keys, but this was not inspected line by line.
4. **Uniswap licence notice.** `THIRD_PARTY_NOTICES.md` has no entry for `lib/v4-core` (v4.0.0, `e50237c`). The imported files are MIT, but the repo also carries `BUSL_LICENSE`. The entry is needed regardless of D08 (B: shared doc). Not changed here.
5. **Splitting `@vertigo/protocol-client/engine`.** Should venue-free readers (`buildClaimTransaction`, `readPositionsOf`, `rpcList`, `createEngineReadClient`, voting and activity) move to a venue-free entry, such as `./legacy-read`, before D08, so the legacy claim and explorer path no longer loads the SDK? This would be an isolated A change, but `exports` is a package-manifest edit.
6. **Filtered installs and the workspace patch.** With `patchedDependencies` in `pnpm-workspace.yaml`, does pnpm 11 `install --filter` for consumer packages succeed when `@1inch/swap-vm-sdk` is outside the filtered set, or does it report an unused patch? Not verified (no installs were run). The consumer CI job must confirm this.
7. **`viem` 2.48.4.** Is the protocol-client pin needed only by the SDK peer range (`^2.21.0`)? If so, it can be unified after removal. Untested.
8. **Hook and router ownership.** The live hook (`0xDeC8…E888`) owner and trusted routers, and the stranded previous hook (`0x0047…E888`), should go into the A0 item 2 legacy inventory (owner-controlled operations). This document does not read chain state.
9. **New legacy squads.** Should legacy squad creation (factory → `aqua.ship`) be frozen before the pilot? If not, the official Aqua registry stays a live dependency for new engines.
10. **Reusing `lopmm-core` in the consumer.** It is pure and dependency-free, but it implements legacy WAD LOPMM, not the consumer LMSR. SHARED_CONTRACT names `prediction-core` as new. Confirm whether any `lopmm-core` code may be imported or only copied with attribution.

## Method

Read-only: `grep`/`rg`-style searches over `packages/**` (excluding `node_modules`, `dist`, `.next`, `lib/`), `cat`/`sed` of manifests and sources, `jq` over `deployments/11155111.json`, `git submodule status --recursive`, `git ls-files`, `git check-ignore`. `.env` was not opened. Only variable names in `.env.example` were read, with values masked. No installs, builds, tests, network calls or transactions were run, so line numbers refer to commit `cc2be3a`.
