// Additive, isolated from settlement operations and on-chain state.
export const matchdayMigration = {
  id: "social_0002_matchdays",
  sql: `
CREATE TABLE consumer.matchdays (
 room_id uuid PRIMARY KEY REFERENCES consumer.rooms(id),
 sport text NOT NULL CHECK(sport IN ('football','cricket','other')),
 starts_at timestamptz NOT NULL,
 score_provider text CHECK(score_provider IN ('football-data','cricketdata')),
 score_ref text,
 version integer NOT NULL DEFAULT 1,
 CHECK ((score_provider IS NULL) = (score_ref IS NULL))
);
CREATE TABLE consumer.matchday_parlays (
 room_id uuid NOT NULL REFERENCES consumer.matchdays(room_id),
 parlay_id uuid NOT NULL REFERENCES consumer.market_parlays(id),
 PRIMARY KEY(room_id,parlay_id)
);
CREATE TABLE consumer.matchday_calls (
 room_id uuid NOT NULL REFERENCES consumer.matchdays(room_id),
 pool_id uuid NOT NULL REFERENCES consumer.market_pools(id),
 user_id uuid NOT NULL REFERENCES consumer.users(id),
 side text NOT NULL CHECK(side IN ('yes','no')),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(pool_id,user_id)
);
REVOKE ALL ON consumer.matchdays,consumer.matchday_parlays,consumer.matchday_calls FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT,INSERT,UPDATE,DELETE ON consumer.matchdays,consumer.matchday_parlays,consumer.matchday_calls TO consumer_runtime;
 END IF;
END $$;
`,
};
