"""D03 season simulation: depth b, grants, caps and house backing for one private group-season.

Run: python3 d03_simulate.py   (writes d03-simulation.json and d03-simulation.generated.md).
Floats are fine here: this estimates risk and behaviour, it never computes a member's balance.
Every parameter below is a scenario assumption for discussion, not an approved default.

Model per season:
- N members, each granted G points. W weeks, M independent binary markets per week, all open
  together for the week and settled at week end.
- Each market has a true probability t ~ U(0.15, 0.85). It opens at p0 (seeded score offset).
- Each member joins a market with probability `participation`, forms a belief and buys the side
  their belief favours, spending `stake_fraction` of available points, capped per market.
- Scenarios:
    efficient:  p0 = t (opening from external odds), member beliefs = t + N(0, 0.12) noise.
    informed:   p0 = t + N(0, 0.12) (poor opening line), members know t exactly. Adversarial.
    herding:    p0 = t, all members share one noisy belief per market (correlated crowd).
- House accounting per market: collected = sum of charges; obligation_o = shares sold on o.
  Reserve options compared:
    R1 gross:   hold every open obligation in full: sum_m max_o(obligation_o)  (legacy style)
    R2 bound:   hold b*ln(1/min(p0, 1-p0)) per open market from the moment it opens
    R3 exact:   hold sum_m max(0, max_o(obligation_o) - collected_m), updated every trade
  "External backing" = the points the platform must provision on top of what members paid in.
"""

from __future__ import annotations

import json
import math
import random
import statistics

SEASONS = 400
BASE = dict(members=10, grant=1000, weeks=6, markets_per_week=6, participation=0.6,
            stake_fraction=0.08, per_market_cap=100.0, min_order=1.0)
B_VALUES = [50, 100, 150, 200, 300]
SCENARIOS = ["efficient", "informed", "herding"]


def clamp(p: float, lo: float = 0.02, hi: float = 0.98) -> float:
    return max(lo, min(hi, p))


class Mkt:
    def __init__(self, b: float, p0: float):
        self.b = b
        self.qy = b * math.log(p0 / (1 - p0))  # seeded offset, no shares sold
        self.qn = 0.0
        self.p0 = p0
        self.sold_y = self.sold_n = 0.0
        self.collected = 0.0

    def price_yes(self) -> float:
        return 1 / (1 + math.exp(-(self.qy - self.qn) / self.b))

    def shares_for(self, yes: bool, budget: float) -> float:
        p = self.price_yes() if yes else 1 - self.price_yes()
        return self.b * math.log((math.exp(budget / self.b) - (1 - p)) / p)

    def buy(self, yes: bool, budget: float) -> float:
        u = self.shares_for(yes, budget)
        if yes:
            self.qy += u; self.sold_y += u
        else:
            self.qn += u; self.sold_n += u
        self.collected += budget
        return u

    def exact_liability(self) -> float:
        return max(0.0, max(self.sold_y, self.sold_n) - self.collected)

    def bound(self) -> float:
        return self.b * math.log(1 / min(self.p0, 1 - self.p0))


def season(b: float, scenario: str, rng: random.Random, cfg: dict) -> dict:
    n, g = cfg["members"], cfg["grant"]
    bal = [float(g)] * n
    house = 0.0  # house P&L: collected minus paid out
    peak = {"R1": 0.0, "R2": 0.0, "R3": 0.0}
    impacts = []
    for _ in range(cfg["weeks"]):
        week = []
        for _ in range(cfg["markets_per_week"]):
            t = rng.uniform(0.15, 0.85)
            if scenario == "informed":
                p0 = clamp(t + rng.gauss(0, 0.12), 0.1, 0.9)
            else:
                p0 = t
            m = Mkt(b, p0)
            crowd = clamp(t + rng.gauss(0, 0.12)) if scenario == "herding" else None
            week.append((m, t, crowd, {}))  # positions: member -> (yes, shares)
        # Members arrive in random order across the week's markets.
        orders = [(i, j) for i in range(n) for j in range(len(week)) if rng.random() < cfg["participation"]]
        rng.shuffle(orders)
        for i, j in orders:
            m, t, crowd, pos = week[j]
            if i in pos:
                continue  # one position per member per market in this model
            belief = t if scenario == "informed" else (crowd if crowd is not None else clamp(t + rng.gauss(0, 0.12)))
            p = m.price_yes()
            if abs(belief - p) < 0.02:
                continue
            yes = belief > p
            spend = min(bal[i] * cfg["stake_fraction"], cfg["per_market_cap"], bal[i])
            if spend < cfg["min_order"]:
                continue
            before = p
            u = m.buy(yes, spend)
            bal[i] -= spend
            house += spend
            pos[i] = (yes, u)
            impacts.append(abs(m.price_yes() - before))
            r1 = sum(max(x.sold_y, x.sold_n) for x, *_ in week)
            r2 = sum(x.bound() for x, *_ in week)
            r3 = sum(x.exact_liability() for x, *_ in week)
            peak["R1"] = max(peak["R1"], r1); peak["R2"] = max(peak["R2"], r2); peak["R3"] = max(peak["R3"], r3)
        # Settle the week.
        for m, t, _, pos in week:
            yes_won = rng.random() < t
            for i, (yes, u) in pos.items():
                if yes == yes_won:
                    bal[i] += u
                    house -= u
    finals = sorted(bal)
    return {
        "house": house,
        "peak": peak,
        "depleted": sum(1 for x in bal if x < 50) / n,
        "spread": finals[-1] - finals[0],
        "impact": statistics.mean(impacts) if impacts else 0.0,
    }


def pct(xs: list[float], q: float) -> float:
    s = sorted(xs)
    return s[min(len(s) - 1, max(0, int(q * (len(s) - 1))))]


def run() -> dict:
    results = []
    for scenario in SCENARIOS:
        for b in B_VALUES:
            rng = random.Random(f"{scenario}-{b}")
            runs = [season(b, scenario, rng, BASE) for _ in range(SEASONS)]
            house = [r["house"] for r in runs]
            results.append({
                "scenario": scenario, "b": b,
                "houseMean": statistics.mean(house), "houseP5": pct(house, 0.05), "houseMin": min(house),
                "peakR1p95": pct([r["peak"]["R1"] for r in runs], 0.95),
                "peakR2": max(r["peak"]["R2"] for r in runs),
                "peakR3p95": pct([r["peak"]["R3"] for r in runs], 0.95), "peakR3max": max(r["peak"]["R3"] for r in runs),
                "depletedMean": statistics.mean(r["depleted"] for r in runs),
                "spreadMedian": statistics.median(r["spread"] for r in runs),
                "avgImpact": statistics.mean(r["impact"] for r in runs),
            })
    total_markets = BASE["weeks"] * BASE["markets_per_week"]
    analytic = []
    for b in B_VALUES:
        u100 = b * math.log((math.exp(100 / b) - 0.5) / 0.5)
        p_after = 1 / (1 + math.exp(-u100 / b))
        analytic.append({"b": b, "boundPerMarket50": b * math.log(2), "boundPerMarket15": b * math.log(1 / 0.15),
                         "seasonBound15": total_markets * b * math.log(1 / 0.15),
                         "weekBound15": BASE["markets_per_week"] * b * math.log(1 / 0.15),
                         "shares100at50": u100, "priceAfter100": p_after})
    return {"config": BASE, "seasons": SEASONS, "bValues": B_VALUES, "analytic": analytic, "results": results}


def md(data: dict) -> str:
    c = data["config"]
    L = ["<!-- Generated by d03_simulate.py. Do not edit by hand. -->", "",
         f"Config: {c['members']} members × {c['grant']} points, {c['weeks']} weeks × {c['markets_per_week']} markets/week "
         f"(settled weekly), participation {c['participation']}, stake {c['stake_fraction']:.0%} of balance capped at {c['per_market_cap']:.0f}, "
         f"{data['seasons']} simulated seasons per row. Opening prices drawn from 0.15–0.85.", "",
         "### Analytic: depth versus impact and worst case", "",
         "| b | 100-point order at 50% buys | price after | worst loss/market (opened 50%) | worst loss/market (opened 15/85) | one week of markets, worst case | whole season, worst case |",
         "|---|---|---|---|---|---|---|"]
    for a in data["analytic"]:
        L.append(f"| {a['b']} | {a['shares100at50']:.1f} shares | {a['priceAfter100']:.2f} | {a['boundPerMarket50']:.0f} | {a['boundPerMarket15']:.0f} | {a['weekBound15']:.0f} | {a['seasonBound15']:.0f} |")
    for scenario in SCENARIOS:
        L += ["", f"### Simulated: {scenario}", "",
              "| b | house P&L mean | house P&L p5 | house P&L worst | peak external backing R3 p95 / max | R2 static bound peak | R1 gross obligations p95 | members depleted | avg price move per order |",
              "|---|---|---|---|---|---|---|---|---|"]
        for r in data["results"]:
            if r["scenario"] != scenario:
                continue
            L.append(f"| {r['b']} | {r['houseMean']:+.0f} | {r['houseP5']:+.0f} | {r['houseMin']:+.0f} | {r['peakR3p95']:.0f} / {r['peakR3max']:.0f} | {r['peakR2']:.0f} | {r['peakR1p95']:.0f} | {r['depletedMean']:.1%} | {r['avgImpact']:.3f} |")
    return "\n".join(L) + "\n"


if __name__ == "__main__":
    data = run()
    with open("d03-simulation.json", "w") as f:
        json.dump(data, f, indent=2)
        f.write("\n")
    with open("d03-simulation.generated.md", "w") as f:
        f.write(md(data))
    print(md(data))
