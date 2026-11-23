# D02 input: bounded full-joint LMSR versus LOPMM — mechanism report

> **ARCHIVED PRODUCT RESEARCH (22 November 2026):** This report evaluates the previous 17 November hybrid plan. The current community marketplace MVP uses participant-funded pools, competitions and supported venue execution; no proprietary joint-pricing engine is required. All recommendations, production fixture instructions, previous decision requirements and links below are historical. See the [current A brief](../ENGINEER_A.md) and [decision log](../DECISION_LOG.md).

**Engineer A, 21 November 2026. Status: evidence for D02 (and the D03 coupling). Closes no decision; both engineers approve.** This is the reproducible mechanism comparison required by [ENGINEER_A.md](../ENGINEER_A.md), A0 item 3, and by the [overall plan](../../VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md), section 7 ("Mechanism-selection gate"). It replaces the [superseded independent-markets baseline](D02_PRICING_EXAMPLES.md).

## Reproduce

```sh
cd docs/consumer/engineer-a/economics
python3 joint_reference.py      # self-test: full-joint LMSR with prior (stdlib Decimal, imports nothing from the repo)
python3 d02_joint_benchmark.py  # writes d02-joint-benchmark.{json,generated.md} and lopmm-parity-fixtures.json
node lopmm_parity_check.mjs     # checks the Python LOPMM model against packages/lopmm-core (needs its dist build)
```

| File | Role |
|---|---|
| [`joint_reference.py`](economics/joint_reference.py) | Independent full-joint reference: `C(Q) = b·ln Σ π0(ω)·e^(Q_ω/b)`, payoff profiles, budget inverse, cancellation candidates, priors |
| [`lopmm_model.py`](economics/lopmm_model.py) | LOPMM as in the paper and `lopmm-core`: a book per leg-set, lower-order aggregation, buy-only sub-trades; prior seeded by Möbius inversion |
| [`d02_joint_benchmark.py`](economics/d02_joint_benchmark.py) | Runs both mechanisms on identical priors, payoff vectors and order flow |
| [`lopmm_parity_check.mjs`](economics/lopmm_parity_check.mjs) | **Parity with the real `lopmm-core`: max difference 1.4 × 10⁻¹⁴ points** on a prior-seeded book, so the LOPMM findings below apply to our actual implementation |
| [Generated tables](economics/d02-joint-benchmark.generated.md) and [JSON](economics/d02-joint-benchmark.json) | Every number cited here |

Fixture parameters: b = 100 points, quantity step and point minor unit 0.01, profile `F = a·m + h·1[m = k]` with a = h = 1 (three picks pay 0 / 1 / 2 / 4 per unit). These are fixtures, not proposed defaults.

## 1. Recommendation (for D02 approval)

**Adopt the bounded full-joint LMSR as the launch mechanism**: one book per canonical set of at most three binary events (at most eight states), with an explicit frozen prior over the logically possible states. Singles and two- or three-pick positions are payoff vectors on that one book. **Keep LOPMM as research and replay only.** It is not ready to price the consumer contract without a new consistency design.

Measured reasons:

| Criterion | Full-joint LMSR | LOPMM (our implementation) |
|---|---|---|
| Delivers exactly the contracted vector, all-wrong exactly 0 | **Yes, by construction** | **No** with the paper's buy-only full-trade. A 0/40/80/160 order paid **69.87 in every state, including all-wrong**, and cost 146.05 instead of 78.19. This is verified against `lopmm-core`. Top-block and signed adaptations can deliver the vector |
| Path independence (one order versus split orders) | **Identical**: 127.47 = 127.47 | Path-dependent: 242.09 versus 244.35 (target), 122.92 versus 125.17 (signed) |
| Same exposure, same price (3 singles versus linear basket) | **Identical**: 48.74 = 48.74 | Different: 48.27 versus 61.88 (target, plus a 13.71 payout difference), 48.27 versus 48.17 (signed) |
| Single and joint prices agree | **Always** (singles are projections of one distribution) | Drift across overlapping books: up to 0.044 (dependent prior) and **0.152** (football) in 60-order flows. Top-block drifts up to **0.57**, because singles never move |
| Impossible states (logical constraints) | **Removed from the support exactly** | Cannot be seeded; needs an ε floor (the legacy engine floors targets at 2%), so impossible outcomes stay tradable at a small price |
| Provable house worst case | **b·ln(1/π0(ω))** for the realised state, any sequence of non-negative buys (proved and tested) | No bound proved for prior-seeded, modified sub-books; realised losses were higher in the same flows (football: 215.51 versus 198.76) |
| Computation | 8 exponentials per quote | 7 books, 26 entries per 3-event quote |
| Code to maintain | One cost function, one vector per position | Möbius seeding, sub-trade routing, an adaptation choice and its consistency rules |

The full-joint model does not scale to large event graphs (2^k states). That is why the plan bounds launch books to three base events. Expanding beyond three events, or adding cross-book combinations, needs a new mechanism review, and that is where LOPMM-style decomposition could be revisited with these tests as the oracle.

## 2. Combinations are genuinely joint-priced (the hybrid requirement)

The marginals are held fixed at 0.50 / 0.60 / 0.40, and only the dependence is changed. A pairwise tilt leaves every single-event marginal unchanged.

| Joint | P(all three) | Linear: fair value / cost of 40 | Bonus a=h=1: fair value / cost of 40 | All-correct only: fair value / cost of 40 |
|---|---|---|---|---|
| Independent | 0.1200 | 1.5000 / 65.80 | 1.6200 / 75.47 | 0.1200 / 5.73 |
| Positive dependence | 0.1462 | 1.5000 / 66.62 | 1.6462 / 78.19 | 0.1462 / 6.95 |
| Negative dependence | 0.0938 | 1.5000 / 64.98 | 1.5938 / 72.67 | 0.0938 / 4.51 |

- **The linear profile's fair value is the same under all three joints.** An additive basket cannot express dependence, which confirms the plan's statement that it is only a control.
- **The bonus profile is joint-sensitive.** Positive dependence makes all-correct more likely and therefore more expensive for the same payout. There is no "more correlation means more profit" claim.
- **Finite cost** moves slightly even for the linear profile. That is trade impact, which depends on the whole distribution, not a change in expected payout. The report keeps the two separate.

## 3. Football example: coherent prior, impossible state, exact scenario table

The prior comes from independent Poisson goals (team A 1.5, team B 1.1) for three events: A wins, over 2.5 goals, both teams score.
- The state *A wins, under 2.5, both score* is impossible: it needs at least 2–1, which is three goals. It has probability 0 and is removed, leaving 7 states.
- Marginals: A wins 0.4642, over 2.5 0.4816, both score 0.5183.
- Book worst case: b·ln(1/0.0222) = **380.68 points** at b = 100. The rarest supported state drives backing.
- **Quote:** three Yes picks, budget 50 → 25.96 units, charged 50.00. Gross is 103.84 / 51.92 / 25.96 / 0 for 3 / 2 / 1 / 0 correct, exactly units × vector, with a contractual zero for all-wrong. Full table: [generated file, section B](economics/d02-joint-benchmark.generated.md).
- **Side permutations:** all eight are priced. *A wins · under · both score* has an impossible all-correct state, so its bonus can never pay. Recommendation: **reject that selection** (or disable its bonus) rather than advertise it.

The goals model shows what a usable prior must be: **one coherent joint distribution** over the book's states. Separate bookmaker odds or pairwise correlations do not define one (plan section 7). The model is illustrative only; choosing and licensing a real source is A0 item 4, still to do.

## 4. Joint cancellation (D02 must choose)

A joint position is one scenario claim, so no "cost of leg 2" exists to refund. Example: the three-Yes bonus position, 30 units, paid 59.04, with *both score* voided.

| Known results | Whole refund | Conditional average, frozen prior | Conditional average, price at purchase |
|---|---|---|---|
| A wins, over 2.5 | 59.04 | 105.82 | 105.82 |
| A wins, under 2.5 | 59.04 | 30.00 | 30.00 |
| A loses, over 2.5 | 59.04 | 56.86 | 56.86 |
| A loses, under 2.5 | 59.04 | 11.37 | 11.37 |

- **Whole refund** ignores the legs that already resolved. That makes a foreseeable void a free option for a losing holder, and it changes house exposure in a correlated way.
- **Conditional averaging** pays the expected value of the voided dimension given the known results. It needs the distribution frozen in each receipt, and the payout is never above the original vector's maximum. On a fresh book the prior and the purchase-time price coincide; after trading they differ.
- **Recommendation:** conditional averaging using the **purchase-time joint price stored in the receipt**, since that is the distribution the trader actually saw. Use whole refund only for whole-match cancellation, where every event voids. Strategic-void tests are still needed before closing.

## 5. What D02 should record (A's recommendations)

1. **Mechanism:** bounded full-joint LMSR, `pricingVersion` explicit, at most 3 base binary events and 8 states per book.
2. **Book scope:** one canonical book per base-event set per economic epoch, shared by groups (D03). Singles and combinations come only from that book. No cross-book combinations at launch.
3. **Prior:** an explicit coherent joint distribution over supported states. Model, source and version are frozen at publication. A missing or stale model pauses quoting; there is no silent independence fallback.
4. **Profile:** `a·m + h·1[m = k]` with h > 0. Exact a and h come from comprehension tests; all-correct-only is the comparison. Linear is a control only.
5. **Units and rounding:** quantity step equals the point minor unit. Cost rounds up. Payout is units × vector, so it is exact. Minimum order to avoid dust.
6. **Validation:** reject duplicate or contradictory picks, and selections whose all-correct state is impossible.
7. **Cutoff and settlement:** a common pre-match cutoff, no later than the earliest close in the book. Settle the whole position once every required result is final; no early credit at launch.
8. **Cancellation:** conditional averaging with the receipt-frozen joint price for partial voids; whole refund for whole-match cancellation (section 4).
9. **Worst case:** b·ln(1/min π0) per book is the backing requirement. D03 must size b and the minimum supported-state probability together; rare states are expensive to back.

## 6. Limits of this evidence

- This is a stylised comparison: one fixture b, synthetic and goals-model priors, and seeded random flows (5 × 60 orders). It sizes the decision; it does not validate a pilot.
- LOPMM was tested in three quantity adaptations. A different LOPMM design (for example, a jointly coherent decomposition) might fix the drift and path dependence, but it would need its own proof and this suite as the oracle.
- Not yet covered: shared-book races across groups and ledger behaviour (A2/A4 work), strategic-void simulations, near-boundary priors, and the real data-source inventory (A0 item 4).
- The production `packages/prediction-core` must reproduce `joint_reference.py`'s fixtures as golden tests after the D02 freeze.
