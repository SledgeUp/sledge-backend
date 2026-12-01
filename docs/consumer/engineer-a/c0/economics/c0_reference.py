#!/usr/bin/env python3
"""C0 economic reference for the consumer marketplace (Engineer A).

Exact rational/integer reference for:
  * native participant-funded Yes/No pools (pari-mutuel), including estimates;
  * prediction competitions (common questions, ties, sponsor funds, team owner splits);
  * joint-ticket ownership allocation for a venue-executed position (partial fills included);
  * a double-entry ledger walkthrough for each lifecycle.

It is deliberately independent of the future TypeScript `prediction-core`: that package
must reproduce `c0-fixtures.json` exactly. Standard library only.

    python3 -I c0_reference.py          # regenerate c0-fixtures.json and run checks
    python3 -I c0_reference.py --check  # fail if the committed fixtures differ

Amounts are integer minor units. The proposed sandbox credit uses scale 6 (same as USDC),
so 12 credits = 12_000_000 minor units. Rounding rule (proposed v0.1): every payout,
refund and split is rounded DOWN to a whole minor unit; the remainder goes to a disclosed
rounding account and is always smaller than the number of recipients in that split.
"""
from __future__ import annotations

import json
import random
import sys
from fractions import Fraction
from pathlib import Path

SCHEMA = "a-c0-economics-0.1"
SCALE = 6
UNIT = 10**SCALE
BPS = 10_000
ASSET = {
    "assetId": "sandbox-credit",
    "kind": "credits",
    "scale": SCALE,
    "railId": "sandbox-ledger",
    "environment": "sandbox",
}
OUT = Path(__file__).with_name("c0-fixtures.json")


def u(credits) -> int:
    """Credits (int/str decimal) -> exact minor units."""
    v = Fraction(str(credits)) * UNIT
    if v.denominator != 1:
        raise ValueError(f"{credits} is not representable at scale {SCALE}")
    return int(v)


def floor_div(num: int | Fraction, den: int | Fraction) -> int:
    return int(Fraction(num) / Fraction(den) // 1)


def s(n: int) -> str:
    """Wire format: unsigned/signed integer string."""
    return str(int(n))


# ---------------------------------------------------------------------------
# Native pools
# ---------------------------------------------------------------------------
POOL_DEFAULTS = {
    "feeBps": 0,
    "feeBasis": "losing_side",  # fee is taken only from the losing side (winners' profit)
    "creatorShareBps": 0,
    "minParticipantsPerSide": 1,
    "minEntryStake": s(u(1)),
    "maxEntryStake": s(u(100)),
}


def other(side: str) -> str:
    return "no" if side == "yes" else "yes"


def pool_positions(entries):
    """Aggregate confirmed entries into (owner, side) positions, in first-entry order."""
    positions: dict[tuple[str, str], dict] = {}
    for e in entries:
        if e["status"] != "confirmed":
            continue
        key = (e["ownerId"], e["side"])
        p = positions.setdefault(key, {"ownerId": e["ownerId"], "side": e["side"], "stake": 0, "entryIds": []})
        p["stake"] += e["stake"]
        p["entryIds"].append(e["entryId"])
    return list(positions.values())


def settle_pool(terms: dict, entries: list[dict], outcome: str) -> dict:
    fee_bps = terms["feeBps"]
    creator_bps = terms["creatorShareBps"]
    min_people = terms["minParticipantsPerSide"]
    positions = pool_positions(entries)
    totals = {"yes": 0, "no": 0}
    people = {"yes": set(), "no": set()}
    for p in positions:
        totals[p["side"]] += p["stake"]
        people[p["side"]].add(p["ownerId"])
    pot = totals["yes"] + totals["no"]
    excluded = [e["entryId"] for e in entries if e["status"] != "confirmed"]

    def refund(reason: str) -> dict:
        rows = [
            {"ownerId": p["ownerId"], "side": p["side"], "entryIds": p["entryIds"], "stake": s(p["stake"]),
             "gross": s(p["stake"]), "net": "0", "result": "refunded"}
            for p in positions
        ]
        return {"status": "refunded", "reason": reason, "outcome": outcome, "totals": {k: s(v) for k, v in totals.items()},
                "pot": s(pot), "fee": "0", "creatorFee": "0", "platformFee": "0", "rounding": "0",
                "positions": rows, "excludedEntryIds": excluded}

    if outcome == "void":
        return refund("void")
    if min(len(people["yes"]), len(people["no"])) == 0:
        return refund("one_sided")
    if min(len(people["yes"]), len(people["no"])) < min_people:
        return refund("minimum_not_met")
    win, lose = totals[outcome], totals[other(outcome)]
    if win == 0:  # unreachable while minParticipantsPerSide >= 1; kept as a guard
        return refund("no_winner")
    fee = lose * fee_bps // BPS
    creator_fee = fee * creator_bps // BPS
    platform_fee = fee - creator_fee
    profit_pool = lose - fee
    rows, paid = [], 0
    winners = [p for p in positions if p["side"] == outcome]
    for p in positions:
        if p["side"] == outcome:
            gross = p["stake"] + floor_div(profit_pool * p["stake"], win)
            result = "won"
        else:
            gross, result = 0, "lost"
        paid += gross
        rows.append({"ownerId": p["ownerId"], "side": p["side"], "entryIds": p["entryIds"], "stake": s(p["stake"]),
                     "gross": s(gross), "net": s(gross - p["stake"]), "result": result})
    rounding = pot - fee - paid
    assert 0 <= rounding < max(1, len(winners)), rounding
    for p, r in zip(winners, [r for r in rows if r["result"] == "won"]):
        assert int(r["gross"]) >= p["stake"], "fee on losing side must never return less than stake"
    return {"status": "settled", "reason": None, "outcome": outcome, "totals": {k: s(v) for k, v in totals.items()},
            "pot": s(pot), "fee": s(fee), "creatorFee": s(creator_fee), "platformFee": s(platform_fee),
            "rounding": s(rounding), "positions": rows, "excludedEntryIds": excluded}


def estimate_pool(terms: dict, totals: dict, side: str, stake: int) -> dict:
    win = totals[side] + stake
    lose = totals[other(side)]
    fee = lose * terms["feeBps"] // BPS
    gross = stake + floor_div((lose - fee) * stake, win)
    kind = "refund_if_unchanged" if lose == 0 else "estimate"
    return {"kind": kind, "stake": s(stake), "estimatedGross": s(gross), "estimatedNet": s(gross - stake),
            "maximumLoss": s(stake), "asOfTotals": {k: s(v) for k, v in totals.items()},
            "estimatedFee": s(fee)}


def entry(eid, owner, side, credits, status="confirmed"):
    return {"entryId": eid, "ownerId": owner, "side": side, "stake": u(credits), "status": status}


PAVILION = [
    entry("e1", "arjun", "yes", 30),
    entry("e2", "priya", "no", 25),
    entry("e3", "rohan", "yes", 18),
    entry("e4", "sam", "no", 15),
    entry("e5", "maya", "yes", 12),
]


def pool_cases():
    base = dict(POOL_DEFAULTS)
    fee = dict(base, feeBps=200, creatorShareBps=5000)
    return [
        ("P01-yes-wins-60-40", "B's Pavilion example: 48 Yes + 40 No, Maya adds 12 Yes; Yes wins. Maya 12 -> 20 gross, +8 net.", base, PAVILION, "yes"),
        ("P02-no-wins-60-40", "Same pool, No wins: 40 No share the 60 Yes stakes pro rata (62.5 and 37.5 gross).", base, PAVILION, "no"),
        ("P03-void", "Same pool, event void: every confirmed stake refunded in full, no fee.", base, PAVILION, "void"),
        ("P04-fee-200bps-creator-half", "2% fee on the losing side only, half to the creator: winners still receive more than stake.", fee, PAVILION, "yes"),
        ("P05-one-sided", "Only Yes entries at close: refunded regardless of outcome.",
         base, [entry("e1", "arjun", "yes", 30), entry("e2", "maya", "yes", 12)], "yes"),
        ("P06-minimum-not-met", "Terms require 2 participants per side; No has 1: refunded.",
         dict(base, minParticipantsPerSide=2), PAVILION[:2] + [entry("e3", "rohan", "yes", 18)], "yes"),
        ("P07-rounding", "Stakes 7/11/13 split a 100 losing side: floor each, 2 micro-credits to the rounding account.",
         base, [entry("e1", "a", "yes", 7), entry("e2", "b", "yes", 11), entry("e3", "c", "yes", 13), entry("e4", "d", "no", 100)], "yes"),
        ("P08-multiple-entries-one-owner", "Maya enters 5 then 7 on Yes: settled as one 12 position (same result as P01).",
         base, PAVILION[:4] + [entry("e5", "maya", "yes", 5), entry("e6", "maya", "yes", 7)], "yes"),
        ("P09-heavy-favourite-fee", "99 Yes vs 1 No with a 5% fee: fee taken from the 1 losing credit only; winners never get back less than stake.",
         dict(base, feeBps=500), [entry("e1", "a", "yes", 33), entry("e2", "b", "yes", 33), entry("e3", "c", "yes", 33), entry("e4", "d", "no", 1)], "yes"),
        ("P10-unconfirmed-excluded", "A pending (unconfirmed) No entry at close is excluded and never counts.",
         base, PAVILION + [entry("e6", "kiran", "no", 10, status="pending")], "yes"),
    ]


def estimate_cases():
    base = dict(POOL_DEFAULTS)
    return [
        ("E01-yes-12-on-48-40", "Before Maya enters: 12 on Yes -> estimate 20 gross, +8 net, max loss 12.", base, {"yes": u(48), "no": u(40)}, "yes", u(12)),
        ("E02-no-12-on-48-40", "12 on No on the same pot -> 23.076923 gross (B's practice shows 23 / +11).", base, {"yes": u(48), "no": u(40)}, "no", u(12)),
        ("E03-one-sided-state", "No opposite stake yet: estimate equals the stake and is labelled refund-if-unchanged.", base, {"yes": u(48), "no": 0}, "yes", u(12)),
        ("E04-fee-200bps", "Same as E01 with a 2% losing-side fee.", dict(base, feeBps=200), {"yes": u(48), "no": u(40)}, "yes", u(12)),
    ]


# ---------------------------------------------------------------------------
# Competitions
# ---------------------------------------------------------------------------
CONTEST_DEFAULTS = {
    "feeBps": 0,
    "feeBasis": "entry_fees",  # sponsor funds are never charged a fee
    "creatorShareBps": 0,
    "minEntries": 2,
    "prizeBandsBps": [10_000],  # winner takes all; tied winners split equally
    "minQuestions": 2,
    "maxQuestions": 8,
}


def split_floor(amount: int, weights: list[int]) -> tuple[list[int], int]:
    total = sum(weights)
    if total == 0:
        raise ValueError("zero weights")
    parts = [floor_div(amount * w, total) for w in weights]
    rem = amount - sum(parts)
    assert 0 <= rem < max(1, len([w for w in weights if w])), (amount, weights, rem)
    return parts, rem


def settle_contest(terms: dict, entries: list[dict], results: list[str], sponsor: int) -> dict:
    n_q = len(results)
    assert terms["minQuestions"] <= n_q <= terms["maxQuestions"]
    entry_pot = sum(m["contribution"] for e in entries for m in e["roster"])
    valid = [i for i, r in enumerate(results) if r != "void"]

    def cancel(reason: str) -> dict:
        owners = [{"entryId": e["entryId"], "userId": m["userId"], "contribution": s(m["contribution"]),
                   "gross": s(m["contribution"]), "net": "0", "result": "refunded"}
                  for e in entries for m in e["roster"]]
        return {"status": "cancelled", "reason": reason, "entryPot": s(entry_pot), "sponsor": s(sponsor),
                "sponsorReturned": s(sponsor), "fee": "0", "creatorFee": "0", "platformFee": "0", "prizePot": "0",
                "rounding": "0", "standings": [], "owners": owners}

    if len(entries) < terms["minEntries"]:
        return cancel("minimum_entries_not_met")
    if not valid:
        return cancel("all_questions_void")
    fee = entry_pot * terms["feeBps"] // BPS
    creator_fee = fee * terms["creatorShareBps"] // BPS
    platform_fee = fee - creator_fee
    prize_pot = entry_pot - fee + sponsor
    rounding = 0

    scores = {e["entryId"]: sum(1 for i in valid if e["answers"][i] == results[i]) for e in entries}
    order = sorted(entries, key=lambda e: (-scores[e["entryId"]], e["lockSeq"]))
    groups: list[list[dict]] = []
    for e in order:
        if groups and scores[groups[-1][0]["entryId"]] == scores[e["entryId"]]:
            groups[-1].append(e)
        else:
            groups.append([e])

    bands = terms["prizeBandsBps"]
    assert sum(bands) == BPS
    band_amounts, r = split_floor(prize_pot, bands)
    rounding += r
    # Unused bands (fewer ranked positions than bands) roll into the first band.
    if len(entries) < len(bands):
        band_amounts[0] += sum(band_amounts[len(entries):])
        band_amounts = band_amounts[: len(entries)]

    entry_prize: dict[str, int] = {}
    standings = []
    pos = 0
    for rank, g in enumerate(groups, start=1):
        amount = sum(band_amounts[pos: pos + len(g)])
        pos += len(g)
        shares, r = split_floor(amount, [1] * len(g)) if amount else ([0] * len(g), 0)
        rounding += r
        for e, share in zip(g, shares):  # equal shares; lock order only orders rows
            entry_prize[e["entryId"]] = share
            standings.append({"entryId": e["entryId"], "label": e["label"], "score": scores[e["entryId"]],
                              "rank": rank, "tiedWith": len(g) - 1, "prize": s(share)})

    owners = []
    for e in entries:
        prize = entry_prize[e["entryId"]]
        weights = [m["weight"] for m in e["roster"]]
        parts, r = split_floor(prize, weights) if prize else ([0] * len(weights), 0)
        rounding += r
        for m, gross in zip(e["roster"], parts):
            owners.append({"entryId": e["entryId"], "userId": m["userId"], "contribution": s(m["contribution"]),
                           "weight": m["weight"], "gross": s(gross), "net": s(gross - m["contribution"]),
                           "result": "won" if gross > 0 else "lost"})
    paid = sum(int(o["gross"]) for o in owners)
    assert paid + fee + rounding == entry_pot + sponsor, "contest conservation"
    return {"status": "settled", "reason": None, "entryPot": s(entry_pot), "sponsor": s(sponsor), "sponsorReturned": "0",
            "fee": s(fee), "creatorFee": s(creator_fee), "platformFee": s(platform_fee), "prizePot": s(prize_pot),
            "rounding": s(rounding), "validQuestions": valid, "standings": standings, "owners": owners}


def team(eid, label, seq, answers, roster):
    """roster: [(userId, contribution_credits, weight)]; weight defaults to contribution."""
    return {"entryId": eid, "label": label, "lockSeq": seq, "answers": answers,
            "roster": [{"userId": uid, "contribution": u(c), "weight": w if w is not None else u(c)} for uid, c, w in roster]}


def solo(eid, label, seq, answers, credits=0):
    return team(eid, label, seq, answers, [(label.lower(), credits, 1)])


def contest_cases():
    base = dict(CONTEST_DEFAULTS)
    yyn = ["yes", "yes", "no"]
    weekend = [
        team("blue", "Blue XI", 1, ["yes", "yes", "no"], [("maya", 60, None), ("rohan", 40, None)]),
        team("red", "Red XI", 2, ["yes", "yes", "no"], [("ali", 50, None), ("ben", 50, None)]),
        team("green", "Green XI", 3, ["yes", "no", "no"], [("gita", 100, None)]),
        team("gold", "Gold XI", 4, ["no", "no", "no"], [("hari", 70, None), ("ivy", 30, None)]),
    ]
    free4 = [solo(f"s{i}", n, i, a) for i, (n, a) in enumerate(
        [("Asha", ["yes", "yes", "no"]), ("Bilal", ["yes", "yes", "no"]), ("Chen", ["yes", "no", "no"]), ("Dev", ["no", "no", "yes"])], start=1)]
    return [
        ("C01-weekend-xi-tie", "B's Weekend XI: four 100-credit team entries, scores 3/3/2/1. Blue and Red split 400 (200 each); Blue 60/40 -> 120/80.",
         base, weekend, yyn, 0),
        ("C02-sponsored-free-entry", "Creator prepays 100; four free entrants; two tie on top -> 50 each. Sponsor funds carry no fee.",
         dict(base, minEntries=1), free4, yyn, u(100)),
        ("C03-void-question", "Question 2 is void for everyone and excluded from scoring; Asha wins alone.",
         base, [solo("s1", "Asha", 1, ["yes", "no", "no"], 50), solo("s2", "Bilal", 2, ["yes", "yes", "yes"], 50), solo("s3", "Chen", 3, ["no", "yes", "no"], 50)],
         ["yes", "void", "no"], 0),
        ("C04-minimum-entries-not-met", "Terms need 3 entries, only 2 locked: entry fees refunded and sponsor returned.",
         dict(base, minEntries=3), [solo("s1", "Asha", 1, yyn, 100), solo("s2", "Bilal", 2, yyn, 100)], yyn, u(50)),
        ("C05-all-questions-void", "Every question void: contest cancelled, entries refunded.",
         base, [solo("s1", "Asha", 1, yyn, 100), solo("s2", "Bilal", 2, ["no", "no", "yes"], 100)], ["void", "void", "void"], 0),
        ("C06-three-way-tie-rounding", "Sponsor 100, three entrants tie: 33.333333 each, 1 micro-credit to rounding.",
         dict(base, minEntries=1), [solo("s1", "Asha", 1, yyn), solo("s2", "Bilal", 2, yyn), solo("s3", "Chen", 3, yyn)], yyn, u(100)),
        ("C07-team-equal-split-rounding", "Two 90-credit teams of three plus 100 sponsor; winning team's 280 split 1/1/1 -> 93.333333 each.",
         base, [team("t1", "Team One", 1, yyn, [("asha", 30, None), ("bilal", 30, None), ("chen", 30, None)]),
                team("t2", "Team Two", 2, ["no", "no", "yes"], [("dev", 30, None), ("esha", 30, None), ("farid", 30, None)])], yyn, u(100)),
        ("C08-fee-on-entries-only", "5% fee on 4x25 entry fees (half to creator) plus 40 sponsor: prize pot 135 to the single winner.",
         dict(base, feeBps=500, creatorShareBps=5000),
         [solo("s1", "Asha", 1, yyn, 25), solo("s2", "Bilal", 2, ["yes", "no", "no"], 25), solo("s3", "Chen", 3, ["no", "no", "no"], 25), solo("s4", "Dev", 4, ["no", "no", "yes"], 25)],
         yyn, u(40)),
        ("C09-bands-alternative", "ALTERNATIVE, not the v1 default: 60/30/10 bands, tie for 2nd pools 30%+10% and splits it.",
         dict(base, prizeBandsBps=[6000, 3000, 1000]),
         [solo("s1", "Asha", 1, yyn, 100), solo("s2", "Bilal", 2, ["yes", "yes", "yes"], 100), solo("s3", "Chen", 3, ["yes", "no", "no"], 100),
          solo("s4", "Dev", 4, ["no", "no", "yes"], 100), solo("s5", "Esha", 5, ["no", "yes", "yes"], 100)], yyn, 0),
        ("C10-everyone-scores-zero", "No correct answers: all tie for first and split the pot (entries come back, no minimum score).",
         base, [solo("s1", "Asha", 1, ["no", "no", "yes"], 100), solo("s2", "Bilal", 2, ["no", "no", "yes"], 100)], yyn, 0),
    ]


# ---------------------------------------------------------------------------
# Joint ownership of one venue-executed position
# ---------------------------------------------------------------------------
def allocate_joint(contributions: list[tuple[str, int]], filled_cost: int, proceeds: int) -> dict:
    reserved = sum(c for _, c in contributions)
    assert 0 <= filled_cost <= reserved
    unfilled = reserved - filled_cost
    refunds, r1 = split_floor(unfilled, [c for _, c in contributions]) if unfilled else ([0] * len(contributions), 0)
    used = [c - f for (_, c), f in zip(contributions, refunds)]
    if proceeds and sum(used):
        gross, r2 = split_floor(proceeds, used)
    else:
        gross, r2 = [0] * len(contributions), 0
    owners = [{"userId": uid, "reserved": s(c), "refunded": s(f), "used": s(us), "gross": s(g), "net": s(g - us)}
              for (uid, c), f, us, g in zip(contributions, refunds, used, gross)]
    # Unrefunded unfilled remainder (r1) stays with Vertigo's rounding account, never with the venue.
    assert sum(used) == filled_cost + r1
    assert sum(gross) + r2 == proceeds
    return {"reserved": s(reserved), "filledCost": s(filled_cost), "proceeds": s(proceeds),
            "refundRounding": s(r1), "proceedsRounding": s(r2), "owners": owners}


def joint_cases():
    return [
        ("J01-30-20-win", "Plan section 8: 30 + 20 fund a 50 position returning 200 -> 120 / 80 gross.", [("maya", u(30)), ("rohan", u(20))], u(50), u(200)),
        ("J02-partial-fill", "Only 30 of 50 fills: unused 12 / 8 refunded, owners hold 18 / 12; proceeds 120 -> 72 / 48.", [("maya", u(30)), ("rohan", u(20))], u(30), u(120)),
        ("J03-loss", "Position loses: no proceeds, no subsidy.", [("maya", u(30)), ("rohan", u(20))], u(50), 0),
        ("J04-void-leg-reprice", "Venue voids a leg and pays 110 instead of 200: allocate the actual 110 -> 66 / 44.", [("maya", u(30)), ("rohan", u(20))], u(50), u(110)),
        ("J05-three-equal-rounding", "Three equal owners, proceeds 100 -> 33.333333 each, 1 micro-credit rounding.", [("a", u(10)), ("b", u(10)), ("c", u(10))], u(30), u(100)),
        ("J06-awkward-partial", "10/10/10 reserved, 20 fills: refunds round down (1 micro-credit kept), proceeds 50 split by used amounts.", [("a", u(10)), ("b", u(10)), ("c", u(10))], u(20), u(50)),
    ]


# ---------------------------------------------------------------------------
# Double-entry ledger walkthroughs
# ---------------------------------------------------------------------------
class Ledger:
    NEGATIVE_OK = ("issuance:", "venue:")

    def __init__(self):
        self.bal: dict[str, int] = {}
        self.txs: list[dict] = []

    def post(self, kind: str, ref: str, lines: list[tuple[str, int]]):
        lines = [(a, v) for a, v in lines if v]
        assert sum(v for _, v in lines) == 0, f"unbalanced {kind}"
        for a, v in lines:
            self.bal[a] = self.bal.get(a, 0) + v
            if not a.startswith(self.NEGATIVE_OK):
                assert self.bal[a] >= 0, f"negative balance {a}"
        self.txs.append({"kind": kind, "ref": ref, "lines": [{"account": a, "amount": s(v)} for a, v in lines]})

    def snapshot(self):
        assert sum(self.bal.values()) == 0
        return {a: s(v) for a, v in sorted(self.bal.items()) if v}


def ledger_pool(case_id, terms, entries, outcome, grant=u(1000)):
    lg = Ledger()
    users = sorted({e["ownerId"] for e in entries})
    for uid in users:
        lg.post("sandbox_grant", f"grant:{uid}", [("issuance:sandbox-credit", -grant), (f"user:{uid}:available", grant)])
    for e in entries:
        if e["status"] == "confirmed":
            lg.post("pool_commit", e["entryId"], [(f"user:{e['ownerId']}:available", -e["stake"]), ("pool:p:pot", e["stake"])])
    res = settle_pool(terms, entries, outcome)
    lines = [("pool:p:pot", -int(res["pot"]))]
    for p in res["positions"]:
        lines.append((f"user:{p['ownerId']}:available", int(p["gross"])))
    lines += [("fees:creator", int(res["creatorFee"])), ("fees:platform", int(res["platformFee"])), ("rounding:sandbox-credit", int(res["rounding"]))]
    merged: dict[str, int] = {}
    for a, v in lines:
        merged[a] = merged.get(a, 0) + v
    lg.post("pool_settle" if res["status"] == "settled" else "pool_refund", "pool:p", list(merged.items()))
    snap = lg.snapshot()
    assert "pool:p:pot" not in snap
    return {"id": case_id, "transactions": lg.txs, "finalBalances": snap}


def ledger_joint(case_id, contributions, filled, proceeds, grant=u(1000)):
    lg = Ledger()
    for uid, _ in contributions:
        lg.post("sandbox_grant", f"grant:{uid}", [("issuance:sandbox-credit", -grant), (f"user:{uid}:available", grant)])
    for uid, c in contributions:
        lg.post("intent_reserve", f"intent:i:{uid}", [(f"user:{uid}:available", -c), (f"user:{uid}:reserved", c)])
    res = allocate_joint(contributions, filled, proceeds)
    fill = [(f"user:{o['userId']}:reserved", -int(o["used"])) for o in res["owners"]]
    fill += [("venue:sandbox:clearing", filled), ("rounding:sandbox-credit", int(res["refundRounding"]))]
    lg.post("intent_fill", "intent:i", fill)
    lg.post("intent_release_unused", "intent:i",
            [(f"user:{o['userId']}:reserved", -int(o["refunded"])) for o in res["owners"]]
            + [(f"user:{o['userId']}:available", int(o["refunded"])) for o in res["owners"]])
    settle = [("venue:sandbox:clearing", -proceeds)] + [(f"user:{o['userId']}:available", int(o["gross"])) for o in res["owners"]]
    settle += [("rounding:sandbox-credit", int(res["proceedsRounding"]))]
    lg.post("intent_settle", "intent:i", settle)
    snap = lg.snapshot()
    assert all(not a.endswith(":reserved") for a in snap)
    return {"id": case_id, "transactions": lg.txs, "finalBalances": snap}


# ---------------------------------------------------------------------------
# Randomised invariant checks (seeded, deterministic)
# ---------------------------------------------------------------------------
def property_checks(seed=20261201, n=3000) -> dict:
    rng = random.Random(seed)
    stats = {"pools": 0, "contests": 0, "joint": 0, "maxPoolRounding": 0, "maxContestRounding": 0}
    for _ in range(n):
        k = rng.randint(1, 12)
        ents = [entry(f"e{i}", f"u{rng.randint(0, 7)}", rng.choice(["yes", "no"]), Fraction(rng.randint(1, 10**8), UNIT))
                for i in range(k)]
        terms = dict(POOL_DEFAULTS, feeBps=rng.choice([0, 100, 200, 500, 1000]), creatorShareBps=rng.choice([0, 2500, 5000]),
                     minParticipantsPerSide=rng.choice([1, 1, 2]))
        out = rng.choice(["yes", "no", "void"])
        r = settle_pool(terms, ents, out)
        total = sum(e["stake"] for e in ents)
        paid = sum(int(p["gross"]) for p in r["positions"])
        assert paid + int(r["fee"]) + int(r["rounding"]) == total
        assert int(r["creatorFee"]) + int(r["platformFee"]) == int(r["fee"])
        if r["status"] == "refunded":
            assert all(p["gross"] == p["stake"] for p in r["positions"])
        stats["maxPoolRounding"] = max(stats["maxPoolRounding"], int(r["rounding"]))
        stats["pools"] += 1

        n_q = rng.randint(2, 8)
        res = [rng.choice(["yes", "no", "yes", "no", "void"]) for _ in range(n_q)]
        fee_entry = rng.choice([0, 1, 7, 100])
        teams = []
        for t in range(rng.randint(1, 6)):
            size = rng.randint(1, 4)
            cuts = sorted(rng.randint(0, fee_entry) for _ in range(size - 1))
            contribs = [b - a for a, b in zip([0] + cuts, cuts + [fee_entry])]
            roster = [(f"t{t}m{m}", c, (u(c) or 1)) for m, c in enumerate(contribs)]
            teams.append(team(f"t{t}", f"T{t}", t, [rng.choice(["yes", "no"]) for _ in range(n_q)], roster))
        cterms = dict(CONTEST_DEFAULTS, feeBps=rng.choice([0, 250, 500]), creatorShareBps=rng.choice([0, 5000]),
                      minEntries=rng.choice([1, 2, 3]), prizeBandsBps=rng.choice([[10_000], [6000, 3000, 1000], [5000, 5000]]))
        sp = u(rng.randint(0, 200))
        cr = settle_contest(cterms, teams, res, sp)
        paid = sum(int(o["gross"]) for o in cr["owners"])
        assert paid + int(cr["fee"]) + int(cr["rounding"]) + int(cr["sponsorReturned"]) == int(cr["entryPot"]) + sp
        stats["maxContestRounding"] = max(stats["maxContestRounding"], int(cr["rounding"]))
        stats["contests"] += 1

        owners = [(f"o{i}", rng.randint(1, 10**8)) for i in range(rng.randint(1, 6))]
        reserved = sum(c for _, c in owners)
        jr = allocate_joint(owners, rng.randint(0, reserved), rng.randint(0, 5 * reserved))
        assert sum(int(o["refunded"]) + int(o["used"]) for o in jr["owners"]) == reserved
        stats["joint"] += 1
    return {"seed": seed, **stats}


# ---------------------------------------------------------------------------
def build() -> dict:
    pools = []
    for cid, desc, terms, ents, outcome in pool_cases():
        pools.append({"id": cid, "description": desc, "terms": terms,
                      "entries": [dict(e, stake=s(e["stake"])) for e in ents], "outcome": outcome,
                      "expected": settle_pool(terms, ents, outcome)})
    estimates = [{"id": cid, "description": desc, "terms": terms, "side": side, "expected": estimate_pool(terms, tot, side, stake)}
                 for cid, desc, terms, tot, side, stake in estimate_cases()]
    contests = []
    for cid, desc, terms, ents, results, sponsor in contest_cases():
        contests.append({"id": cid, "description": desc, "terms": terms, "sponsor": s(sponsor), "results": results,
                         "entries": [dict(e, roster=[dict(m, contribution=s(m["contribution"])) for m in e["roster"]]) for e in ents],
                         "expected": settle_contest(terms, ents, results, sponsor)})
    joint = [{"id": cid, "description": desc, "contributions": [{"userId": uid, "amount": s(c)} for uid, c in contrib],
              "filledCost": s(filled), "proceeds": s(proceeds), "expected": allocate_joint(contrib, filled, proceeds)}
             for cid, desc, contrib, filled, proceeds in joint_cases()]
    ledger = [
        ledger_pool("L01-pool-P01", POOL_DEFAULTS, PAVILION, "yes"),
        ledger_pool("L02-pool-P04-fee", dict(POOL_DEFAULTS, feeBps=200, creatorShareBps=5000), PAVILION, "yes"),
        ledger_pool("L03-pool-P03-void", POOL_DEFAULTS, PAVILION, "void"),
        ledger_joint("L04-joint-J02-partial", [("maya", u(30)), ("rohan", u(20))], u(30), u(120)),
    ]
    # Rejected alternative, computed for the record: fee on the whole pot.
    alt_w, alt_l, alt_fee = u(99), u(1), u(100) * 500 // BPS
    alt_gross = floor_div((alt_w + alt_l - alt_fee) * u(33), alt_w)
    rejected = [{
        "id": "R01-fee-on-total-pot",
        "description": "5% fee on the whole 100 pot instead of the losing side (P09 inputs).",
        "winnerStake": s(u(33)), "winnerGross": s(alt_gross), "winnerNet": s(alt_gross - u(33)),
        "why": "Winners on a heavy favourite receive less than their stake back; losing-side fee (P09) avoids this.",
    }]
    return {
        "schemaVersion": SCHEMA,
        "generatedBy": "docs/consumer/engineer-a/c0/economics/c0_reference.py",
        "provenance": "Independent exact reference (Python Fraction). Sandbox credits only; no provider data or real funds.",
        "asset": ASSET,
        "rounding": "floor every payout/refund/split; remainder to rounding:<asset>; remainder < recipients in that split",
        "defaults": {"pool": POOL_DEFAULTS, "contest": CONTEST_DEFAULTS,
                     "sandboxGrant": {"amount": s(u(1000)), "once": "per (userId, epoch, assetId)"}},
        "pools": pools, "poolEstimates": estimates, "contests": contests, "joint": joint, "ledger": ledger,
        "rejectedAlternatives": rejected,
    }


def main() -> int:
    data = build()
    text = json.dumps(data, indent=1) + "\n"
    props = property_checks()
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text() != text:
            print("c0-fixtures.json is out of date; run without --check", file=sys.stderr)
            return 1
    else:
        OUT.write_text(text)
    print(f"{len(data['pools'])} pools, {len(data['poolEstimates'])} estimates, {len(data['contests'])} contests, "
          f"{len(data['joint'])} joint, {len(data['ledger'])} ledger walkthroughs")
    print("property checks:", json.dumps(props))
    return 0


if __name__ == "__main__":
    sys.exit(main())
