// B3 sandbox-only rehearsal; neither table represents a financial account.
export const parlayMigrations = [
  {
    id: "social_0003_parlay_practice",
    sql: `
CREATE TABLE consumer.parlay_reviews (
 id uuid PRIMARY KEY, draft_id uuid NOT NULL REFERENCES consumer.drafts(id), created_at timestamptz NOT NULL DEFAULT now(),
 version integer NOT NULL DEFAULT 1, state jsonb NOT NULL
);
CREATE INDEX parlay_review_draft ON consumer.parlay_reviews(draft_id,created_at DESC);
CREATE TABLE consumer.parlay_receipts (
 id uuid PRIMARY KEY, review_id uuid NOT NULL REFERENCES consumer.parlay_reviews(id), user_id uuid NOT NULL REFERENCES consumer.users(id),
 receipt jsonb NOT NULL, UNIQUE(review_id,user_id)
);
CREATE INDEX parlay_receipt_owner ON consumer.parlay_receipts(user_id);
REVOKE ALL ON consumer.parlay_reviews,consumer.parlay_receipts FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT, INSERT, UPDATE ON consumer.parlay_reviews,consumer.parlay_receipts TO consumer_runtime;
 END IF;
END $$;
`,
  },
];
