# D03 input: depth, grants, caps and house backing — simulation

> **ARCHIVED PRODUCT RESEARCH (22 November 2026):** The current MVP does not assume platform-funded books or LMSR backing. Use the [current A brief](../ENGINEER_A.md) and [current D03 decision](../DECISION_LOG.md) for participant/sponsor-funded pots and external execution ownership. Figures below remain historical evidence.

> **SUPERSEDED BASELINE (21 November 2026).** Written for the 16 November plan of independent binary markets with equal-quantity bundles. The user confirmed the **hybrid direction** on 17 November ([decision log](../DECISION_LOG.md)): genuine joint-priced combinations, shared canonical books, and a full-joint LMSR versus LOPMM benchmark for D02. The findings on depth versus price impact and on the R1/R2/R3 reserve options still apply. The per-group book, per-group backing and group-season account assumptions do not: D03 now considers shared canonical books per epoch. Keep it as a **control fixture** only (the brief now calls linear equal-step payouts a control). The joint-mechanism work replaces it for D02/D03.

**Engineer A, A0 deliverable, 16 November 2026. Status: discussion input for D03. No parameter here is approved.** Script: [`economics/d03_simulate.py`](economics/d03_simulate.py) (standard-library Python, seeded, about 8 s). Full output: [`economics/d03-simulation.generated.md`](economics/d03-simulation.generated.md) and [`economics/d03-simulation.json`](economics/d03-simulation.json).

## 1. What the platform is actually backing

In a points pilot, "backing" means one thing: when a market settles, the winners' shares must be paid from somewhere. Members' purchase charges flow into the house account. The house must provide whatever extra the winning side is owed:

```
house shortfall for market m if outcome o wins = shares sold on o − points collected in m
```

LMSR caps that shortfall at **b·ln(1/p0)** for the outcome opened at price p0, whatever members do: about 0.69·b at 50/50 and 1.90·b at 15/85. Depth b is therefore not collateral, but it fixes the worst case the platform must be able to fund. Platform provisioning is not infinite backing. If the house cannot cover a new order's worst case, the order is rejected with `INSUFFICIENT_BACKING` and no points are minted to hide it.

### Three ways to reserve

| Option | What is held | Size (simulated, b = 150, 10 members) | Comment |
|---|---|---|---|
| **R1 gross** (legacy style) | Every open position's full payout | about 3.2k points | Very conservative: ignores the points members already paid in |
| **R2 static bound** | b·ln(1/min(p0, 1−p0)) per open market, from open to settlement | peak about 1.5k | Simple admission control; never needs recomputation; can be reserved at market creation |
| **R3 exact running** | Σ max(0, max_o shares_o − collected_m), recomputed in each trade transaction | p95 about 0.6k, max about 0.7k | Smallest correct number; computed under the same lock as the trade |

R3 ≤ R2 always. **Recommendation for discussion:** budget the season from R2 (it is a hard, explainable ceiling), and use R3 inside the trade transaction to decide whether the house can accept the order. Both are cheap.

## 2. Model (all assumptions)

- **Group:** 10 members × 1,000 points, 6 weeks × 6 markets per week, all of a week's markets open together and settle at week end.
- **Members:** each member joins a market with probability 0.6. They buy the side their belief favours, spending 8% of their available balance, capped at 100 points per market. One position per member per market.
- **Markets:** true probability t ~ U(0.15, 0.85).
- **Scenarios:**
  - **efficient:** the market opens at t (from external odds); members have noisy beliefs (σ = 0.12).
  - **informed:** adversarial. The opening line is noisy and members know t exactly.
  - **herding:** the market opens at t, and all members share one noisy belief per market.
- 400 seasons per row. Bundles add no new per-market risk (their components are ordinary single orders), so they are not modelled separately.

## 3. Results

### Depth versus price impact and worst case (analytic)

| b | 100-point order at 50% | price after | worst loss/market, opened 50% | opened 15/85 | one week (6 markets), worst case | whole season (36), worst case |
|---|---|---|---|---|---|---|
| 50 | 131 shares | 0.93 | 35 | 95 | 569 | 3,415 |
| 100 | 149 shares | 0.82 | 69 | 190 | 1,138 | 6,830 |
| 150 | 160 shares | 0.74 | 104 | 285 | 1,707 | 10,244 |
| 200 | 166 shares | 0.70 | 139 | 379 | 2,277 | 13,659 |
| 300 | 175 shares | 0.64 | 208 | 569 | 3,415 | 20,489 |

Because markets settle weekly, the concurrent requirement is one week's worth. The season figure only applies if every market goes against the house, which would require members to be right every time.

### Simulated season outcomes (house P&L: + means points left members' balances)

| b | efficient: mean / p5 / worst | informed: mean / p5 / worst | herding: mean / p5 / worst | peak R3, p95 (efficient / informed) | avg price move per order |
|---|---|---|---|---|---|
| 50 | +438 / +62 / −84 | +276 / −56 / −341 | +383 / +57 / −80 | 343 / 412 | 0.54 |
| 100 | +313 / −83 / −524 | +75 / −305 / −769 | +290 / −115 / −398 | 521 / 680 | 0.30 |
| 150 | +263 / −163 / −544 | −74 / −567 / −954 | +299 / −248 / −841 | 635 / 837 | 0.21 |
| 200 | +258 / −253 / −607 | −140 / −751 / −1,361 | +333 / −330 / −609 | 768 / 996 | 0.16 |
| 300 | +257 / −322 / −848 | −266 / −1,024 / −1,883 | +430 / −466 / −1,317 | 950 / 1,264 | 0.11 |

No member went below 50 points in any scenario, because stakes are a fraction of the balance. Depletion becomes real if members can stake fixed large amounts. That is what per-market caps are for.

## 4. What this means for D03

1. **Price impact is the binding constraint, not backing.** With 5–15 members and stakes of 50–100 points, b = 50–100 lets one order swing a market by 30–50 points of probability. That makes prices erratic and rewards whoever trades first. Somewhere around **b = 150–300** keeps a typical order's move to about 0.1–0.2.
2. **Backing grows linearly with b.** A deeper market is a larger platform liability. At b = 200, one week of six markets has a worst case of about 2.3k points, with a simulated p95 exact reserve of about 0.8k–1.0k. For a 10-person group that is about 10–25% of the members' total grants. That is affordable in a points economy, but it must be provisioned and reconciled, not assumed.
3. **Who wins depends on the opening line.** When markets open at good external odds, noisy members lose points to the house on average. When the line is poor and members are well informed, the house loses points on average once b ≥ 150. Season standings are relative, so this mostly shows up as point inflation or deflation, not unfairness between members. Still, D03 should choose whether to publish opening odds sourced from a reference line.
4. **Per-market and per-member caps** bound both price impact and depletion. A cap of 10% of the grant per market (100 points here) worked in the model. D03 should also fix an open-exposure cap per member.
5. **Group-size scaling:** a fixed b means larger groups move prices less per person but create more total exposure. One option is to scale b with eligible members (for example b = 20 × members); this simulation has not tested that yet.

## 5. Suggested D03 starting point to test with hosts (not decided)

| Parameter | Candidate |
|---|---|
| Grant | 1,000 points per eligible member per group-season (plan default) |
| Depth | b = 200 for a 10-member group; try scaling with group size |
| Opening price | From a reference line where available, otherwise 50/50 |
| Per-market cap | 100 points per member per market (10% of grant) |
| Open exposure cap | 300 points per member at any time |
| Reserve rule | Season budget from R2 per concurrent week; accept orders using R3 |
| Season backing provisioned | ≥ the R2 worst case for one week's markets (about 2.3k at b = 200 with six markets), topped up only by explicit, logged house grants |
| Depletion | If R3 would exceed the provisioned backing, stop quoting that market (`INSUFFICIENT_BACKING`) and alert support; never mint |

## 6. Limitations

This is a stylised model: independent markets, simple belief models, one position per member per market, and no late joiners, bundles, voids or adversarial coordination across markets. It sizes the decision; it does not validate a pilot. Re-run it with D01's real competition cadence and group sizes before closing D03.
