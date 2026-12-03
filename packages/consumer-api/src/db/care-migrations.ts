export const careMigrations=[{
  id:"social_0004_care",
  sql:`
CREATE TABLE consumer.account_preferences (
 user_id uuid PRIMARY KEY REFERENCES consumer.users(id), onboarding_dismissed boolean NOT NULL DEFAULT false,
 analytics_consent boolean NOT NULL DEFAULT false, notifications boolean NOT NULL DEFAULT true
);
CREATE TABLE consumer.pilot_members (
 user_id uuid PRIMARY KEY REFERENCES consumer.users(id), cohort text NOT NULL CHECK(cohort IN ('pilot','internal','none')),
 changed_by uuid NOT NULL REFERENCES consumer.users(id), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE consumer.analytics_facts (
 id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES consumer.users(id), group_id uuid REFERENCES consumer.groups(id),
 fact_key text NOT NULL, event text NOT NULL, provenance text NOT NULL CHECK(provenance IN ('social','authoritative')),
 mode text NOT NULL CHECK(mode IN ('none','native','individual','joint')), environment text NOT NULL CHECK(environment IN ('sandbox','testnet')),
 occurred_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,fact_key)
);
CREATE INDEX analytics_fact_user ON consumer.analytics_facts(user_id);
CREATE TABLE consumer.care_cases (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES consumer.users(id), group_id uuid REFERENCES consumer.groups(id),
 request_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('support','report','closure')), category text NOT NULL, target_type text NOT NULL, target_id uuid,
 details text NOT NULL, share_with_host boolean NOT NULL DEFAULT false, status text NOT NULL CHECK(status IN ('received','in-review','resolved','cancelled')),
 version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(owner_id,request_id)
);
CREATE UNIQUE INDEX closure_one_pending ON consumer.care_cases(owner_id) WHERE kind='closure' AND status IN ('received','in-review');
CREATE INDEX care_case_owner ON consumer.care_cases(owner_id,created_at);
CREATE INDEX care_case_group ON consumer.care_cases(group_id,created_at);
CREATE TABLE consumer.care_case_notes (
 id uuid PRIMARY KEY, case_id uuid NOT NULL REFERENCES consumer.care_cases(id), actor_id uuid NOT NULL REFERENCES consumer.users(id),
 actor_scope text NOT NULL CHECK(actor_scope IN ('reporter','host','operator')), status text NOT NULL, note text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE consumer.group_moderation_audit (
 id uuid PRIMARY KEY, group_id uuid NOT NULL REFERENCES consumer.groups(id), actor_id uuid NOT NULL REFERENCES consumer.users(id),
 target_id uuid NOT NULL, action text NOT NULL CHECK(action IN ('remove-member','change-role','revoke-invite')),
 reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX moderation_group ON consumer.group_moderation_audit(group_id,created_at);
REVOKE ALL ON consumer.account_preferences,consumer.pilot_members,consumer.analytics_facts,consumer.care_cases,consumer.care_case_notes,consumer.group_moderation_audit FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT,INSERT,UPDATE ON consumer.account_preferences,consumer.pilot_members,consumer.care_cases TO consumer_runtime;
  GRANT SELECT,INSERT,DELETE ON consumer.analytics_facts TO consumer_runtime;
  GRANT SELECT,INSERT ON consumer.care_case_notes,consumer.group_moderation_audit TO consumer_runtime;
 END IF;
END $$;
`
}];
