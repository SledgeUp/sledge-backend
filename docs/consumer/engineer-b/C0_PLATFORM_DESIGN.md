# C0 — platform research and architecture

**Date:** 23 November 2026. **Baseline:** main `6a95b94`. **Owner:** B. Engineering proposal for review at C0; no services provisioned, credentials accessed, production schemas committed or live orders placed. The founder has approved Base first, Solana portability, crypto-native funding, wallet and Google sign-in, minimum infrastructure spend and the full MVP deadline of 6 December.

Read [product plan](../../VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md), [two-engineer checkpoints](../TEAM_BUILD_PLAN.md), [decision log](../DECISION_LOG.md), [shared contract](../SHARED_CONTRACT.md), [social contract proposal](C0_SOCIAL_CONTRACT.md), [World/ENS inventory](WORLD_ENS_INVENTORY.md), and [clickable prototype](prototype.html). These are B's C0 inputs. A must still provide native economics, actual execution capability and chain custody/settlement evidence.

## 1. Recommended stack

| Layer | Choice | Reason / owner |
|---|---|---|
| UI | Existing Next.js 16.4.5, React 19.3.1, TypeScript 5.9.3 | Familiar codebase and mobile web; B |
| API | Hono 4.13.16, Node 24.18.0; same-origin Next App Router adapter | Existing Hono conventions; B composition, A/B route modules |
| Auth | Supabase Auth, Google OAuth + Web3 wallet sign-in | One hosted identity service with documented Ethereum and Solana support; B |
| Authoritative DB | Supabase managed PostgreSQL, Singapore (`ap-southeast-1`) | Native ACID transactions and SQL migrations; B runner; A economic schema |
| SQL layer | `pg` (node-postgres) and parameterized SQL; narrow transaction/repository interface | Explicit transaction/row locks and no full ORM migration in two weeks; agree version at C0 |
| Shared schemas | TypeScript + Zod runtime validation; pnpm exact pinning | Shared request/read/error/fixture types; B integrates |
| Storage | Supabase private Storage bucket for evidence, SQL for social/result metadata | Controlled access and low operational cost; B |
| Jobs | PostgreSQL durable job/outbox table and a bounded Node drain route invoked by Supabase Cron | A owns job lifecycle, B hosts runner/delivery; no separate queue service required |
| App hosting | Railway persistent single Node service for hosted MVP; Singapore; existing Vercel Hobby for eligible personal preview only | Founder confirmed existing account is Hobby; B deploys consumer host separately |
| Blockchain | Base Sepolia first, Base mainnet later; viem within Base adapter; Alchemy RPC | A implements contract/custody/anchor; B wallet UX; Solana later behind same ports |
| Wallet UI | EIP-6963 multi-wallet discovery + mobile WalletConnect/AppKit connector (Reown), review integration config | User uses own wallet; provider login verified by managed auth; B |
| Tests | existing Vitest; real isolated PostgreSQL integration; Playwright browser QA (dev-only) | Unit/fixture and integrated checks; same stack as current repo |
| Monitoring | Structured server/job logs, request/command IDs, database job lag and health checks; optional free error tracker after PII redaction | Cheap, actionable operations; separate dev and live data |

Keep the existing language/framework/pnpm version for C1. Confirm exact dependency versions and peer compatibility together at freeze instead of introducing two lockfile changes. Existing Next.js locally requires reading package framework docs before implementation. Hono officially documents mounting in Next App Router on Node. Production route handlers import domain modules only on the server. [Hono Next.js guide](https://hono.dev/docs/getting-started/nextjs)

### Alternatives examined

| Option | Published cost/constraint | Assessment |
|---|---|---|
| Supabase | Free: 500 MB DB, 50k MAU, 1 GB files, 5 GB egress, up to 2 active free projects; idle projects may pause. Pro from $25/month, one project included, daily backups and no idle pause | Chosen. DB + auth + storage + cron in one account. Free for non-monetary development/pilot where permitted; Pro when funded/availability requirements warrant. |
| Separate managed Postgres + auth (Neon, self-hosted auth, etc.) | Separate components and account setup; no price assumed | More integration and credential work; revisit if actual Supabase capacity or feature blockers appear. |
| Railway | Free experimentation credit; Hobby $5 minimum for solo projects, Pro $20 minimum for teams, usage offsets subscription; resource overages possible | Preferred hosted MVP on Pro subject to user authorizing spend. Team access, Node persistent compute and region match. One service initially. |
| Vercel | Hobby $0, personal/noncommercial; Pro $20/month, additional deploying seats may cost more | Existing free account does not establish eligibility to deploy a startup product there. Use for permitted private prototype only, or upgrade if selected later. Node route handler remains portable. |
| Render | Hobby workspace $0 plus service compute; Starter $7/month, 512 MB, free web spins down; team Pro workspace $25 plus compute | Lower solo demo floor, but team access costs extra and cold starts/512 MB constrain an integrated app. Useful fallback for a single-operator permitted prototype; don't share accounts. |
| Supabase Auth + external wallet connector | Supabase Web3 + Google; Reown free Starter for early use, one project and usage/account limits | Chosen. Avoid paid embedded custody/auth services for initial product. |

Sources checked 23 November 2026: [Supabase pricing](https://supabase.com/pricing), [free/Pro billing](https://supabase.com/docs/guides/platform/billing-on-supabase), [Railway pricing](https://docs.railway.com/pricing), [Railway team plan](https://railway.com/pricing), [Railway billing](https://docs.railway.com/pricing/understanding-your-bill), [Vercel Hobby](https://vercel.com/docs/plans/hobby), [Vercel pricing](https://vercel.com/pricing), [Render pricing](https://render.com/pricing), [Render free limits](https://render.com/docs/free), [Render team access](https://render.com/docs/team-members), [Reown plans](https://reown.com/learn/reown-pricing-plans-explained). Prices are public USD plan rates, not vendor quotes or actual invoices. Verify workspace access, current prices and product permission at provisioning.

### Cost estimate and spend decisions

| Stage | Monthly recurring infrastructure estimate | Assumptions |
|---|---:|---|
| Local development | $0 incremental | Existing computer, Docker local Postgres or Supabase local stack when running; free test project/RPC within limits. |
| Shared hosted MVP/testnet | $20–30 | Railway Pro $20 minimum; Supabase free, RPC/connector free within allowances. Small one-service Node app. |
| First funded release (one production DB) | $45–60+ | Railway resource/plan $20–35, Supabase Pro $25; usage and additional projects may raise cost. Separate staging may cost more. |

Railway resource assumptions for a low-traffic service: average 0.5–1 GB RAM × $10/GB-month and 0.15–0.5 vCPU × $20/vCPU-month = roughly $8–20 compute; minimum team plan $20 applies, then egress and peaks. Measure memory and CPU under real concurrent flows; do not equate maximum allocated capacity with average consumption. Local/shared test data needs no paid domain, separate Redis, Kafka, external analytics, paid sports data or paid embedded wallet. Actual venue API/data fees, audit and provider charges, chain gas, payment operations and backing capital are separate and currently unknown. No paid resource has been created.

Enable usage alerts and monitor database/RPC and connector caps. Railway hard caps can shut down jobs and web service; hard limits suitable for disposable environments must not strand outstanding real positions. Funded operation needs a reserve and safe shutdown/claim plan. Confirm before buying any plan. [Railway cost controls](https://docs.railway.com/pricing/cost-control) · [Alchemy pricing](https://www.alchemy.com/pricing).

## 2. Deployment topology

```mermaid
flowchart TD
    Browser[Mobile browser / wallet] --> Web[Next.js consumer web]
    Web --> Auth[Supabase Auth]
    Web --> API[Same-origin Hono API /api/v1]
    API --> Social[Accounts groups rooms drafts - B]
    API --> Econ[Market contest ledger intent resolution - A]
    Social --> PG[(PostgreSQL private schema)]
    Econ --> PG
    Econ --> Chain[Chain-neutral port]
    Chain --> Base[Base adapter]
    Chain -. later .-> Solana[Solana adapter]
    Econ --> Venue[One verified venue adapter]
    PG --> Jobs[Durable job / outbox]
    Cron[Supabase Cron] --> Drain[Authenticated worker drain]
    Drain --> Jobs
    Drain --> Econ
    Drain --> Notify[In-app notification delivery]
    Social --> Evidence[Private evidence storage]
```

One deployable consumer Next.js package with server-only route bridge to Hono; A and B retain separate logical packages. Railway service listens on assigned PORT, healthy only when migrations/current schema match, secrets/config valid and DB reachable. Both Supabase and Railway run in Singapore to reduce cross-region latency. A later Vercel Pro Node deployment can use the same route bridge and a transaction-mode pooler. Regions are provider configuration, not a product dependency. [Supabase regions](https://supabase.com/docs/guides/platform/regions) · [Railway regions](https://docs.railway.com/deployments/regions) · [Railway monorepo](https://docs.railway.com/deployments/monorepo).

Current repo is pnpm 11.18.0, Node 24.18.0, Next 16.4.5, Hono 4.13.16. Existing GitHub workflow deploys three legacy Vercel projects on any change under packages/root config. B will add consumer-specific CI and deployment, narrow legacy path filters to legacy packages/dependencies, and ensure a consumer build never imports partner SDKs or requires Foundry. Affected shared root config may still require both checks. Preview builds must use isolated test data, not production ledger.

Proposed new package graph:

- `consumer-web` imports shared contracts/client in browser; API route imports consumer-api entry server-only.
- `consumer-api` mounts B modules and A factories using provided DB/auth ports, imports pure prediction-core and chain/provider adapters server-only.
- `consumer-contracts`: pure schema, branded references, runtime validators, fixtures, no ORM/API/React/SDK. C0 schema proposal is pre-freeze.
- `prediction-core` and `consumer-chain` owned by A. Pure economic math remains network-independent. A owns Base/venue SDKs, B owns wallet UI and shared boundary types.
- Keep legacy packages, provider config and deployment domains isolated from new app. Preserve archived claim/vote tools pending D08 and PR46 review.

Infrastructure projects: local and shared integration test, then separate funded environment once required. No preview pointing at funded database. Use actual distinct Supabase project or local stack; no mixing sandbox and production balances or provider accounts. In day-to-day tests use explicit non-redeemable test assets with deterministic fixture provenance. Real venue read-only catalog data can coexist as a different source.

## 3. Auth and wallet ownership

Founder approved both login options. Anonymous users can explore public listings and accepted limited invite previews. On join/create/save/sign financial intent, require a session. User uses Google or Web3 wallet login; login creates stable internal principal. Wallet connection/proof is required for crypto-backed commits, with independent provider account authorization if needed for external execution.

- Use Supabase Auth managed PKCE Google OAuth (minimal openid/profile/email scopes), server-verified wallet sign-in with chosen wallet; redirect allowlist exact app origins. No Google tokens needed for application actions. Google setup requires OAuth project credentials, registered callback and correct allowed test users. [Google provider guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
- Supabase documents both Ethereum and Solana wallet login. Use explicit wallet selection (EIP-6963 supported by current legacy wallet utility) and mobile connector provider. Reown connection is separate from application auth; pass selected provider to Supabase sign-in or standard signed login message via documented API. No session generated from a bare wallet address. [Supabase Web3 auth](https://supabase.com/docs/guides/auth/auth-web3) · [Reown FAQ](https://reown.com/faq)
- Server verifies user/session through Supabase SDK (`getClaims` for identity, `getUser` for current user/critical operations), validates provider/project issuer/audience/expiry, maps verified auth subject to stable internal ID. Derive roles from DB, never client fields or mutable user metadata. Cookie-based SSR/PKCE; explicit refresh/logout, same-origin Origin checks on writes, non-cacheable private responses. New Hono session handler relies on verified cookie context. [SSR guide](https://supabase.com/docs/guides/auth/server-side/creating-a-client)
- Wallet login and transaction-capable wallet proof are separate. Google-first accounts link a wallet by signing a short-lived server challenge bound to user/session, domain, chain, purpose and nonce; A's adapter validates chain-specific proof and B atomically records unique verified link. No signature sent to unrelated providers; no seed phrases, password collection or arbitrary authorization. Connect/disconnect alone changes no identity.
- Explicit identity linking through managed provider when supported. On wallet sign-in use verified provider identity, enforce unique linked wallet association and explicit linking/re-auth. Funding-only linkage does not silently become a sign-in alias. If provider cannot link Google-first to wallet login in place, retain Google method plus verified funding wallet, optionally add verified recovery/sign-in alias only after proof of both identities. Never merge existing accounts or balances by email/address display. Cross-chain public keys use namespace+canonical account, and Base asset ownership uses specific network. Freeze link/recovery behavior in C1.
- Session switching is an intentional change: clear in-memory private views, cancel stale quote UI, preserve pending actual receipts under original principal, re-read capabilities and wallet after change. User can sign out without losing their financial rights. Account recovery via explicitly verified provider links; never let support silently transfer funds.
- Rate limit signup/invite/publication/commit. Wallet accounts need not have an email; no unique-human claim. Use DB-backed abuse/eligibility counters for grants/limits; add managed CAPTCHA if needed. Prevent duplicate sandbox grant by principal/epoch/asset uniqueness and reasonable wallet abuse limits, no World bypass.

## 4. Chain-neutral anchoring and funds

Base Sepolia chain ID 84532 and Base mainnet 8453; verify actual network and configured asset contract in each environment. Preferred USDC denomination scale 6 once the selected asset is verified. Testnet users need test gas and designated test asset; do not accept real tokens in sandbox. Alchemy is a cheap starting RPC when available (free tier 30M compute units per month; limits account-wide). Confirm actual endpoint and credentials in C1. [Base chain IDs](https://docs.base.org/base-chain/api-reference/ethereum-json-rpc-api/eth_chainId) · [Alchemy free tier](https://support.alchemy.com/articles/5827006872-what-is-included-in-the-free-tier) · [Circle supported networks](https://developers.circle.com/circle-mint/supported-chains-and-currencies).

Port proposal in [social contract](C0_SOCIAL_CONTRACT.md): normalized account, asset and transaction references, capability features for signing/escrow/anchor, preparation tied to immutable commands, proof verification, confirmation and query/reconciliation. B should not encode Solidity calldata or call EVM SDK from group, draft or identity models. EVM signing/address logic lives in Base adapter/wallet connector. Solana future programs/accounts, SPL assets, signature/finality and message layout differ; implement independent adapter using same business invariant tests. [Solana core concepts](https://solana.com/docs/core)

What belongs on-chain: recommend actual native pot escrow and settlement obligations with predetermined payout rules when real assets are supported, and versioned integrity commitments for terms and outcome/receipt evidence. A selects precise custody design, contract functions, authority/refund behavior and trust model with evidence; anchoring hash alone is not custody. A's ledger mirrors reconciled chain funds or confirmed provider settlements; it cannot treat DB credits as money without backing. Private groups, notes, identities, emails, draft pre-consent and evidence do not go on-chain by default. For private pool funding, blockchain transfers and addresses may remain publicly observable; privacy promise must explicitly cover only app content, not on-chain invisibility.

Persist immutable digests, domain and schema version, network, asset, operation ID, transaction ID and event index plus reconciliation cursor. Observe finality according to A's chain policy; do not credit on pending or wallet popup. Handle wallet reject, wrong chain, replaced transaction, reverted/unknown, reorg, duplicate event, unavailable RPC and lost browser. Same command may retry only with reconciled actual status. No bridge or chain switching of existing holdings implied by portable code. External venue execution can require own asset network/provider account independently of Base; never assume Polygon/other venue funds are Base USDC. Use same normalized funding evidence with distinct rail identifiers.

## 5. Database, transaction and jobs

Create private schema (`consumer`) with separate runtime role and migration owner. Runtime DB role is not superuser/migration owner; no public Data API table grants on financial/social internals. B routes use membership/role and account ownership guards on every command and query, not only UI. Privileged service connection does not excuse authorization tests. If direct API exposure needed for auth/storage, use policy-scoped private bucket and short-lived signed read only after authorization. No direct browser table mutations.

Persistent Node service using pg.Pool with bounded pool (start 4 connections, measure); direct DB if supported, Supavisor session mode for IPv4, TLS with verified certificate. Migration runner uses separate connection and advisory lock plus immutable ordered migration manifest. If serverless later, choose transaction pooler with driver restrictions, small per-instance pool and no session state assumptions. [Supabase connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres)

Recommend short transactions with explicit deterministic parent row locks and optimistic resource versions (C0 A co-review). Order: authenticated user/account eligibility and group/membership/roster/draft context rows, then A-owned resource and account/intent/reserve rows in jointly agreed order, then receipts/outbox. Sorted IDs within collection. Both social membership mutations and financial operations use same locks/transaction handle. For cross-resource cases, define one exact total ordering before C1; never combine nested use of different DB sessions. Handle retryable serialization/deadlock at whole command boundary with idempotency; never retry outbound provider automatically. A may choose SERIALIZABLE if invariant/latency testing requires. See proposed contract for examples.

A owns durable job/outbox storage: job ID, kind, resource ref, sequence/idempotency key, runAfter, attempts, lease owner/until, last code, completed time, state; index runnable jobs and dedupe unique. Insert in transaction creating authoritative events. Worker claims small batch under short DB lock, commits lease, performs network work outside transaction, then persists reconciled results under same idempotency. On crash/expired lease, recover provider status first. Backoff, cap batch concurrency, dead-letter + operator review; no stuck in-memory timers. B delivers in-app notifications with recipient/resource authorization at delivery; dedupe by fact/recipient. No email subscription cost in initial build unless user approves, Google auth recovery is managed auth.

Use one Supabase Cron invocation each minute to call the authenticated private worker drain on Node host with a narrowly scoped rotatable secret stored server-side and Supabase Vault. Authenticate endpoint before any job operations, limit requests, keep no privileged DB/API key in public JS. A defines deadlines enforced in entry commands, not reliant on cron precision; jobs handle eventual processing. Railway always-on service, no sleep/autoscale initially; test durable recovery after restart. Local worker command executes same drain; one shared environment only. [Supabase Cron](https://supabase.com/docs/guides/cron) · [scheduled functions](https://supabase.com/docs/guides/functions/schedule-functions)

## 6. Environment and setup (C1)

Prepare a new isolated environment template with names only, no secrets. B owns setup and route composition. Use only names reviewed with A:

| Config | Scope | Owner |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | public auth URL/client key | B |
| `CONSUMER_DATABASE_URL`, `CONSUMER_MIGRATION_DATABASE_URL` | private runtime/migration DSNs; distinct roles | B |
| `CONSUMER_APP_ORIGIN`, `CONSUMER_ENVIRONMENT` | configured exact origin/env | B |
| `CONSUMER_JOB_SECRET` | private scheduler-only credential | B/A |
| `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` | connector identifier; allowlist origins | B |
| `BASE_SEPOLIA_RPC_URL` | private RPC | A |
| `CONSUMER_CHAIN_CONFIG` | validated per-env chain, test token and contract/anchor IDs; no secret | A |
| chosen provider-specific sandbox keys | server-only or per-user supported authorization | A |
| Google OAuth ID/secret | configure in Supabase dashboard provider or supported CLI secret config; never public secret | B |

Account/setup work for founder or B with authorized account access:
1. Create or select an isolated Supabase project (Singapore, free for development), invite A through workspace access. Copy project URL/publishable key and DB runtime connection parameters into a new consumer-only local env; never paste credentials in chat. B configures separate role and migrations.
2. Enable Web3 Ethereum login and Google provider; register exact local/shared callback URLs. Google Cloud OAuth credentials only in provider settings. Test desktop/mobile wallet and login/session redirect before build checkpoint.
3. Create/authorize a Reown project for wallet connection if needed, limit allowed origins and use default connector/testnet (no embedded custody). Verify wallet selection/expiry. A creates or reuses a dedicated Alchemy Base Sepolia key; no legacy secret reuse.
4. After local C1 foundation passes, deploy one Railway service from consumer branch using approved plan/budget; bind PORT; private test environment. Configure migration command under reviewed deployment workflow, job drain/Supabase Cron, restricted health/status. Verify no deployment change to legacy Vercel.
5. Before real funds, isolated funded configuration and reviewed permission/custody/workflow, appropriate backup/restore and key ownership. Record actual costs/quotas; operator and reviewer permissions from C0.

No dashboard work is done in this proposal. The founder's existing Vercel Hobby account is confirmed. If needed we can provision local/test infrastructure first without any paid subscription.

## 7. Deliverables and C0 handoff

- Product journeys, permission matrix, candidate schemas/ports, migrations, fixture test cases and UX acceptance: [C0_SOCIAL_CONTRACT.md](C0_SOCIAL_CONTRACT.md).
- Clickable local test-data prototype: [prototype.html](prototype.html). All quotes and receipts in the prototype are fixed illustrative fixtures, never real orders. It exercises native pool, team competition, ownership/contribution and acceptance/changed-draft paths.
- Actual legacy dependency inventory: [WORLD_ENS_INVENTORY.md](WORLD_ENS_INVENTORY.md).
- A should return chosen provider and ownership capability matrix, exact economic fixture set, Base custody/anchor proposal, ledger transaction lock ordering, route factories and proposed persistence names. A/B jointly freeze runtime schemas/validator package and migrations first; use C0 version 0.1 only after both engineer approvals. C0 remaining decisions tracked in [decision log](../DECISION_LOG.md).

Build target 6 December. C0 closes 24 November if technical inputs reviewed. C1 shared schema + two-account integration 26 November; C2 native/contest 30 November; C3 actual supported execution 4 December; C4 integrated MVP 6 December. Founder recruits real groups after C4. Both engineers can run local experiments now.
