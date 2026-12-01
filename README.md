# Sledge consumer

The chain-neutral Sledge app: friend groups, rooms, teams and invites; native pari-mutuel pools and team competitions; collaborative parlays; receipts and recovery. Money moves through chain adapters behind shared ports. The Solana adapter is built on the [Sledge program](https://github.com/SledgeUp/sledge-protocol), and the Base adapter (escrow plus Overtime parlays) follows the C0 architecture in `docs/consumer/engineer-a/c0/`.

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

## Where this came from

This repository was split out of `PrathmeshRanjan/vertigo` on 1 December 2026 with full history for these paths (46 commits by A and B). Related repositories in the SledgeUp organisation:

| Repository | Contents |
| --- | --- |
| [vertigo-legacy](https://github.com/SledgeUp/vertigo-legacy) | The frozen ETHGlobal Mumbai system: Solidity contracts, legacy web/API/admin, LOPMM |
| [vertigo-archive](https://github.com/SledgeUp/vertigo-archive) | An exact copy of the original repository (all 50 branches) plus every PR's description and reviews |
| [sledge-protocol](https://github.com/SledgeUp/sledge-protocol) / [sledge-app](https://github.com/SledgeUp/sledge-app) | The Solana program, plus the Solana relayer, Blinks and keeper |

Package names keep the `@vertigo/` scope for now, so imports did not change in the move. Renaming them to `@sledge/` is a follow-up.
