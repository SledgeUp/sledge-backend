// Engineer A: operations tables (docs/OPERATIONS_API.md). Additive only: rolling the API back to an
// earlier commit leaves these tables unused, and nothing else reads them.
// - chain_transactions: one row per prepared transaction (an "operation"). The partial unique
//   index on action_key allows at most one waiting operation per logical action, so concurrent
//   prepares can't both succeed (PREVIOUS_PENDING).
// - settlement_records: one row per recipient entitlement in a settled market: a pool position
//   (wallet and side), or a co-owner slot on a parlay ticket.
// - keeper_runs, ops_alerts and network_controls: keeper health, alert state and per-network
//   entry pauses; ops_audit logs operator actions with their note.
export const opsMigrations = [
  {
    id: "ops_0001_chain_transactions",
    sql: `
CREATE TABLE consumer.chain_transactions (
 id uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES consumer.users(id),
 action text NOT NULL CHECK (action IN ('pool.create','pool.stake','pool.propose','pool.object',
   'parlay.create','parlay.ticket','parlay.fund','parlay.propose','parlay.object')),
 action_key text NOT NULL,
 resource_kind text NOT NULL CHECK (resource_kind IN ('pool','parlay')),
 resource_id uuid NOT NULL,
 chain text NOT NULL DEFAULT 'solana',
 network text NOT NULL,
 deployment text NOT NULL,
 mint text NOT NULL,
 market text NOT NULL,
 ticket text,
 rules text NOT NULL,
 wallet text NOT NULL,
 amount numeric(20,0) CHECK (amount IS NULL OR amount > 0),
 side text CHECK (side IN ('yes','no')),
 note text,
 signature text UNIQUE,
 transaction text,
 last_valid_block_height bigint,
 status text NOT NULL DEFAULT 'prepared'
   CHECK (status IN ('prepared','submitted','confirmed','recorded','failed','expired','mismatch')),
 reason_code text,
 reason_detail text,
 receipt_id uuid,
 attempts integer NOT NULL DEFAULT 0,
 prepared_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 check_after timestamptz,
 seen_at timestamptz,
 confirmed_at timestamptz,
 recorded_at timestamptz,
 final_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX chain_transactions_waiting_action ON consumer.chain_transactions(action_key)
 WHERE status IN ('prepared','submitted','confirmed');
CREATE INDEX chain_transactions_user ON consumer.chain_transactions(user_id, prepared_at DESC);
CREATE INDEX chain_transactions_due ON consumer.chain_transactions(check_after)
 WHERE status IN ('prepared','submitted','confirmed');

CREATE TABLE consumer.settlement_records (
 id uuid PRIMARY KEY,
 resource_kind text NOT NULL CHECK (resource_kind IN ('pool','parlay')),
 resource_id uuid NOT NULL,
 chain text NOT NULL DEFAULT 'solana',
 network text NOT NULL,
 deployment text NOT NULL,
 mint text NOT NULL,
 market text NOT NULL,
 rules text NOT NULL,
 position text NOT NULL,
 member_index smallint CHECK (member_index IS NULL OR member_index >= 0),
 side text CHECK (side IN ('yes','no')),
 kind text NOT NULL CHECK (kind IN ('payout','refund')),
 recipient text NOT NULL,
 user_id uuid REFERENCES consumer.users(id),
 expected numeric(20,0) NOT NULL CHECK (expected >= 0),
 paid numeric(20,0),
 status text NOT NULL DEFAULT 'due' CHECK (status IN ('due','paid','retrying','failed','mismatch')),
 signature text,
 attempts integer NOT NULL DEFAULT 0,
 last_error text,
 paid_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((side IS NULL) <> (member_index IS NULL))
);
CREATE UNIQUE INDEX settlement_records_entitlement ON consumer.settlement_records(position, (COALESCE(member_index, -1)));
CREATE INDEX settlement_records_resource ON consumer.settlement_records(resource_id);
CREATE INDEX settlement_records_user ON consumer.settlement_records(user_id, updated_at DESC);
CREATE INDEX settlement_records_recipient ON consumer.settlement_records(recipient);

CREATE TABLE consumer.keeper_runs (
 id uuid PRIMARY KEY,
 network text NOT NULL,
 started_at timestamptz NOT NULL,
 finished_at timestamptz,
 duration_ms integer,
 ok boolean,
 done integer NOT NULL DEFAULT 0,
 failures jsonb NOT NULL DEFAULT '{}'::jsonb,
 error text
);
CREATE INDEX keeper_runs_recent ON consumer.keeper_runs(network, started_at DESC);

CREATE TABLE consumer.network_controls (
 network text PRIMARY KEY,
 entries_paused boolean NOT NULL DEFAULT false,
 note text,
 changed_by uuid REFERENCES consumer.users(id),
 changed_at timestamptz
);

-- The last keeper state an alert was sent for, so alerts go out once per state change.
CREATE TABLE consumer.ops_alerts (
 network text PRIMARY KEY,
 state text NOT NULL,
 detail text,
 sent_at timestamptz NOT NULL DEFAULT now()
);

-- Operator actions (settlement retries, entry pauses), with the required note.
CREATE TABLE consumer.ops_audit (
 id uuid PRIMARY KEY,
 actor_id uuid NOT NULL REFERENCES consumer.users(id),
 action text NOT NULL CHECK (action IN ('settlement.retry','network.pause','network.resume')),
 target text NOT NULL,
 note text,
 created_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON consumer.chain_transactions,consumer.settlement_records,consumer.keeper_runs,consumer.network_controls,consumer.ops_alerts,consumer.ops_audit FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT, INSERT, UPDATE ON consumer.chain_transactions,consumer.settlement_records,consumer.keeper_runs,consumer.network_controls,consumer.ops_alerts TO consumer_runtime;
  GRANT DELETE ON consumer.keeper_runs TO consumer_runtime;
  GRANT SELECT, INSERT ON consumer.ops_audit TO consumer_runtime;
 END IF;
END $$;
`,
  },
  {
    // The keeper used to read and decode every pool account on the program each run, which grew
    // with every pool ever created. Pools it has fully settled (final and swept) are marked here
    // and skipped from then on. Additive: older code ignores the column. The runtime role already
    // has UPDATE on market_pools.
    id: "ops_0002_pool_settled",
    sql: `
ALTER TABLE consumer.market_pools ADD COLUMN IF NOT EXISTS settled_at timestamptz;
CREATE INDEX IF NOT EXISTS market_pools_unsettled ON consumer.market_pools(cluster, program_id) WHERE settled_at IS NULL;
`,
  },
] as const;

/** True once ops_0001 is applied. Cached after the first success; the deploy runs migrations first. */
let ready = false;
export async function opsReady(db: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> }) {
  if (ready) return true;
  const rows = (
    await db.query("SELECT 1 FROM consumer.migrations WHERE id='ops_0001_chain_transactions'").catch(() => ({ rows: [] }))
  ).rows;
  ready = rows.length > 0;
  return ready;
}
