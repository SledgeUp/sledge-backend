# Sledge backend

The Sledge API and everything behind it: groups, rooms, teams and invites (B's social layer), sandbox economics (ledger, native pools, competitions, resolution, jobs), and the **chain adapters**. The SVM adapter (Sledge program on Solana) is live; the EVM adapter for Base is next. [sledge-frontend](https://github.com/SledgeUp/sledge-frontend) talks only to this API.

| Package | What it is |
| --- | --- |
| `packages/server` | HTTP server (Hono). CORS for the frontend origin; Supabase access tokens arrive as `Authorization: Bearer`; mounts the API at `/api/v1`, the Solana Actions (Blinks) at `/api/actions/pool/:address`, and a public chain read at `/api/public/pools/:address`. Runs on Node locally (`pnpm dev`, port 4000) and on Vercel (`api/index.ts`, `vercel.json` with a 5-minute job-drain cron) |
| `packages/consumer-api` | API routes and domain. Social access ports and migrations (B), `economics/` (A: ledger, pools, contests, resolution, jobs, Overtime venue port), `markets/` (A: Solana adapter, relayer, faucet, keeper), wallet proofs (Base EOA and Solana ed25519) |
| `packages/consumer-contracts` | Shared request/response schemas and the browser `request()` client. The frontend installs it as a git dependency pinned to a commit of this repo |
| `packages/prediction-core` | Pure payout rules (pools, competitions, joint positions). Reproduces all C0 fixtures |
| `docs/consumer/` | Team plan, shared contract, decision log, checklist, A's C0 and handoff, B's B1–B3 guides |
| `supabase/` | Local Supabase config (Auth with Solana and Ethereum Web3 sign-in, Postgres) |

```sh
pnpm install --frozen-lockfile
supabase start -x studio,imgproxy,vector,logflare,edge-runtime,realtime,storage-api,supavisor,mailpit
pnpm migrate                                   # CONSUMER_MIGRATION_DATABASE_URL (migration owner)
cp packages/server/.env.example packages/server/.env.local   # fill in values
pnpm dev                                       # http://localhost:4000
pnpm check                                     # typecheck + prediction-core, API and server tests
```

### Solana devnet

The program [`6r2eQFQ…kaQR3`](https://explorer.solana.com/address/6r2eQFQed2DD9PzfgQ3cf5SUkQC5JS4tsfgLw1xkaQR3?cluster=devnet) and the test USDC mint [`CLtCRJ2…wm2F`](https://explorer.solana.com/address/CLtCRJ2tAqnGaVZ1hoFbVVrHKZ77nNkp4RvMypvnwm2F?cluster=devnet) are live, and `.env.example` points at them.

```sh
RPC=https://api.devnet.solana.com pnpm bootstrap      # one-time per cluster: test-USDC mint + program config (re-run safe)
RPC=https://api.devnet.solana.com MINT=<mint> pnpm smoke:devnet
```

### Parlays

A parlay is a Sledge program contest with 2–10 Yes/No legs (the app cap; the program allows 32).
- **Leg text** lives in `consumer.market_parlay_legs`. The program stores `legs_hash`, computed by `parlayLegsHash` in consumer-contracts and shared with the frontend, which checks it.
- **Tickets** carry a pick for every leg. One person can buy a ticket alone, or up to five can co-own it, each funding a share. A solo ticket is a single signature: faucet top-up, `create_entry` and `fund_entry` in one transaction.
- **Modes:** "perfect" pays only tickets that hit every non-void leg, and refunds everyone if none does. "closest" pays the best score.
- **Results:** the resolver records live results per leg (`POST /parlays/:id/legs/:i/result`) and proposes them on-chain once every leg is set. The keeper finalizes, scores every ticket, settles fees or the sponsor refund, pays every owner and sweeps.
- **Routes** are in `packages/consumer-api/src/markets/parlays.ts`, and the pure payout maths in `parlay-math.ts`.

```sh
RPC=https://api.devnet.solana.com MINT=<mint> pnpm smoke:parlay
```

`pnpm smoke:parlay` covers both outcomes. On parlay 1, a co-owned perfect ticket wins and its owners split the pot 12/8. On parlay 2, nobody is perfect, so everyone is refunded.

`pnpm smoke:devnet` runs a full pool lifecycle on devnet through the adapter. Fresh wallets with zero SOL create a pool and stake both sides; the relayer pays the fees and the first stake mints test USDC. The creator proposes, and the keeper finalizes and pays out. Both scripts read `RELAYER_KEYPAIR` (default `~/.config/sledge/relayer.json`); `bootstrap` also reads `ADMIN_KEYPAIR` (default `~/.config/solana/id.json`).

Package names keep the `@vertigo/` scope for now.

## Sledge repositories

| Repository | Role |
| --- | --- |
| **sledge-backend** (this) | API, ledger, economics, chain adapters |
| [sledge-frontend](https://github.com/SledgeUp/sledge-frontend) | Web app |
| [sledge-svm](https://github.com/SledgeUp/sledge-svm) | Solana program |
| [sledge-evm](https://github.com/SledgeUp/sledge-evm) | EVM contracts (Engineer B) |
| [vertigo-legacy](https://github.com/SledgeUp/vertigo-legacy) / [vertigo-archive](https://github.com/SledgeUp/vertigo-archive) | Frozen hackathon apps / full history |
