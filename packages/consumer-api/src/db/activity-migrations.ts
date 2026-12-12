export const activityMigration = {
  id: "social_0003_actionable_activity",
  sql: `
CREATE TABLE consumer.activity_reads (
 user_id uuid NOT NULL REFERENCES consumer.users(id),
 item_key text NOT NULL,
 read_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,item_key)
);
CREATE TABLE consumer.activity_group_invites (
 id uuid PRIMARY KEY,
 group_id uuid NOT NULL REFERENCES consumer.groups(id),
 recipient_id uuid NOT NULL REFERENCES consumer.users(id),
 sender_id uuid NOT NULL REFERENCES consumer.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','accepted','declined','revoked')),
 UNIQUE(group_id,recipient_id)
);
CREATE INDEX activity_invite_recipient ON consumer.activity_group_invites(recipient_id,created_at DESC);
REVOKE ALL ON consumer.activity_reads,consumer.activity_group_invites FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT,INSERT ON consumer.activity_reads TO consumer_runtime;
  GRANT SELECT,INSERT,UPDATE ON consumer.activity_group_invites TO consumer_runtime;
 END IF;
END $$;
`,
};
