"""Bayesian logistic preference model with posterior sampling.

A person has one weight per job fact, for example ``work_mode:remote``. The
utility of a job is the sum of the weights of its facts. An answer is a noisy
choice between options, so it changes the weights without ever fixing them:

* prior: every weight is normal with mean 0 and standard deviation PRIOR_SD;
* a choice among options follows a softmax of their utilities, which is
  logistic regression on the difference when there are two options;
* "no preference" is one more outcome, at the average utility of the options
  (a Davidson tie);
* a statement in free text ("I avoid startups") is a logistic observation of
  one weight against a neutral job;
* "I do not care about X" pulls the weights inside one dimension together.

Every term is log-concave, so the posterior has one mode. Newton's method
finds it, a normal approximation around it proposes samples, and importance
weights correct them towards the exact posterior. The random numbers are fixed,
so equal answers always give equal results.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from functools import lru_cache
from math import log
from typing import Final, Literal

import numpy as np
from numpy.typing import NDArray

from .vocabulary import FEATURE_INDEX, FEATURES, VALUES

Array = NDArray[np.float64]
Features = Mapping[str, str]

PRIOR_SD: Final = 2.0
TIE_WEIGHT: Final = 0.6
INDIFFERENCE_SD: Final = 0.35
STRENGTH: Final[dict[str, float]] = {"mild": 1.0, "strong": 3.0}
SAMPLES: Final = 4_000
# Slightly wider than the normal fit, so the proposal covers the tails.
PROPOSAL_SCALE: Final = 1.15


@dataclass(frozen=True)
class Choice:
    """An answered question. ``chosen`` is None for no preference."""

    options: tuple[Features, ...]
    chosen: int | None


@dataclass(frozen=True)
class Statement:
    """One preference said in free text and confirmed by the person."""

    dimension: str
    value: str | None
    stance: Literal["prefer", "avoid", "indifferent"]
    strength: Literal["mild", "strong"] = "strong"


Evidence = Choice | Statement


def encode(options: Sequence[Features]) -> Array:
    matrix = np.zeros((len(options), len(FEATURES)))
    for row, features in enumerate(options):
        for dimension, value in features.items():
            matrix[row, FEATURE_INDEX[dimension, value]] = 1.0
    return matrix


def with_tie(matrix: Array) -> tuple[Array, Array]:
    """Adds the no-preference outcome as a last row, with its log offset."""
    offsets = np.zeros(len(matrix) + 1)
    offsets[-1] = log(TIE_WEIGHT)
    return np.vstack([matrix, matrix.mean(axis=0)]), offsets


def log_softmax(scores: Array) -> Array:
    shifted = scores - scores.max(axis=-1, keepdims=True)
    result: Array = shifted - np.log(np.exp(shifted).sum(axis=-1, keepdims=True))
    return result


def _centering(dimension: str) -> Array:
    """Rows that read each weight of a dimension minus the dimension's mean."""
    values = VALUES[dimension]
    matrix = np.zeros((len(values), len(FEATURES)))
    columns = [FEATURE_INDEX[dimension, value] for value in values]
    matrix[np.ix_(range(len(values)), columns)] = np.eye(len(values)) - 1 / len(values)
    return matrix


class _Target:
    """Log posterior, its gradient and curvature."""

    def __init__(self, evidence: Sequence[Evidence]) -> None:
        self.precision = np.eye(len(FEATURES)) / PRIOR_SD**2
        # Each softmax term is (rows, offsets, index of the outcome, weight).
        self.terms: list[tuple[Array, Array, int, float]] = []
        for item in evidence:
            if isinstance(item, Choice):
                rows, offsets = with_tie(encode(item.options))
                self.terms.append((rows, offsets, len(item.options) if item.chosen is None else item.chosen, 1.0))
            elif item.stance == "indifferent" or item.value is None:
                rows = _centering(item.dimension)
                self.precision += rows.T @ rows / INDIFFERENCE_SD**2
            else:
                # A job with this fact against a neutral one, which has utility 0.
                rows = np.vstack([encode([{item.dimension: item.value}]), np.zeros(len(FEATURES))])
                self.terms.append((rows, np.zeros(2), 0 if item.stance == "prefer" else 1, STRENGTH[item.strength]))

    def log_density(self, weights: Array) -> Array:
        result: Array = -0.5 * np.einsum("si,ij,sj->s", weights, self.precision, weights)
        for rows, offsets, outcome, power in self.terms:
            result += power * log_softmax(weights @ rows.T + offsets)[:, outcome]
        return result

    def slope(self, weights: Array) -> tuple[Array, Array]:
        gradient = -self.precision @ weights
        curvature = self.precision.copy()
        for rows, offsets, outcome, power in self.terms:
            chances = np.exp(log_softmax(rows @ weights + offsets))
            mean = chances @ rows
            gradient += power * (rows[outcome] - mean)
            curvature += power * (rows.T @ (chances[:, None] * rows) - np.outer(mean, mean))
        return gradient, curvature


@lru_cache(maxsize=1)
def _noise() -> Array:
    half = np.random.default_rng(20261224).standard_normal((SAMPLES // 2, len(FEATURES)))
    # Mirrored draws cancel sampling error in the mean.
    return np.vstack([half, -half])


@dataclass(frozen=True)
class Posterior:
    """Weighted samples of the preference weights."""

    samples: Array
    chances: Array

    @property
    def mean(self) -> Array:
        result: Array = self.chances @ self.samples
        return result

    @property
    def sd(self) -> Array:
        result: Array = np.sqrt(np.maximum(self.chances @ (self.samples - self.mean) ** 2, 0.0))
        return result

    @property
    def effective_samples(self) -> float:
        return float(1.0 / np.sum(self.chances**2))

    def expected_information(self, options: Sequence[Features]) -> float:
        """Mutual information in bits between the answer and the weights."""
        rows, offsets = with_tie(encode(options))
        log_chances = log_softmax(self.samples @ rows.T + offsets)
        chances = np.exp(log_chances)
        marginal = self.chances @ chances
        average_entropy = -float(self.chances @ (chances * log_chances).sum(axis=1))
        entropy = -float(np.sum(marginal * np.log(np.maximum(marginal, 1e-300))))
        return max(0.0, (entropy - average_entropy) / log(2))

    def importance(self, available: Mapping[str, Sequence[str]]) -> dict[str, float]:
        """Expected spread of the weights in each dimension, as shares of 1."""
        spreads = {}
        for dimension, values in available.items():
            columns = [FEATURE_INDEX[dimension, value] for value in values]
            part = self.samples[:, columns]
            spreads[dimension] = float(self.chances @ (part.max(axis=1) - part.min(axis=1))) if columns else 0.0
        total = sum(spreads.values())
        return {dimension: spread / total if total else 0.0 for dimension, spread in spreads.items()}


def infer(evidence: Sequence[Evidence]) -> Posterior:
    target = _Target(evidence)
    mode = np.zeros(len(FEATURES))
    for _ in range(50):
        gradient, curvature = target.slope(mode)
        step = np.linalg.solve(curvature, gradient)
        # Halve the step until the density rises. One always does, because it is log-concave.
        current = target.log_density(mode[None, :])[0]
        scale = 1.0
        while scale > 1e-6 and target.log_density((mode + scale * step)[None, :])[0] < current:
            scale /= 2
        mode = mode + scale * step
        if float(np.abs(scale * step).max()) < 1e-9:
            break
    _, curvature = target.slope(mode)
    root = np.linalg.cholesky(np.linalg.inv(curvature))
    noise = _noise() * PROPOSAL_SCALE
    samples = mode + noise @ root.T
    # The constant of the proposal density is the same for every sample.
    proposal = -0.5 * np.sum((noise / PROPOSAL_SCALE) ** 2, axis=1)
    log_ratio = target.log_density(samples) - proposal
    ratio = np.exp(log_ratio - log_ratio.max())
    return Posterior(samples=samples, chances=ratio / ratio.sum())
