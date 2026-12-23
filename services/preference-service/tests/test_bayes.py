"""The preference model: direction, calibration and the choice of questions."""

import numpy as np
import pytest

from karera_preference.bayes import PRIOR_SD, Choice, Evidence, Statement, encode, infer, log_softmax, with_tie
from karera_preference.questions import built_in, signature
from karera_preference.vocabulary import FEATURE_INDEX, FEATURES, VALUES

REMOTE, ONSITE = {"work_mode": "remote"}, {"work_mode": "on_site"}


def weight(evidence: list[Evidence], dimension: str, value: str) -> float:
    return float(infer(evidence).mean[FEATURE_INDEX[dimension, value]])


def test_no_answers_give_the_prior() -> None:
    posterior = infer([])
    assert np.allclose(posterior.mean, 0, atol=1e-9)
    assert np.allclose(posterior.sd, PRIOR_SD, rtol=0.1)


def test_a_choice_moves_weights_without_fixing_them() -> None:
    once: list[Evidence] = [Choice((REMOTE, ONSITE), 0)]
    assert weight(once, "work_mode", "remote") > 0.3 > -0.3 > weight(once, "work_mode", "on_site")
    assert infer(once).sd[FEATURE_INDEX["work_mode", "remote"]] > 0.5
    # A repeated answer is stronger, and an opposite one takes it back.
    assert weight(once * 3, "work_mode", "remote") > weight(once, "work_mode", "remote")
    assert weight([*once, Choice((REMOTE, ONSITE), 1)], "work_mode", "remote") == pytest.approx(0, abs=0.06)


def test_the_samples_match_a_direct_integral() -> None:
    # Only the difference of two weights matters here, so one dimension is exact.
    grid = np.linspace(-14, 14, 20_001)
    options = (REMOTE, ONSITE)
    rows, offsets = with_tie(encode(options))
    weights = np.zeros((len(grid), len(FEATURES)))
    weights[:, FEATURE_INDEX["work_mode", "remote"]] = grid / 2
    weights[:, FEATURE_INDEX["work_mode", "on_site"]] = -grid / 2
    likelihood = np.exp(log_softmax(weights @ rows.T + offsets))
    prior = np.exp(-0.5 * grid**2 / (2 * PRIOR_SD**2))
    prior /= prior.sum()
    density = prior * likelihood[:, 0]
    exact = float((grid * density).sum() / density.sum())
    posterior = infer([Choice(options, 0)])
    sampled = posterior.mean[FEATURE_INDEX["work_mode", "remote"]] - posterior.mean[FEATURE_INDEX["work_mode", "on_site"]]
    assert sampled == pytest.approx(exact, rel=0.05)

    marginal = prior @ likelihood
    exact_gain = float(-(marginal * np.log2(marginal)).sum() + prior @ (likelihood * np.log2(np.maximum(likelihood, 1e-300))).sum(axis=1))
    assert infer([]).expected_information(options) == pytest.approx(exact_gain, rel=0.05)


def test_statements_and_indifference() -> None:
    assert weight([Statement("company_type", "startup", "avoid")], "company_type", "startup") < -0.5
    mild = weight([Statement("company_type", "startup", "prefer", "mild")], "company_type", "startup")
    assert 0 < mild < weight([Statement("company_type", "startup", "prefer", "strong")], "company_type", "startup")
    indifferent = infer([Statement("work_mode", None, "indifferent")])
    assert indifferent.expected_information((REMOTE, ONSITE)) < infer([]).expected_information((REMOTE, ONSITE)) / 5
    assert indifferent.importance(VALUES)["work_mode"] < 0.1


def test_no_preference_says_the_options_are_close() -> None:
    tie = infer([Choice((REMOTE, ONSITE), None)])
    gap = [FEATURE_INDEX["work_mode", "remote"], FEATURE_INDEX["work_mode", "on_site"]]
    assert abs(tie.mean[gap[0]] - tie.mean[gap[1]]) < 0.06
    assert tie.expected_information((REMOTE, ONSITE)) < infer([]).expected_information((REMOTE, ONSITE))


def test_equal_answers_give_equal_results() -> None:
    evidence: list[Evidence] = [Choice((REMOTE, ONSITE), 0), Statement("seniority", "entry", "prefer")]
    assert np.array_equal(infer(evidence).mean, infer(evidence).mean)


def test_contradictions_and_long_histories_stay_finite() -> None:
    evidence: list[Evidence] = [Statement("work_mode", "remote", "prefer"), Statement("work_mode", "remote", "avoid")] * 25
    evidence += [Choice((REMOTE, ONSITE), index % 2) for index in range(60)]
    posterior = infer(evidence)
    assert np.isfinite(posterior.mean).all()
    assert posterior.effective_samples > 200


def test_questions_are_distinct_and_only_use_available_values() -> None:
    available = {"work_mode": ("remote", "on_site"), "seniority": ("entry",), "task_family": VALUES["task_family"]}
    questions = built_in(infer([]), available)
    assert len({question.signature for question in questions}) == len(questions)
    for question in questions:
        assert len(signature(question.options)) == len(question.options) >= 2
        for option in question.options:
            assert all(value in available[dimension] for dimension, value in option.items())
            assert "seniority" not in option


def test_chosen_questions_learn_faster_than_random_ones() -> None:
    """Simulated people with known weights, each asked eight questions."""

    def accuracy(seed: int, choose_best: bool) -> float:
        rng = np.random.default_rng(seed)
        truth = rng.normal(0, PRIOR_SD, len(FEATURES))
        jobs = encode([{name: str(rng.choice(values)) for name, values in VALUES.items()} for _ in range(80)])
        evidence: list[Evidence] = []
        asked = set()
        for _ in range(8):
            posterior = infer(evidence)
            open_questions = [question for question in built_in(posterior, VALUES) if question.signature not in asked]
            gains = [posterior.expected_information(question.options) for question in open_questions]
            question = open_questions[int(np.argmax(gains)) if choose_best else int(rng.integers(len(open_questions)))]
            asked.add(question.signature)
            rows, offsets = with_tie(encode(question.options))
            chances = np.exp(log_softmax(rows @ truth + offsets))
            reply = int(rng.choice(len(chances), p=chances))
            evidence.append(Choice(question.options, None if reply == len(question.options) else reply))
        left, right = np.triu_indices(len(jobs), 1)
        real, learned = jobs @ truth, jobs @ infer(evidence).mean
        return float(np.mean((real[left] > real[right]) == (learned[left] > learned[right])))

    best = np.mean([accuracy(seed, True) for seed in range(12)])
    random = np.mean([accuracy(seed, False) for seed in range(12)])
    assert best > 0.6
    assert best > random
