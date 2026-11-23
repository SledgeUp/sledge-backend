# Vertigo — consumer marketplace build plan

**Revision:** 23 November 2026 · **Repository baseline:** `main` at `2536c89` (pulled before this revision)

**Team:** Engineer A (market/economic core) and Engineer B (founder, app/platform).

**Status:** product direction approved by the founder; detailed build defaults are proposed for engineering review at the checkpoints below. No consumer implementation or financial launch has been authorized by this document alone.

This replaces the 17 November hybrid specification as the active consumer plan. The latest A0 work is preserved: [A's discovery index](consumer/engineer-a/README.md), joint-mechanism research, independent pricing examples, backing simulations, [venue inventory](consumer/engineer-a/VENUE_DEPENDENCY_INVENTORY.md) and [dated legacy inventory](consumer/engineer-a/LEGACY_INVENTORY_2026-11-16.md). Those are valuable evidence; neither full-joint LMSR nor LOPMM is on the MVP critical path. The old economic fixtures are not this product's contract. Earlier documents remain recoverable in Git.

**Engineering handoff:** [Team checkpoints](consumer/TEAM_BUILD_PLAN.md) · [Engineer A](consumer/ENGINEER_A.md) · [Engineer B](consumer/ENGINEER_B.md) · [Shared contract](consumer/SHARED_CONTRACT.md) · [Decision log](consumer/DECISION_LOG.md).

## 1. Product thesis

**Vertigo — Prediction markets, built together.**

People can create prediction markets on questions their community cares about, participate in public markets, and construct predictions together with friends. Existing exchanges supply market access where useful; Vertigo owns the community, collaborative creation, participation and settlement experience. The aim is a consumer product with economically real participation where supported, not a permanent play-money game or a research-led exchange.

Three integrated experiences:

| Experience | Core user job | Initial economic mechanism |
|---|---|---|
| Custom markets | Publish a question, invite people, back a side, settle fairly | Participant-funded Yes/No pool |
| Group Parlays | Friends contribute selections to one shared slip and choose to participate together | An executable combination from one existing venue; jointly funded only through a supported ownership/funding route |
| Prediction competitions | Individuals or teams predict a common series of events and compare results | Bounded entry pool and/or prepaid sponsor reward; predefined score and distribution |

Explore provides an immediately useful catalog of native and externally sourced markets. All three experiences reuse groups, event definitions, portfolio, result history, notifications and authorized account identity. They are one product, not three independent apps.

### What is agreed and what is not

- **Confirmed:** custom user-created pools, private and public communities, external market discovery/participation, collaborative and individual parlays, and individual/team prediction competitions. Avoid dependence on newly recruited market makers, platform underwriting or counterparties for every custom parlay.
- **Retained recruitment edge:** start with cricket and football groups, but allow other verifiable, appropriate topics in approved custom pools and competitions. Sports is a distribution wedge, not a permanent category restriction.
- **Recommended technical scope:** pooled native markets and competitions first; one existing venue adapter for compatible parlay execution. Allow the venue and actual financial ownership model to be selected at C0. No presumption that a data API grants permission or capability to hold/trade pooled funds.
- **Deferred:** independently priced cross-venue/custom-event parlays, a platform house, funded creator market-making, dedicated RFQ-maker marketplace, shared persistent trading wallets, secondary native trading, shared portfolio execution, and proprietary correlation engines. Creator-sponsored contests are different from liquidity provision and can be included once the prize is genuinely prefunded.

A collaborative slip is not itself a funded position. A competition is not a parlay. A shared portfolio of individually purchased positions is not an all-correct combined claim. Preserve these distinctions in the API, interface, receipts and pitch.

## 2. Market rationale and constraints

Research through 21 November 2026 identified close precedents:

| Comparator | Observed capability | Implication |
|---|---|---|
| [XO Market](https://xo.market/) | User-generated, creator-backed markets | Creating a question is not novel |
| [OpenOmen](https://openomen.com/docs) | Participant-funded binary pool, proportional payout and creator resolution | Native pooling is established; resolution and UX matter |
| [Polkamarkets](https://help.polkamarkets.com/polkamarkets-v3) | Community-configured ecosystems | Community ownership is not itself a moat |
| [Shake](https://www.getshake.app/) | Custom invite-only markets in test credits | Direct overlap with group creation |
| [FanDuel Pass The Leg](https://fanduel.com/about/news/fanduel-introduces-pass-the-leg-the-first-in-app-collaborative-parlay-experience) (Nov 2025 announcement) | Group-built selections followed by separate personal wagers | Collaborative authoring exists |
| [Sportsbet Bet With Mates](https://www.sportsbet.com.au/huddle/punter-iq/guide/how-to-use-bet-with-mates) | Shared funding, group administration, divided returns | Joint funding exists in betting |
| [Parlaymint](https://parlaymint.com/) | Recurring groups, collaborative picks and coin-settlement variants | Very close social competitor; test differentiation |
| [Interactive Brokers](https://www.interactivebrokers.com/en/general/about/mediaRelations/5-14-26.php) | Multi-exchange access | Aggregation alone is insufficient |

Our hypothesis is that combining user-generated markets, community distribution, collaborative positions and venue-supplied liquidity is a useful integrated experience. We have not established product-market fit, a category-first claim, or moat. [Kalshi's October financing announcement](https://news.kalshi.com/p/kalshi-series-g-40-billion-valuation) demonstrates interest in the sector, not a forecast of Vertigo's fundraising.

The economic constraint is structural: a customized parlay requires someone or something to fund the joint payoff. Separate Yes tokens do not supply that payoff. Even a participant-funded binary pool around a bespoke parlay requires people willing to bet that it fails; do not create thousands of thin opposite-side pools. For arbitrary custom/mixed-source selections, use prediction competitions with a shared finite prize pot, or allow a free draft. Supported real parlays use the existing venue's actual combo product. No invented multipliers or synthetic guaranteed liquidity.

## 3. Customer, distribution and core loops

Initial target: existing friend groups, sports fan/community organizers and small creators with recurring events. Recruit across cricket and football through named hosts; also test custom non-sports questions with trustworthy public evidence. Start with invite links distributed in real group chats; do not require people to move their whole conversation into Vertigo.

Three loops:

1. **Create:** host creates group → chooses question/template, accessibility, funding and resolution → shares link → members place independent pooled predictions → result and payouts → next question or round.
2. **Collaborate:** member starts a Parlay draft → friends add picks → review exact version → obtain supported venue quote → each person explicitly approves their own commitment → execute → shared tracking → automatic allocation of actual received returns.
3. **Compete:** host defines common questions/scoring and entry/reward terms → participants form teams or enter individually → submit predictions → source results → rank → distribute funded prize → repeat.

B prepares representative cricket, football and non-sports fixtures and conducts internal walkthroughs during development. The founder recruits at least three groups once the complete consumer MVP is ready; interview and observe them after release. All categories are supported by the domain model and generic creation flow.

## 4. Domain boundaries

- **Group:** persistent people, visibility, organizer roles, invitations and history. A group can be open for discovery or invite-only. No automatic financial wallet or book is created at signup.
- **Room/round:** a series of related questions (matchday, tournament, show, topic); not a financial claim by itself.
- **Event:** versioned Yes/No question, exact resolution rule and deadline, or an external source reference with its original semantics.
- **Native pool:** explicit funding and payout rules around one event; a group can own many rounds/pools. Distinct custom pools do not share liquidity or silently duplicate external positions.
- **External market:** source-specific contract ID, terms/status and executable capabilities; identical-looking titles may have distinct resolution rules.
- **Parlay draft:** editable collaborative plan with member contributions of selections; no exposure until execution.
- **Parlay intent/position:** immutable approved selection set, quantities/quote, funding/owner allocations and external receipt. Draft participation is independent of financial participation.
- **Competition:** defined event list, submission cutoff, scoring, roster, funding and prize rules; standings are not probabilities.
- **Account:** internal user identity plus supported asset/custody context. User balance, locked obligations and a group's displayed total are different things.

### Product hierarchy

```mermaid
flowchart TD
    User --> Groups[Private / public groups]
    User --> Explore[Explore markets]
    Groups --> Rounds[Rooms / recurring rounds]
    Groups --> Native[Custom native pools]
    Rounds --> Contests[Prediction competitions]
    Rounds --> Drafts[Collaborative parlay drafts]
    Explore --> Native
    Explore --> Venue[External venue markets]
    Venue --> Drafts
    Drafts --> Eligible{Venue supports combination?}
    Eligible -->|Yes and funded route available| Position[Real combo position or individual tickets]
    Eligible -->|No| DraftOnly[Draft or separate competition]
    Native --> Results[Results / portfolio / receipts]
    Contests --> Results
    Position --> Results
```

## 5. MVP boundary

| Must work in the MVP | Conditional capability | Later |
|---|---|---|
| Familiar login, group creation, invitations, membership, open discovery and private access enforcement | Native real-value funding and withdrawal only after approved rail/custody and launch checks | Native mobile apps, social graph, full messaging |
| One binary participant-funded pool, exact variable-return receipt and automatic settlement/refunds | Sponsored contest reward only when a sponsor commits the full pot | Maker-backed quotes and reusable group treasury |
| Individual/team competitions using a common frozen set of native and/or external questions | Monetized entry/reward pools when applicable funding route is available | Custom scoring algorithms, unequal team classes and global leagues |
| Real external catalog from one venue, with rules and freshness | In-app external orders when authorized end-to-end execution is established | Multi-venue best-execution routing |
| Individual and multi-author parlay drafting; supported combo eligibility and review | Jointly owned live purchase only when an authorized pooled route is verified; otherwise separately owned venue tickets are the honest first release path | Native arbitrary mixed-venue joint claims, shared portfolios, arbitrary leg counts |
| Exact position/participant receipts, result status, support, audit, moderation, limits and privacy | Real funded production release gated separately from working sandbox MVP | Protocol grants as product dependencies |

All core mechanics must run with real persisted test identities and clearly labeled non-redeemable balances. A mock provider is for development, not an executable live quote. A real catalog can be read while sandbox execution is isolated. Prefer a provider sandbox or explicitly designated test rail; if the actual venue lacks one, document the limits and use deterministic simulation only for inaccessible scenarios. Do not mix real and simulated positions/balances/analytics. Monetary use is part of the longer-term product direction; the staged pilot is not a permanent points decision.

**MVP completion has two labels:** (1) integrated closed-pilot MVP with all core workflows, source integration and clearly scoped execution mode, and (2) funded MVP for specific rails/products that pass the real funding, execution and settlement gate. If only individually owned tickets can be routed, state that group-built parlays work but jointly owned position execution has not shipped. Do not close the shared-ownership objective by relabeling individual tickets. If no real venue execution can be proven, release is explicitly a native-pool/competition pilot plus parlay prototype; the venue-backed MVP objective remains open and needs a new scope decision or a provider solution.

## 6. Native pool mechanics

### Creation

Host chooses visibility, group/round, question, allowed sides, objective resolution criteria/source, close and determination dates, resolver/backup, objection policy, stake limits, fee terms, denomination and minimum opening/closing participation. Use a short template-first wizard and a preview. A validates publication, B owns creator UX. Host cannot modify money or result obligations after first entry; material errors cancel/refund and require a new pool. Native v1 is buy/commit-only until final result.

Recommended simple payout rule is pari-mutuel (winning participants divide the funded pot in proportion to their winning-side stakes). It requires no platform house. Let Y and N be confirmed contributions. If the result has a qualifying winning side W, the distributable pool is Y + N minus the disclosed settlement fee. A winner with stake s receives:

```
gross return = distributable pool * s / W
net result = gross return - stake - any separately disclosed charges
```

For Y=60, N=40, no fees and Yes wins, a stake of 12 on Yes receives 20 gross, 8 net. Participants can lose their entire committed stake. Before close, returns are estimates that change as others enter; a receipt fixes stake and rules, not a price/multiplier. Do not label stake fractions as calibrated likelihoods. A one-sided or below-minimum pool refunds under the frozen minimum policy; no guaranteed earnings from an uncontested bet.

### Funding roles

| Role | MVP treatment |
|---|---|
| Participant | Chooses a side and commits own funds; no withdrawal of locked stake except approved cancellation |
| Creator | Publishes rules and can separately enter with their own funds as a participant, subject to conflict rules |
| Sponsor | Prepays a bounded reward pot for a competition; does not act as market maker or earn guaranteed profits |
| Platform | Holds/records only through selected and approved rail; no house underwriting |
| Liquidity provider | Not an MVP dependency; maker capital and fixed odds require a later separate product review |

Public-market creators can earn a disclosed percentage of collected transaction fees. Pilot fees default to zero; A proposes the fee rate, creator share, integer allocation and caps for the funded product. Fees and creator payments are recorded separately from prizes, charged only under accepted terms and refunded under the cancellation policy.

### Lifecycle and close rules

`Draft → Published/Open → EntryClosed → AwaitingResult → Provisional → Final/Voided → Settling → Settled/Refunded`.

A state-machine transition alone does not authorize an entry after the cutoff: check authoritative time in every command. Define minimum opposing capital/side count, no entries, empty winning side, postponement, invalid source, tie and void. Freeze policies before funded entry. Refunds return actual eligible contributions once; distributions use integer units with deterministic remainder allocation; no unaccounted dust.

## 7. Prediction competitions

This is how we offer social combinations over a series of custom/external events without needing a dedicated counterparty for each team's slip.

Recommended initial rules (approve D03 before schema freeze):
- Every contest has the same prepublished set of questions for all entrants; a bounded number (e.g. 3–8 as a test configuration, not final cap). Each question is equally weighted; correct = 1, incorrect = 0, void handled by a fixed rule consistent for everybody.
- One entry per account or team per contest, fixed team size/class if necessary, one team answer per question and one roster snapshot at lock. Individual mode is a roster of one. Friends can discuss/assign picks; team approves final answers. No late swaps or choosing new questions after seeing outcomes.
- Equal entry amount per participating team/individual in a given contest; ownership/contribution proportions fixed at lock. Free sponsored contests can have zero entry. Prize pot = successfully committed entry amounts + explicitly prepaid sponsor reward, less disclosed fee. No platform guarantee beyond funds.
- A creator-only funded reward may be a free-entry contest around one or more eligible questions, if approved at C0; same scoring/tie/minimum/return rules apply. This does not create liquidity or fixed odds for a native pool.
- Equal scoring opportunity matters; arbitrary choosing of high-probability selections from unrelated lists is not the initial contest.
- Freeze minimum entries, deadline, ranking and prize bands. Default suggested: simplest highest-score wins, tied winners split the winner pot; deterministic rounding. If insufficient entrants or valid questions, follow published refund/sponsor-return rules.
- A person who loses can lose their committed entry, regardless of how close they came. The app explains this before confirmation; avoid conflating score with earnings.

Example: four equal-entry teams contribute 100 each (400 total); highest score takes a 400 gross prize in a winner-take-all, zero-fee example. At a true tie, two winners get 200 each. A 60/40 owner split of a winning 400 prize yields 240/160. A sponsor adds only precommitted funds. Nobody needs to accept the opposite of one bespoke combination.

Competition labels state the ranking rules, stake, reward pot and current status; never promise a fixed parlay multiplier.

## 8. External markets and parlays

### What is verified, and what needs a provider test

Current primary documentation checked 22 November:
- [Polymarket developer docs](https://docs.polymarket.com/) expose catalog/trading APIs; [Builder program](https://docs.polymarket.com/programs/builders/overview) documents routed user orders and attribution.
- [Kalshi RFQ](https://docs.kalshi.com/getting_started/rfqs) describes quotes on supported combo markets with acceptance and confirmation. [Multivariate events](https://docs.kalshi.com/api-reference/events/get-multivariate-events) identifies listed combinations; deprecated lookup interfaces must not be chosen for new execution.

Neither proves that we have the right credentials, commercial access, combo coverage for our launch users, valid joint custody/ownership, timely settlement, or profitable fees. A runs a provider feasibility spike at C0 alongside B's funding/login research. Record real data samples, official API/version, provider test access, supported combinations/leg limits, account model, quote lifetime, fill/cancel/reconcile semantics, settlement/fees, attribution, restrictions, and whether pooled holdings and allocations are explicitly supported. Choose one provider based on demonstrated capability and user coverage; no dependency on signing up market makers ourselves. No credential circumvention, personal-account pooling without support, or live trade during a read-only spike.

### Catalog ingestion

Ingest one provider's markets into normalized read models with provider, market ID, original criteria and outcome mapping, close/determination time, source links, status, last successful refresh and capability flags. Native market IDs stay separate. Do not merge by title alone. Display source and stale/unavailable reads honestly; market price is not necessarily an executable cost. Fetch and cache within provider limits; preserve original result and normalized mapping, including nonbinary/void/unexpected values (unsupported until policy handles them). One authoritative result version feeds all subscribing contests; group hosts cannot override an external final.

For an existing external single market, a user can obtain an actual supported provider quote/order review and authorize an individual purchase. Single and combo receipts are distinct provider-backed claims with their own account/order/fill and settlement references. Where only read access exists, offer source discovery and an explicit approved outbound link instead of implying native trade availability.

### Draft and approval

1. Create individual or group draft, invite contributors and choose a supported reference from catalog. Each contributor can propose one or several picks; contributor role is distinct from ownership.
2. Validate duplicates, incompatible outcomes, cutoff, venue mix, provider capability and maximum supported legs; a draft may include more ideas than executable legs. Unsupported combinations remain drafts or can be explicitly used as a competition entry only if they match that contest's rules.
3. Freeze revision with canonical ordered legs, financial participants, exact contributions/currency and share policy. No money is committed by drafting.
4. A's service checks supported execution and obtains a quote; show provider, max spend/fees, possible gross/net return, void/expiry and financial ownership model. No multiplication of standalone odds or fabricated cross-venue quote.
5. Each participant approves their own immutable revision and bounded actual terms. If provider quotes are short-lived, agree a preauthorization window with a user-chosen maximum total and minimum acceptable return and exact selections/fees; execute only inside that envelope. Otherwise require renewed approval of the fresh exact quote. Do not require a friend to give an account password/key to a group host.
6. Lock/reserve funds through the supported rail, then execute the official combo order under verified ownership rules. Cancel/unlock if no fill or funding threshold not met; protect ambiguous pending funds until provider confirmation and reconciliation. Do not claim a database commit can atomically roll back an external order.
7. Persist actual execution receipt, fills, provider position, version and allocation. Failed/partial fills use a preapproved policy; require full fill where venue supports it; if unexpected partial fill happens, reconcile real exposure, show exact status, block duplicate buy, and resolve/refund only unused funds safely. No silent exposure increase.
8. Follow legs and the venue's actual **combo** settlement. Native display of each leg is informative; final returns follow the executed terms, including provider cancellation/void adjustments and fees. Allocate actual confirmed proceeds, not estimates; record settlement idempotently.

### Two explicit ownership paths

| Path | What happens | Launch decision |
|---|---|---|
| Jointly owned | Each member commits their amount; an authorized scoped account/structure executes one position and records enforceable proportional claims; confirmed return is allocated to owners | Preferred product; needs provider/rail support, authorized ownership/custody, recovery and payout evidence |
| Individually owned | Collaborative selections are shared; each member authorizes and executes their own supported order using their own account; quotes/fills/payouts may differ | Approved fallback candidate if collective ownership cannot be supported; separate label and receipts, no claim that there was one position |

A group cannot spend funds from a member who has not approved. A host cannot withdraw someone else's contributions or reassign beneficial ownership. If A contributes 30 and B 20 to an accepted 50 position with gross return 200, an agreed proportional split gives 120 and 80 gross (before any separate approved costs). Ownership is based on actual committed purchase funding under one documented fee/rounding policy, not how many legs each suggested. If the position loses, there is no subsidy. If there is no executable quote, the group can wait, revise, or cancel without creating naked liability.

External catalog from multiple venues and shared portfolio/basket execution may eventually be useful, but neither provides a native cross-venue joint claim. Defer native combo-specific pool/market-maker mechanisms until there is a repeatable demand and sustainable funding case.

## 9. Resolution, trust and operations

For native markets and contests configure supported resolution at creation:
- Official public evidence for sports, public facts, prices; name source, timestamp/timezone, determination condition and source fallback.
- Predesignated independent resolver for private custom questions; backup and no financial conflict. Creators who have exposure cannot unilaterally resolve their own markets.
- Proposal with evidence, notification, frozen objection window, independent reviewer and escalation deadline. Provisional does not equal final or credited. No popularity vote for financially exposed participants. For informal free/non-economic predictions, consensus can be explored later.
- Explicit rules for ambiguous result, unavailable source, corrections, cancellations, postponements, ties and missed deadlines. Void/refund per purchased terms after deadline, not discretionary forfeiture. Contest result dependency and native pool settlement reference the same approved event version, unless contract definitions differ.
- External position result and adjustment come from the venue's authoritative settlement record. An internal operator cannot declare a provider order successful, change the venue outcome or pay from a predicted payout.

A owns event lifecycle, resolution commands, result adapters, settlement jobs and accounting. B owns resolver permissions/roles, creation and review screens, evidence storage/access presentation, notifications, reports/blocking and support workflow. Both name actual primary, backup and reviewer before enrolling groups.

Moderate targeted harassment, exploitable self-controlled events, harmful prompts, impersonation and spam, especially publicly discoverable questions. Private membership is not permission to harm participants. Show stake and potential loss plainly, offer account controls/limits, allow no-pressure opt-out and make disputed states visible. Local-law/regulation choices are outside the product scope comparison; no real launch is inferred from the docs or sandbox.

## 10. Product screens and UX

| Surface | Key acceptance |
|---|---|
| Onboarding/invites | Link survives login, preview leaks no private data, explicit join; no required hackathon identity, namespace or gas |
| Home/Explore | Relevant public pools and external catalog, filters by topic/source/state, transparent freshness; no fake volume or global globe as core |
| Group | Clear access policy, members/roles, rounds, Create question, Create competition, Start parlay, activity/recap |
| Creation wizard | Template or free text; exact condition, source, funding, access and resolver before preview/publish; no manual deployment |
| Native pool detail | Side totals, estimated return, stake/net examples, close time and fees; review before commit; one-sided and refund status |
| Competition | Rules, pot/entries, team formation, member pick responsibilities, lock/review, consistent standings/tie logic, results |
| Parlay builder | Leg author, eligible source/status, editable revision, separate participation amounts/approval; supported quote or reason not executable |
| Position | Expandable actual receipt, source, ownership, cost, possible return, pending execution/reconciliation, underlying result progress and settlement |
| Wallet/activity | Explicit balances by asset/rail/environment, available vs reserved vs pending, funding/withdrawal progress if enabled, automatic settlement and support |
| Operator | Restricted reports, source verification, contested resolutions, stuck intents, reconcile/incident audit; no arbitrary result or balance edits |

Mobile-first; use approved design components selectively. Legal/funding status is accurate, not disguised through test tokens or fake badges. Clear quote expiry, accessible dialogs, visible transaction progress, undo only where actual underlying command can cancel, explicit empty/error states, refresh that keeps session/draft, no duplicate submissions. Share cards show only allowed information; every recipient starts a fresh authenticated purchase rather than inheriting old terms. A group link must not confer access to another person's account or holdings.

## 11. Architecture and stack

Retain a modular TypeScript monorepo, Next.js member UI, Hono API, managed PostgreSQL with transactions, and a durable background worker. Use familiar managed auth and stable internal IDs; no World proofs, ENS names, mandatory Ethereum address or transferable NFT in consumer schemas. Payments, external account integration or embedded wallet provider may be needed if selected; keep these behind adapters and don't silently promise a single balance across rails.

```mermaid
flowchart TD
    Web[Consumer web / restricted support] --> Auth[Managed auth]
    Web --> API[Consumer API]
    Auth --> API
    API --> Social[Identity, groups, rooms, draft and access]
    API --> Domain[Native pools, contests, intents, settlement]
    Domain --> Core[Pure allocation and scoring rules]
    Domain --> Rails[Funding / venue interfaces]
    Domain --> Anchor[Chain anchor / settlement interface]
    Anchor --> Base[Base EVM adapter]
    Anchor -. future .-> Solana[Solana adapter]
    Domain --> DB[(PostgreSQL ledger and domain state)]
    Social --> DB
    DB --> Jobs[Durable jobs / outbox]
    Jobs --> Domain
    Jobs --> Rails
    Jobs --> Notify[Notification adapters]
    Rails --> Provider[Chosen market / execution / custody providers]
    Legacy[Isolated Sepolia app, research and claims]
```

| Proposed module | Owner / role |
|---|---|
| `packages/consumer-web` | B — app and support routes, consumer design |
| `packages/consumer-api/src/auth`, `groups`, `rooms`, `drafts`, `notifications` | B — accounts, ACL, social commands, draft edits, sharing, delivery |
| `packages/consumer-api/src/pools`, `contests`, `catalog`, `execution`, `funding`, `ledger`, `resolution`, `jobs` | A — economics, canonical event/venue model, external execution and funding adapters, financial intent, jobs/reconciliation |
| `packages/prediction-core` | A — pure payout allocation, competition scoring, share ownership arithmetic; no venue credentials, chain or DB |
| `packages/consumer-chain` (proposed) | A — chain-neutral anchor/funding/settlement ports and Base implementation; B integrates wallet UI and environment config |
| `packages/consumer-contracts` and composition/root | B integrates; both review types, runtime validation, fixtures, ports, migration and deploy ordering |

Existing packages stay buildable for the legacy deployment. B owns shared root/CI/lock/config changes. A provides domain route factories, adapters and migrations; B provides group/account access and draft-version ports used inside A's transactions. The exact modules are proposed until C0. Choose provider/region, DB connection strategy, recovery and worker scheduling based on actual access; Redis only for cache/rate limit if needed, not authoritative ledger. Keep the modular monolith and implement the Base testnet anchoring adapter within MVP. Production chain deployment and real-value custody require their own validated release configuration. Do not reuse legacy async document storage for financial transactions.

### Replaceable blockchain anchoring

Crypto-native starts on Base EVM. Build and test on Base Sepolia (chain ID 84532); Base mainnet (8453) is the production target after the funded release gate. USDC is the preferred denomination; use explicitly identified non-redeemable test assets during development. Verify configured asset identifiers against the actual deployment. [Base chain IDs](https://docs.base.org/base-chain/api-reference/ethereum-json-rpc-api/eth_chainId) · [Circle supported networks](https://developers.circle.com/circle-mint/supported-chains-and-currencies).

The product uses a chain-neutral reference for accounts, assets, commands and receipts. A implements the Base adapter and proposes the actual native pot custody/escrow and anchoring design at C0. B implements wallet linking, consent and transaction UX against normalized capabilities. The adapter owns chain-specific RPC, addresses, calldata, signatures, gas, transaction submission/status, confirmation/finality and event decoding; the business core owns pool/contest math, rules, allocation and authorization. External venues retain their own execution and custody adapters independently of Base.

- Anchor immutable market rules, accepted commitments and finalized settlement evidence using versioned canonical digests; keep private group data and evidence off-chain. A decides which operations need actual on-chain escrow/settlement versus commitments at C0; a hash alone does not hold or transfer funds.
- Use a normalized chain reference (namespace + network + opaque address), asset reference (network + token/mint + decimals), and transaction reference (network + transaction ID + confirmation status). Do not shape shared types around `0x`, Solidity ABI or EIP-712. Provider-specific signing requests can be discriminated payloads.
- Persist command IDs and pending transaction references; reconcile finalized chain events before crediting funds. Handle reverted, dropped, replaced and reorged transactions without duplicate effects. Define authoritative custody state and mirror ledger separately so an asset cannot be spent twice.
- Solana is a later adapter using programs/accounts, SPL assets and its own signing/finality semantics. Reuse product domain, UI functionality, API contracts, persistence and economic conformance fixtures. A Solana release requires an equivalent independently implemented and tested settlement mechanism, not just a new RPC URL. No cross-chain bridge or simultaneous multi-chain balances are required for this MVP. [Solana core concepts](https://solana.com/docs/core).
- Test Base adapter against the shared behavioral suite plus a mock/alternate adapter to demonstrate the dependency boundary. Future Solana grant applications can describe actual implemented work accurately; no grant availability or funding is assumed.

### Data and transactional boundaries

- Auth/profile/membership/invites, roles, group/room and visibility; B owns data.
- Drafts, leg suggestions, roster and revisions; B owns editable social intent. A checks frozen revision via authorized port and creates distinct immutable economic intent.
- Canonical events, native pools/rules and funding, contest rules/entries/score, external market snapshot, quote/intent approvals/reservations, execution fills, position ownership, settlement/result/evidence/audit; A owns domain records.
- Accounts by user/asset/rail/environment, confirmed deposits, reservations, external pending orders, confirmed positions/proceeds, payable credits/refunds, fees, funding and withdrawal status. A owns authoritative ledger and reconciliation; B cannot mutate balances from UI/account/group flows.
- Durable jobs/outbox from A; B owns delivery adapter, user privacy and notifications.

Use integer minor units as strings with asset and scale; fixed ownership/quantity precision explicitly versioned; never silently mix currencies. Custody/real-valued ledger design depends on D03/D06; test grants have explicit source entries and cannot be redeemed. An external individual-account balance is a provider read, not simultaneously spendable internal capital.

A command transaction validates actor, membership/resource permissions, state/rules/revision/version, expiry/time, available confirmed funds, limits and idempotency. Atomically update ledger/reservation, native pool/contest/intent, receipt and outbox. A second command with the same idempotency key and parameters returns existing result; changed parameters reject. Use deterministic lock order coordinated at C0. External payments/orders use committed intent plus durable recovery and provider IDs/webhooks/status polling. Never hold DB locks while calling providers. Client timeout or worker restart must not duplicate an order/fill/withdrawal.

### Funding invariant

Only accept commitments backed by confirmed funds. Segment native pools and competition/sponsor pots; exact unpaid obligation is backed by the reserved assets/payout balances. For every settled pot:

```
confirmed entries + confirmed sponsor funds
= payouts + refunds + disclosed fees + approved sponsor return + any still reserved amount
```

Each term is integer and nonnegative; all receipts conserve funds after deterministic remainder policy. Fees/creator share must fit the terms. External proceeds balance against actual provider asset/fill/settlement records and allocated beneficial ownership. No future expected winnings or unfunded provider orders counted as available. Reconciliation mismatch freezes affected operations and alerts support; never patch by minting.

## 12. Integration removal and legacy

The new consumer code must not import the hackathon execution, identity/namespace or NFT-based settlement paths. A owns 1inch/Aqua/SwapVM and Uniswap v4/Permit2 isolation, B owns World/IDKit and ENS isolation; B merges shared dependency/config changes. Catalog/venue and any custody integrations needed by this product are explicitly separate from these four tracks.

Latest pulled A0 inventory: at block 12,147,718 on 16 November, 14 engines, 158 open/unclaimed positions (136 blocked by unresolved events), 91 events past close and unresolved; maximum reserved liability 1,236.83 vTEST. These are test-token rights measured at that historical block, not current cash balances. A refreshes targeted inventory before retirement, B records World/ENS and legacy access. Claims/read paths have venue dependencies in the legacy app even though the contract claim itself does not need a venue; preserve minimal claim tools or full legacy app until D08. Do not delete submodules necessary for reproducible archival build, change public owners/permissions, upgrade contracts, revoke names, resolve votes, or rotate keys solely to simplify new code. No test token/grant/wallet migration into consumer assets. Preserve licenses, history and existing claims/receipts.

Isolate consumer environment, storage, domains, worker, secrets and build checks; legacy main-triggered deployments must not be broken. Preserve original deployment configuration and never reuse exposed demo signing credentials for financial release. No live operations or destructive retirement without explicit decision and appropriate owner authorization.

## 13. Friction points and decisions

The [decision log](consumer/DECISION_LOG.md) records founder-approved D01–D07 decisions dated 23 November and outstanding engineering details. D08 remains open.

| Friction | Resolution and owner |
|---|---|
| Custom markets too thin or one-sided | A models minimum funded participation and deterministic refunds; B tests whether actual groups choose both sides. Do not offer fake odds. |
| Creator funds confused with maker/sponsor | A separates economic roles, B tests clear labels. Maker product later. |
| No compatible venue or account support | A proves product/quote/settlement, B proves auth/custody access; select conditional first-release path jointly at C0/C3. |
| Cross-venue/custom parlay not fundable | Use competition for eligible mixed questions; use native venue combo for real parlay; no fake joint payout. |
| Quote expiry and participant consent | Exact draft fingerprint, per-person bounded approval or fresh consent; actual order recovery; jointly validate. |
| Payment disputes/failed withdrawals | Verified funding adapter and reconciliation; sandbox only until real-value gate, no manual cash tracking masquerading as custody. |
| Ambiguous source/event or creator conflict | Frozen rules, independent reviewer, timeout/refund; A+B name operators. |
| Public-market spam/privacy | B moderation, review queues, visibility matrix, invite protection, private share previews, rate limits. |
| Contest fairness and collusion | Same questions/deadline, fixed roster/entry, tie/void rules and auditable scoring; A math, B access/UX. |
| Duplicate/late actions and cross-group leakage | Transaction idempotency, authorization inside command, concurrency/recovery tests and negative UI tests. |
| Dependence on seed activity or paid rewards | Measure genuine repeat behavior and distinct non-team participants; never present testnet/fixtures as users. |
| Two-engineer scope creep | Freeze checkpoint contracts, integrate early, one venue, minimal payout formats; change scope in writing, not unreviewed feature expansion. |
| Legacy rights/interleaved deploys | D08, archive and ops path; targeted isolation before deletion. |

## 14. Delivery and reconciliation

See [team plan](consumer/TEAM_BUILD_PLAN.md) for exact checkpoint evidence and file boundaries. Each phase starts from a merged baseline and frozen versioned fixture; each engineer codes independently in owned modules, then both reconcile real services, tests and schema before opening the next phase.

| Checkpoint | A deliverable | B deliverable | Integration outcome |
|---|---|---|---|
| C0 discovery/freeze | Native payout and contest reference cases, provider feasibility, Base anchor design, ledger/funding strategy | Fixture prototypes, auth/crypto wallet/visibility, replaceable chain interface, World/ENS inventory | Agree product modes, ownership choices, schema/ports and test fixtures; recruit real hosts after complete MVP |
| C1 foundation | Canonical event/catalog ingest, ledger, test funding, economic authorization ports | Shared package/composition, login, groups/invites/rooms, schema/migration runner, app shell | Two accounts join group and view native/external data; authorized grant & reserve; no partner dependencies |
| C2 native/competition | Native pools, competition, scoring, payout/refund, resolution/worker | Creation/invite/entry/portfolio/standings/appeal/recap UI | Real DB end-to-end native and team competition flows, disputed/void/minimum cases |
| C3 collaborative/external | Eligibility/quote/order/settlement adapter, financial intent/approvals, reconciliation; proof of supported funding/ownership path | Draft collaboration & review, contributor invites, funding/quote/approval UI, shared tracking | A single external combo workflow (or explicitly labeled individual-ticket fallback) plus unsupported mixed-source cases |
| C4 release | Ledger/reconciliation, worker/provider failures, migration rollback, legacy readiness | Mobile QA, privacy/security, support, onboarding, isolated release and analytics | Closed-pilot MVP; real-funded gate separate; no hide-and-seek with missing features |

**Founder-approved deadline: 6 December 2026 (14 calendar days from 23 November).** Keep the full agreed MVP scope. C0 days 1–2, C1 days 3–4, C2 days 5–8, C3 days 9–12, C4 days 13–14. Parallelize independent tasks and start external-provider feasibility on day 1. This is an aggressive delivery target; provider access and verified funding/settlement remain genuine dependencies. Cohort observation follows the delivered MVP. See the team plan for daily gates.

## 15. Pilot validation and release

### Required automated/integration evidence

- Pure math: 60/40 pool examples, stake conservation, zero/one-sided pot, invalid winner/void, mixed owner amounts, tiny values and remainders; contest equal scoring, roster snapshot, tie/void, sponsor/no-sponsor, refund and insufficient entries.
- Native DB flows: create/open/fund close-propose-object-finalize-settle; repeated retries and concurrent spends/fills; no post-close entry, no unauthorized edit/early finalization, exactly-once settlement, reconcilable ledger after crashes/restores.
- External: stale source, duplicate mappings, wrong provider/account, unsupported legs, short/changed quote, partial consent, changed draft, insufficient funding, order accepted but response lost, no fill/partial fill/unexpected fee, duplicate webhook, late provider result or settlement correction. Explicit real receipt vs simulation; source terms govern.
- Authorization/privacy: two groups, outsider, revoked invite, former member, host trying to seize funds/edit shared terms, malicious resolver, private share/metadata/caches, individual vs joint portfolio.
- Product: mobile invite, custom creation, quote/stake review, team/prediction lock, collaborative authorship/approval, visible progress, auto result/credit, next round. Test network loss/retry and accessible controls.
- Operational: backup restore, reconciliation report, queue replay, operator incident, limits, worker ownership, alert and support, no legacy root dependency on clean consumer build.

A five-person unfamiliar-user walkthrough should identify any confusing terms. Invite at least three real groups for the first closed pilot; measure voluntary return, actual use of each core flow and host workload. Define targets in D07, e.g. ten recruited groups, six activated, half of activated repeating in a subsequent week, and no unresolved accounting discrepancies. These are proposed decision thresholds not industry benchmarks. Track which formats people choose and whether collaborative authorship actually reduces coordination burden.

### Funded release gate (separate)

Before any real-value entry/order, both founders approve selected denomination/rail/provider, account/ownership/custody and access, data reliability, operational budget, payment and withdrawal behavior, fees/limits, support/dispute operators, secure handling and relevant launch requirements. Prove funds credited only after final provider confirmation, one fully reconciled permitted small end-to-end funded lifecycle per enabled product, withdrawal/refund recovery and review appropriate to actual custody/risk. If any prerequisite fails, keep that capability sandbox-only or disabled; no real deposit from users during tests without authorization. Provider-specific permissions and live capability remain factual dependencies. Never count points as monetary revenue.

## 16. Growth and monetization

Native participant funding reduces underwriting capital, not support/database/payment costs. External venue integration reduces the need to source liquidity, not the need for reliable quotes or appropriate permissions. These economically distinct products share social surfaces.

Test:
- community organizers inviting new groups and repeatedly creating rounds;
- user-generated question supply with acceptable review/settlement cost;
- collaboration and competition participation beyond initial novelty;
- supported external quote/commit success and share of drafts that can actually execute;
- creator-sponsored reward demand and whether recurring community tools are valuable;
- unit economics: actual fees/attribution received minus payment/provider, review/dispute, support, hosting and acquisition costs; distinguish sponsor budgets and payouts from revenue.

Potential monetization: disclosed native settlement/service fees, external order attribution if available and agreed, creator tools and sponsored competitions. No automatic fee share or promised grant income. Do not optimize incentives around maximizing stakes or losses. Fundraising narrative: social/community distribution plus user-created markets plus execution access; demonstrate real retained groups, filled supported quotes, predictable costs and operational trust. Old Sepolia seeded activity and synthetic tests are engineering evidence only.

Estimate costs at C0/D07 from actual provider contracts and projected traffic rather than reusing earlier points-only budgets; account for auth/DB/worker/data, support, funding/withdrawal/chargeback risk where relevant, security review and contingency. Grant applications should target genuinely eligible, current infrastructure work; never reintroduce mandatory hackathon integrations for a grant. Prior funding references are historical; recheck programs at application time.

## 17. Remaining decisions and first actions

See [decision log](consumer/DECISION_LOG.md) for owners, evidence and timing. The priority blocker is **external combo execution and joint ownership feasibility**, not correlation math. Do not freeze a schema that assumes unlimited arbitrary combos or pooled venue balances.

1. A reviews the fresh baseline and reuses inventories; prepare native pool/contest golden vectors, payment/ledger strategy and one-venue capability matrix. A's joint-pricing report is historical.
2. B prepares category-neutral fixtures and mobile product flows, evaluates auth/rail/custody and access; recruit cricket/football groups after the MVP.
3. At C0 jointly approve minimum rules, product mode, candidate venue, account/approval model, interfaces, tests and milestone capacity. Decide which external path is enabled rather than invent credentials or fake support.
4. Merge shared types/fixtures and proceed with separate A/B workstreams through C1–C4. Record every open decision's deadline and owner; no silent economic changes later.
5. Revisit D08 only for legacy retirement; preserve public rights/evidence throughout.

**First meaningful milestone:** a real host can create a custom prediction pool, invite participants, resolve it with evidence and see exact funded distributions; the same community can compete over a series of events and construct a supported group parlay together with transparent execution ownership. Core paths work without any hackathon partner requirement.
