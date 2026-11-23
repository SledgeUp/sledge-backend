# C0 — social, identity and integration design proposal

**Owner:** B · **Date:** 23 November 2026 · **Status:** candidate for shared v0.1 freeze, not production schema. Read [platform design](C0_PLATFORM_DESIGN.md), [current shared contract](../SHARED_CONTRACT.md) and [A brief](../ENGINEER_A.md). B owns group/access/draft models and proposes integration shapes; A owns economic state and fixtures. Types and route names below are proposed so A can review and build independently after C0.

## 1. Product design — one connected application

Positioning: create markets, predict with friends, compete in teams. A group can have multiple rooms/rounds, multiple native pools/contests and collaborative drafts pointing to eligible external selections. Native pools and external markets use different financial rules; users never need to select an engine or see LP mechanics.

### Navigation and screens

| Surface | Primary action | Secondary information and states |
|---|---|---|
| Explore (public) | Select a market, or browse categories/source | Public native and externally sourced markets, close/freshness, outcome/fee language according to source; unavailable vs stale |
| Groups | Create / join | Public directory, private invitations, group room, participants by policy, next round |
| Create | Native pool / competition / parlay | One flow per product, question/rules/terms before publish; template or custom category |
| Pool detail | Select Yes/No and confirm stake | Pot totals, variable estimated gross and net, fees/close/void, individual receipt |
| Competition | Join and submit picks | Fixed rules/common question set, roster and entry, score/prize/ties, team endorsement |
| Group parlay | Add picks and invite collaborators | Contributors vs owners, editable version, fresh supported quote/approval, actual order status |
| Predictions | Expand position/entry | Actual receipts, own holdings, fees/outcome/credit/refund, filter for group/type |
| Activity | Review pending action | Group-approved summaries, own wallet/order events, result proposals/objections, notification preferences |
| Account | Login, link/switch wallet, recover | Current principal, funding environment, account links, privacy and support |
| Operator | Review flagged/disputed items | Restricted controls, evidence and job status, authorized resolution/credit recovery, audit |

Primary mobile nav: Explore, Groups, Predictions, Activity; Create accessible from Explore and Group plus a clear central action. Desktop same routes. Group context and pending draft persist through auth/navigation. Use a clean modern design with accessible contrast, compact cards and exact language. Do not surface research or hackathon integration jargon.

### User journeys and fixed acceptance examples

**Join → native pool.** Anonymous user opens link, sees approved group name and join action, authenticates using wallet or Google, explicitly accepts invite, enters existing group. User can create a custom question (title, category, objective Yes/No, source, closing and determination times, resolution method, backup/review and terms); preview/publish. Choose side and stake; view estimate as of observed pot state and maximum loss. Confirm actual accepted terms; show pending chain confirmation and actual receipt. Result may be provisional/disputed; only show credit after authoritative settlement. Users receive own actual state/receipts even if removed from a group.

**Competition.** Organizer chooses a common event set and scoring/entry terms. Each team has a fixed roster and its own nominated picks; users accept their own commitments. A's entry and answers lock on authoritative cutoff. Score table, actual pot distribution and member allocation are separate. Winner/tie/no-valid-result cases are visible with rule references. Show outcome verification and the next round.

**Creator-funded alternative.** Offer a funded prize competition rather than pretend a one-sided pool supplies tradable odds. In the creation wizard, select participant entries, fully prepaid sponsor reward, or both if the reviewed economic contract supports that combination. For example, creator prepays 100 credits and four free individual entrants share a 100-credit prize by the published scoring/tie rules. Funds must be confirmed before publication/entry as required by A; display sponsor contribution, entries, actual available reward and refund/return rules separately. This is a prize, not a quoted multiplier. No unbacked creator promise.

**Collaborative parlay.** Start draft, add a pick, share a permissioned invite, friend adds another pick. Draft version changes with authorized edits. Both can suggest picks; each separately selects financial participation and reviews exact proposed terms. If eligible, A returns real venue quote or supported individual tickets with ownership mode. Quote may be stale/unavailable. When draft changes, invalidate approvals for unexecuted intent according to A's contract; never overwrite accepted exposure. Indicate contributor, payer and owner, size, expiry, quote/fees and actual confirmation, including partial/unresolved execution. Unsupported native/mixed-venue combination offers save draft or competition with a compatible shared question set, without inventing an executable return.

**Google-first wallet transition.** Create/join group without wallet. For a crypto-funded action, connect chosen wallet, prove ownership using explicit challenge/signature, switch to selected Base network before review, confirm transaction. Different connected wallet requires account revalidation and fresh terms; signed-in principal does not silently change. Onchain explorer link only for actual confirmed transaction.

Prototype file [prototype.html](prototype.html) walks through all three product flows using fixed scenario snapshots and two fixture participants. No provider, database, login or wallet connection. Internal clickthrough checks are recorded in the B0 handoff. Actual user research occurs after C4.

## 2. Visibility and authority (D05/D04)

### Visibility rules

Group visibility `public` (discoverable public metadata) or `private` (invite-only, non-discoverable). Resource visibility `public` or `members`, constrained by parent policy (private group content is members-only). Open membership requires explicit authenticated join; public read does not equal permission to enter or publish. Public markets expose question/rules, aggregate pot/standings, result/evidence allowed by rule, and public-safe publisher label; no individual finances or identity by default. Group member picks/reasons only with explicit permitted resource policy and user sharing controls. Standings names/participation follow approved competition policy, no wallet identifiers. Financial receipts default owner-only. For joint intent, participating payers see common terms and the minimum shared commitment/ownership information needed to consent; individual-ticket participants see common selections and authorized progress only, each sees own exact quote/receipt. Public share uses an allowlist snapshot with revocation; never puts wallet, stake, receipt, member list, reasons, private evidence or invite token into public metadata without permitted opt-in.

| Capability | Anonymous/outsider | Active group member | Host/owner | Draft collaborator | Payer/receipt owner | Resolver/reviewer |
|---|---|---|---|---|---|---|
| Read public-safe group/market | Yes | Yes | Yes | Per policy | Per policy | Per policy |
| Read private content | No | Yes within membership | Yes within membership | Only scoped draft and explicitly permitted content | Own receipts/accepted terms | Assigned evidence/resource only |
| Preview/accept invite | Valid public-safe preview; authenticate to accept | Yes with valid token | Yes | Scoped draft preview | Yes | Same as membership |
| Manage members/invites/room | No | No | Yes under role, cannot remove last owner | No | No | No |
| Publish native pool/contest | No | By configured group capability | Yes via A validation | No | No | No implicit rights |
| Edit draft before lock | No | Creator or invited collaborator | Own/authorized draft only | Yes on scoped draft | Only if collaborator | No |
| Approve/commit own funds | No | Eligible account | Own funds only | Own if eligible payer | Own only, approved terms | No on assigned conflicting market |
| View own existing receipt after removal | No | Yes | Own only | Own only | Yes | No unrelated receipts |
| Propose result | No | Only assigned role | Only if designated non-conflicted resolver | No | No if financially exposed | Assigned resolver/backup |
| Decide dispute/finalize | No | No | No implicit override | No | No | Assigned independent reviewer under rules; A lifecycle enforcement |
| Moderate/report | Report public content after auth | Report/block | Moderate group content, no fund/result override | Report draft | Report own receipt | Review assigned reports if authorized |

Global operator role is separate, backend-assigned and audited; cannot seize funds, invent result or use a generic unrestricted balance update. Participant may object using defined window if affected, even after membership removal. A owns exact rule windows/state machine. B stores assignment and relation access; A checks active eligibility, conflicts, funding and result policy in same authoritative transaction.

Private evidence: store metadata under resource access; private object IDs and short-lived signed read links only after authorization. Restrict content type, size and upload ownership, no executable uploads or arbitrary URL fetching. User-generated source URLs displayed as safe outbound links; A validates trusted source integration. Report/block queue and host group moderation; operator support case includes minimal data needed. Removed member cannot access new private activity or submit new commitments; retain minimal immutable own economic history and contact support under documented retention. Public share and private responses never cached together; invite token hashes, wallet links and evidence excluded from analytics and logs. On-chain transfer visibility is inherent on public networks, disclosed at commitment. Group title/member list/outcome evidence remain private off-chain where specified.

### Resolution operating proposal (D04)

| Creation option | Authoritative result | Review path |
|---|---|---|
| Official result/source | Frozen question, source and final score/result definition; manual evidence submission until an A-verified data adapter exists | Notify affected entrants of provisional result; independent reviewer if disputed or source ambiguous |
| Custom question | Creator names a consenting, non-exposed resolver and backup before accepting funds; exact measurable rule, reference evidence and determination time | Named independent reviewer with no position in affected pool/contest; host is not a unilateral arbiter |
| Venue event | Original venue rule and actual settled status | Reconcile authoritative provider data; no local override of provider money |

Proposed pilot defaults for A to review: proposal after the determination time, primary/backup proposal deadline at determination + 24 hours, a 24-hour objection period after valid proposal, disputed review deadline 48 hours after objection close. Freeze all timestamps/policy before funded participation; if missing/ambiguous evidence or review cannot be completed, follow published void/refund policy. A may derive different windows from exact fixture needs; do not hardcode these durations independently. Test compressed **fixture-only** clocks. Define rules for rain/abandoned games, postponed matches, corrections and invalid questions at creation; a voided contest question affects every entrant identically. For initial closed pilot, A/B can be separate non-exposed operators for backup/review only where explicitly assigned; each must accept duties, and no one adjudicates their own financial exposure. Actual operator coverage and agreed source list remain C0/C1 items; do not recruit or accept money lacking coverage.

## 3. Candidate social persistence (B)

All IDs UUID or opaque generated server-side; UTC instant; integer version increments on writes. Database schema private; API authorization controls access. Migrations use separate `social_000x` prefix and explicit dependencies on reviewed A tables. A's money/market/result/funding records are omitted here intentionally; B references immutable IDs and versions.

| Table | Important columns / constraints |
|---|---|
| users | `id`, status active/suspended/deleted, displayName, locale, createdAt, version |
| auth_identities | unique verified (issuer, providerSubject), userId FK, provider, linkedAt, revokedAt; provider subject never client-supplied; do not auto merge |
| wallet_links | userId, networkNamespace, network, canonicalAccount, purpose (funding/login), verifiedAt, revokedAt; unique active normalized account per namespace/purpose policy; retain evidence ref, no secrets |
| wallet_challenges | opaque ID, nonce hash/unique, userId/session binding, chain/address, purpose, expiry/consumed; one-time atomic claim |
| groups | groupId, ownerId, slug, name/description, visibility, joinPolicy, status/version; unique safe slug if used; last owner invariant |
| memberships | groupId+userId unique, role owner/host/member, status active/removed, joinedAt, removedAt, version |
| invitations | inviteId, scoped group/draft, hashed random token, expiresAt, maxUses/count, revokedAt, createdBy, role grant bound to allowed scope |
| rooms | roomId, groupId, title, description, status, version, optional start/end; references via explicit IDs, no engine attached |
| teams/team_members | teamId + groupId, version; unique active team membership per configured contest eligibility; A snapshots roster at lock |
| draft / draft_revisions | draftId, groupId, ownerId, currentRevision, status; immutable revision (draftId, revisionNumber) and canonical digest, ordered picks with verified market refs/author; no financial state |
| draft_collaborators | authorized user, role, added/removedAt; version; ability to edit scoped draft only |
| share_snapshots | public-safe serialized fields, version, slug, revocation, visibility policy; server produces allowlist |
| notification_preferences / inbox | userId, authorized fact type + delivery prefs; inbox unique (factId, recipientId), readAt; no raw provider secrets |
| moderation_cases / evidence_access | scoped subject/ref, reporter/reviewer, status, reason, timestamps/audit; evidence object owner/access |

Suggestion: explicit app user vs external identity creates portability. Auth signup takes verified subject, atomically find/create one app user. Wallet account may be used by one user only under exact chain-account identity and link policy; reassign requires confirmed independent recovery process. For EVM, canonical lowercased EOA key in namespace for ownership uniqueness, chain-specific asset/account refs still require exact network; A reviews smart-account handling (chain-sensitive). Solana normalization is adapter-specific; base58 case sensitive. Don't force a chain ID into a global app ID.

### Permission locking and snapshots

Read-only queries authorize from a consistent snapshot with no cross-group leakage. Mutations require short transaction passed through the shared DB port. Lock actor/access eligibility and group parent row before membership, roster, draft or A resource rows; use sorted IDs for multi-group/team and multi-owner. No network requests in a DB transaction. A must approve final lock order for multiple resources and destination account rows. Version mismatch returns structured conflict; caller reloads, no silent overwrite. On serialization/deadlock retry only local idempotent transaction. External I/O is committed intent/job then provider status reconciliation.

- Join invite atomically verifies status, expiration, intended scope, available uses and membership. Repeated accept of same invite/account returns existing membership; does not consume again. Revocation races resolve under lock.
- Removing/replacing host respects last-owner rule. Removed member keeps receipts, cannot edit fresh drafts/enter new funds. A checks resource/actor at commit and owns already accepted obligations.
- A reads immutable draft digest/ordered picks and roster through B's transaction-bound snapshot port. A's financial intent/entry stores immutable copy plus version; later UI edits cannot mutate it.
- Draft digest canonical versioned serialization includes exact ordered market references, criteria versions, side and selection attribution. Use explicit canonicalization/encoding shared with A; amounts integer strings and stable array order. Financial terms digest additionally includes actual funding/owners/quote bounds/expiry/policy. B's draft signature is never a money authorization.
- Share snapshot stores only reviewed safe fields and respects current revocation; authorization needed for private link preview. Link opens fresh draft/review, no reuse of prior executable quote.

## 4. Proposed route map

Same-origin `/api/v1` JSON; code accepts validated body, returns response envelope and stable errors. Pagination cursor opaque, sorted by stable (createdAt, id). Private IDs return 404 to unauthorized readers when needed. Provider source/terms/status remain A authority.

| Owner | Method / path (proposal) | Purpose |
|---|---|---|
| B | GET /me; PATCH /me; POST /session/logout | Verified identity/profile/logout |
| B | POST /wallets/challenge; POST /wallets/verify; GET /wallets; POST /wallets/:id/revoke | Verified link ownership (A proof adapter) |
| B | GET /groups; POST /groups; GET/PATCH /groups/:id | Scoped discovery/create/edit |
| B | GET /invites/:token/preview; POST /invites/:token/accept; POST /groups/:id/invites; POST /invites/:id/revoke | Limited preview and atomic join |
| B | GET /groups/:id/members; POST /groups/:id/members/:userId/role; POST /groups/:id/members/:userId/remove | Roles and membership |
| B | GET/POST /groups/:id/rooms; GET/PATCH /rooms/:id; GET/POST /groups/:id/teams; POST /teams/:id/members | Rooms and roster |
| B | POST /drafts; GET /drafts/:id; POST /drafts/:id/revisions; POST /drafts/:id/invites; POST /drafts/:id/share | Collaborative edits and immutable revision snapshot |
| B | GET /inbox; POST /inbox/:id/read; GET/PATCH /notification-preferences; POST /reports | Delivery/preferences/moderation |
| A | GET /catalog; GET /markets/:id; GET /accounts; GET /positions | Source-backed authoritative reads |
| A | POST /pools; POST /pools/:id/publish; POST /pools/:id/stake-review; POST /pools/:id/commit | Native terms, estimate, entry |
| A | POST /contests; POST /contests/:id/entry-review; POST /contests/:id/entries; POST /entries/:id/answers; POST /entries/:id/lock | Contest economics and roster snapshot |
| A | POST /execution/eligibility; POST /execution/quotes; POST /intents; POST /intents/:id/approvals; POST /intents/:id/execute; GET /intents/:id | Provider path and approved execution |
| A | POST /events/:id/proposals; POST /proposals/:id/objections; POST /proposals/:id/review; GET /events/:id/results | Evidence, result/dispute |
| A | POST /funding/prepare; POST /funding/observe; GET /funding/:id; POST /withdrawals | Confirmed chain/provider funding and actual lifecycle, enable only by mode |

These are integration sketches, not API guarantees. Shared executable schema v0.1 reviewed with A before coding; A may change economic endpoints with B's approval. Mutating commands include a client idempotency key with actor/operation/request digest; same key + same command params returns same receipt, different params conflict. B social edits use expected resource version. Do not use GET routes to mutate monetary state.

## 5. Candidate boundary shapes for A

```ts
// Pre-freeze names; shared pure types. A owns economics; B owns composition.
type ChainRef = { namespace: string; network: string };
type AccountRef = { chain: ChainRef; address: string };
type AssetRef = { assetId: string; scale: number; railId: string } & (
  { kind: "credits"; environment: "sandbox" } |
  { kind: "token"; chain: ChainRef; tokenId: string; environment: "testnet" | "live" } |
  { kind: "provider"; providerId: string; currencyId: string; environment: "sandbox" | "live" }
);
type AtomicAmount = { asset: AssetRef; minorUnits: string }; // validated unsigned integer string
type TransactionRef = {
  chain: ChainRef; txId: string;
  status: "pending" | "confirmed" | "finalized" | "failed" | "unknown";
};
type Principal = { userId: string; sessionId: string }; // verified by B
type DraftPick = { marketRef: { sourceId: string; marketId: string; criteriaVersion: string }; outcomeId: string; contributorId: string };
type DraftSnapshot = { draftId: string; groupId: string; revision: number; digest: string; orderedPicks: readonly DraftPick[] };
type RosterSnapshot = { teamId: string; groupId: string; version: number; userIds: readonly string[] };
type Capability = "group.read" | "group.join" | "market.publish" | "market.commit" | "draft.edit" | "draft.read" | "result.propose" | "result.review" | "receipt.read";

// Tx is B's shared server-only transaction handle; actual pg wrapper agreed with A.
interface SocialAccess<Tx> {
  authorize(tx: Tx, actor: Principal, capability: Capability,
    resource: { groupId: string; resourceId?: string }): Promise<void>;
  lockRoster(tx: Tx, actor: Principal, teamId: string, expectedVersion: number): Promise<RosterSnapshot>;
  lockDraft(tx: Tx, actor: Principal, draftId: string, expectedRevision: number): Promise<DraftSnapshot>;
  authorizeWallet(tx: Tx, actor: Principal, account: AccountRef): Promise<void>;
}

// Adapter validates any chain-specific signing payload. Never accept free-form browser requests.
type PreparedChainAction = {
  commandId: string; chain: ChainRef; signer: AccountRef;
  expectedAsset: AssetRef; operation: "fund" | "commit" | "settle" | "refund" | "withdraw" | "anchor";
  expiresAt: string; termsDigest: string; adapter: string; signingRequest: unknown;
};
interface ChainPort {
  verifyWalletProof(input: unknown): Promise<{ account: AccountRef; challengeId: string }>;
  prepareAuthorizedAction(input: unknown): Promise<PreparedChainAction>;
  observeTransaction(ref: TransactionRef): Promise<unknown>; // typed finalized decoded evidence defined by A
}
```

Opaque input above is placeholder only; final request shapes must be runtime-validated and specific to approved command, exact network, signer and expected amount/destination. A provides typed chain receipt variants, proof verifier inputs and required finality, custody/credits. B connector takes discriminated prepared payload (EVM signing request for Base initially, Solana transaction/instruction in future) only after API authorization and user confirmation. Separate wallet connection from account auth/venue account authorization.

## 6. Fixtures and walkthrough checks (B0)

Fixture scope is intentionally illustrative. IDs, questions and outcomes are fictional, no venue executable quote or money. A replaces numerical inputs with independent economic fixtures at freeze. All test balances/receipts have explicit test provenance and stable IDs. Reusable fixture data stored in [fixtures.json](fixtures.json). No extra production seed rows.

| Scenario | Test people and fixture | Expected B behavior |
|---|---|---|
| Cricket group | Private The Pavilion, Maya host, Rohan member; pool 48 Yes + 40 No before Maya enters 12 Yes | Outsider cannot read private pool. Invite login/join. Estimate 20 gross and 8 net if Yes on 100 pot, fee 0. Final result from A; same receipt after retry/removal. |
| Football team contest | Public Weekend XI, four 100-credit team entries, 3 shared questions, two tied winners | Equal scoring and pot 400, tied prize 200 each before owner splits. Fixture owner shares 60/40 => 120/80 gross. Entry lock immutable. |
| Creator-funded reward | Separate contest example with 100 prepaid sponsor credits and free entries | No entry debit, 100 confirmed total, tied winners 50 each if two tied; show return rules if cancelled. No promised sponsor funds or pool odds. |
| Culture / tech draft | Private Screen Room, two contributors, 2 picks per person; test mixed native/external sources as unsupported | Draft edit increments revision, stale review rejects. Fixture-only compatible external selections can exercise quote and approval, separate tickets and joint allocation if supported in test contract. No actual venue proof. |
| Expired invite | token expires before acceptance | Explicit expired state, no membership or use increment |
| Unauthorized draft / receipt | outsider or former contributor uses scope ID | Deny (no resource existence leakage for private content); own prior receipt available only owner |
| Wallet mismatch | authenticated user linked Base account but connected another | Require fresh ownership proof, invalidate unsent review; preserve actual pending receipt |
| Source unsupported | native leg mixed with venue contract | provider unavailable action, no debit; save draft or eligible competition |
| Changed approval | both approved revision v1; edit makes v2 before execution | v1 draft approval cannot authorize v2. A controls pending financial intent and releases only safely unused funds. |
| Provider unknown | no confirmation returned after submit | Pending/reconcile, no duplicate purchase or refund |

Test checklist for C1–C4: keyboard/narrow layouts; login link recovery; two active users/one outsider; role changes and expired invites; draft edit vs payment race; owner vs contributor; one-sided refund, ties, score and receipt coherence; wallet reject/wrong chain; provider delay and actual settlement; notification opt-out; data backup/recovery. C1 fixture payload names finalized with A.

## 7. Checkpoint review list

B delivers verified principal, social access transaction ports, schema migration proposals, privacy matrix and prototype. A delivers authoritative amount and economic fixture types, actual provider capability results, funding and escrow/anchor model, ledger/resolution state, lock ordering and supported chain/provider actions. Both agree precise minor-unit asset registry, fee/proportional creator allocation, contest tie/void, resolver/refund timings, actual order approval/recovery, schema version and migration order. Record this after A review in decision log. User has approved wallet + Google, privacy and crypto-first direction; remaining choices are engineering implementation details.
