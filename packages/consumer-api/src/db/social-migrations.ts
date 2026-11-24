// Immutable migration prefix owned by B. A contributes separate market migrations.
export const socialMigrations = [
  {
    id: "social_0001",
    sql: `
CREATE SCHEMA IF NOT EXISTS consumer;
REVOKE ALL ON SCHEMA consumer FROM PUBLIC;
CREATE TABLE consumer.users (
 id uuid PRIMARY KEY, auth_subject text NOT NULL UNIQUE, display_name text NOT NULL,
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE consumer.groups (
 id uuid PRIMARY KEY, name text NOT NULL, description text NOT NULL, visibility text NOT NULL CHECK(visibility IN ('public','private')),
 version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE consumer.memberships (
 group_id uuid NOT NULL REFERENCES consumer.groups(id), user_id uuid NOT NULL REFERENCES consumer.users(id),
 role text NOT NULL CHECK(role IN ('owner','host','member')), active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(group_id,user_id)
);
CREATE UNIQUE INDEX groups_one_owner ON consumer.memberships(group_id) WHERE role='owner' AND active;
CREATE INDEX memberships_user ON consumer.memberships(user_id) WHERE active;
CREATE TABLE consumer.invites (
 id uuid PRIMARY KEY, group_id uuid NOT NULL REFERENCES consumer.groups(id), token_hash text NOT NULL UNIQUE,
 created_by uuid NOT NULL REFERENCES consumer.users(id), expires_at timestamptz NOT NULL, max_uses integer NOT NULL CHECK(max_uses>0),
 uses integer NOT NULL DEFAULT 0 CHECK(uses>=0 AND uses<=max_uses), revoked boolean NOT NULL DEFAULT false
);
CREATE TABLE consumer.invite_acceptances (
 invite_id uuid NOT NULL REFERENCES consumer.invites(id), user_id uuid NOT NULL REFERENCES consumer.users(id), PRIMARY KEY(invite_id,user_id)
);
CREATE TABLE consumer.rooms (
 id uuid PRIMARY KEY, group_id uuid NOT NULL REFERENCES consumer.groups(id), name text NOT NULL, description text NOT NULL, version integer NOT NULL DEFAULT 1
);
CREATE TABLE consumer.teams (
 id uuid PRIMARY KEY, group_id uuid NOT NULL REFERENCES consumer.groups(id), name text NOT NULL,
 version integer NOT NULL DEFAULT 1, created_by uuid NOT NULL REFERENCES consumer.users(id)
);
CREATE TABLE consumer.team_members (
 team_id uuid NOT NULL REFERENCES consumer.teams(id), user_id uuid NOT NULL REFERENCES consumer.users(id), PRIMARY KEY(team_id,user_id)
);
CREATE TABLE consumer.wallet_challenges (
 id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES consumer.users(id), session_id text NOT NULL,
 namespace text NOT NULL, network text NOT NULL, address text NOT NULL, message text NOT NULL,
 expires_at timestamptz NOT NULL, consumed boolean NOT NULL DEFAULT false
);
CREATE TABLE consumer.wallet_links (
 id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES consumer.users(id), namespace text NOT NULL, network text NOT NULL,
 address text NOT NULL, verified_at timestamptz NOT NULL DEFAULT now(), revoked boolean NOT NULL DEFAULT false,
 UNIQUE(namespace,network,address)
);
CREATE TABLE consumer.drafts (
 id uuid PRIMARY KEY, group_id uuid NOT NULL REFERENCES consumer.groups(id), name text NOT NULL,
 created_by uuid NOT NULL REFERENCES consumer.users(id), revision integer NOT NULL DEFAULT 1
);
CREATE TABLE consumer.draft_revisions (
 draft_id uuid NOT NULL REFERENCES consumer.drafts(id), revision integer NOT NULL, digest text NOT NULL, picks jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(draft_id,revision)
);
CREATE TABLE consumer.draft_collaborators (
 draft_id uuid NOT NULL REFERENCES consumer.drafts(id), user_id uuid NOT NULL REFERENCES consumer.users(id), PRIMARY KEY(draft_id,user_id)
);
CREATE TABLE consumer.rate_limits (
 user_id uuid NOT NULL REFERENCES consumer.users(id), action text NOT NULL, bucket bigint NOT NULL,
 count integer NOT NULL DEFAULT 1, PRIMARY KEY(user_id,action,bucket)
);
CREATE TABLE consumer.inbox (
 id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES consumer.users(id), fact_id text NOT NULL,
 group_id uuid REFERENCES consumer.groups(id), message text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz,
 UNIQUE(user_id,fact_id)
);
REVOKE ALL ON ALL TABLES IN SCHEMA consumer FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT USAGE ON SCHEMA consumer TO consumer_runtime;
  GRANT SELECT ON consumer.migrations TO consumer_runtime;
  GRANT SELECT, INSERT, UPDATE, DELETE ON consumer.users,consumer.groups,consumer.memberships,consumer.invites,consumer.invite_acceptances,
    consumer.rooms,consumer.teams,consumer.team_members,consumer.wallet_challenges,consumer.wallet_links,consumer.drafts,consumer.draft_revisions,
    consumer.draft_collaborators,consumer.rate_limits,consumer.inbox TO consumer_runtime;
 END IF;
END $$;
`,
  },
] as const;
