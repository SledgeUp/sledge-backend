# Engineer B — C0 handoff

**Date:** 23 November 2026 · **Baseline:** main 6a95b94 · **Status:** B research/proposal artifacts ready for A review; shared C0 gate remains open.

We are building the new consumer marketplace, not extending the hackathon pricing system. No existing deployment, credentials, database, contracts, namespace or provider account was modified in B0. No production schema or paid service was provisioned.

| Artifact | Read for |
|---|---|
| [Platform architecture and research](C0_PLATFORM_DESIGN.md) | Chosen candidate stack, hosting comparison/costs, auth, wallet, Base/Solana boundary, data and durable jobs, setup sequence |
| [Social contract and product design](C0_SOCIAL_CONTRACT.md) | Journeys, capability/privacy matrix, role and resolution proposal, tables, API/transaction ports, proposed fixture contract |
| [Clickable C0 prototype](prototype.html) | Open directly in a browser; Google/wallet login, native pool, competition, two-person collaborative draft, approvals and receipt states |
| [Fixture data](fixtures.json) | Three synthetic group scenarios plus separate sponsor example; illustrative inputs to reconcile with A |
| [World/ENS inventory](WORLD_ENS_INVENTORY.md) | Existing integration surfaces to exclude from the new app, preserved legacy access and D08 obligations |
| [B1 implementation](B1_IMPLEMENTATION.md) | Branch foundation, isolated setup, local commands, verification and integration checklist |
| [B2 implementation](B2_IMPLEMENTATION.md) | Native pool and contest practice journeys, SQL migration, fixtures, tests and A2 reconciliation boundary |
| [B3 implementation](B3_IMPLEMENTATION.md) | Collaborative slips, consent, capability gating, private receipts and reconciliation with A3 |
| [B4 implementation](B4_IMPLEMENTATION.md) | Privacy, moderation, onboarding, release config, analytics, restore rehearsal and remaining gates |

## Founder-confirmed inputs

- Existing Vercel team is Hobby/free. No fixed spending budget; choose lowest-cost suitable team architecture and obtain spend approval before a paid service.
- Wallet and Google sign-in; wallet proof and correct network required for crypto commitments, not browsing/social participation.
- Base first and a future Solana version via replaceable chain ports; current research recommends Supabase PostgreSQL/Auth/Storage and a single Next/Hono Node service.
- Cricket/football cohort recruitment after full MVP, category-agnostic elsewhere; 6 Dec target and no unilateral scope reductions. No recruitment performed in C0.

## Proposed common choices for A to confirm

1. One managed PostgreSQL database with private schema, explicit transaction handle, SQL migrations, separate B and A module prefixes. B owns migration runner/composition. A provides exact dependency list and lock order across its accounts/ledger/intents.
2. Stable app principal ID, no mandatory wallet address, and B's transaction-compatible group/draft/roster/wallet authorization port. A receives verified principal from server context, not client claims.
3. Opaque immutable IDs, integer minor units and typed asset/rail/environment; normalized chain account/receipt refs. EVM Base adapter contains network-specific requests, confirmations and custody. A supplies exact prepared action, receipt and proof variants.
4. Authoritative A-owned read models and commands for economics, funding, provider and resolution, never B-calculated real payouts. One durable outbox/job system, external I/O outside DB transactions, A domain jobs and B notification delivery. Separate test/real environments and explicit provider capability.
5. Draft revision/digest and roster version lock in the same transaction as economic financial intent/entry; consent is amount/owner/terms-specific, not a social role. Jointly held execution only if demonstrated; separate individual tickets have separate ownership and actual receipts.
6. Native fees, minimums, refund/tie/void/sponsor policies, verified provider capabilities and fallback, test credit policy, funding custody, exact cutoffs/review times and named operator coverage remain to be agreed with A. B recommends the resolution path and candidate timing in the social design.

## Verification performed

- Fixture arithmetic checked with Node: 100-credit native pot, 20 gross and 8 net; contest scores 3/3/2/1 and 400 total prize, Blue allocations 120/80; separate sponsor example 100/2; hypothetical joint quote 30+20 and 120+80.
- Standalone prototype JavaScript parsed and state transitions exercised using a Node VM with a minimal DOM test harness: Google/wallet, invite, creation/entry/yes result, void/refund, roster unanimous approval, tie results, contributor-specific pick actions, unsupported mode disallows submission, changed revision clears approvals, unknown stays pending, confirmed joint/separate receipts, account link and sign-out.
- The prototype uses synthetic in-memory state only. No actual browser rendering/mobile/accessibility audit, auth, database concurrency, provider or blockchain test was claimed at this design checkpoint. Open in a browser for a human walkthrough; both engineers should review the flows before implementation.
- Legacy inventory is code inspection at the baseline with A's dated read-only snapshot, not fresh onchain retirement evidence.

## C0 review and sequencing

At the joint C0 review, combine A's economic vectors, venue capability report and normalized state/chain design with these inputs. Resolve the items above; record agreed state types/ports and dependencies in [decision log](../DECISION_LOG.md). B then merges the executable `consumer-contracts` package, validated schemas, fixture version, migration order and tests in one reviewed PR. A and B branch separately from that exact merged checkpoint. This handoff is deliberately pre-freeze, so neither agent builds a competing production schema.

For C1, use an isolated free Supabase project with real credentials configured by the owner outside chat; exact redirect settings and DB roles verified. If local Docker is not running, use an approved isolated test project. Configure Google OAuth and the mobile wallet connector. A sets up Base Sepolia and provider test access. Start locally free; approve spend before a hosted team deployment. Hosting estimates and steps are in the platform doc.
