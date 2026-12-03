// Group chat: one feed per channel (#general = room_id NULL, or a group room). Sledge cards
// (user_id NULL) reference the pool/parlay/stream they announce and are posted at most once.
export const chatMigrations = [
  {
    id: "chat_0001_group_messages",
    sql: `
CREATE TABLE consumer.group_messages (
 id uuid PRIMARY KEY,
 seq bigserial NOT NULL UNIQUE,
 group_id uuid NOT NULL REFERENCES consumer.groups(id),
 room_id uuid REFERENCES consumer.rooms(id),
 user_id uuid REFERENCES consumer.users(id),
 kind text NOT NULL CHECK (kind IN ('text','pool','parlay','stream','win','join','system')),
 body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 500),
 ref_id uuid,
 meta jsonb NOT NULL DEFAULT '{}'::jsonb,
 deleted_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (kind <> 'text' OR user_id IS NOT NULL)
);
CREATE INDEX group_messages_channel ON consumer.group_messages(group_id, room_id, seq DESC);
CREATE INDEX group_messages_user ON consumer.group_messages(user_id, created_at DESC);
CREATE UNIQUE INDEX group_messages_card_once ON consumer.group_messages(kind, ref_id) WHERE ref_id IS NOT NULL;
REVOKE ALL ON consumer.group_messages FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT, INSERT, UPDATE ON consumer.group_messages TO consumer_runtime;
  GRANT USAGE ON SEQUENCE consumer.group_messages_seq_seq TO consumer_runtime;
 END IF;
END $$;
`,
  },
];
