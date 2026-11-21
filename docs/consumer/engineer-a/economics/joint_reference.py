"""Independent reference: bounded full-joint LMSR with an explicit prior (D02 candidate 1).

Disposable A0 spike. Python standard library only (Decimal, 60 digits); imports nothing from the
repository. Formulas follow docs/VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md section 7:

    C(Q)        = b ln( sum_w pi0(w) exp(Q_w / b) )          over supported states w
    p_w(Q)      = pi0(w) exp(Q_w / b) / sum_j pi0(j) exp(Q_j / b)
    cost(x F)   = C(Q + x F) - C(Q)                          (fixed payoff vector F, quantity x)
    worst loss  = b ln(1 / pi0(w)) if state w is realised      (any sequence of non-negative buys)

A state is a tuple of 0/1 outcomes, one per base event (at most 3 events, at most 8 states).
Impossible states are removed from the support before publication. Singles and combinations
are payoff vectors on the same book, so their prices are consistent by construction.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal, getcontext
from itertools import product
from typing import Callable

getcontext().prec = 60
D = Decimal
ZERO, ONE = D(0), D(1)

State = tuple[int, ...]
Pick = tuple[int, int]  # (event index, side 0/1)


def ceil_to(x: Decimal, step: Decimal) -> Decimal:
    return (x / step).to_integral_value(ROUND_CEILING) * step


def floor_to(x: Decimal, step: Decimal) -> Decimal:
    return (x / step).to_integral_value(ROUND_FLOOR) * step


def all_states(k: int) -> list[State]:
    return list(product((0, 1), repeat=k))


def normalise(weights: dict[State, Decimal]) -> dict[State, Decimal]:
    total = sum(weights.values(), ZERO)
    return {s: w / total for s, w in weights.items() if w > 0}


# ---------------------------------------------------------------------------- payoff profiles

def correct(state: State, picks: list[Pick]) -> int:
    return sum(1 for i, side in picks if state[i] == side)


def profile_linear(a: Decimal = ONE) -> Callable[[int, int], Decimal]:
    return lambda m, k: a * m


def profile_bonus(a: Decimal = ONE, h: Decimal = ONE) -> Callable[[int, int], Decimal]:
    """Plan section 7 family: F = a*m + h*1[m = k]. Three picks pay 0 / a / 2a / 3a+h."""
    return lambda m, k: a * m + (h if m == k else ZERO)


def profile_all_correct(h: Decimal = ONE) -> Callable[[int, int], Decimal]:
    return lambda m, k: h if m == k else ZERO


def payoff(states: list[State], picks: list[Pick], profile) -> dict[State, Decimal]:
    events = [i for i, _ in picks]
    if len(set(events)) != len(events):
        raise ValueError("INVALID_SELECTION: duplicate or contradictory pick on one event")
    k = len(picks)
    return {s: profile(correct(s, picks), k) for s in states}


# ---------------------------------------------------------------------------- the book

@dataclass
class JointBook:
    b: Decimal
    prior: dict[State, Decimal]                   # normalised, strictly positive on support
    q: dict[State, Decimal] = field(default_factory=dict)
    collected: Decimal = ZERO

    def __post_init__(self) -> None:
        total = sum(self.prior.values(), ZERO)
        if abs(total - ONE) > D("1e-40") or any(v <= 0 for v in self.prior.values()):
            raise ValueError("prior must be strictly positive and normalised on the support")
        for s in self.prior:
            self.q.setdefault(s, ZERO)

    @property
    def states(self) -> list[State]:
        return sorted(self.prior)

    def cost_fn(self, q: dict[State, Decimal] | None = None) -> Decimal:
        q = q or self.q
        m = max(q.values())
        return m + self.b * sum((self.prior[s] * ((q[s] - m) / self.b).exp() for s in self.prior), ZERO).ln()

    def prices(self) -> dict[State, Decimal]:
        m = max(self.q.values())
        w = {s: self.prior[s] * ((self.q[s] - m) / self.b).exp() for s in self.prior}
        t = sum(w.values(), ZERO)
        return {s: v / t for s, v in w.items()}

    def marginal(self, event: int, side: int = 1) -> Decimal:
        return sum((p for s, p in self.prices().items() if s[event] == side), ZERO)

    def expected(self, f: dict[State, Decimal], dist: dict[State, Decimal] | None = None) -> Decimal:
        dist = dist or self.prices()
        return sum((dist[s] * f[s] for s in dist), ZERO)

    def cost(self, f: dict[State, Decimal], x: Decimal) -> Decimal:
        after = {s: self.q[s] + x * f[s] for s in self.q}
        return self.cost_fn(after) - self.cost_fn()

    def buy(self, f: dict[State, Decimal], x: Decimal) -> Decimal:
        c = self.cost(f, x)
        for s in self.q:
            self.q[s] += x * f[s]
        self.collected += c
        return c

    def quantity_for_budget(self, f: dict[State, Decimal], budget: Decimal, step: Decimal, minor: Decimal) -> Decimal:
        """Largest x on the step grid whose cost, rounded up to `minor`, fits the budget.
        cost(x F) is strictly increasing in x for F >= 0 with some F > 0, so bisection is valid."""
        lo, hi = 0, 1
        while ceil_to(self.cost(f, hi * step), minor) <= budget:
            lo, hi = hi, hi * 2
        while hi - lo > 1:
            mid = (lo + hi) // 2
            if ceil_to(self.cost(f, mid * step), minor) <= budget:
                lo = mid
            else:
                hi = mid
        return lo * step

    def house_loss(self, realised: State) -> Decimal:
        return self.q[realised] - self.collected

    def worst_case_bound(self) -> Decimal:
        return max(self.b * (ONE / p).ln() for p in self.prior.values())


# ---------------------------------------------------------------------------- cancellation

def settle_with_void(f: dict[State, Decimal], paid: Decimal, outcome: tuple, policy: str,
                     dist: dict[State, Decimal] | None = None) -> Decimal:
    """outcome: tuple of 0, 1 or None (void) per event. Policies (D02 candidates):
      refund        whole-position refund of the paid amount if any selected event voids
      conditional   average F over the voided dimensions, weighted by an immutable distribution
                    `dist` (frozen prior or purchase-time price) conditioned on the known outcomes
    """
    if all(o is not None for o in outcome):
        return f[tuple(outcome)]
    if policy == "refund":
        return paid
    if policy == "conditional":
        consistent = {s: p for s, p in dist.items() if all(o is None or s[i] == o for i, o in enumerate(outcome))}
        total = sum(consistent.values(), ZERO)
        return sum((p * f[s] for s, p in consistent.items()), ZERO) / total
    raise ValueError(policy)


# ---------------------------------------------------------------------------- priors

def independent_prior(marginals: list[Decimal]) -> dict[State, Decimal]:
    out = {}
    for s in all_states(len(marginals)):
        p = ONE
        for i, x in enumerate(s):
            p *= marginals[i] if x else ONE - marginals[i]
        out[s] = p
    return out


def pairwise_tilt(base: dict[State, Decimal], delta: Decimal) -> dict[State, Decimal]:
    """Add delta * sum_{i<j} (+1 if x_i == x_j else -1) / 2^k. Every single-event marginal is
    unchanged (each pairwise parity vector sums to zero over any one event), so this changes the
    dependence while holding marginals fixed. delta > 0: picks tend to agree; delta < 0: disagree."""
    k = len(next(iter(base)))
    n = D(2) ** k
    out = {}
    for s, p in base.items():
        v = sum((1 if s[i] == s[j] else -1) for i in range(k) for j in range(i + 1, k))
        out[s] = p + delta * D(v) / n
    if any(v <= 0 for v in out.values()):
        raise ValueError("tilt too large: a state would lose positive probability")
    return out


def football_poisson_prior(lam_a: Decimal, lam_b: Decimal, max_goals: int = 20) -> dict[State, Decimal]:
    """Coherent joint prior for three football events from independent Poisson goals:
         e0 = team A wins, e1 = over 2.5 goals, e2 = both teams score.
    The state (A wins, under 2.5, both score) is impossible (needs at least 2-1 = 3 goals) and gets
    probability 0, so it is removed from the support. Illustrative model, not a data source."""
    def pois(lam: Decimal, n: int) -> Decimal:
        f = ONE
        for i in range(2, n + 1):
            f *= i
        return (-lam).exp() * lam ** n / f
    w = {s: ZERO for s in all_states(3)}
    for ga in range(max_goals + 1):
        for gb in range(max_goals + 1):
            s = (int(ga > gb), int(ga + gb >= 3), int(ga > 0 and gb > 0))
            w[s] += pois(lam_a, ga) * pois(lam_b, gb)
    return normalise(w)


def self_test() -> None:
    b = D(100)
    pr = independent_prior([D("0.5"), D("0.6"), D("0.4")])
    bk = JointBook(b, pr)
    f = payoff(bk.states, [(0, 1), (1, 1), (2, 1)], profile_bonus())
    c = bk.cost(f, D(30)); c1 = bk.cost(f, D(10))
    bk2 = JointBook(b, pr); bk2.buy(f, D(10)); c2 = bk2.cost(f, D(20))
    assert abs(c - (c1 + c2)) < D("1e-40"), "path independence"
    # Singles are projections: a single's price equals the book marginal.
    single = payoff(bk.states, [(1, 1)], profile_all_correct())
    assert abs(bk.expected(single) - bk.marginal(1)) < D("1e-40")
    # Tilt keeps marginals.
    t = pairwise_tilt(pr, D("0.08"))
    for i in range(3):
        assert abs(sum(p for s, p in t.items() if s[i]) - sum(p for s, p in pr.items() if s[i])) < D("1e-40")
    # Worst-case loss bound holds for a random-ish buy sequence.
    bk3 = JointBook(b, pr)
    for picks in ([(0, 1)], [(1, 0), (2, 1)], [(0, 1), (1, 1), (2, 1)], [(2, 0)]):
        bk3.buy(payoff(bk3.states, picks, profile_bonus()), D(40))
    for s in bk3.states:
        assert bk3.house_loss(s) <= b * (ONE / pr[s]).ln() + D("1e-30")
    # Football prior removes the impossible state.
    fp = football_poisson_prior(D("1.5"), D("1.1"))
    assert (1, 0, 1) not in fp and len(fp) == 7


if __name__ == "__main__":
    self_test()
    print("joint reference self-test passed")
