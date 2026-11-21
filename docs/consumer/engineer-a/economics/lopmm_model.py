"""LOPMM model for the D02 benchmark (candidate 2), in Python Decimal.

Follows the paper's structure (arXiv 2607.18299 section 4) as implemented in packages/lopmm-core:
one LMSR book per non-empty leg-set T, a parameter block r_T per book, and an aggregate score
    Q_T(x) = sum over non-empty U subset of T of r_U(x restricted to U),   price_T = softmax(Q_T / b).
A full-trade towards a target distribution t on leg-set S runs sub-trades smallest-first:
    raw = b ln t|T - lower_T - r_T,  delta = raw - min(raw)  (buy-only),  cost_T = C_T(after) - C_T(before)
and the position pays sum_T delta_T(x restricted to T). lopmm_parity_check.mjs compares this model
with the real lopmm-core implementation on seeded books.

Two ways to take a QUANTITY order (fixed payoff vector u = x F) are benchmarked, because the paper
and lopmm-core only accept a target distribution:
    target     map u to the target the S book would reach, t = softmax((Q_S + u) / b), then run the
               paper's full-trade. The delivered payout is u shifted by a constant (see benchmark).
    top_block  add u to the top block r_S only and charge book S. Delivers exactly u, but the lower
               books (singles, pairs) do not move.
    signed     run the sub-trades towards the same target but without the buy-only shift (lower books
               may take negative deltas), and set the top book so the position pays exactly u. Not the
               paper's realisation; included to test whether LOPMM can deliver the contract at all.
A shared prior is seeded by Moebius inversion so every book T opens at the prior marginal pi0|T.
Zero-probability (impossible) states cannot be seeded: they need an epsilon floor.
"""

from __future__ import annotations

from decimal import Decimal, getcontext
from itertools import combinations, product

getcontext().prec = 60
D = Decimal
ZERO, ONE = D(0), D(1)
State = tuple[int, ...]


def subsets(k: int) -> list[tuple[int, ...]]:
    """Non-empty subsets of range(k), by size then lexicographic (matches lopmm-core order for k<=3)."""
    out = []
    for size in range(1, k + 1):
        out.extend(combinations(range(k), size))
    # lopmm-core sorts by cardinality then mask; mask order equals this order for k <= 3 except
    # within size 2 where masks are (0,1)=3,(0,2)=5,(1,2)=6 -> same as lexicographic.
    return out


def restrict(state: State, t: tuple[int, ...]) -> State:
    return tuple(state[i] for i in t)


def marginal(dist: dict[State, Decimal], t: tuple[int, ...]) -> dict[State, Decimal]:
    out = {p: ZERO for p in product((0, 1), repeat=len(t))}
    for s, v in dist.items():
        out[restrict(s, t)] += v
    return out


def lmsr_cost(q: dict[State, Decimal], b: Decimal) -> Decimal:
    m = max(q.values())
    return m + b * sum((((v - m) / b).exp() for v in q.values()), ZERO).ln()


def softmax(q: dict[State, Decimal], b: Decimal) -> dict[State, Decimal]:
    m = max(q.values())
    w = {s: ((v - m) / b).exp() for s, v in q.items()}
    t = sum(w.values(), ZERO)
    return {s: v / t for s, v in w.items()}


class Lopmm:
    def __init__(self, b: Decimal, k: int, prior: dict[State, Decimal], epsilon: Decimal = ZERO):
        self.b, self.k = b, k
        full = {s: prior.get(s, ZERO) for s in product((0, 1), repeat=k)}
        if epsilon > 0:
            n = D(2) ** k
            full = {s: (ONE - epsilon) * v + epsilon / n for s, v in full.items()}
        if any(v <= 0 for v in full.values()):
            raise ValueError("LOPMM cannot seed a zero-probability state; an epsilon floor is required")
        self.prior = full
        self.blocks: dict[tuple[int, ...], dict[State, Decimal]] = {}
        # Moebius seeding: r_T = b ln pi0|T - sum of strict non-empty sub-blocks.
        for t in subsets(k):
            target = {p: b * v.ln() for p, v in marginal(full, t).items()}
            low = self.lower(t)
            self.blocks[t] = {p: target[p] - low[p] for p in target}
        self.collected = ZERO
        self.liability = {s: ZERO for s in full}   # shares owed per full state, summed over positions
        self.rejected = 0

    def lower(self, t: tuple[int, ...]) -> dict[State, Decimal]:
        out = {p: ZERO for p in product((0, 1), repeat=len(t))}
        for u in subsets(self.k):
            if set(u) < set(t) and u in self.blocks:
                idx = [t.index(i) for i in u]
                for p in out:
                    out[p] += self.blocks[u][tuple(p[j] for j in idx)]
        return out

    def aggregate(self, t: tuple[int, ...]) -> dict[State, Decimal]:
        low = self.lower(t)
        own = self.blocks.get(t, {p: ZERO for p in low})
        return {p: low[p] + own[p] for p in low}

    def price(self, t: tuple[int, ...]) -> dict[State, Decimal]:
        return softmax(self.aggregate(t), self.b)

    def consistency_gap(self) -> Decimal:
        """Largest disagreement between a book's marginal and the lower book it contains."""
        gap = ZERO
        for t in subsets(self.k):
            pt = self.price(t)
            for u in subsets(self.k):
                if set(u) < set(t):
                    pu = self.price(u)
                    idx = [t.index(i) for i in u]
                    proj = {p: ZERO for p in pu}
                    for p, v in pt.items():
                        proj[tuple(p[j] for j in idx)] += v
                    gap = max(gap, max(abs(proj[p] - pu[p]) for p in pu))
        return gap

    # ------------------------------------------------------------------ trades
    def full_trade(self, s: tuple[int, ...], target: dict[State, Decimal], commit: bool = True,
                   top_vector: dict[State, Decimal] | None = None):
        """Paper full-trade on leg-set s. Returns (cost, payout over patterns of s) or None if a
        sub-trade has negative buy-only cost (lopmm-core rejects these)."""
        saved = {t: dict(v) for t, v in self.blocks.items()}
        signed = top_vector is not None
        original_top = self.aggregate(s) if signed else None
        total = ZERO
        payout = {p: ZERO for p in product((0, 1), repeat=len(s))}
        for t in [u for u in subsets(self.k) if set(u) <= set(s)]:
            tt = {}
            for p, v in target.items():
                key = tuple(p[s.index(i)] for i in t)
                tt[key] = tt.get(key, ZERO) + v
            low = self.lower(t)
            old = self.blocks[t]
            if signed and t == s:
                raw = {p: original_top[p] + top_vector[p] - low[p] - old[p] for p in old}
            else:
                raw = {p: self.b * tt[p].ln() - low[p] - old[p] for p in old}
            mn = ZERO if signed else min(raw.values())
            delta = {p: raw[p] - mn for p in raw}
            before = {p: low[p] + old[p] for p in old}
            after = {p: before[p] + delta[p] for p in old}
            c = lmsr_cost(after, self.b) - lmsr_cost(before, self.b)
            if c < 0 and not signed:
                self.blocks = saved
                self.rejected += 1
                return None
            self.blocks[t] = {p: old[p] + delta[p] for p in old}
            total += c
            idx = [s.index(i) for i in t]
            for p in payout:
                payout[p] += delta[tuple(p[j] for j in idx)]
        if not commit:
            self.blocks = saved
        return total, payout

    def quantity_order(self, s: tuple[int, ...], u: dict[State, Decimal], mode: str, commit: bool = True):
        """u: payoff vector over patterns of leg-set s (quantity already applied)."""
        if mode == "top_block":
            before = self.aggregate(s)
            after = {p: before[p] + u[p] for p in before}
            c = lmsr_cost(after, self.b) - lmsr_cost(before, self.b)
            if commit:
                self.blocks[s] = {p: self.blocks[s][p] + u[p] for p in u}
                self._record(s, u, c)
            return c, dict(u)
        if mode == "target":
            agg = self.aggregate(s)
            target = softmax({p: agg[p] + u[p] for p in agg}, self.b)
            res = self.full_trade(s, target, commit)
            if res is not None and commit:
                self._record(s, res[1], res[0])
            return res
        if mode == "signed":
            agg = self.aggregate(s)
            target = softmax({p: agg[p] + u[p] for p in agg}, self.b)
            res = self.full_trade(s, target, commit, top_vector=u)
            if res is not None and commit:
                self._record(s, res[1], res[0])
            return res
        raise ValueError(mode)

    def _record(self, s, payout, cost) -> None:
        self.collected += cost
        for st in self.liability:
            self.liability[st] += payout[restrict(st, s)]

    def house_loss(self, realised: State) -> Decimal:
        return self.liability[realised] - self.collected
