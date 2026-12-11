export const sharedParlayMigration = {
  id: "markets_0004_shared_parlay_workspace",
  sql: `
CREATE TABLE consumer.shared_parlay_workspaces (
  draft_id uuid PRIMARY KEY REFERENCES consumer.drafts(id),
  parlay_id uuid NOT NULL REFERENCES consumer.market_parlays(id),
  review_number integer NOT NULL DEFAULT 0 CHECK(review_number >= 0),
  review jsonb,
  approvals jsonb NOT NULL DEFAULT '{}'::jsonb,
  entry_address text UNIQUE,
  CHECK (entry_address IS NULL OR review IS NOT NULL)
);
REVOKE ALL ON consumer.shared_parlay_workspaces FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
    GRANT SELECT, INSERT, UPDATE ON consumer.shared_parlay_workspaces TO consumer_runtime;
  END IF;
END $$;
`,
};
