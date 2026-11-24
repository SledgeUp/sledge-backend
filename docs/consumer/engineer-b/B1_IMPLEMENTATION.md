# B1 implementation — consumer foundation

**Branch:** `codex/consumer-b1` · **Baseline:** `267b9d5` · **Status:** independent B foundation; C0 economic schema and integrated C1 gate still require A.

## Local start and credentials

The consumer application is separate from the hackathon application, runs on port 3200, and does not access legacy root environment variables.

1. Create a free **separate** Supabase project (Singapore recommended). Confirm that both engineers have appropriate project access. Never use a legacy project or production ledger.
2. In Supabase Auth settings enable Google and Ethereum Web3. For Google, create an OAuth Web application in Google Cloud Console, add Supabase's displayed callback URL as an authorized redirect URI, configure client ID and secret in Supabase, and add both engineers as permitted test users if the app is in testing mode. See [Google provider](https://supabase.com/docs/guides/auth/social-sign-in/auth-google) and [Web3](https://supabase.com/docs/guides/auth/auth-web3).
3. Set the Supabase Site URL to `http://localhost:3200`. Add `http://localhost:3200/` and `http://localhost:3200/auth/callback` to Redirect URLs. Use `http://localhost:3200` as the Google client's local Authorized JavaScript origin. Supabase accepts `localhost` in the signed Ethereum message.
4. Copy `packages/consumer-web/.env.example` to `packages/consumer-web/.env.local`. Fill the project URL, publishable key, and consumer app origin. Optionally create a Reown project for mobile-wallet connectivity and configure the public WalletConnect project identifier with approved origins.
5. As migration owner, create a separate login role via the Supabase SQL editor before applying migrations. Set a strong unique password directly in the dashboard, never paste it in chat or commit it. The below placeholder must be replaced by the owner:

   ```sql
   CREATE ROLE consumer_runtime LOGIN PASSWORD '<strong unique password>';
   ```

   Use the project direct connection string if connectivity permits, otherwise the [session pooler](https://supabase.com/docs/guides/database/connecting-to-postgres). Use the runtime username (session pooler usually `consumer_runtime.<project-ref>`), runtime password and verified TLS (e.g. `sslmode=verify-full` with the appropriate trusted certificate). Fill only the runtime DSN in consumer-web `.env.local`. Copy `packages/consumer-api/.env.example` to its own `.env.local` and fill the migration-owner DSN separately. URL-encode passwords. No service-role key is required.

6. Run from the repository root:

   ```sh
   pnpm install --frozen-lockfile
   pnpm --filter @vertigo/consumer-api migrate
   pnpm consumer:dev
   ```

   Open [http://localhost:3200](http://localhost:3200). The migration creates the private consumer schema, explicitly grants its social tables to the runtime role, and keeps the migration manifest read-only for that role. If the role is created **after** applying the migration, the owner must apply reviewed grants equivalent to the role-grant clause in `social_0001`; do not change an already applied migration. The runtime account needs no DDL privilege. `GET /api/v1/health` reports schema readiness.

7. User QA: sign in with Google, choose a display name, create a private group, generate an invite. Open the link in a second browser profile and authenticate a second account with Google or Web3, accept, and create a team/draft. Verify roles, invitation expiry/revocation, removal and wallet ownership linking on Base Sepolia. Refresh and sign out to verify account isolation. An invite is carried in the URL fragment, removed from the URL and retained locally through OAuth; no invite token is sent to Google.

## What is implemented

- `consumer-contracts`: strict Zod schemas, provisional B social read models, stable IDs, errors and a same-origin API client.
- `consumer-api`: PostgreSQL transaction boundary and migration runner with advisory lock and content checksum; authenticated Hono routes for account, public/private group discovery/CRUD, invitations with hashed tokens and limits, member roles/removal, rooms, teams with versioned rosters, collaborative draft access and immutable revisions, funding wallet challenge/proof and revocation, private inbox. Real Web3 ownership verification is scoped to challenge, session, network and account; proof is **not** a payment approval. EOA proof for first Base adapter only.
- `consumer-web`: independent mobile-responsive application, Google OAuth callback and Supabase session verification, multiple injected wallets and optional mobile WalletConnect, real social flows, sample catalog, and distinct predictions/activity/account screens. Public listing and preview return limited data; no mandatory wallet login for social participation. Runtime verifies the database role is `consumer_runtime`, not the migration owner; B1 accepts only sandbox/testnet environment labels.
- `socialAccess` exposes transaction-compatible group publish/commit, roster, draft and wallet authorization for A. No separate balance, refund, order or payout implementation. `createConsumerApi` can mount A routes, a validated read-only `readPublicCatalog` provider and an authenticated job drain callback; calls to the worker return unavailable until actual domain worker is connected. Provider catalog failure never falls back to fixtures. `notifyMember` offers idempotent inbox delivery with membership filtering; invite acceptance and draft invitations produce actual persisted notices.

## C0 integration work with A (still open)

- Confirm final shared runtime shapes, migrations, economic lock order, real catalog read-only integration, authoritative event and source IDs, job/outbox interface, receipt and funding read models. Catalog and draft selects currently use explicit illustrative fixtures. The app cannot trade or quote them. A must define executable eligibility and source validity.
- Candidate Base EOA verifier is replaceable; isolate future Solana and smart-wallet verification behind reviewed proof adapter. Linked funding wallet is not a login alias. Independent Google and wallet identities must not silently merge accounts. Explicit managed identity linking/recovery decisions remain subject to joint review.
- Hook A's migrations into the ordered manifest, shared domain factory into the Hono composition, and actual job drain into the authenticated endpoint. No schedule or paid hosting has been enabled. Place host secrets in the isolated environment; no changes to legacy hosting.
- Add actual C1 funding, source freshness and cross-domain persistence integration after A returns. Do not mark the integrated C1 gate closed just because B's independent build passes.

## Verification

```sh
pnpm consumer:check
```

The automated integration suite uses embedded PostgreSQL (PGlite) and test-only verified principals. It executes actual migrations and Hono request handlers, including two-account membership, access controls, role updates, invite lifecycle, wallet signatures, roster/draft snapshots and permission changes. It does not simulate provider credentials, claim Google/WalletConnect end-to-end production verification, or act as a substitute for remote PostgreSQL concurrency and real authentication checks.

24 November verification included consumer type checks, eight integration scenarios, optimized Next production build, workspace and dependency checks, and desktop and mobile browser walkthroughs. The regression suite passed 125 tests across 20 files. The Supabase migration and runtime health check passed.

**Two-account smoke test passed.** The founder confirmed Google and MetaMask sign-in through hosted Supabase at localhost. The second account accepted a one-use invitation and could see the private room. After the group owner removed the second account, it lost group access and could not reuse the original invite.

The integrated funding, catalog and worker checks are pending.
