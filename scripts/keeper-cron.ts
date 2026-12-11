/**
 * Schedules the keeper on a hosted Supabase project. On Vercel the server only runs when it gets a
 * request, so Supabase Cron (pg_cron + pg_net) calls the job drain every few seconds: live rooms
 * open and propose micro-pools, then the keeper finalizes and pays out. The job secret is kept in
 * Supabase Vault, never in the cron command. Safe to re-run; it replaces the existing job.
 *
 *   CONSUMER_MIGRATION_DATABASE_URL=... API=https://<api> CONSUMER_JOB_SECRET=... pnpm keeper:schedule
 *   KEEPER_INTERVAL="10 seconds" ...   (default "5 seconds"; pg_cron accepts 1-59 seconds or cron syntax)
 *   ... pnpm keeper:schedule --stop    (removes the job)
 *   ... pnpm keeper:schedule --stop-replays (keeps settlement running)
 *   ... pnpm keeper:schedule --replays (also restarts the cricket and football replay rooms
 *       every hour, so a live room is always open on Explore)
 */
import { postgres } from "../packages/consumer-api/src/db";

const JOB = "sledge-keeper";
const CLEANUP = "sledge-keeper-cleanup";
const SECRET = "sledge_job_secret";
// Hourly replay restarts; each run lasts just under an hour (40 overs x 88 s; ~125 min x 28 s).
const REPLAYS = [
  { job: "sledge-replay-cricket", schedule: "0 * * * *", body: { fixture: "cricsheet-1415755", overSeconds: 88 } },
  { job: "sledge-replay-football", schedule: "14 * * * *", body: { fixture: "statsbomb-3869685", secondsPerMinute: 28 } },
];

const url = process.env.CONSUMER_MIGRATION_DATABASE_URL;
if (!url)
  throw new Error(
    "CONSUMER_MIGRATION_DATABASE_URL (database owner) is required.",
  );
const stop = process.argv.includes("--stop");
const stopReplays = process.argv.includes("--stop-replays");
const db = postgres(url);
try {
  const names = stopReplays ? REPLAYS.map((r) => r.job) : [JOB, CLEANUP, ...REPLAYS.map((r) => r.job)];
  for (const name of names) {
    const removal = db.query("SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = $1", [name]);
    if (stopReplays) await removal;
    else await removal.catch(() => undefined);
  }
  if (stopReplays) {
    console.log("Replay restart jobs removed. Settlement keeper is still scheduled.");
  } else if (stop) {
    console.log(`Removed ${JOB}.`);
  } else {
    const api = new URL(process.env.API ?? "").origin;
    const secret = process.env.CONSUMER_JOB_SECRET;
    if (!secret) throw new Error("CONSUMER_JOB_SECRET is required.");
    const interval = process.env.KEEPER_INTERVAL ?? "5 seconds";
    await db.query("CREATE EXTENSION IF NOT EXISTS pg_cron");
    await db.query(
      "CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions",
    );
    const existing = await db.query<{ id: string }>(
      "SELECT id FROM vault.secrets WHERE name = $1",
      [SECRET],
    );
    if (existing.rows[0])
      await db.query("SELECT vault.update_secret($1, $2)", [
        existing.rows[0].id,
        secret,
      ]);
    else
      await db.query(
        "SELECT vault.create_secret($1, $2, 'Bearer token for the Sledge job drain')",
        [secret, SECRET],
      );
    // The URL is validated above, so it is safe to inline; the secret is read from Vault at run time.
    const call = `SELECT net.http_post(
      url := '${api}/api/v1/internal/jobs/drain',
      headers := jsonb_build_object('content-type', 'application/json', 'authorization',
        'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = '${SECRET}')),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000)`;
    const job = await db.query<{ id: string }>(
      "SELECT cron.schedule($1, $2, $3) AS id",
      [JOB, interval, call],
    );
    // pg_cron keeps a row per run; at 5 s that is ~17k a day, so trim it hourly.
    await db.query("SELECT cron.schedule($1, '17 * * * *', $2)", [
      CLEANUP,
      "DELETE FROM cron.job_run_details WHERE end_time < now() - interval '6 hours'",
    ]);
    console.log(
      `Scheduled ${JOB} (job ${job.rows[0]?.id}) every ${interval}: POST ${api}/api/v1/internal/jobs/drain`,
    );
    if (process.argv.includes("--replays")) {
      for (const r of REPLAYS) {
        const start = `SELECT net.http_post(
          url := '${api}/api/v1/internal/live/start',
          headers := jsonb_build_object('content-type', 'application/json', 'authorization',
            'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = '${SECRET}')),
          body := '${JSON.stringify(r.body)}'::jsonb,
          timeout_milliseconds := 30000)`;
        await db.query("SELECT cron.schedule($1, $2, $3)", [r.job, r.schedule, start]);
        console.log(`Scheduled ${r.job} at "${r.schedule}"`);
      }
    }
  }
} finally {
  await db.close();
}
