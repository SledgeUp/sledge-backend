// Isolated fixture rehearsal storage; never contains spendable balances or live claims.
export const practiceMigrations = [
  {
    id: "social_0002_practice",
    sql: `
CREATE TABLE consumer.practice_rounds (
 id uuid PRIMARY KEY, group_id uuid NOT NULL REFERENCES consumer.groups(id),
 created_by uuid NOT NULL REFERENCES consumer.users(id), created_at timestamptz NOT NULL DEFAULT now(),
 version integer NOT NULL DEFAULT 1, state jsonb NOT NULL
);
CREATE INDEX practice_round_group ON consumer.practice_rounds(group_id,created_at DESC);
CREATE TABLE consumer.practice_quotes (
 id uuid PRIMARY KEY, round_id uuid NOT NULL REFERENCES consumer.practice_rounds(id), user_id uuid NOT NULL REFERENCES consumer.users(id),
 quote jsonb NOT NULL, expires_at timestamptz NOT NULL, consumed boolean NOT NULL DEFAULT false
);
CREATE TABLE consumer.practice_receipts (
 id uuid PRIMARY KEY, round_id uuid NOT NULL REFERENCES consumer.practice_rounds(id), user_id uuid NOT NULL REFERENCES consumer.users(id),
 entry_id uuid NOT NULL, receipt jsonb NOT NULL, UNIQUE(entry_id,user_id)
);
CREATE INDEX practice_receipt_owner ON consumer.practice_receipts(user_id);
CREATE TABLE consumer.practice_preferences (
 user_id uuid PRIMARY KEY REFERENCES consumer.users(id), notifications boolean NOT NULL DEFAULT true
);
REVOKE ALL ON consumer.practice_rounds,consumer.practice_quotes,consumer.practice_receipts,consumer.practice_preferences FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT, INSERT, UPDATE, DELETE ON consumer.practice_rounds,consumer.practice_quotes,consumer.practice_receipts,consumer.practice_preferences TO consumer_runtime;
 END IF;
END $$;
`,
  },
];
