export const matchdayTemplateMigration = {
  id: "social_0005_matchday_templates",
  sql: `
CREATE TABLE consumer.matchday_templates (
 id uuid PRIMARY KEY,
 group_id uuid NOT NULL REFERENCES consumer.groups(id),
 name text NOT NULL,
 description text NOT NULL,
 sport text NOT NULL CHECK(sport IN ('football','cricket','other')),
 created_by uuid NOT NULL REFERENCES consumer.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(group_id,name)
);
REVOKE ALL ON consumer.matchday_templates FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT,INSERT,UPDATE,DELETE ON consumer.matchday_templates TO consumer_runtime;
 END IF;
END $$;
`,
};
