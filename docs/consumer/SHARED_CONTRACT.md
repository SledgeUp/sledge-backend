# Consumer shared contract — marketplace integration boundary

**Updated: 22 November 2026. Status: PROPOSED, NOT FROZEN/IMPLEMENTED.** Replaces the 17 November joint-book interface. Exact TypeScript names/URLs and economic values require C0 review. A owns economics/venue/ledger; B owns social/platform and merges `@vertigo/consumer-contracts`. Both approve contract changes before independent feature work. See [team checkpoints](TEAM_BUILD_PLAN.md), [product plan](../VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md) and [decision log](DECISION_LOG.md).

23 November C0 input: [B's platform, privacy/access, persistence, API and chain-neutral candidate shapes](engineer-b/README.md). These are review materials, not a second executable contract; merge the accepted shapes and A's economic evidence here at the shared freeze.

## 1. Package and schema rules

One executable shared package for request/response types, runtime validators, stable error codes, units, status enums, consumer API client and deterministic fixtures. Pure types/validators must not import DB, server, browser, legacy partner SDK or provider secrets. `@vertigo/prediction-core` is A's pure allocation/scoring package; UI consumes authoritative read models, not core internals for quoting.

Each fixture has explicit environment, provenance, schema/fixture version and expected result. Never substitute a fixture for failed real source/execution. A delivers independently calculated examples; B supplies access/draft examples and integrates. Shared changes merge before consumers; stage work against the current version. At each checkpoint record reviewed Git SHA, migration manifest and fixture version.

## 2. Identity, IDs and units

- Opaque IDs: `userId`, `groupId`, `roomId`, `teamId`, `eventId`, `poolId`, `contestId`, `entryId`, `draftId`, `draftRevision`, `intentId`, `accountId`, `quoteId`, `positionId`, `receiptId`, `proposalId`, `commandId` and typed provider IDs (names to freeze). No Ethereum address/HumanID/name/NFT requirement.
- Money/stake as integer minor-unit strings with `assetId`, `scale`, `railId` and `environment`; no floating-point authoritative values. Quantity and owner share weights separately typed. Never mix different assets/rails/environments in a pot or blindly aggregate externally held funds into spendable balance.
- UTC timestamps on wire; server/DB time controls cutoffs, UI displays timezone. Distinguish rule version, draft revision/digest, resource state version, provider observation/quote version, schema version and allocation version. Do not overload one counter to represent all.
- Immutable paid terms, actual execution/settlement receipts and rules; corrections use separately authorized, auditable events. Source mapping version preserves original resolution definitions and finality status.
- Modes/examples: sandbox/test assets, real catalog observations, actual live venue execution. Environment is server-controlled and attached to every receipt; client cannot upgrade test status. Existing vTEST/sepolia identities are not migrated.

### Chain portability (approved D06)

Use opaque, network-qualified references: `ChainRef { namespace, network }`, `AccountRef { chain, address }`, `AssetRef { chain, tokenId, scale }`, `TransactionRef { chain, txId, status }`. These are proposed shape names for C0; EVM hex formats and Solana base58 validation are adapter-specific. User IDs and group IDs remain independent of wallet identifiers.

Define chain-neutral ports for wallet ownership proof, prepare/submit or observe an authorized transaction, confirmation/status, native pot funding, settlement/refund, and versioned rule/receipt anchoring. Separate actual custody from evidence anchoring. Chain-specific signing payloads are tagged by adapter and consumed only by the wallet layer. A owns Base Sepolia adapter, contract/escrow/anchor design and event reconciliation; B owns wallet UI, composition and shared types. The pure domain owns economic invariants. External provider references remain separate from chain references. Failed, pending, confirmed and finalized transactions are distinct; retries/reorgs must not double-credit. Solana implementation is later, with the same behavioral contract but independent program and account model.

## 3. Domain/read models and ownership

| Model | Owner | Required content |
|---|---|---|
| Principal/account access | B (auth); A (financial account) | Stable authenticated user, eligibility and capability; authorized account/rail mapping; client-supplied role/address not authority |
| Group/room/team/invite | B | Explicit open vs invite-only access, membership state, team roster/version, share policy and roles; no shared wallet |
| Event and result | A | Native or provider provenance; exact criteria, allowed outcomes, deadlines, source, rules version, resolver policy/status/finality; immutable evidence references |
| Native pool | A | Event/group scope, terms, confirmed Yes/No totals, fee/minimum/cancel/void rules, open/closed/final/settlement state, state version |
| Pool stake review / entry receipt | A | Asset, side, amount, maximum loss, actual charge/lock, estimated return with pool state/as-of, fee policy and conditions; receipt fixes stake/terms not estimated return |
| Competition / team entry | A | Same question set/scoring/entry policy, team roster snapshot and approved answers at lock, stake/sponsor funding, minimums, score/tie/prize states, attribution, owner allocations |
| External catalog market | A | Venue ID, contract/event ID, original terms/side mapping, canonical source version, provider status and timestamps, observed price, capability flags, eligibility/settlement semantics; never merge solely by title |
| Draft and revision | B | Owner/group, authorized contributor list, ordered suggested legs and authors, edit version/digest, visibility and review state; no financial obligation |
| Quote/intent | A | Draft ref/version and selections, execution venue and account path, asset, owner/funding schedule, terms digest, quantity/size, quote expiry, agreed fee/max spend/min return, partial/cancel/refund policy, version and approval/reservation status |
| Position/fills | A | Actual provider order/position/fill IDs, ownership model, actual charged amount/fees/quantity, rules/results, allocated ownership and actual return; one economic receipt for joint vs one per owner for individual |
| Ledger/funding | A | Account denomination, available, reserved, pending/external exposure, ledger tx entries/receipt IDs, verified deposit/withdrawal/reference/result states; no duplicated provider balance |
| Resolution/proposal/objection | A | Frozen event/result version, proposed evidence/actor, deadlines, conflicted resolver, review/finality/void/correction and audit references |
| Audit/activity/outbox | A economic events; B social/delivery | Committed source command, actor and safe authorized scope, delivery state/preferences; private holdings never implicitly public |

UI may show model-derived gross / net rows when A explicitly supplies them; no made-up probability, multipliers or payout. Use typed union for `native_pool`, `competition_entry`, `venue_individual`, `venue_joint` (final syntax at C0). Don't model a competition as a combination contract or individually held orders as jointly owned.

## 4. Ports and ownership boundaries

- B provides authenticated principal/session, transaction-compatible `authorizeGroup/Room`, `authorizeResource`, `read/lockTeamRoster`, `read/lockDraftRevision`, `authorizeProviderAccount`, and access to scoped evidence/role checks (candidate names). A verifies within authoritative transaction, not only at HTTP entry. A cannot infer authority from email, group creator or client ID.
- A provides group-visible native/contest/market read models and transaction commands for test account setup, pool and contest creation/entry, funding/quote/intent/approval, result proposal/objection/decision, settlement and reconciliation. A receives role capability checks via B and never directly manages memberships.
- A's economic intent holds revalidated immutable draft revision + terms; B's editable draft is not the source of purchased ownership. After creating an intent, edits produce a new revision; they cannot mutate a signed/accepted intent. Re-approval/rejection semantics for changed live revision explicitly defined at C2/C3. Team roster snapshot is frozen on economic entry/lock; B's later roster edit cannot change entitlement.
- A emits committed outbox events in same monetary transaction; owns durable close/settlement/provider recovery job state. B delivers notification idempotently respecting membership/preferences. A may store private evidence refs; B controls authenticated upload/read permissions with A validating evidence type/refs.
- B owns common database transaction context, migration runner and composition; A writes only domain migrations. Both choose one lock/serialization strategy and deterministic ordering including membership/draft/roster, account, pool/contest, intent, reserve and receipt uniqueness. Define deadlock/serialization retry, same transaction authorization, cross-group and multiple-owner spending before schema approval.
- Network calls do not run with a business DB lock. For external work commit a durable intent with held funds, send through authorized adapter, query/reconcile provider IDs before retries. Separate local atomicity from eventual external finality. No refund of funds with unresolved actual exposure.

## 5. Candidate operation/route groups

Freeze precise paths, input/output validation, pagination and failure shape jointly. These groupings prevent competing endpoints.

| Owner | Operations | Checkpoint |
|---|---|---|
| B | Session/profile/recovery, group list/create/read, invite preview/accept/revoke, membership/role, room/team and roster | C1 |
| A | Canonical event/market/catalog reads, native templates and market capability, account/funding status, sandbox grant and test reserve | C1 |
| A | Native pool draft/publish/review/commit/entry and receipt; cancel/refund under terms | C2 |
| A | Contest publish/config, roster entry, answer review/commit/lock, standings/prizes and receipts; explicit sponsor commitment | C2 |
| A | Result propose/objection/review/finalize, provider-sourced result ingestion, settle/reconcile/status and support commands | C2 and C3 |
| B | Collaborative draft create/edit/invite/contribute/share, revision review, authorized group activity | C3 |
| A | Combo eligibility/quote, financial intent, per-owner approve/revoke while allowed, reserve/execute/cancel/order status/settlement, individual-ticket alternative | C3 |
| A + B | Positions/balance/activity/progress; A economic read sources, B private access and social aggregation | C1–C4 |
| A | Real funding/withdrawal/receipt reconciliation and account adapter if enabled; callback verification | Separate funded gate |
| B | Notifications/preferences, reports/moderation, support read actions and product analytics | C2–C4 |

No generic "update balance", "set resolved" or "mark executed" endpoint from browser. Only authorized domain commands may move economic state.

## 6. Economic and lifecycle invariants

**Universal**

- Accepted financial commitment is fully backed by confirmed available funds (or external authorized execution confirmed). Native pots/contest sponsors segregated by asset/environment and financial obligation. No platform underwriting or fabricated grant outside explicit sandbox issuance.
- Every debit/hold, rule/state transition, receipt and outbox insertion commits atomically for local events. Balances and obligations reconcile per asset/rail; no negative spendable balance, duplicate receipt, hidden fee or unsettled refund. Every pot unit accounted by payout, refund, fee, sponsor return or remaining reserved amount. Deterministic integer rounding and remainder/tie allocation are frozen.
- Idempotency key scoped to actor/operation with normalized request hash, unique command ID; repeat returns same receipt, conflicting reuse rejects. A repeated webhook/job uses provider event/settlement ID or own durable unique key. Lock and verify close/version/membership/time inside commit.
- Stable error/test provenance; never treat unavailable service, absent price or ambiguous status as a success or empty balance. Correct historical settlements via explicit reviewed compensating entries, never edit receipts.
- After financial commitment, group removal/revocation doesn't erase claim or attribution; no new restricted commits. Privacy/read rights per D05.

**Native pools and competitions**

- Freeze event/rules before confirmed entry; fee/min opposite participation, stake estimates, no-winner/one-side refund, void/minimum, tie/rank/sponsor and deadline policy approved at C0/C2. Native estimated return changes with confirmed contributions; a receipt binds stake, not a guaranteed gross.
- Competition entrants receive same approved question set/scoring opportunity, roster and answers immutable at lock, one valid entry per approved unit. Pot and score separate; no naked contingent promise. Reward cap is actual confirmed entry and sponsor pot. Sponsor budget is not creator profit or platform backing.
- Native/competition final status, proposed/disputed/awaiting dependencies, final approved result, settlement pending, credited/refunded are distinct. Credit once after required finality, no early payment on provisional truth.

**External execution**

- Draft is social. Validation binds canonical ordered selections, contribution/ownership model, actor/account, provider, price/fee/return bounds, expiry, cancellation and partial policy in economic intent. Each paying participant consents to identical immutable relevant terms or explicitly bounded quote envelope. More expensive/worse, asset/legs/ownership changes require fresh consent. Approval alone is not fill.
- Actual provider capabilities determine execution. No arbitrary imported market mix, multiplication of singles to synthetic quote, or auto-conversion of a portfolio to a joint position. If unsupported, no debit, clear cause.
- Pending external execution state is durable. Timeout doesn't mean no fill; release only confirmed unused funds. Confirm order/fill/fees/settlement from provider, handle duplicate events, absent confirmation, partial fill and corrections. No automatic order replacement before reconciliation.
- Individual tickets each have separate quote/order/position/ownership; joint mode requires verified authorized pooled position and immutable owner claims before execution. No fund sharing from a host's personal account or access to others' credentials. Final credit allocates actual received proceeds not hypothetical payout.

## 7. State transitions and error vocabulary

Candidate status families (freeze exact words with fixtures):
- Native/contest: draft, open, entry_closed, awaiting_result, provisional, disputed, final, voided, settlement_pending, settled, refunded.
- External catalog: active, closed, resolved, void, unavailable/stale with last successful observation.
- Collaborative draft: editing, under_review, archived; intent owns execution state.
- Economic intent: awaiting_approval, funding_pending, reserved, submit_pending, submitted, execution_unknown, filled, partially_filled, no_fill/cancelled_confirmed, reconciling, awaiting_settlement, credit_pending, settled/refunded. No-fill confirmation separate from uncertain network failure. Partial fill semantics D03.
- Funding transaction: requested, awaiting_confirmation, confirmed, failed, reconciliation_required, refunded/withdrawn when actual rail confirms.

Start with structured error fields `code`, safe user message, retryable, requestId and relevant fields. Suggested errors: `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_A_MEMBER`, `INVITE_EXPIRED`, `INVITE_REVOKED`, `INVALID_RULES`, `MARKET_CLOSED`, `MARKET_PAUSED`, `MINIMUM_NOT_MET`, `INVALID_ENTRY`, `ROSTER_CHANGED`, `DRAFT_CHANGED`, `INVALID_COMBINATION`, `UNSUPPORTED_COMBINATION`, `PROVIDER_UNAVAILABLE`, `MARKET_DATA_STALE`, `QUOTE_UNAVAILABLE`, `QUOTE_EXPIRED`, `QUOTE_CHANGED`, `APPROVAL_REQUIRED`, `INSUFFICIENT_FUNDS`, `FUNDING_UNCONFIRMED`, `EXECUTION_UNSUPPORTED`, `EXECUTION_UNKNOWN`, `RECONCILIATION_REQUIRED`, `LIMIT_REACHED`, `RESULT_DISPUTED`, `ALREADY_SETTLED`, `IDEMPOTENCY_CONFLICT`. Avoid existence leaks for private resources; agree 404/403 behavior. UI displays actual recovery actions only.

## 8. Cross-engineer fixture sets by phase

| Checkpoint | A economic fixtures and tests | B social/UI fixtures and tests |
|---|---|---|
| C1 | Test grant, available/reserved, exact ledger entries, external catalog data/stale/error and unsupported source, account auth | Login/invite flow, two group visibilities, roles/member removal, read model and session reload |
| C2 | Pool 60/40 estimates→actual payout, one-sided/no winner/void, fee/rounding/dust, equal contest entries/roster/score, tie/sponsor/minimum, proposal/objection/retry | Create/join pool, consent/stake review, team selection and lock, evidence permissions, portfolio/recap, revoked invite/private preview |
| C3 | Actual quoted combination, no executable quote, exact owner split, separate-ticket example; cutoff/changed terms/expired/revoked approval, partial funds, submit-timeout/no fill/partial fill/duplicate status/actual settlement; provider explicit test provenance | Multi-author draft and edits, member/contributor vs payer, approval digest, user/account context, unsupported mixed source, pending/recovery, shared read vs own receipt |
| C4 | Deposit/refund/withdraw/reconcile under approved rail, restore/race/job/retry, legacy isolation, settlement mismatch freeze | Mobile QA, account recovery, privacy/export/report/notification opt-out, sharing and support. Pilot provenance |

Expected fixture numbers are independent reference calculations and approved policy. Don't hand-edit output amounts merely to make UI look nice. Joint tests use real PostgreSQL and two accounts for every major workflow; actual provider proof is separate from deterministic adapter failure tests. Run C1–C3 scenarios on the merged baseline before C4.

## 9. Contract freeze and change record

Close C0 units/modes/domain boundaries and initial fixture version before foundation; freeze C2 rules at C1, C3 provider/consent/execution at C2, release config at C3. For each change record decision ID, schema/fixture version, compatibility and migration notes, both reviewers and tests. Every shared schema retains explicit test vs real authority. No agents can fabricate a feature decision in code. No provider or financial release assumption based solely on this file.
