# C0 venues: where group parlays can execute

**Owner:** A · **Date:** 1 December 2026 · **Status:** research for the joint C0 freeze. Read-only only: no accounts, keys, wallets, transactions or orders. Raw probe responses, each with its URL and UTC time, are in [`venues/`](venues/).

## 1. Why a venue, and only for parlays

Vertigo runs **no matching engine** of its own. The venue has one job, executing group parlays. Pools and competitions don't use it at all.

| Product | Who pays the winners | Uses the venue? |
|---|---|---|
| Custom pool | The losing side (pari-mutuel: everyone's stake goes into one pot, so nobody is matched against anybody) | No |
| Competition | Entry fees plus prefunded sponsor money | No |
| Group parlay | The venue's liquidity pool, at fixed odds | **Yes** |

**Why we don't run parlays ourselves.** A fixed-odds parlay ("these three legs pay 6.2×") needs someone ready to pay if every leg wins. Running that ourselves leaves three options, and all three are out:
1. **Our own order book.** Every parlay is a unique combination, so almost nobody wants the exact opposite of a 4-leg slip and the book stays empty.
2. **Recruiting market makers.** Excluded from the MVP.
3. **Being the house.** It needs capital, a pricing model and carrying losses. That was the legacy LOPMM path (vTEST reserves); the founder dropped it on 22 November.

Overtime already provides a funded liquidity pool that takes the other side, odds from its data feeds, settlement through Chainlink, and a payout contract. So Vertigo carries **no betting exposure and needs no capital** for parlays.

**What we integrate (not the website).** We use Overtime's contracts and API from our own backend. Users never leave Vertigo or visit overtime.io.

| Overtime layer | What it is | Used by Vertigo? |
|---|---|---|
| overtime.io | Overtime's own front end for its users | No |
| V2 contracts on Base | `SportsAMMV2.trade()`, the liquidity pool, Chainlink settlement and payout to the ticket owner | **Yes**, called directly |
| Overtime API (approved key) | Games, markets, odds, quotes and the Merkle proofs `trade()` needs | **Yes**, from our backend |

A group parlay flows like this:
1. Legs come from the catalog we build from the API.
2. Our backend fetches a quote, and each payer approves the exact slip and their own contribution in Vertigo.
3. `trade()` is called from the user's own wallet (individual ticket) or from our vault (joint ticket, vault-owned).
4. Chainlink settles, Overtime pays the ticket owner, and for a joint ticket the vault splits the actual proceeds (J01–J05).

Pools, competitions, results and disputes for our own questions, the ledger, groups, drafts, consent and receipts all run on Vertigo's own engine.

**What Vertigo adds on top.** Overtime is a plain betting protocol. Vertigo adds the social layer:
- groups and collaborative drafting;
- each payer approving the exact slip and their own contribution;
- **joint ownership**: our vault buys one ticket and splits the actual payout (fixtures J01–J05);
- receipts and privacy;
- the link to pools and competitions.

**Demo versus funded:**
- **Closed pilot (test credits):** Overtime supplies the real game list and odds. Overtime on Base takes only real USDC, so pilot bets run on Overtime's Optimism Sepolia testnet if it has test markets there. Otherwise they are deterministic sandbox execution labelled `fixture`, or disabled.
- **Funded release (after approval):** real USDC bets on Base, either solo tickets from each user's own wallet or joint tickets through the vault.
- Either way, a parlay is reported as placed only if Overtime actually executed it.

**Trade-offs we accept:**
- an approved API key is needed;
- users pay Overtime's fees (2%, plus 3% on same-game parlays);
- prices are Overtime's, not ours;
- parlays can only use markets Overtime lists (custom questions stay in pools and competitions);
- if Overtime pauses, parlays stop while pools and competitions carry on.

## 2. Recommendation

**Overtime V2 on Base** is the strongest candidate, and the only one that satisfies all four constraints together:

1. **Users can actually reach it.** Its terms name the US and sanctioned countries, not India. Kalshi restricts India, and Polymarket is reported blocked there; from our India-based network every `*.polymarket.com` host returned DNS REFUSED. Pilot users are likely Indian cricket fans.
2. **Native parlays, permissionless contracts.** These are AMM parlays: cross-event, cross-sport and same-game, up to 20 legs on-chain, from 3 USD. They are bought in one synchronous `trade()` transaction with slippage bounds and no partial fills.
3. **Base and USDC.** The default collateral on Base is native USDC (on-chain read). That is the same chain as our native escrow (D06).
4. **Genuine joint ownership is technically possible.** `trade()` makes `msg.sender` the ticket owner, with no EOA, `tx.origin` or signature check. So our audited vault contract can buy and hold one ticket for several contributors, and claim the payout for them. I confirmed this myself in the verified Base source (§4).

**Blockers before C3 can be called done:**
- **API key (approval needed).** Overtime's market data, quotes and the Merkle proofs that `trade()` needs sit behind an approved API key. Its docs say keys go to teams showing "meaningful value", "not … experimental, hobbyist, or small personal projects". The founder or A must apply; we have not contacted Overtime.
- **Testnet is Optimism Sepolia, not Base Sepolia.** The adapter must take the chain as configuration. Whether test markets exist there is unknown until we have a key.
- **Terms and law.** Overtime's terms say nothing about an escrow pooling several users. That needs written confirmation from Overtime. Whether Vertigo may run a group-betting escrow for its users is a founder and legal question for the funded-release gate, not an engineering default.

If no key arrives in time, C3 ships as the plan already allows:
- collaborative drafts against the public Overtime game list;
- an honest execution-disabled state, or deterministic sandbox execution labelled as fixture;
- **no** claim that venue execution is live.

## 3. Capability summary

V = verified (probe, source or on-chain read) · D = documented, untested · U = unknown.

| | **Overtime V2** | Kalshi | Polymarket | Azuro | SX Bet | Limitless |
|---|---|---|---|---|---|---|
| Cricket + football | V: 11 cricket leagues (IPL, BBL, PSL, T20 WC, intl T20/ODI, CPL, MLC, Blast), 376 soccer. Open markets U (needs key) | V: 50 open cricket events, 1,810 football | D: about 92 cricket league codes (archived); open markets U | Paused | V: 0 active cricket; 50 soccer leagues | V: 0 cricket; 60 football matches |
| Native combos | V/D: AMM parlays, 20 legs on-chain, SGP | D/V: request-for-quote (RFQ) combos; 35 cricket legs live | D: RFQ, approved builders only | D: signed combos | D: RFQ, 10 legs | D: curated packs only, none for sale |
| Chain / collateral | V: **Base, native USDC** (also OP, Arbitrum) | USD account | Polygon, pUSD | Base WETH / Polygon USDT | SX Network | Base USDC |
| Test environment | V: Optimism Sepolia AMM deployed | V: demo env with cricket legs | By request (Polygon Amoy) | Paused | Toronto testnet | None |
| Contract can own a position | **V: yes, the `trade()` caller owns the ticket** | No: KYC'd members only | Only via builder's custodial omnibus wallet | U: ERC-1271 unverified | No: EOA only, EIP-1271 rejected | U |
| Integration access | Permissionless contracts; **API key by approval** | KYC account; API for own trading only | Builder program; combos need approval | Affiliate | API key; partner API by approval | Partner API |
| India | **Not named** in terms | Restricted (June 2026) | Reported blocked (May 2026); DNS refused here | Not named | Not named | Not named |

**Rejected for the MVP:**
- **Kalshi:** our app may not trade for users (Developer Agreement §3.2), and India is restricted.
- **Polymarket:** combos need approved-builder access, joint use means we become a custodial omnibus, it runs on Polygon, and India is blocked.
- **Azuro:** in an "operational pause" since 2 November 2026.
- **SX Bet:** no contract owners, omnibus model barred by its terms, no live cricket.
- **Limitless:** no cricket and no packs on sale.

## 4. Joint ownership on Overtime: how it would work

The following was checked in the verified source on Sourcify (Base 8453):
- SportsAMMV2 implementation `0x2F56B38A2c08E6F09A37f8C16e5d7873C2d4072e` (behind proxy `0x76923cDD…41a8`);
- Ticket mastercopy `0x73b8E0152f2E479dBfEc1569303430CD762Df54b`.

| Fact | Source |
|---|---|
| `trade(...)` passes `msg.sender` as the ticket owner | `SportsAMMV2.sol` L295–314 |
| Each ticket is a fresh clone; `ticketOwner` is set once in `initialize`, with no setter or transfer | `SportsAMMV2.sol` L691, `Ticket.sol` L106 |
| `handleTicketResolving(ticket, Exercise)` is callable by anyone; only other actions need a whitelisted role | `SportsAMMV2.sol` L465–472 |
| Payout goes to `ticket.ticketOwner()` | `SportsAMMV2.sol` L845 |
| No `tx.origin`, `isContract` or `onlyEOA` in the trade path | grep of the verified sources |
| A void leg sets that leg's odds to 1; a void leg in a same-game parlay refunds the whole ticket; unclaimed tickets can be expired by the owner role after 90 days | `Ticket.sol` L433–476, `SportsAMMV2.sol` L504 |

**Vault design** (contract to be written and audited before any live funds):
1. Each contributor approves the same intent terms digest (legs, maximum cost, minimum payout, expiry) and deposits USDC into the vault. This matches the architecture's `intent_reserve`.
2. When everyone has funded before expiry, an executor calls `vault.execute()`. The vault calls `SportsAMMV2.trade()` itself, using the approved quote with `_expectedQuote` and `_additionalSlippage` inside the bounds. The ticket is owned by the vault, since a ticket can't be transferred in later.
3. On revert or expiry, contributors withdraw in full. There are no partial fills on Overtime, so fixtures J02 and J06 only apply to other venues.
4. Anyone may trigger resolution, and the payout lands in the vault. The vault attributes it from ticket state (`resolved`, final payout), never from who called it, then pays each owner `floor(proceeds × used / total)` (fixtures J01, J03–J05). It must claim within 90 days.

**Individual tickets (fallback, non-custodial):** each user's own wallet calls `trade()`, so each owns a separate ticket with separate odds and payout. We record references only.

## 5. What this changes in the plan

- The catalog can start keyless from Overtime's public `/sports` and `/games-info`: leagues and games. Markets, odds and quotes need the key. Freshness and stale states follow the architecture doc. Prices are display-only until we hold an executable quote.
- `VenuePort` gets an Overtime adapter. Market data and proofs come from the API, `trade` calldata is prepared server-side for the user's wallet (individual) or the vault (joint), and tickets are read through the Manager (`getActiveTicketsPerUser`, `getResolvedTicketsPerUser`).
- Chain config must allow Base (live) and Optimism Sepolia (venue test). Our own escrow stays on Base Sepolia for testnet.
- Fees to show users: Overtime's protocol fee (2%; 1% `safeBoxFee` on-chain), plus an extra 3% on same-game parlays. An integrator share is possible through the `referrer` parameter (D02 revenue).

## 6. Questions to send (founder or A, once approved)

**Overtime:**
1. Will you issue an API key for a consumer social app whose escrow contract is the `trade()` caller and ticket owner?
2. Is one escrow buying for several users acceptable under your terms?
3. Do you serve users in India?
4. Are there Optimism Sepolia cricket and soccer test markets, and a test-collateral faucet? Any Base Sepolia plans?
5. Is the leg cap 15 (docs) or 20 (on-chain)?
6. How is the integrator fee share configured?

**Others, only if Overtime declines:**
- **Polymarket:** omnibus fractional ownership, combo approval criteria, custodial KYC duties.
- **Kalshi:** a current Developer Agreement or partner trading program.

## 7. Method and limits

- Two research passes on 1 December 2026, about 08:58–09:20 UTC, from official docs, terms, GitHub and verified contract source, plus unauthenticated public GETs.
- Polymarket could not be reached live from this network (DNS REFUSED, consistent with the reported Indian block). Its row uses archived copies of docs.polymarket.com from 3–30 November and its public GitHub, and is marked D or U accordingly. The Polymarket sample in `venues/` is an archive capture, not a live response.
- The Kalshi Developer Agreement copy read is dated 2023.
- Not verified:
  - open Overtime cricket markets and test markets (key needed);
  - Azuro signature logic;
  - SX position format;
  - Limitless pack contracts;
  - fee schedules beyond the published formulas.
