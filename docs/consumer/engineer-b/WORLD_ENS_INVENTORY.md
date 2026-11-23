# C0 — World ID and ENS isolation inventory

Owner B · 23 November 2026 · **Plan only; no retirement actions authorized.** Complement A's [venue dependencies](../engineer-a/VENUE_DEPENDENCY_INVENTORY.md). The consumer MVP should not require any of these integrations; the existing Sepolia app remains a distinct product deployment until D08 is reviewed.

## What replaces the integrations

| Legacy function | Consumer replacement |
|---|---|
| World verification and one-human capacity voucher | Normal verified login, account and wallet ownership checks, explicit participation/funding limits and abuse/rate controls. One account is not proof of one human; do not display a World verification badge. |
| ENS squad identity/records | Stable internal group/room IDs, group slug for discovery, revocable invite links, server-owned membership/permissions. No domain registration. |
| ENS outcome and delegated signature | Versioned market criteria, designated proposer/reviewer roles, authenticated evidence, objection and final resolution records, audit trail; optional chain anchoring via A's replaceable adapter. |
| ENS resolver permissions and subnames | Scoped database authorization checked server-side in each command, not ownership of a resolver or name. |
| ENS metadata discovery | Consumer catalog and group API; source IDs and timestamps. Existing provider data remains explicitly identified. |

## Source and configuration manifest

| Area | Legacy dependencies / locations | Consumer action; legacy remains untouched |
|---|---|---|
| Web login/UI | `packages/web/src/app/page.tsx`, `features/live-trading.tsx`, `lib/world-errors.ts` and tests, `@worldcoin/idkit` in package manifest | New account and wallet screens in consumer app. No IDKit import, demo verification, capacity binding, or dependency on legacy wallet session. Reuse only generic wallet selection ideas with appropriate provenance. |
| Web groups and voting | `packages/web/src/features/{ens-outcomes,ens-permissions,squads,voting}.tsx`, legacy ENS styles and routes | DB group UX, own roles, evidence/result and consent screens. No ENS resolution, signer or record write UI. |
| API World | `packages/api/src/world.ts`, `factory.ts`, associated tests, `@worldcoin/idkit-core`; app `/api/idkit/status`, `/rp-signature`, `/verify` and fixture identity routes | New consumer auth/session composition. Do not use old proof tables, capacity signer, demo identities or verifications. |
| API ENS | `packages/api/src/{ens-outcomes,live,voting,app,factory}.ts`; `/api/ens/records`, `/prepare-write`, `/permissions`, `/permissions/:operation`, `/permission-checks`, `/permission-evidence`; `/api/live/ens-vote` and prepare/submit | New groups/result modules behind consumer routes. No ENS metadata dependency. Old endpoints remain available as part of legacy app where needed. |
| Shared dependencies | `packages/ens`, `packages/interfaces` legacy HumanID/name/resolver shapes, `packages/protocol-client` legacy engine/voting/ABI and digest scripts; legacy `packages/api-host/next.config.ts` transpilation | Separate `@vertigo/consumer-contracts`; no consumer imports from these packages or indirect partner SDKs. Keep old schemas and package manifests for claim/resolve tooling. |
| Admin/contracts | `packages/admin/src/components/{Squads,Venues}.tsx`; `CapacityGate.sol`, `SquadVoteResolver.sol`, `EnsOutcomeCodec.sol`, `VertigoFactory.sol`, `packages/contracts/script/` deployment and ENS upgrade/setup scripts | A/B new admin and economic adapters. Existing contracts, historical ABIs, operator keys, resolvers and scripts remain isolated. No deployment/upgrades during C0. |
| Environment / CI | `WORLD_APP_ID`, `WORLD_RP_ID`, `WORLD_RP_SIGNING_KEY`, `WORLD_ACTION`, `WORLD_EXPECTED_ENVIRONMENT`, `WORLD_VERIFICATION_REQUIRED`, `CAPACITY_SIGNER_PRIVATE_KEY`, `CAPACITY_GATE_ADDRESS`, `ENS_PARENT_NAME`, `ENS_RESOLVER_ADDRESS`, `ENS_NAME`, `ENS_NETWORK`; `.github/workflows/deploy.yml`, old Vercel project config; legacy RPC URLs | Separate consumer-only env example/build targets, no sensitive values copied or logged. Narrow legacy CI triggers with A so consumer changes do not accidentally deploy old projects; do not remove existing hosting envs. |

This is an inventory of integration-bearing surfaces, not a deletion list. Confirm exact transitive dependencies during C1 and before any eventual cleanup. No legacy account data, proofs, vTEST balances or positions become new user accounts or credits. No private-key, DNS or ENS record modifications.

## Why D08 matters

A's [16 November read-only snapshot](../engineer-a/LEGACY_INVENTORY_2026-11-16.md) recorded 14 engines, 158 unsold/unclaimed positions (136 blocked by unresolved past-close events), 91 unresolved past-close events and 3 opened vote records. Those are **dated**, not current counts. Even though the asset was a valueless test token, claims and resolution behavior should remain accessible. Old position rules, operator roles and evidence are not rewritten.

Before D08 approval, both engineers must refresh that snapshot, check the controlled ENS parent name and resolver ownership/routing/expiry, permissions, published outcome records and verification/capacity dependencies, confirm operator availability, and demonstrate actual surviving legacy read/claim/resolve paths. Review outstanding imported/pending votes and preserve their original evidence. Obtain explicit authorization before any change to names, delegations, signer, old deployments or hosting. Document archival sources/ABIs and rollback plan with A. PR46 is not authority to remove those paths.

## Isolation acceptance checks for B (C1–C4)

- Consumer build, login, create/join and test entry run without World/ENS configuration, partner packages, legacy signer, name, or Sepolia-specific engine.
- Inspect consumer dependency closure and route graph; new env validation must not request any legacy credentials.
- No false human verification; ordinary roles and wallet proof tested separately. All UI labels and API receipt metadata describe their actual authority.
- New app has no code path to mutate an old contract or ENS record. Existing legacy build and legacy operational tests remain separate. Workflow changes cannot redeploy legacy unintentionally.
- Final global deletion, if ever desired, follows recorded D08 decision and explicit rights/operations handoff, not the MVP deadline.
