"""Independent reference for quantity-priced binary LMSR markets and equal-quantity bundles.

Disposable A0 spike for decisions D02/D03. Python standard library only (Decimal, 60 digits).
It deliberately does not import or port packages/lopmm-core: the consumer contract is a
quantity order (buy u contingent shares), not the legacy probability-target adapter.

Binary market, depth b, score vector q = (q_no, q_yes):
    C(q)            = b ln(e^(q_no/b) + e^(q_yes/b))
    price(side)     = e^(q_side/b) / (e^(q_no/b) + e^(q_yes/b))
    cost(u | p)     = C(q + u on side) - C(q) = b ln(1 - p + p e^(u/b))     (p = price of side)
    shares(B | p)   = b ln((e^(B/b) - (1 - p)) / p)                           (inverse: spend B)
A winning share pays exactly 1 point; a losing share pays 0.

Equal-quantity bundle on k markets: buy the same x shares on each selected side.
    total(x)        = sum_i cost_i(x),   strictly increasing in x, so bisection is valid here
    gross(m)        = m * x for m correct selections (0 <= m <= k)

Nothing here is an approved economic default. Parameters are fixture values for discussion.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal, getcontext
from itertools import product

getcontext().prec = 60
ZERO, ONE, TWO = Decimal(0), Decimal(1), Decimal(2)


def exp(x: Decimal) -> Decimal:
    return x.exp()


def ln(x: Decimal) -> Decimal:
    return x.ln()


@dataclass
class Market:
    """One independent binary event. Scores are contingent shares outstanding (house view)."""

    b: Decimal
    q_no: Decimal = ZERO
    q_yes: Decimal = ZERO

    @staticmethod
    def seeded(b: Decimal, p_yes: Decimal) -> "Market":
        # Opening price p_yes is set by a score offset; no shares are sold to anyone.
        return Market(b=b, q_no=ZERO, q_yes=b * ln(p_yes / (ONE - p_yes)))

    def cost_fn(self) -> Decimal:
        m = max(self.q_no, self.q_yes)
        return m + self.b * ln(exp((self.q_no - m) / self.b) + exp((self.q_yes - m) / self.b))

    def price(self, side: str) -> Decimal:
        d = self.q_yes - self.q_no
        p_yes = ONE / (ONE + exp(-d / self.b))
        return p_yes if side == "yes" else ONE - p_yes

    def cost(self, side: str, u: Decimal) -> Decimal:
        """Closed form; equals cost_fn after - cost_fn before (checked in self_test)."""
        p = self.price(side)
        return self.b * ln(ONE - p + p * exp(u / self.b))

    def shares_for(self, side: str, budget: Decimal) -> Decimal:
        p = self.price(side)
        return self.b * ln((exp(budget / self.b) - (ONE - p)) / p)

    def buy(self, side: str, u: Decimal) -> None:
        if side == "yes":
            self.q_yes += u
        else:
            self.q_no += u

    def copy(self) -> "Market":
        return Market(self.b, self.q_no, self.q_yes)


# ---------------------------------------------------------------- candidate rounding policy
# Candidate only (D02 decides): points have minor unit 0.01; shares are bought in steps of the
# same 0.01 so a winning share pays an exact number of minor units and payouts need NO rounding.
# Each component's charge rounds UP to the minor unit (house-favourable, exact void refunds).
MINOR = Decimal("0.01")
SHARE_STEP = Decimal("0.01")


def ceil_to(x: Decimal, step: Decimal) -> Decimal:
    return (x / step).to_integral_value(ROUND_CEILING) * step


def floor_to(x: Decimal, step: Decimal) -> Decimal:
    return (x / step).to_integral_value(ROUND_FLOOR) * step


@dataclass
class Leg:
    market_id: str
    side: str  # "yes" | "no"


@dataclass
class Quote:
    legs: list[Leg]
    quantity: Decimal
    component_exact: list[Decimal]
    component_charged: list[Decimal]
    prices_before: list[Decimal]
    prices_after: list[Decimal]
    total_charged: Decimal
    scenarios: list[dict] = field(default_factory=list)


def validate(legs: list[Leg]) -> None:
    ids = [l.market_id for l in legs]
    if not 1 <= len(legs) <= 3:
        raise ValueError("INVALID_BUNDLE: 1 to 3 selections")
    if len(set(ids)) != len(ids):
        # Same market twice is either a duplicate (same side) or contradictory (both sides).
        raise ValueError("INVALID_BUNDLE: duplicate or contradictory selection on one event")


def quote_quantity(markets: dict[str, Market], legs: list[Leg], x: Decimal) -> Quote:
    validate(legs)
    if x <= 0 or (x / SHARE_STEP) != (x / SHARE_STEP).to_integral_value():
        raise ValueError("quantity must be a positive multiple of the share step")
    exact, charged, before, after = [], [], [], []
    for leg in legs:
        m = markets[leg.market_id]
        before.append(m.price(leg.side))
        c = m.cost(leg.side, x)
        exact.append(c)
        charged.append(ceil_to(c, MINOR))
        t = m.copy()
        t.buy(leg.side, x)
        after.append(t.price(leg.side))
    total = sum(charged, ZERO)
    q = Quote(legs, x, exact, charged, before, after, total)
    # Scenario table over all 2^k outcome patterns, indexed by the ORDERED legs (bit i = leg i
    # correct). Gross return comes from stored component shares, never a display schedule.
    for pattern in product([0, 1], repeat=len(legs)):
        correct = sum(pattern)
        gross = x * correct
        q.scenarios.append(
            {"correct": list(pattern), "matches": correct, "gross": gross, "net": gross - total}
        )
    return q


def quote_budget(markets: dict[str, Market], legs: list[Leg], budget: Decimal) -> Quote | None:
    """Largest common quantity (on the share grid) whose CHARGED total is <= budget.

    The charged total is non-decreasing in x, so bisection over grid steps is valid. Returns None
    when not even one share step is affordable (dust)."""
    validate(legs)
    lo, hi = 0, 1
    while total_charged(markets, legs, hi * SHARE_STEP) <= budget:
        lo, hi = hi, hi * 2
        if hi > 10**12:
            raise ValueError("budget out of range")
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if total_charged(markets, legs, mid * SHARE_STEP) <= budget:
            lo = mid
        else:
            hi = mid
    if lo == 0:
        return None
    return quote_quantity(markets, legs, lo * SHARE_STEP)


def total_charged(markets: dict[str, Market], legs: list[Leg], x: Decimal) -> Decimal:
    return sum((ceil_to(markets[l.market_id].cost(l.side, x), MINOR) for l in legs), ZERO)


def commit(markets: dict[str, Market], q: Quote) -> None:
    for leg in q.legs:
        markets[leg.market_id].buy(leg.side, q.quantity)


def settle(q: Quote, outcomes: dict[str, str]) -> dict:
    """outcomes[market_id] in {"yes","no","void"}. Candidate void policy (D02 to confirm): a
    voided component refunds its own charged points; the other components keep their terms."""
    gross, refund = ZERO, ZERO
    for leg, charged in zip(q.legs, q.component_charged):
        o = outcomes[leg.market_id]
        if o == "void":
            refund += charged
        elif o == leg.side:
            gross += q.quantity
    return {"gross": gross, "refund": refund, "credit": gross + refund, "net": gross + refund - q.total_charged}


def self_test() -> None:
    b = Decimal(100)
    m = Market(b)
    # Closed form equals the cost-function difference.
    before = m.cost_fn()
    c = m.cost("yes", Decimal(50))
    m.buy("yes", Decimal(50))
    assert abs((m.cost_fn() - before) - c) < Decimal("1e-40")
    # Path independence: 50 then 50 costs the same as 100 at once.
    m2 = Market(b)
    c1 = m2.cost("yes", Decimal(50)); m2.buy("yes", Decimal(50))
    c2 = m2.cost("yes", Decimal(50)); m2.buy("yes", Decimal(50))
    assert abs((c1 + c2) - Market(b).cost("yes", Decimal(100))) < Decimal("1e-40")
    # Inverse: shares_for(cost(u)) == u.
    m3 = Market.seeded(b, Decimal("0.7"))
    assert abs(m3.shares_for("yes", m3.cost("yes", Decimal(37))) - Decimal(37)) < Decimal("1e-40")
    # p*u < cost < u for u > 0 (price rises as you buy; never pay more than the payout).
    for p in [Decimal("0.05"), Decimal("0.5"), Decimal("0.95")]:
        mk = Market.seeded(b, p)
        cu = mk.cost("yes", Decimal(10))
        assert p * 10 < cu < 10
    # Worst-case house loss of a market opened at 50/50 is b ln 2 (any sequence of buys).
    assert abs(Market(b).cost_fn() - b * ln(TWO)) < Decimal("1e-40")


if __name__ == "__main__":
    self_test()
    print("reference self-test passed")
