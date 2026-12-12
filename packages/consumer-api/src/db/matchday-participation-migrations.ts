export const matchdayParticipationMigration = {
  id: "social_0006_matchday_participation",
  sql: `
ALTER TABLE consumer.matchdays ADD COLUMN schedule_changed_at timestamptz;
CREATE TABLE consumer.matchday_participation (
 room_id uuid NOT NULL REFERENCES consumer.matchdays(room_id),
 user_id uuid NOT NULL REFERENCES consumer.users(id),
 rsvp text CHECK (rsvp IN ('going','maybe')),
 lead_minutes integer CHECK (lead_minutes IN (15,30,60)),
 followed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(room_id,user_id),
 CHECK (rsvp IS NOT NULL OR lead_minutes IS NOT NULL)
);
CREATE INDEX matchday_participation_user ON consumer.matchday_participation(user_id);
CREATE TABLE consumer.matchday_pool_reminders (
 pool_id uuid NOT NULL REFERENCES consumer.market_pools(id),
 user_id uuid NOT NULL REFERENCES consumer.users(id),
 lead_minutes integer NOT NULL CHECK (lead_minutes IN (15,30,60)),
 PRIMARY KEY(pool_id,user_id)
);
CREATE INDEX matchday_pool_reminders_user ON consumer.matchday_pool_reminders(user_id);
REVOKE ALL ON consumer.matchday_participation,consumer.matchday_pool_reminders FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT,INSERT,UPDATE,DELETE ON consumer.matchday_participation,consumer.matchday_pool_reminders TO consumer_runtime;
 END IF;
END $$;
`,
};
