# B4 — consumer release preparation

**Baseline:** sledge-backend `302b72f`, sledge-frontend `9f911b0`. **Status:** original B4 patches recovered and adapted to the active split repositories on 4 December 2026. C4 joint acceptance and funded release remain open.

## Delivered

- A dismissible, persistent onboarding checklist, workspace/draft restoration after authenticated reload, accessible dialog labels, Escape/focus restoration, keyboard skip link, responsive layouts and explicit practice/read-only labels.
- Private account support and group/member/round/draft reports, optional explicit report sharing with group hosts, case states with versioned updates, append-only notes and host moderation audit, receipt-specific support.
- Account preferences for in-app notifications and pilot measurements, authenticated personal-data export, a cancellable deletion request with retention review (no automatic identity/data erasure or unauthorised financial adjustment).
- Allowlisted operator support queue, pilot/internal cohort designation, opt-in server-recorded, repeat-safe aggregate facts. No fixture economic counts or fabricated revenue. A's authoritative event port is ready for integration.
- Migration `social_0004_care`, runtime permissions, isolated consumer release checks, hosted configuration template, private worker invocation and security/privacy response headers.

## Historical verification before the repository split

- 22 consumer API integration tests passed (18 baseline and four B4 scenarios). Coverage includes report scope, former-member access, private export, deletion request withdrawal, operator-only access, cohort exclusion and opt-out, append-only privileges, and backup/restore of a **synthetic** PGlite database with migration checksums and receipt access.
- Consumer dependency isolation check, TypeScript checks and production build passed.
- Additive B4 migration applied to the existing isolated Supabase sandbox.
- Browser guest checks at 320, 375 and 1280 px: no page-level overflow, mobile navigation, accessible login dialog and Escape focus restoration. Primary text contrast checked (muted on panel 7.57:1; text on panel 14.97:1; accent on background 14.40:1). Authenticated hosted B4 smoke was started but not recorded as complete before interruption.

## Reconciliation with the active repositories

- Fresh backend verification on 4 December: `pnpm check` passed all four package typechecks, 33 prediction-core, 66 consumer-api and 10 server tests (109 total). The installed dependency isolation check covered 229 nodes. PostgreSQL coverage includes the original B4 cases plus both Solana pool and parlay receipt ownership, cluster filtering, export and server operator configuration.

- The original additive SQL for `social_0004_care` was restored without editing previously applied SQL. The migration manifest retains economics, Solana, live and stream migrations.
- Backend mounts care through the existing authenticated HTTP server. It reads server-only `CONSUMER_OPERATOR_USER_IDS` (comma-separated consumer UUIDs) and `CONSUMER_ANALYTICS_MODE=off|pilot`. These controls default to no operators and analytics disabled.
- Confirmed own pool and parlay receipts survive group removal and are scoped by cluster. Personal export and support include Solana receipts. Pool detail exposes own holdings, and parlay detail exposes own/co-owned tickets and aggregate counts. Individual payment labels require payment evidence.
- Native devnet entry facts are recorded only after a confirmed chain receipt is newly saved. Other authoritative economics/provider events require further integration; no synthetic or practice activity is reported as revenue.
- Frontend dependency is pinned to the backend commit. Merge backend first, apply additive migrations in the approved isolated environment, then deploy frontend. Retain existing server worker/cron and private credential configuration.

## Gates and integration

- Operator access is server-only, via explicit immutable consumer profile UUIDs; analytics is off until approved cohort recruitment and consent. Do not turn on the worker without an authoritative adapter. Test credits are not redeemable.
- Keep A's economic modules and Solana adapters mounted. Do not copy account secrets, legacy keys, or local environment files into Git.
- Account erasure, authoritative EVM economic receipt support/export, actual funding/withdrawals, joint provider execution, and joint operator restore/reconciliation still require A's services and joint approval. Synthetic backup exercise is not a production restoration.
- For a new sandbox run all additive migrations before launch, then run backend `pnpm check` and frontend `pnpm typecheck && pnpm build`. The hosted care smoke script (`pnpm exec tsx scripts/smoke-consumer-care.ts --sandbox-confirm`) is an explicit sandbox-only test with labeled synthetic principals and requires the configured runtime-role connection; it does not change real user accounts or place financial orders.
