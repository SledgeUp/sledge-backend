// Event resolution: rules that bind a pool to official data, the evidence the resolver fetched,
// an audit trail of proposals, objections and arbiter decisions, a shared provider cache (one
// quota across concurrent drains) and job leases (one resolver tick at a time).
export const resolutionMigrations = [
  {
    id: "resolution_0001_rules_events",
    sql: `
CREATE TABLE consumer.market_resolutions (
 pool_id uuid PRIMARY KEY REFERENCES consumer.market_pools(id) ON DELETE CASCADE,
 rule jsonb NOT NULL,
 rule_hash text NOT NULL,
 provider text NOT NULL CHECK (provider IN ('football-data')),
 status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','proposed','failed')),
 outcome text CHECK (outcome IN ('yes','no','void')),
 evidence jsonb,
 evidence_hash text,
 source_url text,
 fetched_at timestamptz,
 oracle jsonb,
 proposal_signature text,
 next_check_at timestamptz NOT NULL DEFAULT now(),
 attempts integer NOT NULL DEFAULT 0,
 error text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX market_resolutions_due ON consumer.market_resolutions(next_check_at) WHERE status IN ('waiting','failed');
CREATE TABLE consumer.resolution_events (
 id uuid PRIMARY KEY,
 pool_id uuid REFERENCES consumer.market_pools(id) ON DELETE CASCADE,
 parlay_id uuid REFERENCES consumer.market_parlays(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK (kind IN ('fetched','proposed','objected','decided','timeout','failed')),
 user_id uuid REFERENCES consumer.users(id),
 outcome text,
 reason text CHECK (char_length(reason) <= 300),
 note text CHECK (char_length(note) <= 500),
 signature text,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((pool_id IS NULL) <> (parlay_id IS NULL))
);
CREATE INDEX resolution_events_pool ON consumer.resolution_events(pool_id, created_at) WHERE pool_id IS NOT NULL;
CREATE INDEX resolution_events_parlay ON consumer.resolution_events(parlay_id, created_at) WHERE parlay_id IS NOT NULL;
CREATE UNIQUE INDEX resolution_events_signature ON consumer.resolution_events(signature) WHERE signature IS NOT NULL;
CREATE TABLE consumer.provider_cache (
 key text PRIMARY KEY,
 body jsonb NOT NULL,
 fetched_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL
);
CREATE TABLE consumer.job_leases (
 name text PRIMARY KEY,
 until timestamptz NOT NULL
);
REVOKE ALL ON consumer.market_resolutions, consumer.resolution_events, consumer.provider_cache, consumer.job_leases FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT, INSERT, UPDATE ON consumer.market_resolutions TO consumer_runtime;
  GRANT SELECT, INSERT ON consumer.resolution_events TO consumer_runtime;
  GRANT SELECT, INSERT, UPDATE, DELETE ON consumer.provider_cache TO consumer_runtime;
  GRANT SELECT, INSERT, UPDATE ON consumer.job_leases TO consumer_runtime;
 END IF;
END $$;
`,
  },
];
