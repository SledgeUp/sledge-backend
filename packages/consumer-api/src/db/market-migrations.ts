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
];
