# Consumer shared contract: integration boundary

**Updated: 17 November 2026. Hybrid design brief, NOT a frozen schema or deployed API.** Freeze executable types/fixtures jointly after D01–D07; record the approved version in [the log](DECISION_LOG.md). Read [the delivery plan](TEAM_BUILD_PLAN.md) first.

## 1. Ownership and dependencies

B owns the shared type/client package and composition root. A proposes pricing, ledger and resolution shapes; B proposes auth, group and presentation shapes. Both approve any breaking change. Put runtime validation beside TypeScript definitions; compile-time types do not validate HTTP input.

Proposed packages: `@vertigo/consumer-contracts` for types, schemas, errors and deterministic development fixtures; `@vertigo/prediction-core` for pure math. These are new, separate from legacy interfaces and `lopmm-core`. No contract package imports a UI, database, RPC, 1inch, Uniswap, World or ENS module. No new module treats an Ethereum address as a consumer user/group ID.

Development fixtures are visibly nonproduction and never mixed into live analytics, prices, balances or success receipts. A real-service failure must show recovery/error UI rather than silently selecting a fixture provider.

## 2. IDs, units and versioning

- Opaque stable `userId`, `accountId`, `groupId`, `roomId`, `seasonId`, `epochId`, `eventId`, `eventSetId`, `marketId`, `positionId`, `profileId`, `quoteId`, `proposalId`, `commandId` and `receiptId`. Final symbols remain D06. Group IDs are not economic book IDs; social attribution is not financial ownership.
- UTC timestamps on the wire; server/database time controls deadlines. UI displays timezone explicitly.
- Points are integer minor-unit strings. Precision and price/share conversion are D02 decisions. Do not inherit six decimals simply because vTEST had six.
- Keep monetary, point, probability and share units distinct types. Never use JS Number for authoritative economic arithmetic. A displayed decimal is not a raw integer.
- Include `schemaVersion`, `pricingVersion`, immutable `rulesVersion`, market `stateVersion` and account/context version where required. These have different purposes.
- A joint position binds its canonical event set/book, ordered event IDs, selected sides, supported-state order, logical constraints, model/prior version and payout profile/version. Sort presentation without altering scenario indexing. A linear component basket is a control fixture, not sufficient launch support. Recommended D02 scope assigns a base event to one book per economic epoch; no independent overlapping books or cross-book combination support is implied.
- Separate public/canonical market scope from private group/room scope and approved account/epoch scope. D03/D05/D06 must settle multi-group grants, market access, privacy and reset behavior before models freeze.
- No symbol, version field or fixture is frozen merely because it appears in this brief.

## 3. Domain models the schema PR must define

| Model | Required meaning |
|---|---|
| Principal | Verified internal user ID and authenticated session; no browser-supplied roles |
| Group, membership and room | Private social identity, matchday links, visibility, roles/status and invite policy; no automatic per-group liquidity pool |
| Season and economic epoch | Social dates/ranking versus economic book/account lifetime, grants/eligibility and immutable configuration; rollover does not erase open liabilities |
| Canonical market/event set | Event IDs, allowed states/constraints, joint prior/model provenance/freshness, book state, pricing configuration, approved market access and operators |
| Event | Exact Yes/No criteria, source, close/determination time, resolver/backup, rule version and state |
| Account/read balance | Available, committed/exposed and credited amounts with denomination and snapshot version; no double-counted funds |
| Quote | Actor/account/epoch, private group/room attribution, market/event set, sides, profile, actual quantity/payout vector, cost/fees, maximum loss, returns/net table, expiry and all relevant versions; no invented per-leg cost |
| Position | Immutable per-state payout vector and paid cost, allowed-state/profile/model versions, ownership, event/rule references, social attribution and joint settlement/cancellation status |
| Shared-pick reference | Approved selections/profile/context, visibility and originating reference; never an executable old quote or access grant to private holdings |
| Proposal/objection | Event, outcome, evidence, actor, proposal version, deadlines, reason and reviewer state |
| Receipt | Durable committed command, timestamp, amounts, affected positions/accounts and request identity |
| Activity/notification | Authorized group scope, actor/public-safe content and committed source command; no secret evidence/invite tokens |

Canonical questions/markets/models belong to A; groups/rooms/invites/sharing belong to B. Hosts select approved templates or request a market. Only the designated authorized operator publishes shared economic definitions. B’s UI does not edit event rows or create a duplicate book on each group join.

## 4. Authorization and database ports

Agree on a transaction-capable `DbSession`/repository interface and authorization ports for group/room, canonical-market and spendable-account capabilities, such as `authorizeGroup(tx, userId, groupId, capability)`. This is a design sketch, not required syntax.

B implements membership/capability checks; A invokes them within the authoritative command transaction. Checking membership only at the HTTP edge can race with membership removal. Shared lock ordering must cover membership/room, season/epoch, canonical market/model versions, account/grants and reserves; approve it before the first concurrent command. A may not duplicate a weaker membership check in its module.

Event publisher/operator, resolver and reviewer rights are separate from group host privileges. Access to a shared market never confers access to private holdings/reasons. Cross-group aggregate prices follow D05; do not promise that shared price movement hides all activity. An account cannot become a reviewer by supplying an ID in a request. Evidence reads and share previews are group-authorized too.

Use one database connection/transaction for core ledger state, not separate client calls or a Redis cache. B selects/wires the provider; A defines atomic ledger behavior. If RLS is used, privileged service connections do not excuse missing application checks.

## 5. Candidate HTTP operations

Freeze exact URLs and schemas in the shared PR. The following operation map establishes ownership; do not independently invent competing endpoints.

| Operation group | Service owner | Consumer |
|---|---|---|
| Session/profile, invite accept/revoke, group/room/member reads and mutations, share/adapt references | B | B app and A authorization port |
| Social season/room configuration and eligibility | B coordinates; A initializes approved accounts/grants/epoch linkage transactionally | B UI |
| Canonical market/epoch/model publication and operator controls | A invokes B’s operator/access port; no host-created duplicate books | Restricted B support UI |
| Template/canonical-event reads, single/joint quote and buy, positions, balances and shared prices | A | B UI; adaptation always requests a new quote |
| Propose, object, reviewer decision, finalize/void | A | B UI and worker |
| Settlement status, reconciliation and economic audit | A | Worker and restricted support UI |
| Reasons/reactions, reports/blocks, notification preferences and delivery | B | B UI; A provides committed references for authorization |
| Activity and standings | A supplies economic read model; B combines authorized social/group content | B UI |

The API host mounts exported consumer modules. A exports factories/services instead of modifying legacy `app.ts` or a parallel server. Only B changes shared startup wiring after the module contract is agreed.

## 6. Economic invariants

- Amount debits, pricing updates, contingent positions, reserve changes, immutable receipt and outbox insertion commit together or not at all.
- `(actor, idempotencyKey)` is unique; same key/parameters returns the prior result, different parameters rejects. Retrying an HTTP timeout cannot purchase twice.
- A quote is advisory until committed; recheck actor, membership, event/rules, expiration, balance, caps, state versions and reserves at commit.
- If price/terms change, return `QUOTE_CHANGED` and require explicit review; no automatic worse fill.
- Joint execution commits one approved payout vector and all affected book/reserve/account state atomically. It is not defined as common-quantity independent components.
- Scenario return and credit derive from the immutable vector and approved cancellation policy. Zero matches truly returns zero for the approved profile. Partial plus all-correct bonus is a recommendation; no numeric ladder is frozen. Never invent display payouts.
- Canonical singles/joint prices follow one approved mechanism. Validate nonadditive exposure and equal-marginal/different-joint behavior; independent singles alone cannot fulfill hybrid acceptance.
- Initial priors, supported states and model versions are auditable. Invalid/stale/unsupported models reject clearly; no silent independence or fixture fallback.
- Shared-pick adaptations require a new user-bound quote. Group joins/resets cannot multiply grants against shared backing, clone a reserve or wipe live book liabilities.
- Partial results do not imply per-leg credit. No separable leg cost/refund exists unless explicitly defined and validated in D02. Joint cancellation, cutoff and early fixed-payout rules are immutable purchased terms.
- No purchases after close even if a close job runs late. No settlement before approved finalization.
- Settlement/void and reserve release are idempotent. A failed batch resumes without duplicate credits. Finalized positions never disappear because an outbox job fails.
- House/account ledger balances reconcile. No hidden minting, purchased pilot top-ups, or fictitious backing.
- Frozen receipts survive later pricing/rule changes. Legacy NFTs are never rewritten using these new semantics.

## 7. Error and read-model vocabulary

Use structured errors: stable code, safe user message, retryability, request ID and field details where appropriate. Start with `UNAUTHENTICATED`, `NOT_A_MEMBER`, `FORBIDDEN`, `INVITE_EXPIRED`, `INVITE_REVOKED`, `SEASON_INACTIVE`, `EVENT_CLOSED`, `QUOTE_EXPIRED`, `QUOTE_CHANGED`, `INSUFFICIENT_POINTS`, `LIMIT_REACHED`, `INSUFFICIENT_BACKING`, `INVALID_COMBINATION`, `UNSUPPORTED_COMBINATION`, `MODEL_UNAVAILABLE`, `MODEL_STALE`, `MARKET_PAUSED`, `EPOCH_INACTIVE`, `RESULT_DISPUTED`, `ALREADY_SETTLED`, `IDEMPOTENCY_CONFLICT` and `SERVICE_UNAVAILABLE`.

Define whether an inaccessible private ID yields 404 versus 403 to prevent existence leaks. B must not convert failed portfolio/standings queries into a false empty-success state. Partial results are explicit.

Distinguish proposed/provisional, disputed, awaiting-other-results, final and credited states. “Result known” is not “funds credited.” Specify pagination, sorting, aggregate totals, freshness and permissions for positions, standings and activity. UI balance snapshots do not authorize a purchase.

## 8. Required cross-engineer fixtures and tests

A supplies: single win/loss through the chosen joint book; 2-/3-pick nonlinear profiles and every attainable outcome; independent versus correlated priors with identical marginals; logical impossibilities; different joint exposure/price examples; changed quote/profile/state; insufficient backing; unsupported/stale model; partially finalized results; each approved cancellation case; all-final settlement; rounding/dust; duplicate commands; shared-book cross-group races; multi-group grant and epoch rollover cases. Include the additive basket only as a labeled control, and prove the launch profile differs. Values come from independently calculated approved examples, not marketing numbers.

B supplies: invitation through login; revoked/expired invite; two private groups/rooms viewing the same canonical book; outsider share preview; authorized adaptation with a fresh quote; removed member; host denied canonical mutation; correct/wrong operator/resolver/reviewer; multi-group eligibility; opted-out reminder; redacted profile with reconcilable receipt.

Joint test: operator publishes an approved canonical set; two accounts join group/room, quote singles and joint picks, buy, share/adapt at a new price, propose/object/finalize, credit, recap and retry commands. A second group sees shared price changes without reading the first group’s positions or reasons. Run concurrent spends and cross-group access tests against real PostgreSQL, not only mocks. No browser wallet or partner service is present.

**Freeze record required:** shared package version, decision-log revision, database/migration strategy, mechanism/profile/model decision, account/epoch scope, selected amount precision, fixture version and both reviewers. Unresolved behavior remains explicit, not coded silently by the faster agent.
