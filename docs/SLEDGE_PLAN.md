# Sledge plan: one product, chain adapters

**Date:** 1 December 2026 · **For:** both founders (A and B) · **Status:** proposal; approve or change it in review.

Vertigo is now **Sledge**. Everything moved into the SledgeUp organisation. Sledge is **one product**: the consumer app stays chain-neutral, and money moves through **chain adapters** behind the ports already defined in `SHARED_CONTRACT.md` and A's C0 architecture (D06). Solana is the first adapter, because of the hackathon. Base follows straight after.

## 1. Where everything lives

| Repository | Visibility | What it holds | Owner |
| --- | --- | --- | --- |
| `sledge-consumer` | private | The chain-neutral app (`consumer-web`, `consumer-api`, `consumer-contracts`) and every team doc (plans, D01–D08, checklist, A's C0, B's B1–B3), with history | B (app); A (economics, ledger, chain and venue modules) |
| `sledge-protocol` | public | The Solana program: pools, live micro-pools, team competitions; 20 tests; C0 fixture parity | A |
| `sledge-app` | public | Solana server side: SDK, gasless relayer and faucet, Blinks, keeper | A |
| `vertigo-legacy` | private | The frozen ETHGlobal Mumbai system (LOPMM on Sepolia, legacy web/API/admin) and the D08 inventories, with history | A + B |
| `vertigo-archive` | private | An exact copy of `PrathmeshRanjan/vertigo` (all 50 branches) plus every PR description and review (#1–#51) | read-only |
| `sledge-evm` (to create) | private | Base contracts: the escrow from C0 (`VertigoEscrow`, to be renamed) and the joint-ticket vault | A |

The original `PrathmeshRanjan/vertigo` should be **frozen** (archived, read-only) once PR #46 lands, so the two copies cannot drift. Production for the legacy apps still deploys from it until we move or retire those apps (D08).

## 2. Product (unchanged, approved 22–23 Nov)

- Participant-funded **pari-mutuel Yes/No pools**: no house, no market maker.
- **Team competitions** on a common question set.
- **Collaborative parlays** executed on an external venue.
- Groups, rooms, teams, invites, drafts, consent, receipts and privacy are chain-neutral, and B has already built them (B1–B3).

## 3. Track 1: Solana (now until the hackathon closes, Tue 8 Dec 4pm ET)

**Done (A):**
- The program: 23 instructions, 20 tests, and every C0 pool, estimate and competition fixture reproduced exactly.
- The server side, verified end to end on a local validator:
  - gasless create and stake, with the first stake minting 50 test USDC;
  - a pool Blink with a live card;
  - a keeper that finalizes and pays winners automatically.

**Where the hackathon UI lives.** Recommendation: build it **in `sledge-consumer`** as the Solana adapter, which is what "one Sledge" means.
- B's groups, rooms, teams, practice journeys and slips become the real UI.
- `consumer-api`'s practice adapters gain a Solana-backed environment.
- `sledge-app`'s relayer, Blinks and keeper move into `consumer-web` as route handlers (same Next 16).
- The submission then says what we added during the hackathon (the Solana program, adapter, Blinks, gasless flow, live pools and on-chain competitions) and lists B1–B3 as prior work. The rules allow this.
- **Fallback if that is too slow:** keep the UI in `sledge-app` and port B's components into it.

**Work split:**

| Day (IST) | A | B |
| --- | --- | --- |
| Tue 1 Dec | ✅ Program, server side and local end-to-end run. Port to SledgeUp. | Accept the org invite; review this plan |
| Wed 2 Dec | Devnet deploy and bootstrap (needs devnet SOL). Solana `ChainPort` adapter in `consumer-api` (create/stake/claim prepared actions, observation from chain) | Solana sign-in (`signInWithWeb3({chain:"solana"})`) and a `solanaProof` `WalletProofAdapter` (ed25519); Phantom and Solflare connect |
| Thu 3 Dec | Move relayer, faucet and Blinks into `consumer-web`; sponsored transactions for the wallet layer | Pool create and stake screens wired to prepared actions; receipts with explorer links |
| Fri 4 Dec | Live micro-pool keeper (sports data); competition prepared actions | Live match room; team competition funding (each member pays their share) |
| Sat 5 Dec | Run real pools on the weekend's fixtures; bug bash | Mobile polish; onboarding in under 60 s; recruit friend groups |
| Sun 6 Dec | README, architecture, traction stats; submit early | 2–3 min demo video |
| 7–8 Dec | Keep pools running, fixes, final edit by 8 Dec 12:00 ET | Same |

**Cut line:** competitions go first, then live auto-resolution becomes host resolution.

## 4. Track 2: Base / EVM (from Tue 9 Dec)

The C0 work carries over unchanged:
- the economics and fixtures;
- the Overtime V2 venue for parlays;
- the double-entry ledger;
- the Base escrow and the joint-ticket vault.

Proposed dates, replacing the 6 Dec MVP target (D07). B to confirm.

| Gate | Dates | A | B |
| --- | --- | --- | --- |
| C1 | 9–11 Dec | `prediction-core` (TypeScript, reproduces `c0-fixtures.json`), `market_*` migrations, sandbox grants, catalog, jobs | Replace practice adapters with A's read models; shared asset balances |
| C2 | 12–15 Dec | Native pools and competitions on the ledger; settlement and refunds; Base Sepolia escrow in `sledge-evm` | End-to-end pool and contest UI on real read models |
| C3 | 16–19 Dec | Overtime adapter (needs the API key): catalog, quotes, solo tickets, then the vault for joint tickets | Collaborative parlay integration with real quotes and receipts |
| C4 | 20–23 Dec | Concurrency, failure and reconciliation tests | Mobile, privacy, deployment and cohort setup |

Solana and Base then sit behind the same ports. One group can hold pools on either chain, and the UI shows which chain settles each one.

## 5. Decisions for the founders

1. **Hackathon UI location:** `sledge-consumer` (recommended) or `sledge-app`.
2. **Judging visibility:** make `sledge-consumer` public before submission, or submit with public `sledge-protocol` and `sledge-app` plus a demo and video only.
3. **Freeze `PrathmeshRanjan/vertigo`** after PR #46 merges (B, as owner).
4. **Legacy production:** move the Vercel deploy to `vertigo-legacy`, or retire the legacy apps under D08.
5. **Package scope:** rename `@vertigo/*` to `@sledge/*` after the hackathon.
6. **Overtime API key:** apply as Sledge, using the questions in `engineer-a/c0/C0_VENUES.md` §6.

## 6. Carried over

- PR #46 (legacy cleanup) is waiting for B's re-review. All four review points are addressed.
- The C0 interface freeze (B's sign-off) and D08 (legacy retirement) are still open.
- Real money stays out until legal review. That covers both chains, and Indian users in particular.
