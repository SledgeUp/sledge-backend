# C0 economics: pools, competitions and joint tickets

**Owner:** A · **Date:** 1 December 2026 · **Status:** proposal for the joint C0 freeze (D02, D03). Nothing here is frozen until B and A sign it in the [decision log](../../DECISION_LOG.md).

Every number below comes from [`economics/c0_reference.py`](economics/c0_reference.py), an exact `Fraction` calculator written independently of the future TypeScript core. It writes [`economics/c0-fixtures.json`](economics/c0-fixtures.json) (schema `a-c0-economics-0.1`). The production `prediction-core` must reproduce that file byte for byte. The script also runs 3,000 randomised pools, competitions and joint tickets (seed `20261201`), and checks that every unit is paid out, refunded, charged as a fee or sent to the rounding account.

```sh
python3 -I docs/consumer/engineer-a/c0/economics/c0_reference.py          # regenerate and check
python3 -I docs/consumer/engineer-a/c0/economics/c0_reference.py --check  # fail if fixtures are stale
```

B's illustrative numbers all reproduce exactly:
- Pavilion 48 + 40 with Maya's 12 Yes: 20 gross, +8 net.
- No-side estimate: 23.08 gross.
- Weekend XI: 400 split 200 / 200, Blue 120 / 80.
- Sponsor: 100 split 50 / 50.
- Joint ticket: 30 + 20 returning 200 splits 120 / 80.

## 1. Proposed v0.1 rules at a glance

| Topic | Proposal | Why |
|---|---|---|
| Sandbox asset | `sandbox-credit`, scale 6 (same as USDC), non-redeemable | One code path for sandbox and funded USDC; no float maths |
| Sandbox grant | 1,000 credits once per `(userId, epoch, assetId)`; operator opens a new epoch to top up | Rejoining or re-login never re-grants |
| Pool payout | Pari-mutuel: winners get stake back plus a share of the losing side, pro rata to stake | No house, no market maker |
| Pool fee | Taken from the **losing side only**. Pilot 0 bps | A winner can never get back less than their stake (see §2.2) |
| Creator share | A share of the fee, in bps of the fee. Pilot 0 | D02: public creators earn a disclosed share later |
| Pool minimum | At least 1 participant on each side at close, otherwise refund. Configurable per pool | No winnings from an uncontested pool |
| Entry limits | Min 1 credit, max 100 credits per entry (pilot) | Limits test-economy abuse; revisit for funded |
| Competition format | Common question set (2–8), 1 point per correct answer, void questions dropped for everyone | Equal scoring opportunity |
| Competition prize | Winner takes all; tied winners split equally | Simplest rule users can check; bands documented as alternative |
| Competition fee | On entry fees only; sponsor money is never charged | Sponsor funds go to prizes in full |
| Team split | Owner weights frozen at lock; default = each member's contribution, equal if free entry | Matches funding; roster edits after lock change nothing |
| Joint ticket | Owner weight = funds actually used after partial fill; proceeds split by weight | Ownership follows money, not number of picks suggested |
| Rounding | Round **every** payout, refund and split **down** to a whole minor unit; remainder goes to a disclosed `rounding:<asset>` account | Same rule works off-chain and in a lazy on-chain claim; remainder is always smaller than the number of recipients (here, under one millionth of a credit each) |

## 2. Native Yes/No pool

### 2.1 Settlement

Let `W` be confirmed stake on the winning side, `L` on the losing side, and `fee = floor(L × feeBps / 10000)`. A winning position with stake `s` receives:

```
gross = s + floor((L − fee) × s / W)
net   = gross − s
```

Losing positions receive 0. Stakes are summed per `(owner, side)` at close, so one person's several entries settle as one position (fixture P08 gives the same result as P01). Each entry still has its own stake receipt. Only **confirmed** entries count; a pending funding entry at close is cancelled and never enters the pot (P10).

The pool is refunded in full, with no fee, when:
- the result is void (P03);
- one side is empty at close (P05);
- a side has fewer participants than `minParticipantsPerSide` (P06).

The "no winner" branch can't be reached while the minimum is at least 1; it is kept only as a guard.

| Fixture | Inputs | Result |
|---|---|---|
| P01 | Yes 30 + 18 + 12, No 25 + 15, Yes wins | 50 / 30 / 20 gross; Maya +8 |
| P02 | Same, No wins | 62.5 / 37.5 gross |
| P04 | 2% fee, half to creator | Fee 0.8 (0.4 creator, 0.4 platform); Maya 19.84 |
| P07 | Yes 7 / 11 / 13 vs No 100 | 29.580645 / 46.483870 / 54.935483; rounding 2 micro-credits |
| P09 | Yes 3 × 33 vs No 1, 5% fee | Fee 0.05; each winner 33.316666 (still above stake) |

### 2.2 Why the fee comes from the losing side

Fixture R01 shows the alternative: a 5% fee on the whole 100 pot in P09. It leaves 95 to share among 99 of winning stakes, so each 33-credit winner gets back 31.666666, a **loss of 1.33 on a correct prediction**. A losing-side fee (Betfair-style commission on winnings) avoids that, and refunds stay fee-free. The script asserts that no winner ever gets less than their stake.

### 2.3 Estimates before close

`estimatedGross = s + floor((L' − fee') × s / (W' + s))`, using the current confirmed totals. The review screen labels it an estimate "as of" those totals and shows maximum loss = stake. When the opposite side is empty the estimate equals the stake, labelled `refund_if_unchanged` (E03). A receipt fixes the stake and the terms, never the return.

| Fixture | Current totals | Stake | Estimate |
|---|---|---|---|
| E01 | Yes 48, No 40 | 12 Yes | 20 gross, +8 |
| E02 | Yes 48, No 40 | 12 No | 23.076923 gross, +11.076923 |
| E04 | Same as E01, 2% fee | 12 Yes | 19.84 gross |

### 2.4 Lifecycle

`draft → open → entry_closed → awaiting_result → provisional → (disputed) → final | voided → settlement_pending → settled | refunded`.

- Terms are frozen when the pool is published: question, criteria, source, close and determination times, fee, minimums, resolver and backup, and limits.
- No individual withdrawal of stake. A material error cancels and refunds the whole pool.
- Every command checks the database clock against `closeAt`; it never relies on the scheduler.

## 3. Prediction competition

- **Scoring:** every entry answers the same 2–8 questions. Score = correct answers over non-void questions, and void questions are dropped for everyone (C03). If every question is void, the contest is cancelled and refunded (C05).
- **Minimum entries:** `minEntries` (default 2 for participant-funded, 1 for sponsored). Below it the contest is cancelled: entry fees refunded and the sponsor's money returned (C04).
- **Prize pot:** `entry fees − fee + sponsor`. The fee applies to entry fees only (C08: 5% of 4 × 25, plus 40 sponsor, gives a 135 prize).
- **Ranking:** highest score wins and tied winners split equally (C01, C02, C06). There is no minimum score: if nobody scores, everyone ties and gets their entry back (C10). Lock order only orders rows; it never breaks a prize tie.
- **Team split:** each team pays one equal entry, split among members as agreed at lock. Owner weights are frozen at lock (default = contribution; equal for free entry). The team's prize is split by weight, rounded down (C01 gives Blue 120 / 80; C07 gives 93.333333 × 3).
- **Alternative, not recommended for v1:** prize bands such as 60 / 30 / 10, where tied entries pool the bands they occupy (C09: a tie for second shares 30% + 10%). Unused bands roll into first place. Bands need more explanation and more fixtures, so keep winner-takes-all for the pilot.

## 4. Joint ownership of a venue position

This only applies to a jointly held position. On the proposed venue (Overtime V2 on Base, see [C0_VENUES.md](C0_VENUES.md)), that means our vault contract buys and owns one ticket. Otherwise each person holds their own ticket and no allocation is needed. Overtime has no partial fills, so J02 and J06 cover other venues and the general rule.

- Each owner reserves a contribution `cᵢ`. If the venue fills only part of the order, the unused amount is refunded to each owner pro rata, rounded down. Each owner's **used** amount is their weight.
- Actual proceeds reported by the venue are split by weight, rounded down. The split never uses the predicted payout, and a voided leg is priced by the venue's own rule (J04).

| Fixture | Reserved | Filled | Proceeds | Owners |
|---|---|---|---|---|
| J01 | 30 / 20 | 50 | 200 | 120 / 80 |
| J02 | 30 / 20 | 30 | 120 | refund 12 / 8, used 18 / 12, gross 72 / 48 |
| J04 | 30 / 20 | 50 | 110 (void leg) | 66 / 44 |
| J06 | 10 / 10 / 10 | 20 | 50 | refund 3.333333 each (1 micro-credit to rounding), gross 16.666666 each |

## 5. Ledger walkthroughs

Fixtures L01–L04 list every double-entry posting for:
- sandbox grants;
- pool commits;
- settlement and refunds;
- a joint intent's reserve, fill, release of unused funds and settlement.

Every transaction sums to zero, no user account goes negative, and each pot or reservation ends at zero. Only `issuance:*` and `venue:*` (an external counterparty) may go negative. The account model is in [C0_ARCHITECTURE.md](C0_ARCHITECTURE.md).

## 6. Funded-release proposals (founder to approve later; pilot stays at 0)

| Item | Proposal | Alternatives |
|---|---|---|
| Pool fee | 200 bps of the losing side | 0 (growth); 100–500 bps |
| Creator share | 5,000 bps (half) of the fee on public pools created by users | Fixed per-pool cap; tiered by volume |
| Competition fee | 0–500 bps of entry fees; sponsor funds never charged | Flat per-entry fee |
| Rounding account | Platform-owned, disclosed, reconciled per asset | Send the remainder to the first winner by entry order (needs off-chain settlement only) |

## 7. Still open (D02/D03 engineering)

1. Sign off the §1 defaults, including the entry caps and the 1,000-credit grant.
2. Confirm winner-takes-all for the pilot (versus bands).
3. Resolution windows: A accepts B's proposed 24 h proposal deadline, 24 h objection window and 48 h dispute review, with compressed clocks in fixtures only. Exact rain, abandonment and postponement wording goes into each question's criteria at creation.
4. Joint ownership is technically possible on Overtime, but gated on its API key, its terms confirmation and a vault audit ([C0_VENUES.md](C0_VENUES.md)).
5. Funded fee numbers (§6) wait for the funded-release gate.
