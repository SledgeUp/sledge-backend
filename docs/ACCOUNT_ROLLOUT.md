# Expanded Account rollout

The Account workspace adds portfolio, wallet balances, confirmed token transfers, profile pictures/unique usernames, sign-in methods, observed sessions, in-app notification preferences, spending limits and cooling-off, performance, shared ticket history, and referral recognition.

## Deployment order

1. Deploy this backend. Existing profile, wallet, privacy and support routes remain usable while `account_0001_settings` is absent. The additional settings endpoint reports a retryable unavailable error. Portfolio and transactions do not depend on the new tables.
2. Apply the additive migration with the **production migration-owner** DSN (not the runtime role). From the backend checkout at the merged commit, run `pnpm install --frozen-lockfile` and `pnpm migrate` with `CONSUMER_MIGRATION_DATABASE_URL` in the environment or `packages/consumer-api/.env.local`. Never commit the DSN.
3. Verify `SELECT id FROM consumer.migrations WHERE id='account_0001_settings';` returns one row. Verify the new account endpoint on a signed-in test account. The migration grants the runtime role only the permissions it needs. No existing records or deployed program addresses change.
4. Enable Google OAuth in the same hosted Supabase project if desired. For linking Google to an existing wallet-auth account, also enable manual identity linking. Allow the existing `https://sledgeup.vercel.app/auth/callback` redirect and configure the Google client with the project's exact Supabase OAuth callback. This is an operator task; the frontend discovers the provider at runtime rather than inventing a login option.

## Money and data semantics

- Devnet test USDC only. Available balance is the canonical funding ATA of each currently linked Solana wallet; funds are not held by Sledge. RPC failures do not silently become zero balances.
- Active stakes come from existing pool positions and funded ticket shares; pending payout uses final chain state and exact integer arithmetic, excluding claimed shares and swept vaults. Past performance uses the authenticated account's confirmed receipt history, with parlay leg results on-chain; repeated stakes on one pool side are one pick, void/refunded results are excluded from economic win rate. A recent open-contest scan (up to 50 group contests) surfaces unpaid co-owner invitations. Closing a link does not transfer its entitlement.
- The transfer history shows the most recent 25 confirmed signatures per linked funding ATA. Test-token mint credits, stakes, ticket contributions, winnings, refunds and other transfers are labeled from parsed token movements, program events and confirmed receipts, with explorer links. It is not an audited lifetime statement.
- The rolling 24-hour limit includes confirmed recorded stakes and every outstanding relayer-signed funding authorization. A cancelled wallet prompt still reserves its amount for 24 hours, conservatively preventing parallel signed requests from exceeding the budget. Linked wallets with controls cannot prepare anonymous Blinks; those users enter via the authenticated app. Existing signed transactions and independent on-chain actions cannot be blocked. Cooling-off cannot be shortened.
- Sessions are those observed by the API in the last 30 days. Server-side revocation denies previously observed session IDs immediately; the UI also revokes other Supabase refresh sessions. It does not claim to enumerate all provider devices.
- Reminder settings affect the Account's in-app reminders. No email, push, custodial money, monetary referral rewards, or financial advice is supplied. Referral badges are non-monetary; new users can redeem one code within 24 hours and cannot refer themselves.
- Optional username/photo are visible to fellow group members only in addition to their own Account. Personal export includes the new account data; referral history omits friends' identities.

## Rehearsal after migration

Use two distinct test accounts. Set a username/avatar and confirm it appears in the group's member list. Verify wallet balance and exact returned amounts against prior confirmed stakes and refunds. Set preferred wallet, lower a test spending limit, attempt an over-limit stake, then start a cooling-off period and confirm new pool and ticket funding are blocked without changing existing settlement. Sign in on a second browser and revoke other sessions from the first. Test the existing privacy export and controls, in-app reminder toggles and a fresh account referral. Test real Google sign-in and existing-account linking only after the operator enables the provider. Use disposable devnet accounts for irreversible cooling-off rehearsals.
