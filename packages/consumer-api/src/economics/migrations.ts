// Engineer A economic migrations (C1/C2). A writes only these; B's runner orders and applies them.
export const economicsMigrations = [
  {
    id: "economics_0001_ledger_pools_contests",
    sql: `
CREATE TABLE consumer.econ_accounts (
 id uuid PRIMARY KEY,
 kind text NOT NULL CHECK (kind IN ('user_available','user_reserved','pool_pot','contest_pot','contest_sponsor','fees','rounding','issuance','venue_clearing')),
 asset text NOT NULL,
 environment text NOT NULL,
 owner_id uuid REFERENCES consumer.users(id),
 ref_id uuid,
 UNIQUE NULLS NOT DISTINCT (kind, asset, environment, owner_id, ref_id)
);
CREATE TABLE consumer.econ_balances (
 account_id uuid PRIMARY KEY REFERENCES consumer.econ_accounts(id),
 balance numeric(38,0) NOT NULL DEFAULT 0,
 version bigint NOT NULL DEFAULT 0
);
CREATE TABLE consumer.econ_journal (
 id uuid PRIMARY KEY,
 reason text NOT NULL,
 ref_kind text,
 ref_id uuid,
 actor_id uuid,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE consumer.econ_entries (
 id bigserial PRIMARY KEY,
 journal_id uuid NOT NULL REFERENCES consumer.econ_journal(id),
 account_id uuid NOT NULL REFERENCES consumer.econ_accounts(id),
 amount numeric(38,0) NOT NULL CHECK (amount <> 0)
);
CREATE INDEX econ_entries_account ON consumer.econ_entries(account_id);
CREATE INDEX econ_entries_journal ON consumer.econ_entries(journal_id);
CREATE TABLE consumer.econ_commands (
 actor_id uuid NOT NULL,
 idempotency_key text NOT NULL,
 params_hash text NOT NULL,
 result jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (actor_id, idempotency_key)
);
CREATE TABLE consumer.econ_grants (
 user_id uuid NOT NULL REFERENCES consumer.users(id),
 epoch integer NOT NULL,
 asset text NOT NULL,
 journal_id uuid NOT NULL REFERENCES consumer.econ_journal(id),
 PRIMARY KEY (user_id, epoch, asset)
);
CREATE TABLE consumer.native_pools (
 id uuid PRIMARY KEY,
 group_id uuid NOT NULL REFERENCES consumer.groups(id),
 room_id uuid REFERENCES consumer.rooms(id),
 creator_id uuid NOT NULL REFERENCES consumer.users(id),
 terms jsonb NOT NULL,
 terms_digest text NOT NULL,
 close_at timestamptz NOT NULL,
 determination_at timestamptz NOT NULL,
 resolver_id uuid NOT NULL REFERENCES consumer.users(id),
 reviewer_id uuid REFERENCES consumer.users(id),
 state text NOT NULL CHECK (state IN ('open','closed','provisional','disputed','final','settled','refunded','cancelled')),
 proposal jsonb,
 outcome text CHECK (outcome IN ('yes','no','void')),
 settlement jsonb,
 version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX native_pools_group ON consumer.native_pools(group_id, created_at DESC);
CREATE INDEX native_pools_due ON consumer.native_pools(state, close_at);
CREATE TABLE consumer.native_pool_entries (
 id uuid PRIMARY KEY,
 pool_id uuid NOT NULL REFERENCES consumer.native_pools(id),
 owner_id uuid NOT NULL REFERENCES consumer.users(id),
 side text NOT NULL CHECK (side IN ('yes','no')),
 stake numeric(38,0) NOT NULL CHECK (stake > 0),
 status text NOT NULL CHECK (status IN ('confirmed','settled','refunded')),
 journal_id uuid NOT NULL REFERENCES consumer.econ_journal(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX native_pool_entries_pool ON consumer.native_pool_entries(pool_id, created_at);
CREATE TABLE consumer.native_contests (
 id uuid PRIMARY KEY,
 group_id uuid NOT NULL REFERENCES consumer.groups(id),
 creator_id uuid NOT NULL REFERENCES consumer.users(id),
 terms jsonb NOT NULL,
 terms_digest text NOT NULL,
 close_at timestamptz NOT NULL,
 determination_at timestamptz NOT NULL,
 resolver_id uuid NOT NULL REFERENCES consumer.users(id),
 reviewer_id uuid REFERENCES consumer.users(id),
 state text NOT NULL CHECK (state IN ('open','closed','provisional','disputed','final','settled','refunded','cancelled')),
 proposal jsonb,
 results jsonb,
 settlement jsonb,
 lock_counter integer NOT NULL DEFAULT 0,
 version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX native_contests_group ON consumer.native_contests(group_id, created_at DESC);
CREATE TABLE consumer.native_contest_entries (
 id uuid PRIMARY KEY,
 contest_id uuid NOT NULL REFERENCES consumer.native_contests(id),
 team_id uuid REFERENCES consumer.teams(id),
 label text NOT NULL,
 answers jsonb NOT NULL,
 roster jsonb NOT NULL,
 status text NOT NULL CHECK (status IN ('assembling','locked','cancelled','settled','refunded')),
 lock_seq integer,
 created_by uuid NOT NULL REFERENCES consumer.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE NULLS DISTINCT (contest_id, team_id)
);
CREATE INDEX native_contest_entries_contest ON consumer.native_contest_entries(contest_id);
REVOKE ALL ON consumer.econ_accounts,consumer.econ_balances,consumer.econ_journal,consumer.econ_entries,consumer.econ_commands,consumer.econ_grants,
 consumer.native_pools,consumer.native_pool_entries,consumer.native_contests,consumer.native_contest_entries FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT, INSERT ON consumer.econ_accounts,consumer.econ_journal,consumer.econ_entries,consumer.econ_grants TO consumer_runtime;
  GRANT SELECT, INSERT, UPDATE ON consumer.econ_balances,consumer.econ_commands,consumer.native_pools,consumer.native_pool_entries,
   consumer.native_contests,consumer.native_contest_entries TO consumer_runtime;
  GRANT USAGE ON SEQUENCE consumer.econ_entries_id_seq TO consumer_runtime;
 END IF;
END $$;
`,
  },
];
