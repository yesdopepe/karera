"""The built-in questions, used when no model proposes better ones."""

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from itertools import combinations

from .bayes import Features, Posterior
from .vocabulary import FEATURE_INDEX, VALUES

MAX_OPTIONS = 6
PROMPTS = {
    "work_mode": "Where would you like to work?",
    "task_family": "Which type of work do you want most?",
    "seniority": "Which level fits you now?",
    "location_market": "Where should the job be?",
    "company_type": "Which kind of organisation do you prefer?",
}


@dataclass(frozen=True)
class Question:
    id: str
    text: str
    options: tuple[Features, ...]

    @property
    def signature(self) -> frozenset[frozenset[tuple[str, str]]]:
        return signature(self.options)


def signature(options: Iterable[Features]) -> frozenset[frozenset[tuple[str, str]]]:
    """Equal for the same options in any order, so a question is not asked twice."""
    return frozenset(frozenset(option.items()) for option in options)


def _code(options: Sequence[Features]) -> str:
    return "|".join(",".join(f"{dimension}={value}" for dimension, value in sorted(option.items())) for option in options)


def _best_and_worst(posterior: Posterior, dimension: str, values: Sequence[str]) -> list[str]:
    means = posterior.mean
    return sorted(values, key=lambda value: (-means[FEATURE_INDEX[dimension, value]], values.index(value)))


def built_in(posterior: Posterior, available: Mapping[str, Sequence[str]]) -> list[Question]:
    """One question per dimension, then trade-offs between what the person seems to like."""
    order = {dimension: _best_and_worst(posterior, dimension, values) for dimension, values in available.items() if len(values) > 1}
    questions = []
    for dimension, ranked in order.items():
        shown = set(ranked[:MAX_OPTIONS])
        options = tuple({dimension: value} for value in VALUES[dimension] if value in shown)
        questions.append(Question("bank:" + _code(options), PROMPTS[dimension], options))
        if len(ranked) > 2:
            close = ({dimension: ranked[0]}, {dimension: ranked[1]})
            questions.append(Question("bank:" + _code(close), "Which of these two do you prefer?", close))
    for left, right in combinations(order, 2):
        trade: tuple[Features, ...] = (
            {left: order[left][0], right: order[right][-1]},
            {left: order[left][-1], right: order[right][0]},
        )
        questions.append(Question("bank:" + _code(trade), "If you had to choose, which job would you take?", trade))
    return questions
