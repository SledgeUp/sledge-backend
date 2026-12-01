# Sledge consumer

The chain-neutral Sledge app: friend groups, rooms, teams and invites; native pari-mutuel pools and team competitions; collaborative parlays; receipts and recovery. Money moves through chain adapters behind shared ports. The Solana adapter is built on the [Sledge program](https://github.com/SledgeUp/sledge-svm), and the Base adapter (escrow plus Overtime parlays) follows the C0 architecture in `docs/consumer/engineer-a/c0/`.

| Package | Owner | What it is |
| --- | --- | --- |
| `packages/consumer-web` | B | Next.js 16 app on port 3200 and the composition root that mounts the API under `/api/v1` |
| `packages/consumer-api` | B (A owns the economics, ledger, chain and venue modules) | Hono API, PostgreSQL migrations, social access ports, practice adapters |
| `packages/consumer-contracts` | B | Shared Zod schemas, types and the browser API client |
| `docs/consumer/` | A + B | Team plan, shared contract, decision log (D01–D08), checklist, Engineer A C0 (economics, venues, architecture, fixtures) and Engineer B B1–B3 guides |

```sh
pnpm install --frozen-lockfile
pnpm --filter @vertigo/consumer-api migrate    # needs CONSUMER_MIGRATION_DATABASE_URL
pnpm dev                                       # http://127.0.0.1:3200
pnpm check                                     # typecheck + API tests + production build
```

Environment variables and Supabase setup are in `docs/consumer/engineer-b/B1_IMPLEMENTATION.md`.

## Sledge pools on Solana (hackathon slice)

Groups can run **pari-mutuel Yes/No pools settled by the [Sledge program](https://github.com/SledgeUp/sledge-protocol)**:
- create a pool;
- friends stake test USDC from Phantom, Solflare or any Wallet Standard wallet;
- the host proposes the result, and friends get an objection window;
- the keeper finalizes and pays winners automatically.

Nobody needs SOL: a relayer pays fees and rent, and a first stake mints 50 test USDC in the same transaction. Every pool also works as a **Blink** (`/pool/<address>`, `/actions.json`), so it can be staked straight from a group chat or X.

How it fits:
- **API (A, `consumer-api/src/markets`):** mounted through `mountEconomics`. It authorizes every request through B's `socialAccess` ports (`group.read`, `market.publish`, `market.commit`, `authorizeWallet`).
- **Chain is authoritative for money.** `market_pools` and `market_receipts` (migration `markets_0001`) hold group scoping and chain-verified receipts. Stake receipts are read from the program's `Staked` event, never from the client.
- **Wallets:** sign-in is Sign in with Solana through Supabase Web3. Wallet linking uses a new `solanaProof` adapter (ed25519), routed by `chainProof` next to the Base adapter.
- **Keeper:** runs on the existing `POST /api/v1/internal/jobs/drain` (`drainJobs`).

Run it locally with no hosted services:

```sh
supabase start -x studio,imgproxy,vector,logflare,edge-runtime,realtime,storage-api,supavisor,mailpit
# create the runtime role, then migrate (see B1 guide); site URL is http://localhost:3200
solana-test-validator --reset --upgradeable-program 6r2eQFQed2DD9PzfgQ3cf5SUkQC5JS4tsfgLw1xkaQR3 ../sledge-protocol/target/deploy/sledge.so $(solana address)
# bootstrap the test-USDC mint and config with sledge-app/scripts/bootstrap.ts, then fill packages/consumer-web/.env.local
pnpm dev                      # open http://localhost:3200 (Supabase rejects 127.0.0.1 in Sign in with Solana)
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node scripts/e2e-solana-pool.mjs
```

On localnet a **Local burner** wallet appears, for development and the browser test. It never appears on devnet.

## Where this came from

This repository was split out of `PrathmeshRanjan/vertigo` on 1 December 2026 with full history for these paths (46 commits by A and B). Related repositories in the SledgeUp organisation:

| Repository | Contents |
| --- | --- |
| [vertigo-legacy](https://github.com/SledgeUp/vertigo-legacy) | The frozen ETHGlobal Mumbai system: Solidity contracts, legacy web/API/admin, LOPMM |
| [vertigo-archive](https://github.com/SledgeUp/vertigo-archive) | An exact copy of the original repository (all 50 branches) plus every PR's description and reviews |
| [sledge-svm](https://github.com/SledgeUp/sledge-svm) / [sledge-app](https://github.com/SledgeUp/sledge-app) | The Solana program, plus the Solana relayer, Blinks and keeper |

Package names keep the `@vertigo/` scope for now, so imports did not change in the move. Renaming them to `@sledge/` is a follow-up.
