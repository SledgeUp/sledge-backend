export const matchdayCompetitionMigration = {
  id: "social_0007_matchday_competitions",
  sql: `
CREATE TABLE consumer.matchday_rematches (
 room_id uuid PRIMARY KEY REFERENCES consumer.matchdays(room_id),
 source_room_id uuid NOT NULL REFERENCES consumer.matchdays(room_id),
 requested_start timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(source_room_id,requested_start)
);
CREATE TABLE consumer.matchday_rematch_items (
 room_id uuid NOT NULL REFERENCES consumer.matchday_rematches(room_id),
 source_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('pool','parlay')),
 published_id uuid,
 PRIMARY KEY(room_id,kind,source_id),
 UNIQUE(room_id,kind,published_id)
);
CREATE TABLE consumer.matchday_competitions (
 id uuid PRIMARY KEY,
 group_id uuid NOT NULL REFERENCES consumer.groups(id),
 name text NOT NULL,
 description text NOT NULL,
 version int NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX matchday_competitions_group ON consumer.matchday_competitions(group_id,created_at DESC);
CREATE TABLE consumer.matchday_competition_rounds (
 competition_id uuid NOT NULL REFERENCES consumer.matchday_competitions(id),
 room_id uuid NOT NULL REFERENCES consumer.matchdays(room_id),
 PRIMARY KEY(competition_id,room_id)
);
CREATE TABLE consumer.parlay_workshops (
 id uuid PRIMARY KEY,
 group_id uuid NOT NULL REFERENCES consumer.groups(id),
 title text NOT NULL,
 creator_id uuid NOT NULL REFERENCES consumer.users(id),
 published_id uuid UNIQUE REFERENCES consumer.market_parlays(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX parlay_workshops_group ON consumer.parlay_workshops(group_id,created_at DESC);
CREATE TABLE consumer.parlay_workshop_pools (
 workshop_id uuid NOT NULL REFERENCES consumer.parlay_workshops(id),
 pool_id uuid NOT NULL REFERENCES consumer.market_pools(id),
 proposed_by uuid NOT NULL REFERENCES consumer.users(id),
 leg_index smallint CHECK(leg_index BETWEEN 0 AND 9),
 PRIMARY KEY(workshop_id,pool_id),
 UNIQUE(workshop_id,leg_index)
);
REVOKE ALL ON consumer.matchday_rematches,consumer.matchday_rematch_items,consumer.matchday_competitions,
 consumer.matchday_competition_rounds,consumer.parlay_workshops,consumer.parlay_workshop_pools FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT,INSERT,UPDATE,DELETE ON consumer.matchday_rematches,consumer.matchday_rematch_items,
   consumer.matchday_competitions,consumer.matchday_competition_rounds,consumer.parlay_workshops,
   consumer.parlay_workshop_pools TO consumer_runtime;
 END IF;
END $$;
`,
};
