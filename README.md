# Sledge backend

The Hono API behind Sledge on **Solana devnet with test USDC**. It handles group access and chat, embedded watch-alongs, wallet linking, fee sponsorship and test-token funding, verified receipts, official football results and settlement jobs.

[Try Sledge](https://sledge.live/app) · [User Guide](https://sledgeup.mintlify.site/guide/first-prediction) · [Technical Docs](https://sledgeup.mintlify.site/technical/api) · [Technical walkthrough](https://gist.github.com/ManiBAJPAI22/37969499448b5dad114098309824e5bb) · [Program on Solana Explorer](https://explorer.solana.com/address/6r2eQFQed2DD9PzfgQ3cf5SUkQC5JS4tsfgLw1xkaQR3?cluster=devnet) · [API health](https://sledge-api.vercel.app/api/v1/health)

The frontend submits wallet-authorized transactions through Solana Wallet Standard. The backend verifies the signed wallet-link challenge and rereads confirmed transactions before recording receipts or stake history. Helius provides RPC access. Supabase provides Auth, Postgres and the scheduled job that checks official results and drives permissionless settlement.

- **One ticket, two owners.** Two rehearsal wallets funded a 10 test USDC ticket that hit all three picks. It was the only funded ticket and each owner received 5. [Host payout](https://explorer.solana.com/tx/5dksbeNRceVwMHEeCpM5a7PTdno2bCiqH4JgRyLFwpKnjuz92mXxMv62TgoCaPcHdoYGjyxG9KpBTBztMJcptbrW?cluster=devnet) · [Friend payout](https://explorer.solana.com/tx/3ndaAfkivuUg1jKWmDie7HTpDTt76bhbJrbCDu7vuNCwsWkJcrW1UEWDAHFpNX6q7WRfKrsxEbPv43DoD8v2qEWw?cluster=devnet)
- **Custom pool.** Two wallets backed opposite sides with 5 each. The creator proposed Yes and the keeper paid 10 test USDC to the winning wallet. [Pool payout](https://explorer.solana.com/tx/58UVBy8oWbcwPBcjYmMvyn1sANccGQ8QdNzqXmAkTRACXSiA4XmeUYBa8HHKTtLNas2Wu92gVK2GBLJxkQGWiAgN?cluster=devnet)
- **Official football data.** The Feyenoord proposal includes a SHA-256 evidence hash in its Solana transaction memo. [Proposal](https://explorer.solana.com/tx/9XB3UFH2wuNoZYdVfVh2tYdt9pku14279Y4SKC1WY7g3Y1xe3F3P5VGyPcf6nCH8Z1jz7oPygHah5wjJpCp1vst?cluster=devnet)

The current web app presents public markets in Explore, group work in the sidebar, confirmed entries in My Predictions, and actionable notices in Activity. These views use the existing API, receipt and settlement endpoints. [App tour](https://sledgeup.mintlify.site/guide/app-tour) · [Frontend](https://github.com/SledgeUp/sledge-frontend)

## Code map

| Package | What it is |
| --- | --- |
| `packages/server` | HTTP server (Hono). CORS for the frontend origin; Supabase access tokens arrive as `Authorization: Bearer`; mounts the API at `/api/v1`, the Solana Actions (Blinks) at `/api/actions/pool/:address`, and a public chain read at `/api/public/pools/:address`. Runs on Node locally (`pnpm dev`, port 4000) and on Vercel as one bundled function (`src/vercel.ts`, built by `scripts/build-vercel.mjs`; Supabase Cron drives the keeper, see Hosting) |
| `packages/consumer-api` | API routes and domain. Group access and migrations, sandbox economics, the Solana market adapter, resolution, relayer, faucet, keeper, and wallet proofs |
| `packages/consumer-contracts` | Shared request/response schemas and the browser `request()` client. The frontend installs it as a git dependency pinned to a commit of this repo |
| `packages/prediction-core` | Pure payout rules (pools, competitions, joint positions). Reproduces all C0 fixtures |
| `docs/consumer/` | Team plan, shared contract, decision log, checklist, A's C0 and handoff, B's B1–B3 guides |
| `supabase/` | Local Supabase config (Sign in with Solana and Postgres) |

```sh
pnpm install --frozen-lockfile
supabase start -x studio,imgproxy,vector,logflare,edge-runtime,realtime,storage-api,supavisor,mailpit
pnpm migrate                                   # CONSUMER_MIGRATION_DATABASE_URL (migration owner)
cp packages/server/.env.example packages/server/.env.local   # fill in values
pnpm dev                                       # http://localhost:4000
pnpm check                                     # typecheck + prediction-core, API and server tests
```

For support, moderation, pilot analytics and account data export configuration, see [B4 implementation](docs/consumer/engineer-b/B4_IMPLEMENTATION.md) and the [session handoff](docs/consumer/SESSION_HANDOFF.md).

### Solana devnet

The program [`6r2eQFQ…kaQR3`](https://explorer.solana.com/address/6r2eQFQed2DD9PzfgQ3cf5SUkQC5JS4tsfgLw1xkaQR3?cluster=devnet) and the test USDC mint [`CLtCRJ2…wm2F`](https://explorer.solana.com/address/CLtCRJ2tAqnGaVZ1hoFbVVrHKZ77nNkp4RvMypvnwm2F?cluster=devnet) are live, and `.env.example` points at them.

```sh
RPC=https://api.devnet.solana.com pnpm bootstrap      # one-time per cluster: test-USDC mint + program config (re-run safe)
RPC=https://api.devnet.solana.com MINT=<mint> pnpm smoke:devnet
```

### Live match rooms, Explore and stats

**Live rooms.** Each room replays a real past match, labelled "Replay":
- Cricket: the 2024 T20 World Cup final, from [Cricsheet](https://cricsheet.org) ball-by-ball data (ODC-BY).
- Football: the 2022 FIFA World Cup final, from [StatsBomb Open Data](https://github.com/statsbomb/open-data).

**Automatic micro-pools.** The keeper opens a Solana micro-pool per over ("10+ runs in over 17?") or per 10-minute window ("Goal between 20′ and 30′?"). It proposes each result from the match data; the usual objection window and arbiter apply, then the pool keeper pays out. These pools live in the public **Sledge Live** group (system user, seeded by migration `live_0001`), and the relayer is both creator and resolver.
- Fixtures are compact derived files in `packages/consumer-api/src/live/fixtures`, rebuilt with `scripts/build-live-fixtures.ts`.
- `CRICKETDATA_API_KEY` (optional) adds live cricket scores from [CricketData.org](https://cricketdata.org) to Explore.

**Public routes, signed out:**
- `GET /api/v1/explore`: live rooms, plus open pools and parlays from public groups.
- `GET /api/v1/live/:id`: a match room with its micro-pools.
- `GET /api/v1/stats`: wallets, groups, pools, parlays, volume, paid out, and the relayer's SOL balance.

**Relayer guard:**
- The faucet mints a flat 50 test USDC, only when a wallet can't cover its stake, at most 3 times per wallet per day.
- The Blink POST is rate-limited per wallet and per IP; stake and ticket routes are rate-limited per user.
- `/health` and `/stats` flag the relayer when it drops below `RELAYER_MIN_SOL`.

```sh
# Local: drive the keeper every 5 s and start replays (30 s per over, 3 s per minute)
LIVE_TICK_SECONDS=5 pnpm dev
API=http://localhost:4000 CONSUMER_JOB_SECRET=... pnpm live:start cricket --over-seconds 30 --start 30
API=http://localhost:4000 CONSUMER_JOB_SECRET=... pnpm live:start football --seconds-per-minute 3 --start 15
```

Set `CONSUMER_ENVIRONMENT=testnet` (and the same on the frontend) to run Solana markets only, without B's sandbox practice features.

### Group live streams

A group owner or host goes live from the browser, using their camera or screen through LiveKit WebRTC.
- **Quick bets.** The host fires bets during the stream: short Solana pools, 1–5 minutes, linked to the stream. The host resolves them on stream; the objection window and arbiter apply as usual.
- **Viewers.** Anyone can watch a public group's stream signed out. Signed-in viewers can also chat and react. The host can remove someone, who is then refused a room token.
- **`GET /streams/:id`** returns viewers, the current and recent bets, a leaderboard and win events.
- **Explore** lists live streams from public groups.
- **Configuration.** Set `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`. Without them, streams are off.
- **Local dev server:** `docker run --rm -p 7880:7880 -p 7881:7881 -p 7882:7882/udp livekit/livekit-server:v1.13.11 --dev --bind 0.0.0.0 --node-ip 127.0.0.1`, with `devkey` / `secret`.

### Group chat

Each group has Discord-style text channels: `#general` (the whole group) and one channel per group room.
- **Messages.** `GET /groups/:id/messages?roomId=&after=` returns the newest 50, or only messages after a cursor so clients can poll cheaply. Recently removed ids come back too. `POST /groups/:id/messages` takes `{ body, roomId }` (up to 500 characters).
- **Who can do what.** Members post. Anyone signed in can read a public group, while private groups stay hidden from outsiders. Authors remove their own messages, and owners and hosts remove any (`POST /messages/:id/remove`).
- **Limits.** At most 5 messages per 10 seconds, and 600 per hour.
- **Sledge cards.** When a pool or parlay is confirmed or a host goes live, Sledge posts a card into the channel, in the same transaction. The keeper posts a result card when an announced pool settles. Each card posts once. Cards carry a snapshot only; clients take live odds from the group's pool list, so reading chat never touches the chain.
- **Rail badges.** `GET /chat/heads` returns, for each of my groups, the newest message number and whether someone is live.
- **Deploying.** Run `pnpm migrate` (`chat_0001_group_messages`) before deploying the server, because pool receipts now write cards.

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

**Hosting (Vercel + Supabase).** The server deploys as a Vercel project with root directory `packages/server`; the frontend is its own Vercel project.

1. In the Supabase project, create the runtime role (`CREATE ROLE consumer_runtime LOGIN PASSWORD '…'`) and enable Web3 (Solana) sign-in. Set the Site URL to the app origin, and add `<app>/` and `<app>/auth/callback` to the redirect URLs.
2. Run `pnpm migrate` as the database owner **before** deploying the server.
3. Set the server env from `packages/server/.env.example`. `CONSUMER_DATABASE_URL` is the runtime role through the transaction pooler (port 6543), and `FRONTEND_ORIGIN` is the app's exact origin. When set to either production hostname (`https://sledge.live` or `https://sledgeup.vercel.app`), the API permits both exact origins for browser requests, including authenticated writes. Local and staging deployments use only their configured origin. Set the approved app callback URLs in Supabase as well.
4. Schedule the keeper. Vercel only runs the server on request, so Supabase Cron calls the job drain. The secret stays in Supabase Vault.

```sh
CONSUMER_MIGRATION_DATABASE_URL=<owner> API=https://<api> CONSUMER_JOB_SECRET=<secret> pnpm keeper:schedule
```

## Sledge repositories

| Repository | Role |
| --- | --- |
| [Frontend](https://github.com/SledgeUp/sledge-frontend) | Groups, match rooms, pools, parlays and watch-alongs |
| [Backend](https://github.com/SledgeUp/sledge-backend) | API, receipt verification, sponsored fees, resolution and settlement jobs |
| [Solana program](https://github.com/SledgeUp/sledge-svm) | On-chain vaults, stakes, funding, scoring and payouts |
