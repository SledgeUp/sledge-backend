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

`scripts/devnet-smoke.ts` runs a full Solana pool lifecycle on devnet through the adapter: fresh wallets with zero SOL, relayer-paid fees, automatic payout.

Package names keep the `@vertigo/` scope for now.

## Sledge repositories

| Repository | Role |
| --- | --- |
| **sledge-backend** (this) | API, ledger, economics, chain adapters |
| [sledge-frontend](https://github.com/SledgeUp/sledge-frontend) | Web app |
| [sledge-svm](https://github.com/SledgeUp/sledge-svm) | Solana program |
| [sledge-evm](https://github.com/SledgeUp/sledge-evm) | EVM contracts (Engineer B) |
| [vertigo-legacy](https://github.com/SledgeUp/vertigo-legacy) / [vertigo-archive](https://github.com/SledgeUp/vertigo-archive) | Frozen hackathon apps / full history |
