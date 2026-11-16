# Consumer shared contract: integration boundary

**Status: design brief, NOT a frozen schema or deployed API.** Freeze executable types/fixtures jointly after D01–D07; record the approved version in [the log](DECISION_LOG.md). Read [the delivery plan](TEAM_BUILD_PLAN.md) first.

## 1. Ownership and dependencies

B owns the shared type/client package and composition root. A proposes pricing, ledger and resolution shapes; B proposes auth, group and presentation shapes. Both approve any breaking change. Put runtime validation beside TypeScript definitions; compile-time types do not validate HTTP input.

Proposed packages: `@vertigo/consumer-contracts` for types, schemas, errors and deterministic development fixtures; `@vertigo/prediction-core` for pure math. These are new, separate from legacy interfaces and `lopmm-core`. No contract package imports a UI, database, RPC, 1inch, Uniswap, World or ENS module. No new module treats an Ethereum address as a consumer user/group ID.

Development fixtures are visibly nonproduction and never mixed into live analytics, prices, balances or success receipts. A real-service failure must show recovery/error UI rather than silently selecting a fixture provider.

## 2. IDs, units and versioning

- Opaque stable `userId`, `groupId`, `seasonId`, `eventId`, `positionId`, `bundleId`, `quoteId`, `proposalId`, `commandId` and `receiptId`.
- UTC timestamps on the wire; server/database time controls deadlines. UI displays timezone explicitly.
- Points are integer minor-unit strings. Precision and price/share conversion are D02 decisions. Do not inherit six decimals simply because vTEST had six.
- Keep monetary, point, probability and share units distinct types. Never use JS Number for authoritative economic arithmetic. A displayed decimal is not a raw integer.
- Include `schemaVersion`, `pricingVersion`, immutable `rulesVersion`, market `stateVersion` and account/context version where required. These have different purposes.
- A bundle identifies each component and market version. Ordered event IDs and selected sides determine scenario indexing; sort presentation without changing that indexing.
- No symbol, version field or fixture is frozen merely because it appears in this brief.

## 3. Domain models the schema PR must define

| Model | Required meaning |
|---|---|
| Principal | Verified internal user ID and authenticated session; no browser-supplied roles |
| Group and membership | Group identity, visibility, explicit capabilities, active/removed status and invite policy |
| Season | Dates, grants/eligibility, ranking policy and immutable economic configuration snapshot |
| Event | Exact Yes/No criteria, source, close/determination time, resolver/backup, rule version and state |
| Account/read balance | Available, committed/exposed and credited amounts with denomination and snapshot version; no double-counted funds |
| Quote | Actor/group/season, selected sides, common quantity for bundles, component costs, total, maximum loss, returns/net table, expiry and every relevant version |
| Position/component | Purchase receipt, contingent shares, fixed payout vector, paid amount, event/rule references and settlement status |
| Proposal/objection | Event, outcome, evidence, actor, proposal version, deadlines, reason and reviewer state |
| Receipt | Durable committed command, timestamp, amounts, affected positions/accounts and request identity |
| Activity/notification | Authorized group scope, actor/public-safe content and committed source command; no secret evidence/invite tokens |

Question ownership is A's market domain; group and invite ownership is B's domain. A creates events only after a B-supplied authorization check succeeds. B's question editor does not directly write event rows.

## 4. Authorization and database ports

Agree on a transaction-capable `DbSession`/repository interface and an authorization port such as `authorizeGroup(tx, userId, groupId, capability)`. This is a design sketch, not required syntax.

B implements membership/capability checks; A invokes them within the authoritative command transaction. Checking membership only at the HTTP edge can race with membership removal. Shared lock ordering must cover membership/season, markets, account and reserves; approve it before the first concurrent command. A may not duplicate a weaker membership check in its module.

Event resolver and reviewer rights are separate from group host privileges. An account cannot become a reviewer by supplying an ID in a request. Evidence reads and share previews are group-authorized too.

Use one database connection/transaction for core ledger state, not separate client calls or a Redis cache. B selects/wires the provider; A defines atomic ledger behavior. If RLS is used, privileged service connections do not excuse missing application checks.

## 5. Candidate HTTP operations

Freeze exact URLs and schemas in the shared PR. The following operation map establishes ownership; do not independently invent competing endpoints.

| Operation group | Service owner | Consumer |
|---|---|---|
| Session/profile, invitation preview/accept/revoke, group/member reads and mutations | B | B app and A authorization port |
| Season create/configure/eligibility | B coordinates host command; A initializes accounts/house under the same approved transaction | B UI |
| Event draft/publish/read, quote, buy, position and balance reads | A | B UI |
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
- Bundle components are committed atomically under one common quantity. Never commit one leg and report the whole bundle as purchased.
- Scenario return is computed from stored component payout shares. Zero correct yields zero gross return; per-match increments agree at internal precision, with final rounding documented. Do not force rounded tables to look linear by inventing amounts.
- No purchases after close even if a close job runs late. No settlement before approved finalization.
- Settlement/void and reserve release are idempotent. A failed batch resumes without duplicate credits. Finalized positions never disappear because an outbox job fails.
- House/account ledger balances reconcile. No hidden minting, purchased pilot top-ups, or fictitious backing.
- Frozen receipts survive later pricing/rule changes. Legacy NFTs are never rewritten using these new semantics.

## 7. Error and read-model vocabulary

Use structured errors: stable code, safe user message, retryability, request ID and field details where appropriate. Start with `UNAUTHENTICATED`, `NOT_A_MEMBER`, `FORBIDDEN`, `INVITE_EXPIRED`, `INVITE_REVOKED`, `SEASON_INACTIVE`, `EVENT_CLOSED`, `QUOTE_EXPIRED`, `QUOTE_CHANGED`, `INSUFFICIENT_POINTS`, `LIMIT_REACHED`, `INSUFFICIENT_BACKING`, `INVALID_BUNDLE`, `RESULT_DISPUTED`, `ALREADY_SETTLED`, `IDEMPOTENCY_CONFLICT` and `SERVICE_UNAVAILABLE`.

Define whether an inaccessible private ID yields 404 versus 403 to prevent existence leaks. B must not convert failed portfolio/standings queries into a false empty-success state. Partial results are explicit.

Distinguish proposed/provisional, disputed, final and credited states. “Result known” is not “funds credited.” Specify pagination, sorting, aggregate totals, freshness and permissions for positions, standings and activity. UI balance snapshots do not authorize a purchase.

## 8. Required cross-engineer fixtures and tests

A supplies: a single-event win/loss; a two-/three-event equal-quantity bundle with all scenarios; changed price; insufficient backing; voided component; all components final; partially resolved bundle; rounded/dust case; duplicate command and settlement receipt. Values come from approved independent examples, not hand-tuned marketing numbers.

B supplies: valid invitation through login; revoked/expired invite; two private groups; removed member; nonhost event creation; correct and wrong resolver/reviewer; opted-out reminder; deleted/redacted profile with reconcilable receipt.

Joint test: create two accounts, join a group, publish a question, quote, buy, propose, object or finalize, credit, recap and retry each command. Run concurrent spends and cross-group access tests against real PostgreSQL, not only mocks. No browser wallet or partner service is present.

**Freeze record required:** shared package version, decision-log revision, database/migration strategy, selected amount precision, fixture version and both reviewers. Unresolved behavior remains explicit, not coded silently by the faster agent.
