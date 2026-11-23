# D02 input: quantity pricing, bundles, rounding and Void — worked examples

> **ARCHIVED PRODUCT RESEARCH (22 November 2026):** These are prior consumer-pricing control examples. The current marketplace MVP uses participant-funded pools, competitions and supported external execution, not this purchase/payout contract. See the [active A brief](../ENGINEER_A.md).

> **SUPERSEDED BASELINE (21 November 2026).** Written for the 16 November plan of independent binary markets with equal-quantity bundles. The user confirmed the **hybrid direction** on 17 November ([decision log](../DECISION_LOG.md)): genuine joint-priced combinations, shared canonical books, and a full-joint LMSR versus LOPMM benchmark for D02. The independent-market arithmetic and rounding examples remain correct, but the 0 / x / 2x / 3x bundle contract, per-leg Void refund and per-leg settlement recommendations no longer apply. Keep it as a **control fixture** only (the brief now calls linear equal-step payouts a control). The joint-mechanism work replaces it for D02/D03.

**Engineer A, A0 deliverable, 16 November 2026. Status: discussion input for D02. Nothing here is an approved default.** Every number comes from an independent reference, [`economics/reference.py`](economics/reference.py) (Python `Decimal`, 60 digits, standard library only). Full tables are in [`economics/d02-examples.generated.md`](economics/d02-examples.generated.md), and machine-readable fixtures are in [`economics/d02-examples.json`](economics/d02-examples.json). Regenerate both with `python3 d02_examples.py` from `economics/`.

The reference does **not** reuse `packages/lopmm-core`. The consumer contract is a *quantity* order: buy u contingent shares, where a winning share pays exactly 1 point. The legacy code is a *probability-target* adapter with floors, graded tilts and buy-only offsets. It is kept for research and replay, not renamed into this contract (A0 item 3).

## 1. The mechanism in four formulas

For one binary event with depth b and current price p of the chosen side:

| What | Formula | Note |
|---|---|---|
| Cost of u shares | `b · ln(1 − p + p·e^(u/b))` | Exactly `C(q+u) − C(q)` for `C(q) = b·ln(e^(q_no/b) + e^(q_yes/b))` |
| Shares for a budget B | `b · ln((e^(B/b) − (1 − p)) / p)` | Closed-form inverse, so budget orders need no search for singles |
| Price after buying | `p·e^(u/b) / (1 − p + p·e^(u/b))` | Rises with size; never reaches 1 |
| Worst-case house loss per market | `b · ln(1 / p0)` for the outcome opened at p0 | Holds for *any* sequence of buy-only orders (E12) |

**Bundle of k events, common quantity x:** total cost `Σ_i cost_i(x)` is strictly increasing in x, so the largest affordable x can be found by bisection. That is correct here, unlike the legacy target search, where cost was provably non-monotonic. With m correct selections, gross return is `m · x`. All-wrong pays exactly 0.

The self-test checks that the closed form equals the cost-function difference, that `shares(cost(u)) = u`, path independence (50 + 50 = 100), `p·u < cost(u) < u`, and the b·ln 2 bound at 50/50.

## 2. Fixture policy used by the examples (candidates, not decisions)

| Parameter | Fixture value | Why it is a candidate |
|---|---|---|
| Depth b | 100 points | Easy to read; §5 shows it is probably too shallow for groups (see D03) |
| Point minor unit | 0.01 | Lets charges round to a cent-like unit without visible distortion |
| Share step | 0.01, **equal to the point minor unit** | A winning share then pays an exact number of minor units, so **payouts never need rounding** and bundle tables are exactly 0 / x / 2x / 3x |
| Charge rounding | Each component rounded **up** to the minor unit | House-favourable, overcharge under 0.01 per component, and each component's refund is exact if it is voided |
| Fee | 0 | The overall plan recommends no prediction fee in the points pilot |
| Exit | None before resolution | Plan default for the first pilot; sell-back is a separate, tested addition |

## 3. Examples at a glance

| ID | Scenario | Key numbers |
|---|---|---|
| E01 | Buy 100 Yes at 50% | Exact cost 62.011451, charged **62.02**. Price 0.50 → 0.73. Win credits 100.00 (net +37.98); loss nets −62.02 |
| E02 | Shares versus cost at 50% | 1 share 0.51 · 10 → 5.13 · 100 → 62.02 · 400 → 332.51. Average price rises from 0.50 to 0.83 |
| E03 | Spend at most 50 | At 20% buys 144.54 shares; at 50%, 83.17; at 80%, 59.38. A budget caps payment, not return |
| E04 | 50 + 50 versus 100 | Exact cost identical (62.011451). Charged 28.10 + 33.92 = 62.02 = one order. Splitting can cost at most 0.01 per order, never less |
| E05 | Two-event bundle, prices 50% and 70%, budget 100 | x = 73.57 each. Components charge **43.41** and **56.59** (unequal spend). Table **0 / 73.57 / 147.14**; one right is net **−26.43** |
| E06 | Three events, one No pick, 40 each | Charges 21.99 + 13.77 + 34.93 = **70.69**. Table **0 / 40 / 80 / 120**; one right is net −30.69 |
| E07 | Price moves before commit | Quoted 100.00; after another member buys 80 Yes on B, the same order costs **108.20** → `QUOTE_CHANGED`, no automatic worse fill |
| E08 | Dust | 0.01 shares at 95% cost 0.0095, charged 0.01. Rounding dominates tiny orders → recommend a minimum order (for example 1 point) |
| E09 | One bundle leg voids (candidate policy) | Voided C refunds its own 34.93. A and B keep 40 shares each. If both are right, credit 114.93 (net +44.24); if both are wrong, credit 34.93 (net −35.76) |
| E10 | Partially resolved bundle | Per-leg settlement credits 40.00 when A resolves. Whole-bundle settlement credits nothing until all are final. **D02 must choose** |
| E11 | Duplicate / contradictory pick | Same event twice, on either side → `INVALID_BUNDLE`. Logically linked *distinct* events need a template policy; the pricer cannot detect them |
| E12 | Opening price versus house worst case (b = 100) | 50% → 69.31 · 65% → 104.98 · 80% → 160.94 · 90% → 230.26 per market |
| E13 | Rounding on E06 | Exact 70.677844 → charged 70.69; payouts unrounded |

Full component tables and every scenario row are in the generated file.

## 4. Decisions D02 needs to record (with A's recommendation where there is one)

1. **Order types:** support both quantity orders and budget orders. Recommendation: the UI leads with a budget ("spend up to 50"); the receipt states the shares bought. A budget is a cap; unspent remainder stays in the balance (E03).
2. **Units:** point minor unit and share step. Recommendation: make them equal (0.01 or 1), so payouts are exact and the 0 / x / 2x / 3x table needs no display rounding (E13). Whole points with whole shares would also work, but makes small orders coarse.
3. **Rounding:** each component's charge rounds up; payouts are never rounded if (2) holds. A bundle total is the sum of rounded component charges. Recommendation: accept the at-most-0.01-per-component overcharge rather than splitting rounding across legs, because exact per-component refunds matter for Void (E09).
4. **Minimum order:** recommend 1 point per component to avoid dust (E08).
5. **Fee:** recommend none in the pilot.
6. **Bundle validation:** reject the same event twice (E11). Decide whether linked distinct events (same match, overlapping markets) are allowed. Recommendation: block combinations within one fixture via templates in the pilot.
7. **Settlement timing for bundles:** per-leg (credit each component when it finalizes) or whole-bundle (credit when all are final) (E10). Recommendation: **per-leg**. It falls out naturally from stored components, needs no extra state, and a "result known ≠ credited" display already exists. Show the bundle as "partially settled".
8. **Void:** candidate policy is that a voided component refunds its own charge and the others keep their terms (E09). This differs from legacy Void averaging and is never applied retroactively to old NFTs.
9. **Exit:** none before resolution in the first pilot (plan default). Sell-back of singles is mathematically simple (the exact inverse of the cost function) but needs its own tests and ledger semantics. Do not promise it.
10. **Quote binding:** a quote binds actor, components, quantity, each market's state version and the charged total. Any change → `QUOTE_CHANGED` (E07). Recommend a short expiry (for example 30 s), plus a server recheck at commit.

## 5. Cross-check with D03 (depth)

At b = 100, the E01 order of 62 points moves the price from 0.50 to 0.73. In a 10-person group where a typical stake is 50–100 points, the first trader moves the market by 20–30 points of probability, and later traders get noticeably worse prices. The D03 simulation quantifies the trade-off between price impact and house backing. b = 100 is a readable fixture, not a recommendation.

## 6. What this does not claim

- These are independent binary markets. A bundle is a set of single-event positions with a common quantity, **not** correlation-aware parlay pricing, and not evidence that real events are independent.
- LMSR bounds the house loss per market; it says nothing about strategic safety across markets or coherence between related events.
- A production implementation still needs its own property tests and golden fixtures in `packages/prediction-core` after the contract freezes. This spike is the independent oracle those tests should agree with, not a substitute for them.
