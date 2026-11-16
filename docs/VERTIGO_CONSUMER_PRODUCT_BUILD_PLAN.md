# Vertigo: from hackathon prototype to consumer product

**Prepared:** 13 November 2026  
**Engineering handoff updated:** 16 November 2026  
**Repository baseline:** latest `main`, `d7c9717`, pulled before this review.  
**Team:** two engineers, with founder-led research, distribution and operations.  
**Planning scope:** product demand, user experience, economics, architecture and execution. Local laws and regulations are outside this revision’s decision criteria.
**Revision:** recommendations incorporated as working defaults: private sports-friend groups, a free-points pilot, transparent graded bundles, platform-provided backing and server-ledger settlement. Section 19 separates remaining implementation blockers from later decisions. Regulatory constraints remain outside the current planning scope.
**Engineering handoff:** [two-engineer delivery plan](consumer/TEAM_BUILD_PLAN.md), [Engineer A](consumer/ENGINEER_A.md), [Engineer B / user](consumer/ENGINEER_B.md), [shared contract](consumer/SHARED_CONTRACT.md), [decision log](consumer/DECISION_LOG.md). These refine ownership and build isolation, not the agreed product scope.
**Status:** proposed product direction and implementation plan, not authorization to delete integrations or change existing positions. No product code, deployments or secrets were changed for this document.

## Reading guide

- **Founder decisions:** sections 1–4 and 19–20.
- **Product and economic rules:** sections 5–9.
- **Removal strategy and architecture:** sections 10–11.
- **Friction, trust and delivery:** sections 12–16.
- **Metrics, growth and funding:** sections 17–18.

## 1. Recommendation

Build **a private prediction club for existing groups of 5–15 friends who already watch and discuss sport together**. Start with one competition and reachable group-chat community. Run the first **four-to-six-week consumer pilot with free points**, equal starting balances and bounded seasons. Monetary stakes remain a later product option, not a requirement or a prohibited direction.

The product promise is: **“Make predictions with your friends, see who called it, and keep the conversation going.”** The ordinary product journey should work from an invitation link without requiring wallet expertise, gas, token minting, proof of humanity, ENS names or contract deployment. Use managed account login and a server-authoritative ledger for this pilot. Onchain escrow is a later custody/trust decision if monetary stakes justify it.

Remove 1inch, Uniswap, World and ENS from the new consumer application's required path. Do not require blockchain transactions, NFTs or manual claims in the ordinary user journey. Decide separately how balances are funded and settled if monetary stakes are selected. Merely replacing the routers with a direct contract call would remove two integrations while keeping most consumer friction.

Keep the existing implementation as a documented research/demo system. Preserve its receipts, licenses, tests and outstanding position terms. Reuse the useful mathematics, UI patterns and learning; do not make the old protocol the mandatory architecture of the new app.

Points are an experiment in social motivation and repeat use, not proof that monetary stakes would or would not work. Do not sell extra points during this pilot. Keep paid recruitment incentives out of the retention result. If points fail, investigate relevance, hosting and incentives before assuming cash will fix the product.

### Working defaults incorporated in this plan

| Area | Working default | Tradeoff accepted |
|---|---|---|
| Audience | Existing sports-watch groups of 5–15; one competition | Narrower initial audience, clearer recruitment and recurring results |
| Economy | Free points for the first four-to-six-week pilot; no purchasable top-ups | Lower payment friction and comparable standings; monetary motivation remains untested |
| Pricing | Independent binary single-event markets; quantity-based orders | Simpler, explainable prices; no claim of joint correlation pricing |
| Combinations | Two- or three-event bundles within the initial pilot, after singles work | Retains the combination experience without inheriting every LOPMM constraint |
| Payouts | Equal contingent share quantities by default: 0 / x / 2x / 3x | Equal payout increments require unequal spending when event prices differ |
| Backing | Platform provisions points backing automatically | Hosts avoid liquidity setup; Vertigo owns economy tuning and abuse controls |
| Resolution | Named resolver and backup, evidence, objection window and independent appeal | Accountable human operation rather than participant-majority voting |
| Architecture | Managed login, PostgreSQL ledger, server pricing, automatic settlement | Centralized operation and trust, with a simpler user journey |
| Business model | Free participation; test demand for host tools after repeat use | Subscription willingness to pay remains a hypothesis |

These are planning defaults, not an unresolved request to choose between all eight directions again. The narrower questions in **section 19** must be closed before production implementation; research and disposable spikes can proceed meanwhile. No integrations have been removed by this planning update.

## 2. Evidence, assumptions and research boundaries

### What was inspected

The repository README, current API configuration, wallet/session flow, portfolio aggregation, product status, protocol pricing policy, research write-up, and dependency notices were reviewed. The latest pull changed API/RPC/client code. Existing local work, including the ENS one-pager edits, booth document and generated artifacts, was preserved.

Relevant starting points:

- [Current implementation guide](HOW_VERTIGO_WORKS.md)
- [Pricing policy](protocol/PRICING.md)
- [Working research paper](VERTIGO_RESEARCH.md)
- [Deployment operations](DEPLOYMENT.md)
- [Implementation history](STATUS.md)
- [Dependency and licensing notices](../THIRD_PARTY_NOTICES.md)

The paper and tests are engineering assets, not independent proof of product demand, complete market coherence or a defensible “first ever” claim. No new user interviews, security audit or production load test was conducted for this plan.

### Evidence versus hypotheses

| Statement | Status | Consequence |
|---|---|---|
| Vertigo can quote, purchase and settle prototype positions | Supported by repository code, tests and historical receipts | Reuse learning, but separate testnet evidence from consumer demand |
| Friends will return weekly without monetary rewards | Unvalidated hypothesis | Test before a full rebuild |
| “Prediction markets for friends” is a new category | Not supported | Compete on a specific group experience and distribution advantage |
| Existing wallet membership means a market is private | Not supported by the prototype architecture | Enforce privacy in authorization, queries, storage and sharing |
| Old graded payouts always pay zero for all-wrong | False on some historical correlated books | Define new semantics explicitly; do not change existing entitlements |
| Removing integrations automatically creates a viable consumer product | False | Retention, economics, reliability and support still need validation |
| Blockchain is necessary for the first retention experiment | Unproven | Keep it outside the first consumer path |

All numeric targets, budgets and timelines below are planning hypotheses. They are not established market benchmarks or vendor quotations.

## 3. What the market research changes

### Competitor and substitute map

| Product/substitute | Relevant evidence | Implication for Vertigo |
|---|---|---|
| Manifold | Its own FAQ describes social prediction, user-created markets, quick account entry and a non-cash currency | “Social + play money + user questions” is insufficient differentiation |
| Metaculus | Its scoring documentation describes forecasting scores over time | There is a useful alternative to making every interaction a trade |
| Polymarket | Official help makes predefined resolution rules and sources central to settlement | Question quality and resolution are core product work, not an oracle checkbox |
| Existing group chats and polls | Substitute hypothesis to investigate with users, not a measured competitor study | Vertigo must earn a place beside a chat, rather than demand the group move all conversation |

Sources: [Manifold FAQ](https://docs.manifold.markets/faq), [Metaculus scoring](https://www.metaculus.com/help/scores-faq/), [Polymarket resolution](https://help.polymarket.com/en/articles/13364518-how-are-prediction-markets-resolved), [Polymarket clarifications](https://help.polymarket.com/en/articles/13364548-how-are-markets-clarified).

### Proposed initial niche

Recruit **existing groups of 5–15 friends who already watch and discuss sport together**. Select one competition with several scheduled events and publicly checkable results. Use templates for those events while allowing tightly scoped custom Yes/No questions. The specific competition and first hosts remain D01 in section 19.

This audience is a hypothesis: existing friendships, a recurring schedule and external outcomes may make a good retention loop. Test it rather than describing it as proven demand. Initial templates should avoid private-person humiliation, harmful incentives and results participants can manipulate.

Entertainment and other hobby groups are later expansion candidates. Do not launch a generic global crypto-price feed, a workplace forecasting system and a friend-group product at the same time. The sports entry point is a distribution choice, not Vertigo’s permanent category.

### Proposed differentiation to validate

- An invitation lands on a relevant prediction, not a global feed or wallet screen.
- A group can get its first resolved round in a day or weekend.
- Picks, reasons and the final recap create conversation worth sharing back to the existing chat.
- Clear outcomes, trustworthy history and fair seasons make reputation meaningful.
- A host gets templates and reminders rather than a trading terminal or protocol admin console.

Defensibility, if it develops, is retained communities, trusted host workflows and a repeatable acquisition loop. A complex pricing engine alone is not a consumer moat.

## 4. Discovery before the rebuild

### Week 1 research plan

Interview 12–15 people across at least six existing groups, including hosts and ordinary participants. Recruit beyond the hackathon network. Ask about the last real conversation where friends disagreed about a future event; ask what they did, who settled it, and whether they returned to the question. Do not start by pitching LOPMM or asking “would you use this?”

Run a concierge experiment with three groups: the host supplies three clear questions, members make picks, and the founders produce a recap. Use a simple prototype or ordinary forms. Keep recruitment rewards separate from product-retention measurement. Record whether participants want points, recognition, prizes or stakes; do not pretend manually generated odds are live market prices.

Test these questions explicitly:

1. Do people want to express confidence, spend points, or simply record a pick?
2. Does a payout table make the activity clearer or more intimidating?
3. Does a bundle add enjoyment beyond three separate picks?
4. Will a host voluntarily organize a second round?
5. Are picks public within the group, or should reasons/picks be hidden until close?
6. What happens when the proposed result is unpopular?
7. Would the group invite another group without founder prompting?
8. What, if anything, would a host pay for: history, templates, organizer tools or customization?

### Discovery gate

Proceed if at least three recruited groups complete a round and at least two choose a second round without a financial incentive. These small samples establish only enough evidence to build the next experiment, not product-market fit. If activity depends on founder reminders, do not interpret account registrations as demand.

If users prefer simple forecasting, document that as a possible pivot. If interviews suggest monetary stakes are essential, record the evidence and estimate a separate funded pilot; do not silently turn the points experiment into a money product. Compare motivations without trying to ship both economies at once.

## 5. Consumer MVP scope

### Pilot scope is fixed; the money product is not

This implementation milestone is the free-points, server-ledger pilot. It includes two- and three-event bundles after the single-event vertical slice passes its economic and reliability tests. No deposits, withdrawals, purchased points, prizes or subscriptions are required for this experiment. This is scope control and an equal-playing-field choice, not a regulatory restriction.

A later monetary pilot requires a new backing-capital budget, payment/custody decision, funding and withdrawal flows, reconciliation and incident estimate. Its scope is not included in the eight-week baseline.

### The complete minimum loop

**Host creates a group → shares an invitation → friends join → members predict → event closes → result is reviewed → balances settle automatically → group gets a recap → host starts the next round.**

| Must ship for closed pilot | Add only after the loop works | Exclude from initial product |
|---|---|---|
| Managed account login; group-bound invitations | Additional payout shapes beyond equal-increment bundles | Required wallet expertise, NFTs and venue choices |
| Group membership, roles and private reads | More advanced forecasting/calibration views | Several competing balance/reward models at once |
| Season and fair starting conditions for the chosen economy | Optional PWA install/push | Global discover feed and public creator economy |
| Question templates and immutable rules after first pick | Carefully scoped creator subscriptions | Arbitrary APIs/oracles/AI-resolved outcomes |
| Single-event quote and purchase, followed by two-/three-event bundles | External results-source integration | ENS publication and onchain voting ceremony |
| Position details, costs, payouts and honest implied-price labels | Sell-back after validating the exit model | Cross-group trading and transferred balances |
| Comments/reasons, report/block and invite controls | Group export and organizer analytics | Full chat replacement, token launches or staking |
| Proposal, objection, appeal and automatic points settlement | Payment/custody adapters for a separately scoped monetary pilot | Native mobile apps before mobile-web retention |
| Recap, reminders, standings and account deletion | More categories and communities after product validation | Paid growth before group retention |

Use “group” in onboarding unless interviews prefer “squad”; one vocabulary throughout. Keep each existing group a private social space. A “season” is a bounded round of activity and rankings, not a fresh contract deployment.

## 6. Consumer screens and acceptance criteria

### Invitation and account

A visitor can preview the group name, host and invited question without seeing private membership/history. Sign in with one supported familiar method, then explicitly join. Preserve the invitation through authentication. Never force contact uploads. Invitations have expiry, revocation, use limits and a server-checked membership boundary; tokens are unguessable and stored hashed.

**Target:** a typical invited user reaches a first prediction within 90 seconds, tested on a phone and a slower connection. Record actual observed times and drop-off.

### Group home

Show a short “needs your pick” list, closing soon, results waiting for review, and the latest recap. Remove the globe, venue badges and seed-wallet statistics from the consumer home. Show a useful empty state with three relevant templates. Do not generate fake trading activity to make a group appear popular.

### Question creation

Start with a template; collect the question, Yes definition, source, exact closing time/timezone, determination time, source-unavailable rule and named resolver. Preview the member experience before publishing. Allow draft edits; after the first accepted pick, version and lock economic/resolution terms. Material correction requires cancellation and recreation, not silent editing.

### Prediction ticket

One outcome and an amount in the selected account unit first. Show available balance, actual cost, maximum return, losing return, net result and close time. Distinguish maximum loss from a probability. Label thin-market quotes as market-implied weights, not an objective probability of truth. No gas or confirmations. An expired or changed quote requires explicit review of the new terms.

### My predictions and results

Retain expandable position cards. Use “Predictions,” “Amount used,” “Possible return” and “Net result,” with the actual denomination clearly shown. Use points-specific labels only in a points mode. Show the resolution reason/source beside a settled prediction. Credit the ledger automatically; do not make users press Claim. Show component and whole-bundle status separately. The bundle’s final result requires every component to resolve; whether valid components credit earlier is explicitly decided in D02.

### Social loop

Require a lightweight explanation only where it helps, not before every pick. Reactions and a result recap should link back to the same group. Share previews contain no private balances, membership or picks unless the group explicitly enables them. Use a transactional outbox for notifications; users control reminders and quiet hours. Do not begin with a full messaging system.

## 7. Pricing: simplify the product contract before the algorithm

### What is worth keeping

The TypeScript model, deterministic integer arithmetic, payout-table representation, version checks, parity fixtures and reserve accounting are useful assets. The current graded rule, floor bounds, expensive target search, mixed-history offsets and inability to sell multi-event positions are product constraints, not UI issues.

The research write-up notes that fresh graded bundles reduce to independent single-event orders. Historical correlated books can leave a positive all-wrong base. Therefore “linear partial payouts” and “pricing correlation” must not be marketed as the same capability. Solvency reserves also do not prove globally coherent prices or strategic safety. See [the current policy](protocol/PRICING.md) and [working paper](VERTIGO_RESEARCH.md).

### Recommended pilot contract

Begin with independently priced **binary single-event markets**. Use a standalone, server-authoritative LMSR implementation behind a small pricing interface. Port the relevant arithmetic with license attribution; do not route consumer trades through the existing SwapVM-dependent Solidity engine.

Choose one payout unit per winning single-event share and zero for a losing share. Purchase a number of shares that fits the selected-unit budget; make quantity-versus-spend explicit. A budget buys exposure, not a promise of profit. Before freezing this model, validate inverse pricing, buy/sell rules, integer rounding, ledger liabilities and adversarial sequences. The existing consumer probability-target adapter cannot simply be renamed into a standard share-quantity order.

For a binary event with score vector q and depth b:

`C(q) = b ln(exp(q_No/b) + exp(q_Yes/b))`

A share purchase u costs `C(q + u) − C(q)`. Store the actual bought contingent payout vector. Fixed-point values, rounding and the engine version must be explicit in every receipt. Buy-only positions are sufficient for the first closed pilot; sell-back is a separately tested addition rather than an implied entitlement.

### Prediction bundles are part of the initial pilot

After the single-event flow works, let a member combine two or three predictions from the same group. Purchase a common quantity x of contingent payout shares on each selected side, and group the component positions under one receipt. With m correct predictions, the gross return is m × x: all-wrong pays zero, one correct pays x, two pay 2x, and three pay 3x. Derive each scenario from the purchased components; never substitute a display-only schedule.

Use each binary market’s actual marginal cost to price its allocation, then solve for the largest affordable common quantity under the total budget. Equal share quantities are not equal spending allocations. Store actual quantity and payout precision; sum internal values before final currency rounding. Partial correctness can still produce a net loss after the purchase cost.

Call this a **prediction bundle**, not a correlation-aware parlay. Independently priced singles do not imply independent real-world events or prove coherent joint probabilities. Validate templates and block duplicate or directly contradictory selections; do not advertise impossible combinations as attainable outcomes. Preserve component positions so unambiguous partial settlement and later exits remain designable. Before implementation, settle the rounding, cancellation and per-leg settlement details in D02.

Keep `lopmm-core` and the existing protocol as research and historical replay assets. Correlation-aware execution is deferred to a separate, evidence-driven mechanism milestone; this plan does not delete that original research direction.

### Economics research gate

Before any private pilot: write golden examples, independently calculate the two-outcome cost, and test zero budget, near-boundary weights, repeated buys, changed quotes, integer dust, cancellation, reserve exhaustion and any sale/settlement sequence. Before real value: independent mechanism and security review, a quantified worst-case capital budget, reconciliation, funding/withdrawal design and incident recovery. No mainnet launch is implied by passing a test suite.

## 8. Pilot points economy, fairness and ranking

- **Working default:** each group-season is separate, each eligible member receives 1,000 free points, and the platform automatically provisions a transparent house account for market backing. There is no host liquidity contribution or user-facing depth parameter. Starting balances, season duration, entry policy and exposure caps are finalized in D03.
- No purchasable top-ups, gifts, balance transfers or redemption in this pilot. This preserves comparable starting conditions and tests the social loop without payment engineering. The later product may make different choices; do not infer a permanent points-only business.
- A’s economic design must specify pricing depth b, market seeding, maximum liability, per-user exposure and a house budget for a full season. Depth is not collateral. Stop quoting if the house cannot back the accepted payout obligation; do not silently mint points to conceal reserve failures.
- Rank by net season points with a minimum settled-question requirement. Show participation and open exposure. Choose how late joiners qualify before shipping; equal starting grants alone do not make different entry dates comparable.
- Do not describe a short leaderboard as a calibrated forecasting-skill score. Probability scoring can be a separate later feature with a defined rule and timestamps. [Scoring reference](https://www.metaculus.com/help/scores-faq/)
- Use invite controls, account rate limits, exposure caps and reconciliation. Ordinary accounts are not a guarantee of unique humans, and there must be no false World-verification status.
- Proposed cancellation default: a voided component refunds its original paid points and fee, if any; remaining valid components keep their terms. This differs from legacy Void averaging and must be confirmed with D02. Never apply the new rules retroactively to old NFTs.
- For a later money version, prefer a small, explicitly budgeted platform-backed pilot over requiring every host to become a liquidity provider. That is conditional on available capital and quantified downside. Fees are not assumed to cover maker losses. Shared friend-funded backing requires a separate ownership, loss-allocation and withdrawal design.

## 9. Resolution without ENS or World

ENS was a publication and authorization surface, not an oracle of truth. World provided identity-based eligibility, not a resolution source. Removing them requires an explicit replacement policy.

### Proposed pilot workflow

`Draft → Open → Closed → Proposed → Final → Settled`

Alternative states: `Disputed`, `Cancelled`, `Voided`. Each transition is server-authorized, timestamped and recorded. Trade acceptance checks server/database time against the immutable deadline; a delayed scheduled job must not permit late purchases.

1. Before publication, name a resolver and a backup. Use an external public source for initial sports templates.
2. At close, freeze new purchases. Determine the answer only when the evidence is available; close time and result-determination time need not be identical.
3. Resolver proposes Yes/No with source URL and a concise explanation. Proposed objection window: 24 hours, frozen before trading opens; confirm this duration in D04. Show a provisional result immediately, but do not present it as finalized or spendable before finalization.
4. Notify affected members. Silence permits finalization after the window; it does not mean every user actually reviewed the result.
5. An objection freezes settlement and creates a support case. A predesignated, non-conflicted reviewer decides from frozen criteria. If no reviewer can decide by a predefined 72-hour escalation deadline, Void/refund under the published rules.
6. Finalization creates immutable settlement work. Credit member accounts once and publish a group-visible receipt and explanation.

No automatic majority vote of participants with financial exposure in v1: friends can collude and resolution should follow evidence, not popularity. A resolver with a position must recuse to the backup; the system must reject new resolver trades, surface existing conflicts and support recusal. D04 must name the people who will actually cover the backup and appeal roles; roles without operators do not resolve disputes. A platform operator remains the accountable last resort during the pilot. That centralized trust must be disclosed.

Before launch, define cancelled/postponed events, ties, source corrections, source outages, malicious evidence, resolver disappearance, departed members, appeals and corrections after settlement. A final result is not silently overwritten: an exceptional correction needs an incident record, authorized review, compensating ledger entries and member notification.

## 10. The integration-removal plan

| Current dependency | Existing role | Consumer replacement | What stays in archive |
|---|---|---|---|
| 1inch Aqua/SwapVM and SDK patch | Strategy registration, trade routing and NFT settlement | Server trade command, transactional ledger and pricing service | Contracts, receipts, upstream notices and compatibility tests |
| Uniswap v4 hook, PoolManager/UR/Permit2 | Second execution route and approvals | Same single trade command; no venue selector or approvals | Hook/source and historical deployment evidence |
| World/IDKit, gate vouchers and signer | Proof workflow, bindings and spending authorization | Managed account auth, group membership, ordinary abuse limits | Past bindings/proof metadata under retention policy; never expose them |
| ENS records/resolver/delegations/signatures | Squad routing and published outcome authorization | Group IDs/slugs, authenticated result proposals, append-only audit trail | Name ownership/routing and outstanding signed vote evidence |
| Wallet login and ERC-721 ownership | Account authentication and positions/claims | Stable application user IDs and nontransferable position records | Legacy wallet-based claim rights |
| Testnet chain/RPC/direct event replay | Source of market and activity state | Transactional database plus indexed activity tables | Read-only legacy explorer and claim access |

### Repository boundaries for the implementation

| Location | Proposed treatment |
|---|---|
| New `packages/consumer-web`; existing `packages/web` retained for legacy | Reuse pure design/components in an isolated consumer Next.js build. A hidden route/feature flag alone would still compile legacy chain dependencies. |
| New `packages/consumer-api`; legacy `packages/api` / `packages/api-host` retained | Reuse the Hono pattern and pure utilities with a separate consumer composition/build entry. Do not send consumer commands through `LiveService`, `WorldService` or the legacy document store. |
| `packages/interfaces` | Add explicitly versioned consumer request/receipt types. Do not silently reinterpret an existing address-based interface as an account-ID interface. |
| Proposed `packages/prediction-core` | A pure, independent binary pricing library and economic receipts. Reuse reviewed arithmetic with attribution and independent examples; keep the old `lopmm-core` available for replay/research. |
| Proposed consumer migrations and worker module | PostgreSQL ledger/group schema, durable close/settlement work and outbox. Actual paths are fixed in the week-two technical design. |
| `packages/contracts`, `packages/protocol-client`, `packages/ens`, `packages/cre`, `packages/bots` | Preserve legacy/research artifacts; exclude them from the consumer build unless a specific non-chain utility is deliberately extracted and licensed. |
| `packages/admin` | Reuse layout patterns for a restricted support console, not the operator wallet, venue switches or arbitrary early-resolution overrides. |
| Deployment configuration | Separate consumer and legacy settings. A fresh consumer install must not pull partner submodules or require partner secrets. |

### Safe sequence

1. Tag the hackathon release and write a manifest of source commit, deployments, active votes and unclaimed positions. Do not assume everything has resolved because the event ended.
2. Separate the consumer environment/domain/database from the legacy demo. Keep a read-only legacy experience and a minimal authorized claim path where liabilities remain.
3. Agree on typed domain interfaces, then build the new vertical slice behind an isolated consumer mode. It must not require any partner credential or RPC connection to start, quote, buy or settle.
4. Remove imports and routes from the consumer dependency graph, then unused packages, patches, submodule build steps and environment variables. Test missing credentials and network isolation.
5. Remove UI labels, seeded cities, token faucets, venue settings, signer rotation scripts and stale product documentation from the consumer path. Preserve provenance elsewhere; do not rewrite recorded history as consumer traction.
6. Verify no email-to-wallet migration is automatic. Optional account linking later requires control of both accounts; the new points economy starts separately and does not convert test tokens or old NFTs.
7. Check outstanding ENS votes before changing routing or allowing names to lapse. Remove stale public write grants only after the relevant workflow is retired and authorized owners approve the action.
8. Revoke/rotate retired credentials and permissions after migration. Credentials previously shared in chat must not be reused for a commercial environment. Do not print keys in logs or this document.

Removing an import does not erase the license obligations of copied/derived code. The repository includes nonstandard upstream licenses; do not describe the entire codebase as MIT. Review source headers, SDK modifications and commercial conditions as part of the dependency/IP inventory. Preserve provenance; do not make unsupported licensing claims in fundraising. [Existing notices](../THIRD_PARTY_NOTICES.md)

## 11. Proposed architecture

```mermaid
flowchart TD
    Invite[Group invitation / shared recap] --> Web[Mobile-first Next.js app]
    Web --> Auth[Managed authentication]
    Web --> API[Hono application API]
    Auth --> API
    API --> Groups[Accounts, groups and membership]
    API --> Trades[Quote and trade service]
    API --> Resolve[Resolution and moderation service]
    Trades --> Pricing[Pure versioned pricing library]
    Groups --> DB[(PostgreSQL: authoritative state)]
    Trades --> DB
    Resolve --> DB
    DB --> Outbox[Transactional outbox]
    Outbox --> Worker[Scheduled / retryable worker]
    Worker --> DB
    Worker --> Delivery[Email / in-app notifications]
    Worker --> Analytics[Aggregate product metrics]
    Support[Restricted support console] --> API
    Legacy[Separate legacy demo and claim path]
```

### Stack recommendation

- Retain Next.js, TypeScript, existing design primitives and Hono. Avoid a front-end rewrite or native apps before measuring retention.
- Use managed PostgreSQL as the source of truth. Supabase is a reasonable combined auth/Postgres/storage candidate; confirm region, recovery, costs and required OAuth providers before selecting a plan. Keep provider-specific account IDs behind a stable internal user ID.
- Use Redis only for rate limits/cache, not as the authoritative concurrent trading ledger. Existing async storage wrappers do not establish transactional correctness across several balances and books.
- Keep a modular monolith: no microservices, blockchain indexer, Kafka or Kubernetes for this stage.
- A scheduled worker processes deadlines, settlement batches and outbox delivery with durable records, leases and retries. It may share application code but must not rely on browser visits or an in-memory timer.
- Use existing Vercel hosting where suitable; select a supported durable job runner and connection-pooling approach for the database. Do not assume serverless background work survives the request.
- Add error monitoring, structured redacted logs and privacy-conscious event analytics. Product events never include raw evidence files, proof identifiers, credentials or invitation secrets.

Supabase RLS can add protection, but server secret/service credentials can bypass it. Enforce group membership in application commands and test policies with two groups; keep secrets server-only. PostgreSQL transaction isolation and serialization failures require deliberate retry handling. [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [PostgreSQL isolation](https://www.postgresql.org/docs/current/transaction-iso.html)

### Domain boundaries and records

| Domain | Principal records and constraints |
|---|---|
| Identity | users, auth identities, sessions, deletion requests; stable IDs, auditable account linking |
| Groups | groups, memberships, invites, seasons; unique membership per group/user, explicit roles and visibility |
| Questions | events, immutable rule versions, source, close/determination timestamps, resolver/backup and state |
| Pricing/trades | pricing config/version, state version, quote snapshots, orders, trades and component positions |
| Economy | accounts, ledger transactions/entries, house funding, grants, reserves, settlements; balanced entries and unique external command IDs |
| Resolution | proposals, evidence references, objections, review decisions and finalization records |
| Social/operations | comments, reports, blocks, notifications, outbox jobs and actor-attributed audit events |

Every private record is scoped to a group; common IDs do not confer access. Store point amounts as integers in a defined minor unit, not floating-point money. Domain migrations and retention policy must preserve enough pseudonymous history to reconcile completed ledgers after account deletion, without retaining public personal profiles unnecessarily.

### Monetary-stakes extension, if selected

Use separate real-value accounts and an explicit external settlement adapter. Record confirmed funding before enabling spending, reserve withdrawals atomically, handle provider webhooks idempotently, and distinguish available, committed and pending balances. Reconcile the internal ledger with the actual payment/escrow balances. A browser response or unconfirmed transfer is not proof of funds. Define who controls backing capital, what happens if a provider fails, whether users can exit before resolution, and how fees and reversals affect balances. Select rails after those requirements are agreed, rather than adding a wallet solely because the prototype had one.

### Trade command: the critical transaction

1. Authenticate account; authorize group, season and event access.
2. Read or lock the necessary market, account and reserve rows in a deterministic order.
3. Reject closed/paused events, stale rule/state versions, insufficient points or exposure limits.
4. Recompute from authoritative state; bind quote to user, event, side, engine version, expiry and displayed maximum cost. Require re-review if terms change.
5. Commit pricing changes, balanced ledger entries, position payout snapshot, reserve update, receipt and outbox event in one database transaction.
6. A unique `(user_id, idempotency_key)` makes retries return the original receipt. If the same key is reused with different parameters, reject it.
7. Notification failures do not roll back a completed purchase. Network timeouts cannot double-charge or duplicate positions.

Use row locks with version checks, or a fully designed serializable transaction strategy with bounded retries; choose one in the detailed engineering design. Do not call an external result/notification provider while holding a trade lock.

### Settlement command

Finalize the proposal once; create per-position settlement work with a unique constraint. Workers credit a position once and release its reserve atomically. A large market can settle in batches with a visible pending state. Leaderboard and recap jobs consume committed settlements; they must not read half-applied balance changes as final standings. Reconciliation compares the ledger, balances, reserves and positions; failures pause affected trading and alert the operator.

### Contract between the two engineers

Freeze typed request/response schemas before parallel implementation: group identity, role checks, event state, quote, trade receipt, position payout vector, result proposal, objection and settlement status. A quote must include the pricing/rules versions, cost, maximum loss, return scenarios and expiry. IDs are application IDs, not addresses. Error codes include `NOT_A_MEMBER`, `EVENT_CLOSED`, `QUOTE_CHANGED`, `INSUFFICIENT_POINTS`, `LIMIT_REACHED`, `RESULT_DISPUTED` and `ALREADY_SETTLED`.

No client-computed payout, price, identity or membership is authoritative. No frontend code constructs database ledger entries.

## 12. Friction and risk register

Priority definitions: **P0** blocks implementation commitment or safe pilot launch; **P1** blocks retention or a wider launch; **P2** can wait for evidence.

| Priority / friction | Why it matters | Resolution and completion evidence | Owner |
|---|---|---|---|
| P0: no concrete competition or hosts | Sports-watch groups are the default, but an abstract niche supplies no users | Close D01 with a specific competition, hosts and recruitment evidence | Both founders |
| P0: pilot economic configuration | The points direction is set, but depth, backing, limits and ranking remain unspecified | Close D02–D03 with examples, reserve simulations and a season budget | A + both founders |
| P1: points motivation unvalidated | The pilot tests whether social reputation is sufficient | Measure voluntary repeat participation; record stakes interest separately, without changing pilot scope mid-cohort | Founder |
| P0: payouts misunderstood | Users confused cost, gross return and partial correctness during prototype | New golden examples; five of six users explain a losing and winning case without coaching | A + user |
| P0: unclear question or self-controlled event | Even perfect code cannot determine an ambiguous truth | Frozen criteria, templates, resolver conflict rules and test disputes | Both |
| P0: concurrent ledger changes | Duplicate spending or inconsistent books destroys trust | Concurrent trade/idempotency/settlement tests and reconciliation | A |
| P0: group privacy assumed from UI | Guessed IDs, public storage or analytics can leak private groups | Authorization matrix, cross-group negative tests, preview/storage review | User |
| P0: stale credentials / prototype overrides | Shared keys and broad admin actions are unsuitable for production | New environments, access inventory, secret rotation, audited operator permissions | Both |
| P0: integration removal breaks old rights | Removing routing/claim access can strand positions | Legacy inventory, preserved claims, migration announcement and rollback rehearsal | A |
| P1: dependency provenance | The team needs to know what it built and what it depends on | Source/license inventory and preserved attribution; outside current product-decision gates | Both founders |
| P1: empty group / no host | A user joins and sees nothing relevant | Templates, host onboarding, round recap and second-round creation | User |
| P1: login and link loss | Invitations fail through auth redirects or mobile browsers | End-to-end invitation recovery and expired/revoked-link screens | User |
| P1: points farming / fake accounts | No World means no unique-person guarantee | Invite limits, account controls, exposure caps, transparent eligibility | Both |
| P1: disputed results damage friendships | Majority voting can reward collusion | Evidence-based appeal, neutral reviewer, explicit Void fallback | A + founder |
| P1: notification spam or missed deadlines | Retention depends on respectful reminders and reliable closure | Opt-outs, quiet hours, durable outbox and close-time tests | User + A |
| P1: no economic model | High activity does not imply revenue | Host interviews, willingness-to-pay evidence and a paid-feature experiment | Founder |
| P1: arbitrary group ranking | Late grants, resets or correlated events make standings unfair | Fixed seasons/eligibility; rankings documented and tested | A |
| P1: seeded activity counted as users | Misleads fundraising and product decisions | Account provenance and explicit exclusions in dashboards/deck | Founder |
| P1: no mobile/accessibility quality | The main acquisition path is a chat link on a phone | Keyboard, screen reader, contrast, reduced motion and small-screen QA | User |
| P1: operations require both founders awake | Missing resolver or failing worker strands a group | Alerts, support queue, backup resolver and incident playbooks | Both |
| P0: initial equal-quantity bundles | The product promises incremental returns, so components must match the table | Close D02, including exact payout/rounding/atomicity tests | A |
| P2: correlation-aware pricing | Additional mechanism complexity needs actual user value | Separate research and demand gate; preserve LOPMM reference | A |
| P2: global discovery / native app | Distribution and moderation expand too early | Retention first; deliberate later milestone | Both |

## 13. Trust, user safety and operational readiness

Local laws, geographic restrictions, classification, legal-review tasks and regulatory launch gates are outside this product plan’s current scope. They do not determine the audience, points-versus-stakes choice, pricing, architecture or monetization recommendations here.

The following controls remain because they protect the experience and users’ trust:

- Clear resolution rules, conflict-of-interest handling, objections and a visible correction history.
- Reporting, blocking and moderation for harassment, targeted humiliation and harmful incentives. Removing regulatory constraints does not make these good product experiences.
- Private groups that are actually private across APIs, analytics, evidence files, notifications and share previews.
- Account recovery, limited operator access, data export/deletion and documented data retention as product-quality requirements.
- For monetary stakes: explicit capital backing, balance reconciliation, secure deposits/withdrawals, failed-payment recovery, dispute handling and clear responsibility for losses. These are engineering and economic dependencies, not regulatory gates.
- A tested incident process for bad results, duplicate credits, compromised accounts, provider downtime and unavailable resolvers.

## 14. Eight-week delivery plan and acceptance gates

Calendar is a planning estimate for two focused engineers. Recruitment, economy design and resolution operations start immediately and can be the critical path. The eight-week baseline delivers a points product with an initial four-to-six-week observation window beginning as cohorts enter during weeks 4–6. Continue observing later cohorts beyond week 8; do not claim six-week retention for a group recruited in week 7. Monetary stakes require a separate implementation estimate.

| Stage | Work | Output / exit gate |
|---|---|---|
| Week 1: decide and validate | Interviews, three concierge groups, choose competition/hosts, close D01–D07, payout examples, legacy inventory | Two groups request a repeat round; signed product scope and decision log |
| Week 2: foundation | Typed interfaces, auth/group schema, permission checks, pure pricing contract, ledger transactions, invite prototype | A user joins by link; independent pricing examples and ledger model reviewed |
| Week 3: first vertical slice | One question, quote, buy, position, close, proposal, final result, automatic balance credit | Entire points loop in staging with two accounts and no partner dependency; D02 economics tested |
| Week 4: reliable group loop | Equal-quantity bundles, seasons, templates, reasons, outbox, recap, moderation and initial cohort onboarding | Bundles show 0 / x / 2x / 3x from actual positions; first three real groups complete a round; synthetic data excluded |
| Week 5: harden and remove | Cross-group tests, race tests, backup/restore, mobile QA, dependency graph cleanup, runbooks | Release checklist passes; founders can resolve an incident and restore a backup |
| Weeks 6–7: closed pilot | Recruit ten real groups, weekly interviews, support, fix top funnel/retention failures | Measure activation, week-two retention and completed rounds; no paid acquisition |
| Week 8: evaluate | Repeat cohorts, host willingness-to-pay study, mechanism review, fundraising materials | Continue, narrow, switch to forecasting, or stop according to evidence |

If week-one evidence is weak, spend another research week and reduce feature scope. Do not fill the gap with more integrations.

### Parallel ownership

The user owns the consumer app/auth/groups and World/ENS removal. Engineer A owns pricing/ledger/settlement and 1inch/Uniswap removal. The [two-engineer handoff](consumer/TEAM_BUILD_PLAN.md) defines exact shared-file ownership, isolated consumer builds and the contract freeze; it is the active delivery brief.

| User / Engineer B | Engineer A | Shared decisions |
|---|---|---|
| Mobile app, onboarding, managed auth, group/invite APIs and permissions | Pricing library, core market APIs, trade/ledger transactions and settlement worker | Money model, niche, capital backing, economic semantics |
| Group-home, prediction ticket, position and recap interfaces | Immutable rules, result state machine, house reserves and reconciliation | Domain schemas and API contracts |
| Social/report UX, notifications delivery adapter, consent/analytics | Durable outbox production, retry/lease behavior, incident tools | Resolution policy, launch acceptance and security review |
| Founder interviews, recruiting and product funnel | Adversarial model tests and mathematical documentation | Weekly cohort review and investor/grant narrative |

User owns shared interface package edits; A proposes additions through a reviewed schema change. A owns ledger/trading migrations; user owns account/group migrations, with ordered migration IDs and cross-review. Define authentication principal and group authorization before implementing either side’s routes. Each codes against agreed fixtures; only the core service can commit point movements. Integrate the week-three slice early, not two finished products at the end.

## 15. What the coding agents should receive

Create small PR-sized briefs, not one “remove everything” prompt. Each brief names the owner, files, types, behavior, invariants, migrations, tests, excluded scope and acceptance evidence.

Suggested sequence:

1. `consumer-domain-contracts`: user IDs, groups, event lifecycle and quote/receipt types.
2. `consumer-auth-groups`: login, invite acceptance, memberships and cross-group read/write protection.
3. `single-event-pricing-ledger`: pure pricing implementation, transactional buy and golden examples.
4. `consumer-first-prediction`: invitation-to-purchase UI against the real API.
5. `equal-quantity-bundles`: atomic two-/three-leg purchases, component receipts, scenario table, rounding and per-leg cancellation rules.
6. `resolution-auto-settlement`: locked criteria, objections, finalization, ledger credit and resumable jobs.
7. `season-social-recap`: standings, explanations, in-app delivery, consented share previews.
8. `consumer-operations`: reports, redacted audit trail, recovery, error monitoring and feature switches.
9. `legacy-isolation-cleanup`: archival routes, partner dependency removal and documentation boundary.

Every agent brief must state: preserve legacy positions, never fabricate verification/activity/prices, no browser-supplied authority, no unreviewed ledger mutations, no invented external-source outcomes, no licensing-notice deletion, and no funding/redemption behavior that has not been explicitly specified and tested. Finish with a reproducible manual scenario and automated checks relevant to the change.

## 16. Verification and release checklist

### Automated checks

- Pricing: independent examples, deterministic integer results, limits and conservation; property tests for exposures, reserves and settlement.
- Persistence: duplicate commands, request retries, concurrent spends, stale quotes, worker crashes, serialization retries and database rollback. An order cannot commit with only half its component positions.
- Authorization: nonmember, removed member, expired/revoked invite, cross-group identifier guessing, resolver conflict, ordinary user/admin boundaries and unauthenticated actions.
- Resolution: trading at the close boundary, late cron execution, conflicting finalizers, unresolved sources, deadline escalation, repeated settlement and exceptional correction receipts.
- Notifications: duplicate deliveries are tolerable but do not create duplicate economic actions; revoked users cannot access linked private content.
- Product: mobile invitation → account → first prediction → result → credited balance → recap. Provider failures show recovery paths, not fake success.

### Manual release gate

- At least five unfamiliar users complete the main flow without a founder narrating the interface.
- The app starts, quotes, buys and settles with 1inch/Uniswap/World/ENS/RPC configuration absent.
- No external wallet, faucet, verification badge, venue selection or manual claim is required.
- Group privacy, support/reporting, terms, cancellation and resolution policies are visible and tested.
- Backups are restored in a rehearsal; balances, jobs and reserves reconcile after restart.
- Staging and production have different credentials/data. Changes are migrated in a reversible sequence; rollback does not erase completed economic records.
- Legacy access remains separate and users are not told testnet holdings have become cash or consumer points.

## 17. Product measurement and growth

### Instrument the actual group lifecycle

Track `invite_opened`, `signup_completed`, `group_joined`, `question_published`, `quote_viewed`, `prediction_committed`, `result_proposed`, `result_disputed`, `result_finalized`, `balance_settled`, `recap_viewed`, `second_round_started` and `invite_shared`. Definitions must come from committed server events where relevant, not button clicks. Record environment and cohort provenance; exclude developers, simulation accounts, founders’ test trades and old seeded wallets.

**Primary measure:** retained active groups, not transaction volume. Report points and stakes cohorts separately. For monetary stakes also track successful funding, failed withdrawals, reconciled backing, net revenue after payment costs and support effort; volume is not profit.

- An activated group has at least four distinct non-team members, at least three making a prediction, and at least one question settling within seven days.
- A retained week-two group has at least three members make another prediction during days 8–14; count it once, independent of how many trades one enthusiast makes.
- Supporting measures: invitation-to-first-prediction conversion, median first-pick time, host time spent, settled-question rate, dispute rate, support time per group and voluntary second-round creation.

Proposed eight-week decision targets: at least 6/10 recruited groups activate and at least half of those repeat in week two; at least 80% of due questions settle within the published service window; no ledger mismatch or cross-group leak. These thresholds are experiment decisions, not enough statistical evidence to advertise product-market fit. Follow cohorts for four or more weeks before treating retention as a fundraising strength.

If members arrive but hosts do not create round two, simplify hosting and templates. If hosts create rounds but members do not return, investigate relevance, reminders and motivation. If only prizes sustain activity, quantify the reward cost and distinguish paid participation from durable demand before increasing reward spend.

### Distribution and revenue experiments

Acquire existing sports-watch groups through identified hosts in the selected competition. Personally onboard the first ten, then test host referrals and privacy-respecting result recaps linking back to the group. Do not demand that friends replace their existing chat.

**Recommended first revenue hypothesis:** paid organizer tools, while joining and ordinary participation remain free. Candidate benefits include recurring rounds, archives/exports, customization and richer recaps. Ask repeat hosts what they would pay for; do not build a subscription system before that evidence exists.

Do not sell leaderboard advantages or extra points during the pilot. If Vertigo later becomes a monetary-stakes product, test transaction fees against payment costs, maker losses and support, not gross volume alone. Advertising, sponsored rewards and creator revenue sharing are deferred rather than banned; they would obscure the first retention experiment if introduced now.

## 18. Fundraising and grants

### Separate the two narratives

**Consumer company:** “We help existing groups turn recurring conversations into prediction rounds they return to.” Show activation, retained groups, low host effort and a credible revenue experiment.

**Open research/public good:** “We publish reusable, independently tested pricing and settlement primitives, examples and limitations.” Show source provenance, a precise research question, reproducible benchmarks and external users. Do not claim the consumer pilot is decentralized, real-money or World-gated when it is not.

Removing partner integrations can improve the consumer business while reducing eligibility for partner-specific grants. That tradeoff is acceptable. Do not re-add a mandatory protocol just to qualify for funding.

### Funding research as of 13 November 2026

| Route | Fit and current evidence | Action |
|---|---|---|
| Consumer angels / pre-seed | Potential fit after group-level repeat use; no guaranteed funding inferred | Start relationship-building now; present cohort evidence before a formal raise |
| Accelerators such as YC | The page currently accepts late Winter 2027 applications; the regular 2 November deadline has passed | Apply with a clear consumer thesis and actual founder/demo evidence; recheck dates and participation terms at submission |
| Ethereum Foundation ESP | Its current scope emphasizes Ethereum-enabling open-source work and public goods rather than consumer acquisition | Low fit for an offchain social app; consider a separate, genuinely useful open research deliverable aligned to a listed need |
| Gitcoin ecosystem rounds | Funding is round-specific; program existence does not establish an open, eligible round | Monitor current rounds; apply only with relevant public-good output and credible users |
| Startup India SISFS | Through eligible incubators; the official portal’s indexed notice lists 31 May 2026 as the startup application deadline | Do not list this as currently available funding. Verify a reopened/new route and incubator eligibility directly before spending application time |
| Cloud startup credits | AWS Activate offers eligibility-dependent infrastructure credits | Treat as cost reduction, not cash runway or validation of the product |

Primary sources: [YC application](https://www.ycombinator.com/apply/), [ESP scope and criteria](https://esp.ethereum.foundation/applicants), [Gitcoin program](https://gitcoin.co/program), [SISFS portal](https://seedfund.startupindia.gov.in/), [SISFS FAQ](https://seedfund.startupindia.gov.in/faq), [AWS credits](https://aws.amazon.com/startups/credits/).

No award size, acceptance probability, available allocation or active application window is assumed. Recheck provider notices before applying. ESP-funded work must provide the required open output; a company may be a recipient without making closed consumer development eligible. Keep separate budgets and avoid charging the same work to multiple funders.

### Fundraising preparation

Prepare a concise deck, 90-second consumer demo, cohort dashboard with definitions, customer interview log, founder/IP agreements, cap table, runway model, ownership/license inventory, product-risk memo and prioritized milestone budget. Explain what was learned at the hackathon and what changed; historical testnet volume is engineering proof, not customers, revenue or demand.

Do not lead with four removed partner logos. Lead with the repeated behavior and why a group uses Vertigo rather than a poll or existing prediction app. Treat “first fully onchain” or broad mathematical superiority as claims requiring external verification, not inherited deck copy from the working paper.

### Budget and amount to raise

Planning estimates for a small closed pilot, not vendor quotes: infrastructure and email/monitoring $150–400/month; research/recruiting $300–1,000 total; security review and support costs require separate estimates; payment integration and real backing capital belong only to a later monetary pilot. Local-law/regulatory review is excluded from this revision’s budget. These estimates exclude founder salaries, hardware and company formation. Obtain quotes and translate into the team’s operating currency before committing.

Set fundraising size from a 12–18 month operating model: founder costs + hosting + security/support + payment operations and backing capital where applicable + acquisition experiments + contingency. A financing target is not justified by summing hackathon prizes or a market-size slide. A two-founder company should maintain a conservative cash case without grants; cloud credits do not pay salaries.

## 19. Remaining decisions: implementation gate

### How to read this checklist

The recommendations in section 1 are now **working defaults**. The following are the unresolved details needed to turn them into executable briefs. Every row starts **OPEN**: this document does not pretend founders have named operators, selected a provider or validated economic parameters. Enter the decision, owner and date when each item is closed.

**Do not start production schemas or feature implementation until D01–D07 are recorded.** Interviews, clickable prototypes, disposable pricing spikes and legacy inventory may proceed. D08 must be closed before the first irreversible integration removal. Pilot-readiness checks and market testing still apply after the checklist is complete.

| ID / status | Decision still needed | Recommended starting choice | Required answer / evidence | Owner |
|---|---|---|---|---|
| **D01 — OPEN** | Which sports competition, first hosts and entry channel? | One recurring competition; groups of 5–15 existing friends | Name the competition, first three hosts, reachable recruitment channel and event cadence; record discovery evidence | Both founders |
| **D02 — OPEN** | Exact purchase, payout, bundle and cancellation contract | Quantity-based singles; equal-quantity two-/three-event bundles; zero all-wrong; no exit before resolution in the first pilot | Golden examples for every scenario; rounding/minimum order/fees; atomic component commitment; partial settlement versus display rules; Void refund policy; duplicate/contradictory pick rejection. Recommendation: no prediction trading fee in the first points pilot | A owns economics; user owns comprehension testing |
| **D03 — OPEN** | Season, point grants, house backing and exposure limits | 1,000 free points; separate group-season balances; platform seeds markets | Fix season dates, eligibility/late-join behavior, minimum ranked participation, b, per-market reserve budget, per-user caps and depletion recovery; demonstrate the house can fund the intended pilot workload | A + both founders |
| **D04 — OPEN** | Who resolves, backs up and reviews appeals? | External result source; resolver recusal; backup; independent appeal; proposed 24-hour objection and 72-hour escalation windows | Name the real operators and sources, approve the windows and postponement/tie/outage rules, define provisional/final displays and staffing. No participant-majority default | Both founders; A designs state machine |
| **D05 — OPEN** | Exactly what can members and invitees see? | Private group; picks/reasons visible within the group immediately; limited invitation preview | Approve visibility matrix, invite expiry/use limits, removed-member access, share-preview content and whether any lock-until-close behavior is needed | User + both founders |
| **D06 — OPEN** | Managed identity/database and operational defaults | Familiar managed login, PostgreSQL, existing Next.js/Hono, server settlement | Select provider/region, initial login method, stable identity strategy, deployment separation, durable worker and backup/restore ownership; freeze shared API/types | User owns identity/groups; A owns ledger/worker |
| **D07 — OPEN** | Team commitment and pilot success/stop criteria | Eight-week build/evaluation baseline; four-to-six-week observation per cohort | Commit weekly engineering/recruitment/support capacity, cash budget, cohort start dates and activation/repeat-use targets; appoint the decision-maker for scope cuts | Both founders |
| **D08 — OPEN, before cleanup** | What legacy system must remain usable? | Isolated archive with existing positions, votes and claim rights intact | Inventory actual outstanding workflows and credentials; choose the archive/claim path and rollback; map files to isolate rather than delete | A; user reviews user-facing migration |

**Suggested decision meeting:** close D01, D05 and D07 with the founders first; have A bring D02–D03 examples and the user bring D06 options; close D04 only with named operators. Then freeze the interface package and first vertical-slice brief. Do not leave “we’ll decide in code” as the recorded outcome.

### Decisions deliberately deferred — not blockers for this implementation

| Deferred decision | When to revisit | Evidence needed |
|---|---|---|
| Monetary stakes and denomination | After points-pilot findings, or an explicit founder decision to replace its scope | Motivation evidence, capital budget, fees, funding/withdrawals, custody/trust choice and a revised delivery estimate |
| Onchain escrow versus server-managed money | Only if a monetary version is commissioned | User value of independently enforceable custody, recovery model, transaction costs and operational ownership |
| Correlation-aware LOPMM/joint execution | After users demonstrate a need beyond simple bundles | Economic/mechanism review and clear user benefit, not reuse for its own sake |
| Paid host subscription and exact price | After repeat use and host interviews | Which organizer feature is worth paying for, willingness-to-pay and support economics |
| Purchased points, prizes, sponsorships and creator payouts | After the initial equal-start pilot | Explicit incentive/cost model and evidence it improves durable demand |
| Native apps, global discovery and more topics | After group retention is established | Distribution and moderation capacity, not feature-count targets |
| Specific grant applications and formal raise | Relationship-building can start now; applications follow actual fit | Cohorts, precise use of funds, reproducible public-good output where relevant, current program eligibility |

Source attribution, privacy, reliable settlement and historical entitlements remain normal engineering requirements. Local-law/regulatory choices remain outside this revision. The consumer pilot and open research package should have separate, honest funding narratives.

## 20. The next ten working days

1. Preserve the hackathon baseline; begin D08’s inventory without changing routing or old positions.
2. Recruit sports-watch groups, interview hosts and select the D01 competition/channel.
3. Run three concierge rounds; ask hosts to run another and record voluntary return behavior.
4. A prepares single and equal-quantity bundle examples for D02, plus a points/backing simulation for D03.
5. The user prepares invitation/group prototypes and provider/visibility options for D05–D06.
6. Name the resolver, backup and reviewer; walk a tie, postponement, objection and missing-source case for D04.
7. Commit capacity, budget, cohort calendar and decision targets for D07.
8. Close D01–D07 in a written decision log and freeze typed interfaces; otherwise continue only research/spikes.
9. Implement the single-event vertical slice together, then add atomic two-/three-event bundles before the initial pilot.
10. Start measuring the group loop and prepare a factual product update; do not present seeded testnet activity as consumer traction.

**First meaningful milestone:** a real group completes a prediction round and starts another without founders running it. Bundles must satisfy the promised payout schedule, and balances must reconcile; neither UI polish nor trading volume substitutes for those outcomes.

## Source and freshness notes

Research uses the primary pages linked near each conclusion. These pages were consulted on 13 November 2026; indexed program notices may lag live availability. The SISFS application route, grant rounds, accelerator windows and vendor plans need confirmation when acted upon. Competitor documentation establishes that features exist; it does not validate Vertigo’s demand or competitors’ commercial performance. Architecture, product choices, thresholds and budgets in this plan are recommendations and estimates, clearly separated from source-backed observations.
