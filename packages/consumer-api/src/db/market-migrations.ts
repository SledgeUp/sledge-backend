// Engineer A: Solana-settled markets. The chain is authoritative for money (stakes, outcome,
// payouts); these tables hold group/room scoping, display metadata and chain-verified receipts.
export const marketMigrations = [
  {
    id: "markets_0001_solana_pools",
    sql: `
CREATE TABLE consumer.market_pools (
 id uuid PRIMARY KEY,
 group_id uuid NOT NULL REFERENCES consumer.groups(id),
 room_id uuid REFERENCES consumer.rooms(id),
 creator_id uuid NOT NULL REFERENCES consumer.users(id),
 chain text NOT NULL CHECK (chain = 'solana'),
 cluster text NOT NULL,
 program_id text NOT NULL,
 address text NOT NULL UNIQUE,
 nonce numeric(20,0) NOT NULL,
 creator_wallet text NOT NULL,
 question text NOT NULL,
 criteria text NOT NULL,
 source text NOT NULL,
 category text NOT NULL,
 kind text NOT NULL CHECK (kind IN ('standard','live')),
 match_ref text,
 close_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 confirmed_at timestamptz,
 create_signature text
);
CREATE INDEX market_pools_group ON consumer.market_pools(group_id, created_at DESC);
CREATE TABLE consumer.market_receipts (
 id uuid PRIMARY KEY,
 pool_id uuid NOT NULL REFERENCES consumer.market_pools(id),
 user_id uuid NOT NULL REFERENCES consumer.users(id),
 wallet text NOT NULL,
 kind text NOT NULL CHECK (kind IN ('create','stake','propose','object')),
 side text CHECK (side IN ('yes','no')),
 amount numeric(20,0),
 signature text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX market_receipts_user ON consumer.market_receipts(user_id, created_at DESC);
CREATE INDEX market_receipts_pool ON consumer.market_receipts(pool_id, created_at);
REVOKE ALL ON consumer.market_pools,consumer.market_receipts FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT, INSERT, UPDATE ON consumer.market_pools,consumer.market_receipts TO consumer_runtime;
 END IF;
END $$;
`,
  },
  {
    id: "markets_0002_solana_parlays",
    sql: `
CREATE TABLE consumer.market_parlays (
 id uuid PRIMARY KEY,
 group_id uuid NOT NULL REFERENCES consumer.groups(id),
 creator_id uuid NOT NULL REFERENCES consumer.users(id),
 chain text NOT NULL CHECK (chain = 'solana'),
 cluster text NOT NULL,
 program_id text NOT NULL,
 address text NOT NULL UNIQUE,
 nonce numeric(20,0) NOT NULL,
 creator_wallet text NOT NULL,
 title text NOT NULL,
 mode text NOT NULL CHECK (mode IN ('perfect','closest')),
 entry_fee numeric(20,0) NOT NULL,
 max_team smallint NOT NULL CHECK (max_team BETWEEN 1 AND 5),
 leg_count smallint NOT NULL CHECK (leg_count BETWEEN 2 AND 32),
 legs_hash text NOT NULL,
 close_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 confirmed_at timestamptz,
 create_signature text
);
CREATE INDEX market_parlays_group ON consumer.market_parlays(group_id, created_at DESC);
CREATE TABLE consumer.market_parlay_legs (
 parlay_id uuid NOT NULL REFERENCES consumer.market_parlays(id),
 idx smallint NOT NULL,
 question text NOT NULL,
 criteria text NOT NULL,
 outcome text CHECK (outcome IN ('yes','no','void')),
 set_by uuid REFERENCES consumer.users(id),
 set_at timestamptz,
 PRIMARY KEY (parlay_id, idx)
);
CREATE TABLE consumer.market_parlay_receipts (
 id uuid PRIMARY KEY,
 parlay_id uuid NOT NULL REFERENCES consumer.market_parlays(id),
 user_id uuid NOT NULL REFERENCES consumer.users(id),
 wallet text NOT NULL,
 kind text NOT NULL CHECK (kind IN ('create','ticket','fund','propose','object')),
 entry text,
 amount numeric(20,0),
 signature text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX market_parlay_receipts_user ON consumer.market_parlay_receipts(user_id, created_at DESC);
REVOKE ALL ON consumer.market_parlays,consumer.market_parlay_legs,consumer.market_parlay_receipts FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT, INSERT, UPDATE ON consumer.market_parlays,consumer.market_parlay_legs,consumer.market_parlay_receipts TO consumer_runtime;
 END IF;
END $$;
`,
  },
];
