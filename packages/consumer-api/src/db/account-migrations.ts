export const accountMigrations = [
  {
    id: "account_0001_settings",
    sql: `
CREATE TABLE consumer.account_settings (
 user_id uuid PRIMARY KEY REFERENCES consumer.users(id),
 username text UNIQUE CHECK(username IS NULL OR username ~ '^[a-z0-9_]{3,24}$'),
 avatar text,
 preferred_wallet uuid REFERENCES consumer.wallet_links(id),
 daily_limit numeric(20,0) CHECK(daily_limit IS NULL OR daily_limit>=0),
 cooling_until timestamptz,
 match_reminders boolean NOT NULL DEFAULT true,
 coowner_invites boolean NOT NULL DEFAULT true,
 results boolean NOT NULL DEFAULT true,
 payouts boolean NOT NULL DEFAULT true,
 activity_reminders boolean NOT NULL DEFAULT true,
 referral_code text NOT NULL UNIQUE,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE consumer.account_sessions (
 user_id uuid NOT NULL REFERENCES consumer.users(id), session_id text NOT NULL,
 device text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 last_seen timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
 PRIMARY KEY(user_id,session_id)
);
CREATE TABLE consumer.account_referrals (
 referred_id uuid PRIMARY KEY REFERENCES consumer.users(id), referrer_id uuid NOT NULL REFERENCES consumer.users(id),
 created_at timestamptz NOT NULL DEFAULT now(), CHECK(referred_id<>referrer_id)
);
CREATE INDEX account_referrals_referrer ON consumer.account_referrals(referrer_id);
CREATE TABLE consumer.account_funding_authorizations (
 signature text PRIMARY KEY, user_id uuid NOT NULL REFERENCES consumer.users(id),
 amount numeric(20,0) NOT NULL CHECK(amount>0), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_authorizations_user_time ON consumer.account_funding_authorizations(user_id,created_at);
REVOKE ALL ON consumer.account_settings,consumer.account_sessions,consumer.account_referrals,consumer.account_funding_authorizations FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='consumer_runtime') THEN
  GRANT SELECT, INSERT, UPDATE ON consumer.account_settings,consumer.account_sessions TO consumer_runtime;
  GRANT SELECT, INSERT ON consumer.account_referrals,consumer.account_funding_authorizations TO consumer_runtime;
 END IF;
END $$;
`,
  },
] as const;
