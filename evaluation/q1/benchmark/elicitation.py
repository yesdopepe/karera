"""Question language, Bayesian preference model and question selection for the Q1 benchmark.

The model holds a joint posterior over the preferred value of every dimension and
the importance weights. Answers are treated as noisy choices: a logistic (softmax)
choice between weights or job descriptions, and a small slip rate for plain
preferences. Every question-asking arm uses this same model and ranking rule.
"""
from dataclasses import dataclass
from itertools import combinations, product
from pathlib import Path
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "services" / "preference-service"))
from karera_preference.core import DIMENSIONS, DOMAINS  # noqa: E402

VALUE, MOST, TRADEOFF = "value", "most_important", "tradeoff"
INDEX = {d: i for i, d in enumerate(DIMENSIONS)}
CODES = {d: {v: i for i, v in enumerate(DOMAINS[d])} for d in DIMENSIONS}
COMBOS = np.array(list(product(*(range(len(DOMAINS[d])) for d in DIMENSIONS))))
MAX_OPTION = 3


@dataclass(frozen=True)
class Settings:
    """Chosen on development profiles only. See PROTOCOL.md."""
    choice_precision: float = 8.0
    slip: float = 0.05
    tie_mass: float = 1.0
    weight_draws: int = 256
    rank_draws: int = 800


@dataclass(frozen=True)
class Question:
    kind: str
    dims: tuple
    a: tuple = ()
    b: tuple = ()

    def as_json(self):
        if self.kind == TRADEOFF:
            return {"type": self.kind, "option_a": dict(self.a), "option_b": dict(self.b)}
        return {"type": self.kind, "dimensions": list(self.dims)}

    def outcomes(self):
        if self.kind == VALUE:
            return DOMAINS[self.dims[0]]
        return self.dims if self.kind == MOST else ("option_a", "option_b", "equal")


def value_question(dimension):
    return Question(VALUE, (dimension,))


def most_question(dims):
    return Question(MOST, tuple(sorted(dims, key=INDEX.get)))


def parse_question(raw):
    """A valid question in one canonical form, or None. Nothing is repaired or guessed."""
    if not isinstance(raw, dict):
        return None
    kind, dims = raw.get("type"), raw.get("dimensions") or []
    if kind in (VALUE, MOST):
        if not isinstance(dims, list) or any(d not in INDEX for d in dims) or len(set(dims)) != len(dims):
            return None
        if kind == VALUE:
            return value_question(dims[0]) if len(dims) == 1 else None
        return most_question(dims) if len(dims) >= 2 else None
    if kind != TRADEOFF:
        return None
    options = []
    for name in ("option_a", "option_b"):
        rows = raw.get(name)
        if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_OPTION:
            return None
        option = {}
        for row in rows:
            d, v = (row.get("dimension"), row.get("value")) if isinstance(row, dict) else (None, None)
            if d not in INDEX or v not in CODES[d] or d in option:
                return None
            option[d] = v
        options.append(tuple(sorted(option.items(), key=lambda item: INDEX[item[0]])))
    if options[0] == options[1]:
        return None
    options.sort()
    return Question(TRADEOFF, tuple(sorted({d for option in options for d, _ in option}, key=INDEX.get)), *options)


# The same questions without a model: every plain preference and every importance question.
BANK = tuple([value_question(d) for d in DIMENSIONS]
             + [most_question(dims) for size in (5, 4, 3, 2) for dims in combinations(DIMENSIONS, size)])


def job_codes(jobs):
    """One row per job; -1 means the posting does not say."""
    return np.array([[-1 if job["features"][d] is None else CODES[d][job["features"][d]] for d in DIMENSIONS] for job in jobs])


def pair_codes(codes, pairs):
    """Left and right values. A dimension counts only when both postings state it."""
    left, right = codes[pairs[:, 0]].copy(), codes[pairs[:, 1]].copy()
    hidden = (left < 0) | (right < 0)
    left[hidden] = right[hidden] = -1
    return left, right


def entropy(p, axis=-1):
    return -(p * np.log2(np.where(p > 0, p, 1.0))).sum(axis=axis)


class PreferenceModel:
    def __init__(self, settings, reference_left, reference_right):
        self.settings = settings
        self.weights = np.random.default_rng(20261224).dirichlet(np.ones(len(DIMENSIONS)), settings.weight_draws)
        self.reference = reference_left, reference_right
        self.prior = np.full((settings.weight_draws, len(COMBOS)), 1.0 / (settings.weight_draws * len(COMBOS)))
        self._likelihood = {}
        # Evenly spaced draws over cells in their natural order would hit the same few values again and again.
        self.shuffle = np.random.default_rng(20261225).permutation(self.prior.size)

    def likelihood(self, question):
        """Probability of each outcome, shaped to broadcast over (weights, combos, outcomes)."""
        found = self._likelihood.get(question)
        if found is not None:
            return found
        s = self.settings
        if question.kind == VALUE:
            d = question.dims[0]
            size = len(DOMAINS[d])
            hit = COMBOS[:, [INDEX[d]]] == np.arange(size)
            table = np.where(hit, 1 - s.slip, s.slip / (size - 1))[None]
        elif question.kind == MOST:
            score = np.exp(s.choice_precision * self.weights[:, [INDEX[d] for d in question.dims]])
            table = (score / score.sum(1, keepdims=True))[:, None]
        else:
            gap = np.zeros((s.weight_draws, len(COMBOS)))
            for sign, option in ((1, question.a), (-1, question.b)):
                for d, v in option:
                    gap += sign * self.weights[:, [INDEX[d]]] * (COMBOS[:, INDEX[d]] == CODES[d][v])
            half = np.exp(s.choice_precision * gap / 2)
            score = np.stack([half, 1 / half, np.full_like(gap, s.tie_mass)], axis=-1)
            table = score / score.sum(-1, keepdims=True)
        if len(self._likelihood) < 400:
            self._likelihood[question] = table
        return table

    def update(self, posterior, question, answer):
        after = posterior * self.likelihood(question)[..., question.outcomes().index(answer)]
        return after / after.sum()

    def predict(self, posterior, left, right):
        """Sign of the expected utility difference for each pair; 0 is a tie."""
        gap = np.zeros(len(left))
        for i, d in enumerate(DIMENSIONS):
            by_combo = self.weights[:, i] @ posterior
            table = np.append(np.bincount(COMBOS[:, i], by_combo, len(DOMAINS[d])), 0.0)
            gap += table[left[:, i]] - table[right[:, i]]
        return np.where(np.abs(gap) < 1e-9, 0, np.sign(gap)).astype(int)

    def parameter_gain(self, posterior, questions):
        """Mutual information between the answer and all hidden preferences, in bits."""
        gains = []
        by_weight, by_combo = posterior.sum(1), posterior.sum(0)
        for question in questions:
            table = self.likelihood(question)
            if question.kind == VALUE:
                mass, rows = by_combo, table[0]
            elif question.kind == MOST:
                mass, rows = by_weight, table[:, 0]
            else:
                mass, rows = posterior.reshape(-1), table.reshape(-1, table.shape[-1])
            gains.append(float(entropy(mass @ rows) - mass @ entropy(rows)))
        return np.array(gains)

    def ranking_state(self, posterior):
        """Posterior draws and, for each, which job of every reference pair it prefers."""
        n = self.settings.rank_draws
        flat = np.cumsum(posterior.reshape(-1)[self.shuffle])
        picks = np.searchsorted(flat, (np.arange(n) + 0.5) / n * flat[-1])
        w, c = np.unravel_index(self.shuffle[np.minimum(picks, flat.size - 1)], posterior.shape)
        left, right = self.reference
        values = COMBOS[c]
        gap = np.zeros((n, len(left)))
        for i in range(len(DIMENSIONS)):
            match = (left[:, i][None] == values[:, [i]]).astype(float) - (right[:, i][None] == values[:, [i]])
            gap += self.weights[w, i][:, None] * match
        order = np.where(np.abs(gap) < 1e-9, 0, np.sign(gap))
        return w, c, np.concatenate([order > 0, order < 0, order == 0], axis=1).astype(float)

    def ranking_gain(self, posterior, questions, *, measure="information"):
        """How much an answer is expected to tell us about the order of the reference pairs.

        information: mean mutual information per pair, in bits.
        accuracy: expected rise in the share of pairs ordered correctly.
        """
        w, c, order = self.ranking_state(posterior)
        n, pairs = order.shape[0], order.shape[1] // 3
        before = order.mean(0).reshape(3, pairs)
        gains = []
        for question in questions:
            table = self.likelihood(question)
            rows = table[0, c] if question.kind == VALUE else table[w, 0] if question.kind == MOST else table[w, c]
            joint = (rows.T @ order / n).reshape(rows.shape[1], 3, pairs)
            if measure == "information":
                gain = entropy(before, 0) + entropy(rows.mean(0)) - entropy(joint.reshape(-1, pairs), 0)
            else:
                gain = (np.maximum(joint[:, 0], joint[:, 1]) + 0.0).sum(0) - np.maximum(before[0], before[1])
            gains.append(float(gain.mean()))
        return np.array(gains)
