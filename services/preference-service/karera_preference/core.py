"""Exact finite posterior and ranking shared by the service and Q1 rehearsal."""

from collections import Counter
from collections.abc import Collection, Iterable, Mapping
from dataclasses import dataclass
from itertools import combinations, permutations
from math import log2
from typing import Any

Domains = Mapping[str, tuple[str, ...]]
Order = tuple[str, ...]
Snapshot = tuple[dict[str, str], dict[str, int]]

DOMAINS: dict[str, tuple[str, ...]] = {
    "work_mode": ("remote", "hybrid", "on_site"),
    "task_family": ("data_engineering", "applied_ml", "backend", "analytics", "research"),
    "seniority": ("intern", "entry", "mid", "senior"),
    "location_market": ("turkiye", "europe", "global_remote"),
    "company_type": ("startup", "scaleup", "enterprise", "public_research"),
}
DIMENSIONS = tuple(DOMAINS)
CATEGORY = "category"
PRIORITY = "priority"
RANK_WEIGHTS = (5, 4, 3, 2, 1)


@dataclass(frozen=True)
class Question:
    kind: str
    left: str
    right: str = ""

    def code(self) -> str:
        return ":".join(filter(None, (self.kind, self.left, self.right)))


BANK = (
    *(Question(CATEGORY, d) for d in DIMENSIONS),
    *(Question(PRIORITY, a, b) for a, b in combinations(DIMENSIONS, 2)),
)
PRIOR_ORDERS: tuple[Order, ...] = tuple(permutations(DIMENSIONS))
QUESTION_BY_ID = {q.code(): q for q in BANK}


def sign(left: float, right: float) -> int:
    return int(left > right) - int(left < right)


def priority_answer(order: Order, q: Question) -> int:
    return sign(order.index(q.right), order.index(q.left))


@dataclass
class Belief:
    # No oracle, job comparisons or profile identity enter the posterior.
    domains: Domains
    known: dict[str, str]
    possible_orders: tuple[Order, ...] = PRIOR_ORDERS

    def expected_information(self, q: Question) -> float:
        # Outcomes are deterministic under each posterior state. I(state; answer)
        # therefore equals answer entropy. Sum all remaining rank samples exactly.
        if q.kind == CATEGORY:
            return 0.0 if q.left in self.known else log2(len(self.domains[q.left]))
        counts = Counter(priority_answer(order, q) for order in self.possible_orders)
        total = len(self.possible_orders)
        return -sum((n / total) * log2(n / total) for n in counts.values())

    def update(self, q: Question, reply: str | int) -> None:
        if q.kind == CATEGORY:
            if reply not in self.domains[q.left]:
                raise ValueError("category answer outside the declared vocabulary")
            if q.left in self.known and self.known[q.left] != reply:
                raise ValueError("inconsistent category observations")
            self.known[q.left] = str(reply)
        elif reply != 0:
            # Equal priority is outside the strict-order model; record it in the
            # service transcript but condition on neither direction.
            narrowed = tuple(order for order in self.possible_orders if priority_answer(order, q) == reply)
            if not narrowed:
                raise ValueError("inconsistent strict priority observations")
            self.possible_orders = narrowed

    def snapshot(self) -> Snapshot:
        totals = dict.fromkeys(DIMENSIONS, 0)
        for order in self.possible_orders:
            for d, weight in zip(order, RANK_WEIGHTS, strict=True):
                totals[d] += weight
        return dict(self.known), totals


def select_informative_question(belief: Belief, candidates: Iterable[Question], asked: Collection[Question]) -> Question | None:
    # Canonical local bank order is the deterministic tie-breaker, independent
    # of candidate provider order and profile identity.
    offered = set(candidates) - set(asked)
    return max((q for q in BANK if q in offered), key=belief.expected_information, default=None)


def estimate(state: Snapshot, job: Mapping[str, Any], domains: Domains) -> float:
    known, weights = state
    total = 0.0
    for dimension in DIMENSIONS:
        observed = job["features"][dimension]
        # A missing job field is neutral (a prior-average contribution), not a
        # match, mismatch, inferred eligibility or claim about the person.
        if dimension not in known or observed is None:
            total += weights[dimension] / len(domains[dimension])
        elif known[dimension] == observed:
            total += weights[dimension]
    return total
