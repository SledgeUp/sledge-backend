# Restore runbook and rehearsal

Owner: A. Rehearsed 15 Dec 2026 against **staging** (read-only on staging; production untouched).

## What protects the data today

| Layer | State on 15 Dec |
|---|---|
| Supabase point-in-time recovery | **Off** (production and staging) |
| Supabase daily backups listed by the API | **None** for the production project |
| On-chain state (pools, parlays, positions, payouts) | Authoritative and independent of the database |
| Our own logical dumps | Manual only (this runbook). **No schedule exists yet.** |

The database holds groups, chat, drafts, receipts, the operations ledger and the payout ledger. Money lives on chain, so a lost database loses history and the ledger, not funds. The payout ledger can be rebuilt from chain history (`settlements` backfill), but groups, chat and drafts cannot.

## Take a dump (about 40 s for 17k rows)

Use Postgres 17 tools (Supabase runs 17.x; a local pg_dump 16 refuses).

```sh
docker run --rm postgres:17-alpine pg_dump "$MIGRATION_URL" --schema=consumer --format=plain --no-owner \
  | grep -v pg_attver > consumer-$(date -u +%Y%m%dT%H%M%SZ).sql
```

- Convert `sslmode=no-verify` in the URL to `sslmode=require` for libpq.
- Keep privileges in the dump. A dump made with `--no-privileges` restores without the runtime role's grants, and `pnpm migrate` does **not** re-apply them (it only runs unapplied migrations), so the API would fail on every query.
- Supabase adds a `pg_attver` column option that stock Postgres rejects; the `grep -v` removes it.

## Restore

1. Create a Postgres 17 database. Create the roles first: `consumer_runtime` (with login), `anon`, `authenticated`, `service_role`.
2. `psql -v ON_ERROR_STOP=1 -f consumer-….sql` (1 s for 3 MB).
3. Verify, in this order:
   - `pnpm migrate` against it prints "Consumer migrations applied" (every checksum matches the manifest, 20 migrations).
   - Row counts per table equal the source (rehearsal: 78 tables, 17,408 rows, identical except `keeper_runs`, which grew by 5 rows while the dump ran).
   - `has_table_privilege('consumer_runtime', 'consumer.market_pools', 'SELECT')` is true, `INSERT` on `settlement_records` is true, and `UPDATE` on `ops_audit` is **false**.
4. Point `CONSUMER_DATABASE_URL` (and the migration URL) at the restored database, redeploy the API, check `/health` shows the keeper running.
5. After a restore, the keeper reconciles from chain: unsynced operations are recorded and payouts continue. Tell groups that chat or drafts after the dump time are lost.

## Rehearsal result

| Check | Result |
|---|---|
| Dump of staging `consumer` schema | 3.1 MB, 41 s |
| Restore into empty Postgres 17 | 1 s, no errors |
| Migrations validated | 20 of 20 |
| Row counts vs staging | identical (keeper_runs +5 from live churn) |
| Runtime grants | correct; `ops_audit` has no UPDATE |
| First attempt with `--no-privileges` | grants missing; documented above |

## Gaps to close

- Schedule the dump (a daily GitHub Action that stores an encrypted artifact, or Supabase Pro daily backups / PITR). Needs a decision and a secret, so not done.
- A production dump has not been taken; this rehearsal used staging.
- A full restore into a hosted project (not a local container) has not been rehearsed.

## Retry and pause runbooks

See `docs/OPERATIONS_API.md`: `/ops/settlements/:id/retry` for a payout held up by Solana, `/ops/networks/:network/controls` to pause new entries, and the audit log of both.
