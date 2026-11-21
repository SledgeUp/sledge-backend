# Legacy Vertigo Sepolia inventory, 16 November 2026

Input to decision D08 (legacy retirement) and the deliverable for ENGINEER_A A0 item 2. This document describes what is outstanding on the legacy prediction-market deployment on Ethereum Sepolia. It does not recommend an outcome. The raw data is in [legacy-inventory-2026-11-16.json](legacy-inventory-2026-11-16.json).

## Snapshot

| Field | Value |
| --- | --- |
| Chain | Ethereum Sepolia (11155111) |
| Snapshot block | 12147718 |
| Block timestamp | 1794836856 = 2026-11-16 13:47:36 UTC |
| Block hash | `0xb9b9813ddc2a9966eb25bd94f686f83e0a00b3bf5f85c71add9c5bfef3500e05` |
| Manifest | `deployments/11155111.json` (sourceCommit `759c0f4`, deployedAtBlock 12071512) |

Every state read was pinned to block 12147718. Statements such as "past close" and "claimable now" are measured at that block's timestamp.

## Method

- Strictly read-only. No transaction was sent and nothing was signed. No private key or `.env` value was read into the output.
- State reads used `cast call` (eth_call) against Alchemy Sepolia (`SEPOLIA_RPC_URL`), plus `cast storage` for ERC-1967 implementation slots.
- Event-log history used `cast logs` against `https://sepolia.gateway.tenderly.co` over blocks 12071512 to 12147718. Ownership transfers were scanned from block 12060000.
- Four kinds of state-changing call were simulated with eth_call only, with no signature and no broadcast, to confirm who can do what:
  - `SquadVoteResolver.finalize` for each of the three opened votes
  - `closeAndResolve` from the engine owner, plus one from a non-owner to confirm the revert
  - `claim` from one holder
  - `withdrawExcess` from the operator

  The results are recorded under `simulations` in the JSON.
- Engines were enumerated with `VertigoFactory.squadCount()` / `squadAt(i)`, which returns 14 entries. The public engine is factory index 0. CapacityGate `EngineRegistered` logs (14) and hook `EngineRegistered` logs (13) found no engine outside the factory list.
- The collateral is vTEST (`0x2452…893d`), a valueless test token with permissionless mint and 6 decimals. All amounts below are in vTEST.

## Headline numbers

| Measure | Value |
| --- | --- |
| Engines (public + squads) | 14 |
| Position NFTs ever minted | 182 |
| Open positions (unclaimed and unsold) | **158** |
|   of which claimable now with payout > 0 | 19 (125.41 vTEST payable) |
|   of which claimable now with zero payout | 3 (they still hold reserve until claimed) |
|   of which blocked on an unresolved event that is past close | **136** |
|   of which pending on an event still open | 0 |
| Sold back to the engine | 19 (all held by their engine; `claimed = true`) |
| Claimed | 5 |
| Distinct holders of open positions | 13 |
| Outstanding maximum liability (sum of `maxPayoutUsdc` over open positions) | **1,236.83 vTEST** |
| Sum of `reservedUsdc` | 1,236.83 vTEST (equal to the line above on every engine) |
| Sum of engine collateral balances | 104,110.38 vTEST |
| Excess above reserves (withdrawable by owners) | 102,873.55 vTEST |
| Defined events | 104 (13 resolved, 91 unresolved) |
| Defined events closed but unresolved | **91** |
| Undefined event slots | 8 (Culture Club event 7; praxxandraxxclub events 1–7) |
| SquadVoteResolver votes opened / proposed / finalized | 3 / 0 / 0 |

No defined event is open for trading at the snapshot. Every defined event is either resolved or past `closesAt`, so `_requireOpen` blocks new buys and sells on every engine. Trading could restart only if an engine owner called `defineEvent` on one of the 8 undefined slots.

## Per-engine table

Venue codes: 0 = 1inch Aqua/SwapVM only, 1 = Uniswap v4 only, 2 = both. "Claimable" is shown as payout > 0 / zero payout. Balance, reserved and claimable-now amounts are in vTEST. Full addresses are in the JSON.

| # | Name | Engine | Positions | Owner | Venue | Graded | Events | Balance | Reserved | stateVersion | nextId | Open | Claimable | Blocked past close | Sold | Claimed | Claimable now |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Vertigo Public | `0x46bB…5bd6` | `0x677d…c838` | operator | 1 | yes | 8 | 10,018.34 | 82.27 | 18 | 17 | 11 | 11/0 | 0 | 2 | 3 | 66.88 |
| 1 | mumbai.vertigo-mumbai-2026.eth | `0xe527…4338` | `0x824D…08d3` | operator | 1 | yes | 8 | 2,074.49 | 151.92 | 26 | 25 | 20 | 8/3 | 9 | 2 | 2 | 58.52 |
| 2 | Tokyo Squad | `0xF7F9…333D` | `0xA1d0…59b4` | operator | 0 | yes | 8 | 10,041.08 | 80.62 | 13 | 13 | 11 | 0/0 | 11 | 1 | 0 | 0.00 |
| 3 | Cannes Squad | `0x9e66…f9d2` | `0xd1a2…b6cb` | operator | 1 | yes | 8 | 10,041.42 | 79.64 | 11 | 12 | 11 | 0/0 | 11 | 0 | 0 | 0.00 |
| 4 | New York Squad | `0x9fCe…9993` | `0xDE5A…E7ec` | operator | 0 | yes | 8 | 10,042.26 | 82.88 | 13 | 12 | 9 | 0/0 | 9 | 2 | 0 | 0.00 |
| 5 | Lisbon Squad | `0x7bc1…477b` | `0xb35d…E6e6` | operator | 1 | yes | 8 | 10,022.52 | 43.82 | 10 | 10 | 8 | 0/0 | 8 | 1 | 0 | 0.00 |
| 6 | HackMoney Squad | `0x9423…b156` | `0x6199…7238` | operator | 0 | yes | 8 | 10,041.04 | 75.89 | 12 | 12 | 10 | 0/0 | 10 | 1 | 0 | 0.00 |
| 7 | Internet Pulse | `0x3a80…EBA3` | `0xFC1F…C7Bb` | operator | 1 | yes | 8 | 528.30 | 55.69 | 8 | 8 | 6 | 0/0 | 6 | 1 | 0 | 0.00 |
| 8 | Culture Club | `0xa460…18bd` | `0xf590…6c80` | operator | 0 | yes | 8 | 524.79 | 48.47 | 10 | 9 | 6 | 0/0 | 6 | 2 | 0 | 0.00 |
| 9 | Bengaluru Squad | `0x0CE9…C384` | `0x645d…E829` | operator | 1 | yes | 8 | 10,050.42 | 98.89 | 15 | 14 | 11 | 0/0 | 11 | 2 | 0 | 0.00 |
| 10 | Singapore Squad | `0x3FF8…19d7` | `0x9624…7759` | operator | 0 | yes | 8 | 10,047.76 | 92.21 | 16 | 15 | 12 | 0/0 | 12 | 2 | 0 | 0.00 |
| 11 | Dubai Squad | `0x5233…6786` | `0xB714…4c57` | operator | 1 | yes | 8 | 10,045.63 | 88.64 | 14 | 14 | 12 | 0/0 | 12 | 1 | 0 | 0.00 |
| 12 | praxxandraxxclub | `0x0C41…b292` | `0xB9b1…a2Fb` | `0x0345…34A0` | 0 | no | 8 | 502.00 | 3.95 | 1 | 2 | 1 | 0/0 | 1 | 0 | 0 | 0.00 |
| 13 | ETH Mumbai | `0x3448…0De1` | `0xe5fd…343C` | operator | 1 | yes | 8 | 10,130.33 | 251.97 | 34 | 33 | 30 | 0/0 | 30 | 2 | 0 | 0.00 |

Notes:

- "operator" means `0xcF320dF356A9EA972Acb29DC5c6C5B032c5a6a5E`. In the manifest this one address is `operator`, `upgradeOwner` and `resolver`. Thirteen of the 14 engines are owned by it.
- praxxandraxxclub (`0x0C41…b292`) is owned by `0x034501cA001DcD286D9705AdaFbA21416c7734A0`, the ENS name owner recorded in `docs/ENS.md`. The operator cannot call owner-only functions on this engine; a simulated `closeAndResolve` from the operator reverts with `Unauthorized()`. This engine has no Uniswap hook set and is not registered with the hook.
- Each positions contract's `engine()` matches its engine, and every sold position is held by its own engine.
- The on-chain `venueMode` differs from the manifest's `venueSplit` note. That note lists Tokyo, Bengaluru, Singapore and Dubai as Uniswap-only and Mumbai as dual. `VenueChanged` logs show the operator re-set every engine's venue later, between blocks 12081365 and 12082278. The last change put Public, Mumbai, Cannes, Lisbon, Internet Pulse, Bengaluru, Dubai and ETH Mumbai on 1 (Uniswap only), and Tokyo, New York, HackMoney, Culture Club and Singapore on 0 (1inch only). The table shows the on-chain values. No engine is on mode 2 at the snapshot.
- `gradedTargets` is true on every operator-owned engine and false on praxxandraxxclub, matching the manifest `gradedTargets` note.

## Outstanding rights

**Liabilities against balances.** Every engine's collateral balance covers its `reservedUsdc` by a wide margin. The tightest margins are:

- Mumbai: 2,074.49 balance against 151.92 reserved
- praxxandraxxclub: 502.00 against 3.95
- Culture Club: 524.79 against 48.47

On every engine, `reservedUsdc` equals the sum of `maxPayoutUsdc` over that engine's open positions. Reserves are conservative: on the public engine, the 11 claimable positions pay 66.88 against 82.27 reserved, because several multi-leg positions pay less than their maximum. Total outstanding maximum liability is 1,236.83 vTEST, split as follows:

- 162.63 reserved behind claimable positions, of which 125.41 is actually payable
- 1,074.20 behind positions blocked on unresolved events

**Claimable now (22 positions, 125.41 vTEST payable).**

- Public engine positions 2–9 and 12–14 (11 positions, 66.88).
- Mumbai positions 2–6, 20, 22 and 24 (8 positions with payout, 58.52).
- Mumbai positions 9, 11 and 13 (3 positions with zero payout). Their reserve is released only if the holder calls `claim`.

`claim(positionId)` must be sent by the NFT holder. It does not touch the gate, the venue mode or Aqua, so it keeps working if venues are disabled or the gate is paused. It runs through the current engine-beacon implementation, so a beacon upgrade could change or remove it. A simulated holder `claim(2)` on the public engine returned 9.477843.

**Blocked until someone resolves (136 positions, 1,074.20 vTEST maximum).** These positions can never be claimed until each of their unresolved legs is resolved:

- every open position on the Tokyo, Cannes, New York, Lisbon, HackMoney, Internet Pulse, Culture Club, Bengaluru, Singapore, Dubai, ETH Mumbai and praxxandraxxclub engines
- Mumbai positions 7, 8, 10, 12, 16–19 and 21, which are waiting on Mumbai events 6 and/or 7

**Holders.** The 158 open positions are held by 13 addresses:

- the operator: 3 positions, including Mumbai 22
- `0x0345…34A0`, the ENS owner: 1 position (Mumbai 2)
- `0x860e…3d2`, a team test wallet and ENS delegate: 7 positions, including praxxandraxxclub position 1
- 10 demo-trader addresses: 147 positions. **Verified 16 November 2026:** all 10 match the deterministic demo-trader derivation in `packages/protocol-client/scripts/seed-activity.mjs` (checked locally; no key printed). So every open position is held by the team or its seeded demo wallets. No outside user holds an open legacy position.

On this evidence, no outside user appears to hold an open position. That conclusion is an inference from repo records, not an on-chain fact.

## Unresolved events past close (91) and who can resolve them

| Engine | Unresolved events (closesAt UTC) | Resolver of record | Open positions depending | Who can settle |
| --- | --- | --- | --- | --- |
| Mumbai `0xe527…4338` | 6, 7 (2026-11-08 12:00) | operator EOA | 4 on event 6, 6 on event 7 | Operator via `resolve` (as resolver) or `closeAndResolve` (as owner) |
| Mumbai `0xe527…4338` | 3 (2026-11-06 13:29) | SquadVoteResolver | 0 | **Anyone** via `SquadVoteResolver.finalize`, which forces Void (simulated: returns 2). The operator can also use `closeAndResolve` with any outcome. |
| Tokyo, Cannes, New York, Lisbon | 0–7 each (2026-11-09 06:33:12) | operator EOA | 0–4 per event | Operator (`resolve` or `closeAndResolve`) |
| HackMoney | 0–7 (2026-11-09 06:55:12) | operator EOA | 0–5 per event | Operator |
| Internet Pulse | 0–7 (2026-11-08 00:00) | operator EOA | 0–3 per event | Operator |
| Culture Club | 0–6 (2026-11-08 00:00); slot 7 undefined | operator EOA | 0–2 per event | Operator |
| Bengaluru, Singapore, Dubai | 0–7 each (2026-11-09 12:00) | operator EOA | 0–4 per event | Operator |
| ETH Mumbai | 0–7 (2026-11-09 12:00) | operator EOA | 4–11 per event | Operator |
| praxxandraxxclub `0x0C41…b292` | 0 (2026-11-06 21:41:31) | SquadVoteResolver | 1 (position 1, held by `0x860e…3d2`) | **Anyone** via `finalize`, which forces Void (simulated: returns 2). The engine owner `0x0345…34A0` can use `closeAndResolve`; the operator cannot. |

In summary, 89 of the 91 events have the operator EOA as resolver and depend on the operator key: 87 on the twelve squad engines listed above, plus Mumbai events 6 and 7. The other two, Mumbai event 3 and praxxandraxxclub event 0, are vote-resolver events that anyone can already finalize to Void. Their engine owners can also override with `closeAndResolve` before that happens. A number of unresolved events have no open position depending on them, and are listed per event in the JSON under `unresolvedPastCloseEvents`. Resolution is final and irreversible (`resolve` and `closeAndResolve` both set `resolved = true`).

## In-progress votes (SquadVoteResolver `0x4b76…70B8`)

| Engine / event | Opened block | Proposer | Electorate | Phase | Proposal window ended | State at snapshot |
| --- | --- | --- | --- | --- | --- | --- |
| Mumbai / 3 | 12076273 | `0x0345…34A0` | 3 | Open, no proposal | 2026-11-06 13:39:48 UTC | Event unresolved. `finalize` is callable by anyone now and would resolve the event as **Void** (path 0). |
| Mumbai / 4 | 12077016 | `0x0345…34A0` | 3 | Open, no proposal | 2026-11-06 16:11:48 UTC | Event already resolved **Yes** by owner `closeAndResolve`. The vote record is stale: `finalizable()` returns `(true, 2)` but `finalize` reverts with `InvalidEvent(4)` (simulated). It stays Open forever and is harmless. |
| praxxandraxxclub / 0 | 12079026 | `0x0345…34A0` | 3 | Open, no proposal | 2026-11-06 21:51:31 UTC | Event unresolved. `finalize` is callable by anyone now and would resolve it as **Void**. |

- There are no Proposed, Challenged, VoteCast or Finalized events in the log history.
- **ENS outcome imports.** Two ENS names are registered on the resolver: `mumbai.vertigo-mumbai-2026.eth` and `ens-demo.vertigo-mumbai-2026.eth`, the second bound to praxxandraxxclub. There are no `ProposedFromEns` events. Every proposal window ended on 6 November, so no ENS import can succeed now. The ENS text records themselves were not read.

## Owner-controlled operations a retirement would touch

All addresses were read on-chain at the snapshot. "Operator" is `0xcF320dF356A9EA972Acb29DC5c6C5B032c5a6a5E`, which equals the manifest `operator` and `upgradeOwner`. For every admin contract listed, the only `OwnershipTransferred` event is the one at construction. Ownership has never moved.

| Contract | Address | Controller (on-chain) | Retirement-relevant operations |
| --- | --- | --- | --- |
| Engine beacon (UpgradeableBeacon) | `0xD610…D298` | operator (`owner()`) | `upgradeTo`: changes the code of all 14 engines at once, including `claim`. Current implementation `0x88abdE07ACFBd32181e0022A65EC08b85888324a` (matches the manifest). |
| Positions beacon (UpgradeableBeacon) | `0x7349…a4A` | operator | `upgradeTo` for all 14 positions NFTs. Current implementation `0x9ecba35B39Fa051B56d67ED3Df3fb52fE9ed9270` (matches `sell.positionsImplementation`). |
| Each engine, ×13 | see table | operator (`owner()`, set at initialize; the engine has no ownership-transfer function) | `closeAndResolve`, `withdrawExcess` (only above `reservedUsdc`; simulated OK), `setVenue`, `defineEvent` (only for undefined slots), `enableGradedTargets` (already used). |
| praxxandraxxclub engine | `0x0C41…b292` | `0x034501cA001DcD286D9705AdaFbA21416c7734A0` | Same set of functions, but only this owner can call them. Its code still follows the operator-owned beacon. |
| Event resolver role | per event | operator for 101 of 104 defined events; SquadVoteResolver for Mumbai 3 and 4 and praxxandraxxclub 0 | `resolve(eventId, outcome)` after `closesAt` |
| VertigoFactory (UUPS) | `0xc359…AF8F` | operator | `upgradeToAndCall`, `transferOwnership`, `createPublicEngine`. `createSquad` is open to anyone. Implementation `0x99d183fe0e8259c53641e37ce58e9314dfcd02b2`. |
| VertigoRegistry (UUPS) | `0x3E49…3007` | operator (also an admin of every engine through `isAdmin`) | Upgrade; member, invite and parlay admin; `setEventText`. Implementation `0xe22899caa304ec2d2b4ac0946622bf55dc597598`. |
| CapacityGate (UUPS) | `0xE6BE…1446` | owner: operator. Signer: `0x38BCD55282726c1f85579484C546a37e12dd9e8a` (B's API voucher signer, matches manifest `capacitySigner`). Registrar: factory = true. | `setPaused` (currently false), `rotateSigner`, `setRegistrar`, `registerEngine`, upgrade. Pausing blocks new buys on both venues; it does not block `claim`. Implementation `0xa18e154ffb53e98fbe33640942788f567dfb9258`. |
| SquadVoteResolver (UUPS) | `0x4b76…70B8` | operator | Upgrade only. No function lets the owner choose an outcome; `finalize` is permissionless. Implementation `0x65a96d6a55b891ce95dd1da3f5f82c49c9d1dad0` (v2, matches the manifest). |
| VertigoUniswapHook | `0xDeC8…E888` | operator | `setRouter`, `registerEngine`, `transferOwnership`. Trusted routers: `0x3A9D48AB…F98b` (Universal Router) and `0x7E4f6c5e…43f3` (`UNIVERSAL_ROUTER_212` in `script/DeployUniswapVenue.s.sol`); both currently true. 13 engines registered. PoolManager `0xE03A…3543`. |
| Aqua (1inch) | router `0xf24f…79b0`, registry `0x1111…a90a` | each engine is the maker of its own shipped strategy | Each engine shipped one strategy with 0 collateral and `type(uint248).max` position-token amount. Docking was not evaluated. |

**Signer history.** The gate signer was rotated five times:

1. Block 12071972: to `0x38BC…9e8a`.
2. Block 12078064: briefly to `0xd8FA3a75B537406ea0478E663c7be3802655dD8a`.
3. Block 12078074: back to `0x38BC…9e8a`.
4. Block 12078088: to `0xd8FA…dD8a` again.
5. Block 12078095: back to `0x38BC…9e8a`.

The manifest `demoActivity` note describes this as a script key used for seeding. The current signer is B's API key.

**Key custody.** A single EOA, the operator, controls:

- the upgrade rights of all four UUPS proxies and both beacons
- owner functions on 13 engines and on the hook
- the resolver role for 101 of 104 defined events

Separately, `0x0345…34A0` controls the praxxandraxxclub engine, and B's backend key is the gate signer. No multisig or timelock is in place. `CLAUDE.md` lists a multisig for upgrade keys as later work.

## What D08 must decide

1. **Resolve or void the 91 unresolved events.**
   - For the 89 operator-resolvable events, decide the outcome policy (a real outcome, or Void via `closeAndResolve(id, 2)`) and who signs.
   - For the two vote-resolver events that anyone can now finalize to Void, decide whether to finalize them, or to let the engine owner override with `closeAndResolve` first. Mumbai 3 is operator-owned; praxxandraxxclub 0 needs `0x0345…34A0`.
   - Until resolution, 136 positions (1,074.20 vTEST maximum) cannot be claimed.
2. **Keep the claim path.** Decide whether `claim` stays available indefinitely, and freeze the engine beacon, or set a deadline after which unclaimed funds may be withdrawn. Today, `withdrawExcess` cannot touch reserves, so an upgrade would be the only way to reclaim reserves.
3. **Zero-payout and unclaimed reserves.** Three zero-payout positions and any claim nobody makes will keep reserve locked forever. Accept that, or plan an upgrade.
4. **Stop new activity explicitly.**
   - Nothing can trade now, because every defined event is closed. Owners could still reopen trading with `defineEvent` on the 8 undefined slots, and anyone can still call `factory.createSquad`.
   - Decide whether to pause the gate, set the hook's trusted routers to false, and/or leave venues as they are.
5. **Excess collateral.** About 102,873.55 vTEST sits above reserves (valueless test token). Decide whether to withdraw it (`withdrawExcess`, operator; praxxandraxxclub needs its owner) or leave it.
6. **Read-only explorer.** Decide whether to keep a read-only legacy explorer, or a static export of this inventory, for holders after the consumer app drops chain reads.
7. **Key custody.**
   - Decide whether to move beacon, UUPS, hook and engine-owner control to a multisig, or to renounce upgrades after final resolution. Renouncing would make the claim code permanent.
   - Decide what happens to the gate signer key once vouchers are no longer needed.
   - Engine ownership cannot be transferred without an upgrade, because the engine has no transfer function.
8. **Stale state to document.** The Mumbai event 4 vote record will stay Open, and `finalizable()` reports it as finalizable even though `finalize` reverts. Decide whether that needs a note or an upgrade.
9. **Coordination with B.** praxxandraxxclub is owned by `0x0345…34A0`, so B (or that key holder) must act for its event 0 and its excess.

## Uncertain or not inspected

- The 10 demo-trader holder addresses were verified against the seed script's derivation (see Holders).
- Aqua per-strategy state and docking were not evaluated.
- Uniswap v4 PoolManager pool state was not read. Pools hold no liquidity by design, because the hook rejects `addLiquidity`.
- ENS text records for event outcomes were not read. The import windows have lapsed, so they cannot affect state.
- Off-chain state was not inspected: B's API database, voucher logs and signer custody.
- The simulations ran at the snapshot block. Results can differ after any later state change.
