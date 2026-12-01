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
  {
    id: "markets_0003_faucet_grants",
    sql: `
CREATE TABLE consumer.market_faucet_grants (
 id uuid PRIMARY KEY,
 wallet text NOT NULL,
 cluster text NOT NULL,
 amount numeric(20,0) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX market_faucet_grants_wallet ON consumer.market_faucet_grants(wallet, cluster, created_at DESC);
REVOKE ALL ON consumer.market_faucet_grants FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT, INSERT ON consumer.market_faucet_grants TO consumer_runtime;
 END IF;
END $$;
`,
  },
  {
    id: "live_0001_match_rooms",
    sql: `
CREATE TABLE consumer.live_matches (
 id uuid PRIMARY KEY,
 sport text NOT NULL CHECK (sport IN ('cricket','football')),
 provider text NOT NULL CHECK (provider IN ('replay','cricketdata')),
 fixture text NOT NULL,
 title text NOT NULL,
 home text NOT NULL,
 away text NOT NULL,
 config jsonb NOT NULL,
 cluster text NOT NULL,
 started_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'live' CHECK (status IN ('live','finished')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX live_matches_status ON consumer.live_matches(cluster, status, created_at DESC);
CREATE TABLE consumer.live_markets (
 match_id uuid NOT NULL REFERENCES consumer.live_matches(id),
 slot integer NOT NULL,
 kind text NOT NULL,
 pool_id uuid REFERENCES consumer.market_pools(id),
 question text NOT NULL,
 close_at timestamptz NOT NULL,
 resolves_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'creating' CHECK (status IN ('creating','open','proposed','failed')),
 outcome text CHECK (outcome IN ('yes','no','void')),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (match_id, slot, kind)
);
-- The keeper's pools live in a public "Sledge Live" group owned by a system user.
INSERT INTO consumer.users(id, auth_subject, display_name)
 VALUES ('5ed9e000-0000-4000-8000-000000000001', 'system|sledge-live', 'Sledge Live') ON CONFLICT DO NOTHING;
INSERT INTO consumer.groups(id, name, description, visibility)
 VALUES ('5ed9e000-0000-4000-8000-000000000002', 'Sledge Live', 'Live micro-pools on real matches. Back a side every over.', 'public') ON CONFLICT DO NOTHING;
INSERT INTO consumer.memberships(group_id, user_id, role)
 VALUES ('5ed9e000-0000-4000-8000-000000000002', '5ed9e000-0000-4000-8000-000000000001', 'owner') ON CONFLICT DO NOTHING;
REVOKE ALL ON consumer.live_matches, consumer.live_markets FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT, INSERT, UPDATE ON consumer.live_matches TO consumer_runtime;
  GRANT SELECT, INSERT, UPDATE, DELETE ON consumer.live_markets TO consumer_runtime;
 END IF;
END $$;
`,
  },
  {
    id: "streams_0001_group_streams",
    sql: `
CREATE TABLE consumer.streams (
 id uuid PRIMARY KEY,
 group_id uuid NOT NULL REFERENCES consumer.groups(id),
 host_id uuid NOT NULL REFERENCES consumer.users(id),
 host_wallet text NOT NULL,
 title text NOT NULL,
 room text NOT NULL UNIQUE,
 status text NOT NULL DEFAULT 'live' CHECK (status IN ('live','ended')),
 cluster text NOT NULL,
 started_at timestamptz NOT NULL DEFAULT now(),
 ended_at timestamptz,
 peak_viewers integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX streams_one_live_per_group ON consumer.streams(group_id) WHERE status='live';
CREATE INDEX streams_live ON consumer.streams(cluster, status, started_at DESC);
CREATE TABLE consumer.stream_bans (
 stream_id uuid NOT NULL REFERENCES consumer.streams(id),
 user_id uuid NOT NULL REFERENCES consumer.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (stream_id, user_id)
);
ALTER TABLE consumer.market_pools ADD COLUMN stream_id uuid REFERENCES consumer.streams(id);
CREATE INDEX market_pools_stream ON consumer.market_pools(stream_id, created_at DESC) WHERE stream_id IS NOT NULL;
REVOKE ALL ON consumer.streams, consumer.stream_bans FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT, INSERT, UPDATE ON consumer.streams TO consumer_runtime;
  GRANT SELECT, INSERT ON consumer.stream_bans TO consumer_runtime;
 END IF;
END $$;
`,
  },
];
