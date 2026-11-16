# Vertigo: from hackathon prototype to consumer product

**Prepared:** 13 November 2026
**Engineering handoff updated:** 17 November 2026
**Repository baseline:** initial review used `d7c9717`; this revision updates the local planning documents without a new Git pull or deployment.
**Team:** two engineers, with founder-led research, distribution and operations.
**Planning scope:** product demand, user experience, economics, architecture and execution. Local laws and regulations are outside this revision’s decision criteria.
**Revision:** the user confirmed the hybrid direction on 17 November 2026: private sports groups + recurring matchday rooms/seasons + genuinely joint-priced predictions. This supersedes the independent equal-quantity bundle default. Exact mechanism, payout schedule and economic parameters remain open in D02–D03.
**Engineering handoff:** [two-engineer delivery plan](consumer/TEAM_BUILD_PLAN.md), [Engineer A](consumer/ENGINEER_A.md), [Engineer B / user](consumer/ENGINEER_B.md), [shared contract](consumer/SHARED_CONTRACT.md), [decision log](consumer/DECISION_LOG.md).
**Status:** the hybrid product direction is confirmed; detailed recommendations below are not all approved decisions. This document update does not implement features, remove integrations, alter legacy rights or change deployments.

## Reading guide

- **Founder decisions:** sections 1–4 and 19–20.
- **Product and economic rules:** sections 5–9.
- **Removal strategy and architecture:** sections 10–11.
- **Friction, trust and delivery:** sections 12–16.
- **Metrics, growth and funding:** sections 17–18.

## 1. Confirmed direction: the bounded hybrid

Build **a social prediction product for existing cricket and football friend groups**, with genuine combination exposure in the initial consumer release. Friends bring people in, recurring matchdays give them a reason to return, and the ability to express connected views gives the product depth. The user confirmed this hybrid direction on 17 November 2026; it replaces the earlier plan to defer correlation-aware trading.

The product promise is: **“Make your matchday predictions. Compare them with friends. Follow the results together.”** A person can express a view such as “the team wins, the match has more than two goals, and this player scores,” see the exact payout for every supported outcome and share that prediction with their group. Another member can adapt it at a fresh price using their own balance.

The first experiment remains a **four-to-six-week free-points pilot**, with fair starting conditions and bounded seasons. That tests comprehension and social repeat use. It does not test willingness to deposit money, funded trading economics or willingness to pay. Monetary stakes remain a later explicit product decision, with separate capital and operational work.

Use managed login, server pricing, a PostgreSQL ledger and automatic credit. Remove 1inch, Uniswap, World and ENS from the required consumer path; preserve the legacy implementation, evidence and outstanding rights separately. Simpler access must not mean deleting the original ability to price combinations.

### Confirmed versus recommended versus open

| Area | Status and direction | Remaining detail |
|---|---|---|
| Product thesis | **CONFIRMED:** social groups + recurring sports rounds + genuine joint-priced predictions | Validate demand; do not present the thesis as product–market fit |
| Sports | **CONFIRMED:** cricket and football | Competitions, hosts and acquisition channel: D01 |
| Launch capability | **CONFIRMED:** singles and two-/three-pick combination-dependent positions | Exact payout profile, purchase units and algorithm: D02 |
| Access/economy | Retained planning default: familiar accounts, free-points pilot, server ledger, no required wallet/partners | Precision, grants, seasons and exposure: D02–D03; providers: D06 |
| Social structure | Recommended: private groups of 5–15, matchday rooms and season standings | Room membership, visibility, ranking and late joins: D03/D05 |
| Market funding | Recommended: shared canonical sports markets, rather than a separately funded engine per group | Economic domains, balances, reserve allocation and reset rules: D03/D06 |
| Payout format | Recommended: one partial-payout profile with a real all-correct bonus; compare an all-correct-only option in research | Numeric schedule, what users can choose, cancellation and finalization: D02 |
| Mechanism | **OPEN:** benchmark bounded full-joint LMSR against a suitable LOPMM-based implementation | Select on measured consistency, safety, backing, speed and maintainability: D02 |
| Resolution | Retained default: published criteria, named resolver/backup, evidence, objections and independent review | Real operators, sources and timings: D04 |
| Business model | **UNVALIDATED:** transaction revenue for a later funded product; organizer tools/sponsorship for a free experience | Test demand and costs; no subscription implementation yet |

A linear sum-of-correct-picks basket may remain a research/control format. It does **not** satisfy the approved hybrid launch requirement by itself. No display-only payout transformations are permitted.

### What “hybrid” does not add to launch

This is one consumer product, not simultaneous launches of an exchange, fantasy platform, creator economy, enterprise forecasting service and pricing API. Creator distribution and an external engine API are later experiments. Global arbitrary-event graphs, shared group wallets and in-play trading are outside the first release. Local law/regulatory choices remain outside this plan’s decision criteria.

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

The initial research was consulted on 13 November; the strategy review used the sources below on 16 November 2026. Feature existence is evidence of competition, not evidence of Vertigo demand or competitors’ profitability.

| Product/substitute | Primary-source observation | Implication |
|---|---|---|
| Robinhood | Supports custom multi-leg event contracts, including outcome/player selections | Combining picks alone is not new: [documentation](https://robinhood.com/us/en/support/articles/trading-event-contracts/) |
| Dabble | Private chats support sharing and copying friends’ bets | Chat plus copying alone is insufficient: [Chats](https://helpdesk.dabble.com.au/en/articles/9783582-chats) |
| Superbru | Friend pools cover cricket, football and other sports | Free social prediction leagues already exist: [product description](https://www.superbru.com/club/superbrufriends/welcome.php) |
| PrizePicks | Flex and Power formats offer different partial/all-correct payout behavior | Partial payouts alone are not novel: [formats](https://www.prizepicks.com/ways-to-pick) |
| Manifold | Community markets, social play and non-cash currency | Free points plus user questions is not sufficient: [FAQ](https://docs.manifold.markets/faq) |
| Metaculus / Polymarket | Formal scoring and defined resolution procedures | Clear rules and meaningful reputation are essential: [scores](https://www.metaculus.com/help/scores-faq/), [resolution](https://help.polymarket.com/en/articles/13364518-how-are-prediction-markets-resolved) |
| Group chats and polls | Substitute hypothesis to investigate with users | Earn a useful place beside their existing chat |

Combinatorial markets have an established research history; do not claim invention of joint prediction markets. Compare the actual mechanism and implementation: [Hanson, 2003](https://mason.gmu.edu/~rhanson/combobet.pdf). Kalshi’s [29 October financing announcement](https://news.kalshi.com/p/kalshi-series-g-40-billion-valuation) shows category investment, not a forecast of Vertigo’s ability to raise funds.

### Initial niche and differentiation hypotheses

Recruit existing friend groups around specific recurring cricket and football competitions. Begin with a few curated match templates and public result sources. Arbitrary member-written economic questions are deferred until template validation and operation work.

Test whether Vertigo’s combination of relevant matchday rooms, understandable joint predictions, adaptable shared picks, reliable results and recurring group standings makes people return. There is no established “first” claim. Defensibility would require retained groups, repeatable distribution, trusted operation and a measurable advantage from the engine—such as quote availability, supported relationships or backing efficiency. Complexity alone is not a moat.

Sports is the entry point, not a commitment to build every sport or remain sports-only forever. Cross-domain scenarios and creator communities require a separate evidence-driven expansion.

## 4. Discovery and mechanism validation before the rebuild

### Product track: B leads, both recruit

Interview 12–15 people across at least six existing cricket/football groups, including hosts and ordinary members outside the hackathon network. Ask about actual matchday behavior and previous disagreements before pitching the mechanism. Recruit at least three hosts and run concierge rounds using an explicitly non-live prototype.

Compare three experiences using comparable events and budgets: singles; an additive basket of singles; and a genuine joint position with an approved nonlinear partial-payout shape. Counterbalance presentation order where practical. These small tests are directional, not statistically conclusive. Never present manually made examples as executable live quotes.

Observe whether people can explain cost, gross return and net result, whether they voluntarily choose combinations, adapt a friend’s prediction, return for another matchday and invite others. Separate founder reminders, incentives and novelty from durable use. Ask about points, recognition and money separately. Do not infer that a losing partial payout is profit.

### Economic track: A leads, B checks comprehension

Benchmark bounded full-joint LMSR and a suitable LOPMM-based approach against the same templates, priors, payoff vectors, trade sequence and backing budget. Include correlated and independent distributions with the same marginals; logical constraints; adversarial order splitting; equivalent exposures; cancellation and partial result arrival. Document assumptions and failure cases, not just successful demos.

Research the source, cost, permitted use, freshness and quality of initial sports probabilities and joint dependencies. Decide what “fresh” means for initial model publication and ongoing quote risk checks; a frozen prior must not be silently overwritten by a feed after trading starts. A bookmaker’s separate odds, pairwise correlations or an LLM’s prose do not automatically provide a coherent joint distribution. Define a fallback that pauses unsupported/stale combinations instead of silently assuming independence.

### Evidence gate

Proposed discovery threshold: three groups finish a round and two voluntarily request another without financial rewards. Proposed comprehension threshold: five of six unfamiliar users explain a winning and losing scenario. Confirm thresholds in D07. Passing these permits a larger experiment, not a claim of product–market fit.

A supplies a reproducible mechanism report before D02–D03 closure. No consumer pilot launches with advertised joint pricing backed only by independent singles. If research favors a plain social game, a separate engine business or a monetary pilot, bring that back as a scope decision instead of quietly removing the hybrid requirement.

## 5. Consumer MVP scope

### Initial release

The free-points, server-ledger pilot includes **singles and genuinely joint-priced two-/three-pick positions** after the first single-event slice passes. Shared canonical event sets are the recommended starting market structure. Private social groups do not automatically create new liquidity books. This structure is finalized in D03/D06 before schemas are frozen.

The complete loop is:

**Invitation → familiar account → group → matchday room → choose related picks → review exact cost/scenarios → commit prediction → share/adapt → follow results → automatic credit → recap/standings → next matchday.**

| Required for hybrid pilot | Later experiment | Outside first release |
|---|---|---|
| Managed login, invitations and private group access | Creator/community distribution | Required wallets, NFTs, ENS, World or venue controls |
| Cricket/football templates, matchday rooms and seasons | Additional sports and cross-domain scenarios | Arbitrary public user-created markets |
| Consistent singles and bounded joint pricing | Additional payout profiles and cash-out | Unbounded event graphs or in-play trading |
| One approved partial-payout profile with combination exposure | All-correct-only launch option if D02 approves it | User-authored payout code or unlimited customization |
| Exact quote, immutable scenario receipt and expandable prediction detail | Calibration and advanced analytics | Display-only payouts or guaranteed-profit claims |
| Share/adapt at fresh quote, reasons, reactions and recap | Organizer tools and sponsorship tests | Full chat replacement or shared group wallet |
| Resolver/backup, evidence, objection, review and automatic settlement | Automated result feeds after reliability checks | Popularity-based result voting |
| Ledger/backing reconciliation, support and recovery | Separately scoped funded trading | Purchasable pilot top-ups, redemption, deposits or prizes |

A group/squad is **people**; a matchday room organizes their interaction around a match/round; a market is an economic book over a canonical event set; an event is a frozen question; a position is a purchased payout vector. The same public sporting question can appear in several private groups without being copied into separately priced books.

## 6. Consumer screens and acceptance criteria

### Invitation and account

Preview only approved group/match information; preserve the invitation through familiar login and explicit join. No contact upload or partner verification. Invites have unguessable hashed tokens, expiry, revocation and use limits. Target first prediction within 90 seconds on a phone; measure rather than promise it.

### Group home and matchday room

Home shows upcoming rounds, friends’ authorized predictions, results and standings. A room brings together relevant questions, closing times and a clear “Make your prediction” action. Keep a simple route for singles. Explain group versus match versus season in ordinary wording. No globe, venue badges or synthetic feed. An empty group gets relevant templates, not fake activity.

### Templates and publication

Hosts select approved matches/templates or request a new one; they do not clone the pricing book or edit a shared canonical event. A designated market operator publishes exact Yes/No definitions, sources, close/determination times, resolver/backup and logical dependencies. B supplies the authoring UI; A enforces lifecycle and immutable rules. Broader custom question creation is deferred.

### Prediction ticket

Select one to three supported related picks, choose an approved payout format and budget, then review actual cost, maximum loss, minimum/maximum gross return and net scenarios. The ticket identifies the payout format; it does not explain subset-book implementation. Distinguish marginal market prices from joint probability and objective truth. Unsupported or impossible combinations receive a clear reason.

Every attainable result maps to the purchased vector. If rows are summarized by correct count, verify equal returns within each displayed bucket; otherwise show the exact eight-or-fewer rows. State the cancellation policy before purchase. Quote expiry/state changes require explicit re-review. Never replace authoritative terms with a nicer browser-calculated ladder.

### Predictions and results

Use expandable cards with match/group context, selections, amount used, actual possible returns, evidence and pending/provisional/final/credited status. Joint positions can remain pending while some results are known; no automatic per-leg refund/credit is assumed. D02 determines early settlement, including any provably fixed payout. Credit automatically once eligible; no Claim button.

### Sharing and repeat loop

A shared pick links to the same event set and proposed selections, not a transferable old quote. Recipients adapt picks and obtain a new price from their own authorized account. No default group wallet or shared profit. D05 defines what outsiders can preview and what participants reveal.

Add lightweight reasons/reactions, respectful reminders, recap and a next-round action. Keep their existing chat useful; do not build a replacement messenger. Delivery uses A’s transactional outbox and B’s opt-outs/quiet-hour-aware adapter. Private holdings, evidence and identities must not leak through share metadata or caches.

## 7. Pricing: genuine combinations, bounded complexity

### The product contract comes first

Keep deterministic arithmetic, exact receipts, version checks, payout vectors, reserve accounting and replay evidence. Do not assume the legacy probability-target adapter or graded target rule is the new consumer contract. On fresh books the graded rule can factorize into singles; on historical correlated books it can retain an all-wrong base. Neither UI relabeling nor old parity tests proves the new product semantics. See [legacy pricing](protocol/PRICING.md) and [research](VERTIGO_RESEARCH.md).

The approved launch requires joint-priced exposure: some payout depends on a combination, not just the sum of correct individual picks. No universal claim of more profit is allowed. Positive correlation can make an all-correct result more likely and therefore more expensive for a fixed payout.

### Linear partial payouts are a control, not the differentiator

Let X_i be 1 when selected pick i is correct. A linear schedule F = a(X_1 + X_2 + X_3) has expected payout a[P(X_1=1)+P(X_2=1)+P(X_3=1)]. With marginals fixed, correlation changes its risk distribution, not that expectation. Finite trade impact and risk charges are separate. Do not call an additive bundle a new joint-pricing capability.

Recommended profile family: F(omega) = a*m(omega) + h*1[m(omega)=k], where k is pick count, m is correct count, a > 0 and h > 0. For three picks it pays 0 / a / 2a / (3a+h). The all-correct bonus makes joint probability matter while retaining understandable partial payouts. This family is **a D02 recommendation**, not an approved numeric schedule. Compare an all-correct-only profile in comprehension tests; do not ship many formats by default.

For a coherent joint probability distribution pi over attainable states, expected payout is sum_omega pi(omega) F(omega). This is a reference valuation, not a promise that a finite market trade costs its initial expectation.

### Candidate mechanism and reference formulas

A bounded full-joint LMSR is the reference candidate, not a selected implementation. Three binary events have at most eight states. Logical constraints remove impossible states before publication. A proposed general ceiling is three base events per launch market, subject to D02; increasing it requires a new mechanism review.

With state liabilities Q_omega, depth b > 0 and normalized positive prior pi_0 over supported states:

`C(Q) = b * ln(sum_omega pi_0(omega) * exp(Q_omega / b))`

`p_omega(Q) = pi_0(omega) * exp(Q_omega / b) / sum_j pi_0(j) * exp(Q_j / b)`

Buying a fixed vector u = x*F costs `C(Q + u) - C(Q)` plus any approved fee. Solve conservatively for an affordable x under the user’s budget. Store u and the actual paid cost, not just the initial probability or desired target. The exact all-wrong payout must be zero for the approved profile, not display-rounded from a hidden base.

Recommended launch restriction: within one economic epoch, each canonical base event belongs to one pricing book; singles and combinations project from that book. Repeating the public event in group rooms reuses its ID/book. Overlapping independently priced books can contradict one another; cross-book exposure or overlapping sets require a separately validated consistency design before expansion. Confirm this restriction in D02 rather than imply global coherence.

The joint prior is explicit data. Pairwise correlations need not specify it uniquely; logical constraints and coherent normalization must be checked. Keep allowed states and prior/model version frozen/auditable; changing initial assumptions or adding states to a traded book is not an ordinary parameter edit. Define exposure policy for initially very unlikely states and result errors.

### Mechanism-selection gate: A owns evidence, both approve

Compare full-joint LMSR against a suitable LOPMM-based implementation under identical supported states, payoff vectors, prior assumptions, order flow and backing budgets. Measure deterministic accuracy, single/joint consistency, equivalent-exposure/order-splitting behavior, liquidity/capital, latency and operational complexity. Test actual joint sensitivity by changing joint probabilities while holding marginals fixed. Separate expected-payoff sensitivity from finite-order impact.

Use a bounded full-joint model as an independent reference if LOPMM is selected. If LOPMM cannot produce the approved profile, cancellation behavior or adequate consistency, use the simpler validated candidate or revise scope explicitly. Do not silently drop combinations to make the schedule fit. Preserve old `lopmm-core` and deployed positions unchanged.

All accepted payouts must be backed; reserves do not establish good prices or mechanism safety. Derive bounds for the selected implementation and supported order set, then independently validate them. Do not apply a vanilla LMSR bound to modified subset books or changing priors without proof.

### D02 must settle joint cancellation and timing

A joint position is one scenario claim. There is no canonical “original cost of leg 2” to refund. Decide before publication what a cancellation does: conditional averaging over voided dimensions using an immutable specified distribution, whole-position refund, or another independently validated rule. Evaluate strategic cancellation and correlated liability effects; do not choose in UI code.

Define closes for mixed-time questions, partial finalization and whether any early credit is permitted. Recommended launch scope is pre-match buying, a common cutoff no later than the earliest selected event closes, and full-position settlement after required results are final. Any early credit needs a proof that later outcomes cannot change the amount and must not be paid twice.

### Required numeric and adversarial examples

Before pilot: independently calculated single and 2-/3-pick examples; all supported outcomes and selected-side permutations; equal-marginal/different-joint cases; impossible states; near-boundary probabilities; dust/rounding; changed quotes; repeated/split/offsetting orders; shared-book cross-group races; insufficient backing; cancellation and partial results. Show cost, gross payout and net for every case. UI and credits come from the same immutable vector.

## 8. Points economy, shared books and ranking

- Retained proposed grant: 1,000 free points per eligible participant in a bounded season, without purchased top-ups, transfers or redemption. Exact grants and eligibility remain D03. Points engagement does not validate monetary economics.
- **Recommended structure:** canonical economic books shared by participating groups within a clearly defined economic epoch. Groups have private social rounds and standings; hosts do not fund an engine or choose b. This is a recommendation pending D03/D06, not a frozen schema.
- D03 must choose whether spendable accounts are global-per-epoch or group-season scoped. A user in multiple groups must not receive unlimited subsidized buying power against shared books. Define grant uniqueness, authorized market access, participation attribution, account caps and ranking across groups before implementation. No double-counted house reserve.
- Group-season resets do not silently reset shared prices, wipe open obligations or create withdrawal rights. Define book epochs, open positions at rollover, grants and cohort comparability. Standings can be group-local even when price discovery is shared.
- Define depth, initial joint distribution, exact house funding, worst-case liabilities, per-user/per-market limits, depletion handling and recovery. Shared activity is not a substitute for initial liquidity. Stop quoting when backing or model support is insufficient.
- Rank under an approved participation/eligibility policy; expose open exposure and distinguish gross payouts from net performance. Standardize starting opportunities and document late joins. Do not call a short profit ranking calibrated skill.
- Account rate limits, invites and exposure policies replace World requirements; ordinary accounts do not guarantee unique humans. Never show fabricated verification.
- Joint void/cancellation rules are D02; grant/backing effects are D03. No component-cost refund default survives this revision. Preserve all legacy terms separately.
- Later money requires separate funding, capital, fees, reconciliation and incident estimates. No assurance that fees cover maker losses or that a shared group wallet is part of the product.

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
| Proposed `packages/consumer-contracts` | New versioned consumer schemas and client types, independent of legacy `packages/interfaces`; opaque account IDs rather than addresses. |
| Proposed `packages/prediction-core` | A pure bounded joint/single pricing library and immutable scenario receipts, selected after D02 benchmarks. Reuse reviewed arithmetic with attribution and independent examples; keep the old `lopmm-core` available for replay/research. |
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
    API --> Rooms[Private matchday rooms and shared-pick references]
    Rooms --> Groups
    API --> Trades[Single and joint quote/trade service]
    API --> Resolve[Resolution and moderation service]
    Trades --> Pricing[Pure versioned joint-pricing library]
    Trades --> Model[Versioned event sets, allowed states and joint priors]
    Model --> Pricing
    Model --> DB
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
| Groups/social rounds | groups, memberships, invites, seasons, matchday rooms and market links; explicit roles, visibility and participation attribution |
| Canonical questions/markets | event definitions, event sets, supported states, logical constraints, sources, prior/model versions, economic epochs and resolver/backup |
| Pricing/trades | pricing/profile versions, shared book state, quote snapshots, orders and immutable per-state payout positions; social origin separate from economic ownership |
| Economy | accounts, ledger transactions/entries, house funding, grants, reserves, settlements; balanced entries and unique external command IDs |
| Resolution | proposals, evidence references, objections, review decisions and finalization records |
| Social/operations | comments, reports, blocks, notifications, outbox jobs and actor-attributed audit events |

Private social records are group-scoped; canonical sports definitions and aggregate prices have a separate explicit access policy. Shared price movement may reveal aggregate participation, so do not promise hidden aggregate market activity. Common IDs never confer access to holdings, balances, members, reasons or evidence. Store point amounts as integers in a defined minor unit, not floating-point money. Domain migrations and retention policy must preserve enough pseudonymous history to reconcile completed ledgers after account deletion, without retaining public personal profiles unnecessarily.

### Monetary-stakes extension, if selected

Use separate real-value accounts and an explicit external settlement adapter. Record confirmed funding before enabling spending, reserve withdrawals atomically, handle provider webhooks idempotently, and distinguish available, committed and pending balances. Reconcile the internal ledger with the actual payment/escrow balances. A browser response or unconfirmed transfer is not proof of funds. Define who controls backing capital, what happens if a provider fails, whether users can exit before resolution, and how fees and reversals affect balances. Select rails after those requirements are agreed, rather than adding a wallet solely because the prototype had one.

### Trade command: the critical transaction

1. Authenticate account; authorize group/room, season/epoch, account and canonical market access. Recheck the shared-book access policy.
2. Read or lock the necessary market, account and reserve rows in a deterministic order.
3. Reject closed/paused events, stale rule/state versions, insufficient points or exposure limits.
4. Recompute from authoritative shared-book state; bind quote to account, social origin, ordered event set, sides, supported states, profile, prior/rules/pricing/state versions, expiry and maximum cost. Require re-review if terms change.
5. Commit pricing changes, balanced ledger entries, position payout snapshot, reserve update, receipt and outbox event in one database transaction.
6. A unique `(user_id, idempotency_key)` makes retries return the original receipt. If the same key is reused with different parameters, reject it.
7. Notification failures do not roll back a completed purchase. Network timeouts cannot double-charge or duplicate positions.

Use row locks with version checks, or a fully designed serializable transaction strategy with bounded retries; choose one in the detailed engineering design. Do not call an external result/notification provider while holding a trade lock.

### Settlement command

Finalize the canonical event proposal once; derive each position’s payout only when the approved joint timing/cancellation policy permits it, then create settlement work with a unique constraint. One shared result serves all authorized group views; hosts cannot independently override a canonical result. Workers credit a position once and release its reserve atomically. A large market can settle in batches with a visible pending state. Leaderboard and recap jobs consume committed settlements; they must not read half-applied balance changes as final standings. Reconciliation compares the ledger, balances, reserves and positions; failures pause affected trading and alert the operator.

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
| P1: no business model | Points volume does not imply revenue or monetary demand | Test host tools/sponsorship and separately estimate later funded-trading economics | Both |
| P1: arbitrary group ranking | Late grants, resets or correlated events make standings unfair | Fixed seasons/eligibility; rankings documented and tested | A |
| P1: seeded activity counted as users | Misleads fundraising and product decisions | Account provenance and explicit exclusions in dashboards/deck | Founder |
| P1: no mobile/accessibility quality | The main acquisition path is a chat link on a phone | Keyboard, screen reader, contrast, reduced motion and small-screen QA | User |
| P1: operations require both founders awake | Missing resolver or failing worker strands a group | Alerts, support queue, backup resolver and incident playbooks | Both |
| P0: genuine joint exposure | An additive singles basket would miss the approved launch requirement | D02 benchmark and nonlinear profile, immutable scenario/credit parity | A |
| P0: unsupported dependencies/priors | Separate odds or narrative similarity do not define joint probabilities | Data/model policy, logical constraints, model checks and fail-closed quoting | A + both |
| P0: shared books and grants | Multiple group grants or resets can drain shared backing and distort standings | D03/D06 account/epoch/grant design, cross-group race and abuse tests | A + B |
| P0: joint cancellation | Per-leg refunds are undefined for a general joint claim | Frozen D02 rule, economic examples and adversarial tests | A |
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

## 14. Delivery plan and acceptance gates

The previous eight-week estimate assumed independent singles and additive bundles. **It is superseded.** Joint pricing, initial models and shared-economic-domain design add uncertainty. Use an **eight-to-ten-week planning range after decisions close**, then re-estimate from the mechanism spike. This is an estimate for two focused engineers, not a commitment. Each recruited cohort needs its own four-to-six-week observation window, which can extend beyond the build calendar.

| Stage | A independently delivers | B independently delivers | Joint exit evidence |
|---|---|---|---|
| M0: discovery and economic spike | LOPMM/full-joint comparison, priors/data inventory, profile/cancellation examples, backing simulations, venue inventory | Hosts/interviews, matchday/share/adapt prototypes, comprehension comparison, privacy/provider options, World/ENS inventory | D01–D07 concrete; genuine joint requirement preserved; D08 inventory begun |
| M1: foundations | Pure pricing package, market/epoch/ledger design and migrations | Shared schemas/fixtures, accounts/groups/rooms and app composition | Frozen model/schema/units, migration ordering, market-access/authorization ports |
| M2: singles staging slice | Quote → atomic purchase → final result → credit using chosen joint-book architecture | Invite → login → group/room → single pick → expanded receipt → result | Real PostgreSQL and two accounts, no required partners; no temporary standalone single book that conflicts with joint pricing |
| M3: hybrid staging slice | Approved 2-/3-pick profile, shared-book trades, reserves, full scenario settlement | Related-pick ticket, exact returns, share/adapt at fresh price, pending results and recap | Nonadditive exposure; equal-marginal joint sensitivity; all UI/credits match receipts; genuine group completes a round |
| M4: hardened closed pilot | Races, cancellation, reserves, worker recovery, reconciliation and monitoring | Mobile/accessibility, private/public boundaries, support, seasons/standings and delivery | D08 before destructive cleanup; release/restore rehearsal; economic and comprehension gates pass |
| M5: observe and decide | Economic cost/quote/reliability report, mechanism limitations | Group retention, combination use, sharing, host effort and revenue research | Follow cohorts 4–6 weeks; continue, narrow or revisit thesis explicitly |

Illustrative timing after gate closure: weeks 1–2 foundations; 3–4 singles integration; 5–6 joint/social integration; 7–8 hardening and first cohorts; 9–10 continued fixes/observation. Strong reusable results may shorten it; a failed mechanism/model test lengthens it. Do not launch an additive-only product under the hybrid label to preserve a date.

### Parallel ownership

A owns pricing, models/data evaluation, canonical markets, ledger/backing, resolution/worker and 1inch/Uniswap removal. B owns app, accounts/groups/rooms, sharing/privacy, notification delivery and World/ENS removal. B integrates shared schemas, manifests, startup and deployment. Both approve economic policy, mechanism choice, data cost, privacy, release gates and scope cuts. See [team handoff](consumer/TEAM_BUILD_PLAN.md).

Merge interfaces and fixtures first, integrate M2 early, and keep small owned PRs. Independent work does not mean waiting until the end to combine two incompatible applications.

## 15. What the coding agents should receive

Create small PR-sized briefs, not one “remove everything” prompt. Each brief names the owner, files, types, behavior, invariants, migrations, tests, excluded scope and acceptance evidence.

Suggested sequence:

1. `consumer-domain-contracts`: user IDs, groups, event lifecycle and quote/receipt types.
2. `consumer-auth-groups`: login, invite acceptance, memberships and cross-group read/write protection.
3. `bounded-pricing-ledger`: chosen joint-book mechanism, marginal singles, priors, transactional buy and independent examples.
4. `consumer-first-prediction`: invitation-to-purchase UI against the real API.
5. `joint-predictions`: approved nonlinear profile, atomic per-state receipts, joint sensitivity, rounding, cancellation and partial-result policy.
6. `resolution-auto-settlement`: locked criteria, objections, finalization, ledger credit and resumable jobs.
7. `matchday-social-recap`: rooms, standings, explanations, fresh-quote adaptations and consented share previews.
8. `consumer-operations`: reports, redacted audit trail, recovery, error monitoring and feature switches.
9. `legacy-isolation-cleanup`: archival routes, partner dependency removal and documentation boundary.

Every agent brief must state: preserve legacy positions, never fabricate verification/activity/prices, no browser-supplied authority, no unreviewed ledger mutations, no invented external-source outcomes, no licensing-notice deletion, and no funding/redemption behavior that has not been explicitly specified and tested. Finish with a reproducible manual scenario and automated checks relevant to the change.

## 16. Verification and release checklist

### Automated checks

- Pricing: independent full-state examples, coherent allowed states/priors, marginal/joint consistency, nonadditive exposure, equal-marginal joint sensitivity, deterministic arithmetic and worst-case liability. Compare candidate mechanisms and document unresolved limitations.
- Persistence: duplicate commands, request retries, concurrent spends, stale quotes, worker crashes, serialization retries and database rollback. No partial joint position, book update, reserve or debit may commit.
- Authorization: nonmember, removed member, expired/revoked invite, cross-group identifier guessing, resolver conflict, ordinary user/admin boundaries and unauthenticated actions.
- Resolution: shared canonical results, earliest-close cutoffs, partial-result timing, joint cancellation, late cron, conflicting finalizers, missing sources, repeated settlement and exceptional correction receipts.
- Notifications: duplicate deliveries are tolerable but do not create duplicate economic actions; revoked users cannot access linked private content.
- Product: mobile invitation → room → singles/joint picks → exact receipt → share/adapt with fresh quote → result → credit → recap. Provider failures show recovery paths, not fake success.
- Shared-market access: the same book updates across two groups without exposing their holdings/reasons; group removal, multi-group grants, epoch rollover and group-local standings remain correct.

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

Track `invite_opened`, `room_opened`, `payout_profile_selected`, `joint_quote_viewed`, `prediction_shared`, `shared_pick_opened`, `prediction_adapted`, `signup_completed`, `group_joined`, `question_published`, `quote_viewed`, `prediction_committed`, `result_proposed`, `result_disputed`, `result_finalized`, `balance_settled`, `recap_viewed`, `second_round_started` and `invite_shared`. Distinguish single and joint purchases and their approved payout format. Economic definitions come from committed server receipts; browsing events are labeled separately. Record environment and cohort provenance; exclude developers, simulation accounts, founders’ test trades and old seeded wallets.

**Primary measure:** retained active groups, not transaction volume. Report points and stakes cohorts separately. For monetary stakes also track successful funding, failed withdrawals, reconciled backing, net revenue after payment costs and support effort; volume is not profit.

- An activated group has at least four distinct non-team members, at least three making a prediction, and at least one question settling within seven days.
- A retained week-two group has at least three members make another prediction during days 8–14; count it once, independent of how many trades one enthusiast makes.
- Supporting measures: invitation conversion/time, host effort, settled-result/dispute/support rates, voluntary next rounds, combination use beyond onboarding, scenario comprehension, fresh-price adaptation and member-driven invitations. Compare formats without misrepresenting a small sample as a controlled causal result.
- Economic measures: quote success, model/prior freshness, price impact, reserve utilization, rejection reasons and subsidy per active participant. Points results do not establish funded-trading margins.

Proposed pilot decision targets (confirm in D07): at least 6/10 recruited groups activate and at least half of those repeat in week two; at least 80% of due questions settle within the published service window; no ledger mismatch or cross-group leak. These thresholds are experiment decisions, not enough statistical evidence to advertise product-market fit. Follow cohorts for four or more weeks before treating retention as a fundraising strength.

If members arrive but hosts do not create round two, simplify hosting and templates. If hosts create rounds but members do not return, investigate relevance, reminders and motivation. If only prizes sustain activity, quantify the reward cost and distinguish paid participation from durable demand before increasing reward spend.

### Distribution and revenue experiments

Acquire existing sports-watch groups through identified hosts in the selected cricket/football competitions. Personally onboard the first ten, then test host referrals and privacy-respecting result recaps linking back to the group. Do not demand that friends replace their existing chat.

**Revenue remains a hypothesis.** For a free experience, test organizer tools and sponsorship with retained groups; do not assume hosts will subscribe. For a later funded product, evaluate transaction revenue after payment costs, backing losses and support. Creator distribution is a later acquisition experiment; an external pricing API is a separate business discovery exercise, not a second launch deliverable.

Do not sell leaderboard advantages or extra points during the pilot. If Vertigo later becomes a monetary-stakes product, test transaction fees against payment costs, maker losses and support, not gross volume alone. Advertising, sponsored rewards and creator revenue sharing are deferred rather than banned; they would obscure the first retention experiment if introduced now.

## 18. Fundraising and grants

### Separate the two narratives

**Consumer company:** “We help sports friends turn connected matchday views into transparent predictions they compare and follow together.” Show activation, retained groups, low host effort and a credible revenue experiment.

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

Planning estimates for a small closed pilot, not vendor quotes: infrastructure and email/monitoring $150–400/month; research/recruiting $300–1,000 total; model/data access, independent mechanism review, security review and support require separate estimates under D07; payment integration and real backing capital belong only to a later monetary pilot. Local-law/regulatory review is excluded from this revision’s budget. These estimates exclude founder salaries, hardware and company formation. Obtain quotes and translate into the team’s operating currency before committing.

Set fundraising size from a 12–18 month operating model: founder costs + hosting + security/support + payment operations and backing capital where applicable + acquisition experiments + contingency. A financing target is not justified by summing hackathon prizes or a market-size slide. A two-founder company should maintain a conservative cash case without grants; cloud credits do not pay salaries.

## 19. Remaining decisions: implementation gate

### Confirmed direction is not a frozen economic contract

The hybrid thesis, both sports, integration-removal ownership and simpler consumer access are agreed. D01 is partly confirmed. D02–D07 below remain **OPEN**; recommendations must not be silently promoted into approved schemas. Record choices, examples, owner/date and both engineers’ review in the [decision log](consumer/DECISION_LOG.md).

Production economic schemas/features wait for D01–D07 closure. Interviews, prototypes, dependency inventory and disposable pricing spikes may proceed now. D08 closes before destructive retirement. This is an engineering coordination gate, not a regulatory gate.

| ID / status | Decision still required | Recommended starting position, not approval | Required evidence / owner |
|---|---|---|---|
| **D01 — PARTIALLY CONFIRMED** | Competitions, hosts, recurring match/round cadence and channel | Cricket + football confirmed; existing groups of 5–15; curated templates | Name specific competitions, first three hosts and real recruitment route. Pilot counts total across both sports. **Both** |
| **D02 — OPEN: mechanism and payout** | Algorithm, event-set boundary, prior/model source, order units, exact profile, fees/precision, close/cancellation/settlement policy | Max three related base events/book; benchmark full-joint LMSR vs suitable LOPMM; one partial profile with all-correct bonus; budget-capped buy-only; compare all-correct-only option | Candidate comparison, data feasibility, all-state goldens, same-marginal/different-joint tests, logical constraints, rounding/dust/minimums, void/partial-result tests and comprehension. Exact a/h/profile not chosen. **A economics; B comprehension** |
| **D03 — OPEN: economic domains** | Shared-book/epoch topology, spendable account scope, grant uniqueness, backing and season/ranking/reset policy | Shared canonical books; private social groups; platform points backing; proposed 1,000-point grants | Decide global-per-epoch vs group-scoped accounts, multi-group participation, cap/grant abuse, price resets/open positions, b/priors, reserve budget and depletion. Simulate all. **A + both** |
| **D04 — OPEN: resolution operators** | Canonical source, resolver/backup/reviewer, timing, correction and outages | Shared result across groups; evidence/recusal/appeal; proposed 24h objection/72h escalation | Name operators and source availability/cost; define ties, rain/no-result, abandonment, postponement, scorer corrections and joint effects. **Both; A state machine** |
| **D05 — OPEN: privacy and sharing** | Member/invitee/removed access, share previews, reveal timing and aggregate price visibility | Private holdings/reasons; public-safe match metadata and agreed aggregate prices; fresh-quote adaptations | Approve visibility matrix, what crosses groups, caches/evidence/OG previews, room permissions and no implication that shared prices reveal nothing. **B + both** |
| **D06 — OPEN: providers and interfaces** | Managed auth/Postgres/region, data/model delivery, worker, IDs, authorization and migration/rollout boundaries | Next.js/Hono modular monolith, isolated builds, opaque IDs, PostgreSQL authoritative ledger | Choose providers, stable sessions, canonical-market access and account/group ports, epoch IDs, lock order and schema/fixture versions. **B platform; A ledger/model** |
| **D07 — OPEN: execution and evidence** | Capacity, cash/data/model budget, cohort timing, support and stop/continue criteria | Re-estimate from M0; 8–10-week build range after decisions; 4–6-week cohort observation | Commit availability, recruit/support owner, spend ceiling, comprehension/retention/combination-use targets and scope decision-maker. No guaranteed investor outcome. **Both** |
| **D08 — OPEN: before cleanup** | Required legacy access, outstanding positions/votes, retirement and rollback | Separate archive/claim path; preserve research and terms | Dated inventory, actual external dependencies/permissions, retained build and rollback; no public changes by documentation approval. **A; B World/ENS/access** |

Resolve D02 and D03 together: payout choice, model, book sharing and backing are interdependent. B can prototype both account-scope options until they close. Freeze shared schemas only once those choices and the other gates are recorded.

### Deliberately deferred

| Decision | Trigger |
|---|---|
| Monetary stakes, denomination, payment/custody, fees and withdrawal rights | Separate founder-approved funded scope with motivation evidence, capital and operational estimate |
| Onchain settlement | Demonstrated consumer benefit and a separate trust/recovery design |
| More than three base events, cross-market/cross-domain combinations and live in-play | Validated demand plus new pricing/model/latency/risk review |
| Arbitrary user-authored questions or payout formats | Reliable templates, resolution/support capacity and reviewed economics |
| Creator payouts, sponsorships, subscriptions and purchased points | Retained cohorts and a defined incentive/revenue experiment |
| External engine API or enterprise forecasting | Actual buyer interviews/design partners; separate roadmap |
| Native apps and global discovery | Evidence that they solve an observed distribution/retention limitation |
| Formal fundraising or specific grant submissions | Actual fit, reproducible outputs, honest cohort data and current program checks |

**Joint pricing itself is not deferred.** The exact algorithm is open; dropping the capability would require a new founder scope decision. Local-law/regulatory choices remain outside this revision.

## 20. The next ten working days

1. Both read the revised overall/team/individual/shared plans; preserve legacy state and inventory D08.
2. Recruit cricket and football hosts; choose concrete matches/competitions and three reachable groups for D01.
3. A compares bounded joint LMSR/LOPMM candidates and investigates usable priors/dependency data. Produce exact profile and cancellation examples.
4. B prototypes rooms, singles, additive control and genuine joint predictions, share/adapt and scenario receipts. Run comprehension tests with unfamiliar users.
5. Together choose D02–D03 from measured tradeoffs; no made-up joint model or per-leg refund assumption.
6. Name D04 operators/sources and walk football draw/postponement and cricket rain/no-result cases.
7. Close D05 privacy and D06 providers, shared-market authorization/account/epoch boundaries, migrations and deployment isolation.
8. Close D07 capacity, budget and evidence targets. Re-estimate schedule from the spike.
9. Freeze runtime schemas and shared deterministic fixtures; integrate the single-event slice through the chosen joint architecture.
10. Build genuine combinations and the social repeat loop before hybrid pilot launch; continue cohort observation for its full duration.

**First meaningful product milestone:** a real group uses the approved combination format, understands the purchased terms, receives correct credits and voluntarily returns for another matchday. All-wrong and other scenarios settle exactly as purchased. More screens or testnet volume do not substitute for this evidence.

## Source and freshness notes

Research uses the primary pages linked near each conclusion. Initial sources were consulted on 13 November 2026 and competitor/strategy sources on 16 November. This planning revision is dated 17 November; no new application-window or vendor-availability check is implied. Indexed program notices may lag live availability. The SISFS application route, grant rounds, accelerator windows and vendor plans need confirmation when acted upon. Competitor documentation establishes that features exist; it does not validate Vertigo’s demand or competitors’ commercial performance. Architecture, product choices, thresholds and budgets in this plan are recommendations and estimates, clearly separated from source-backed observations.
