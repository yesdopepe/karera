"""Runs question policies against synthetic people and scores held-out job pairs."""
from hashlib import sha256
from pathlib import Path
import random
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from generate_profiles import generate  # noqa: E402

from elicitation import CODES, DIMENSIONS, INDEX, MOST, VALUE, PreferenceModel, job_codes, pair_codes  # noqa: E402
from policies import ROUNDS  # noqa: E402

REFERENCE_PAIRS = 200
HELD_OUT_PAIRS = 300


def sample_pairs(count, wanted, seed):
    """Distinct unordered pairs in a random order and orientation."""
    every = [(i, j) for i in range(count) for j in range(i + 1, count)]
    rng = random.Random(seed)
    return np.array([pair if rng.random() < 0.5 else pair[::-1] for pair in rng.sample(every, min(wanted, len(every)))])


class Person:
    """The hidden preferences. Only answers() and gold() ever leave this class."""
    def __init__(self, profile, seed, noise=0.0, flat=False):
        self.key, self.archetype, self.noise = f"{seed}:{profile['profile_id']}", profile["archetype"], noise
        self.preferred = profile["oracle"]["preferred"]
        self.weights = dict(profile["oracle"]["weight_permille"])
        if flat:
            # Same order of importance, but no single dimension outweighs the rest.
            ranks = sorted(DIMENSIONS, key=lambda d: (-self.weights[d], INDEX[d]))
            self.weights = {d: weight for d, weight in zip(ranks, (280, 240, 200, 160, 120))}

    def answer(self, question):
        if question.kind == VALUE:
            reply = self.preferred[question.dims[0]]
        elif question.kind == MOST:
            reply = max(question.dims, key=lambda d: (self.weights[d], -INDEX[d]))
        else:
            gap = sum(self.weights[d] * (self.preferred[d] == v) for d, v in question.a) \
                - sum(self.weights[d] * (self.preferred[d] == v) for d, v in question.b)
            reply = "option_a" if gap > 0 else "option_b" if gap < 0 else "equal"
        if self.noise:
            draw = random.Random(int(sha256(f"{self.key}:{question}".encode()).hexdigest(), 16))
            if draw.random() < self.noise:
                reply = draw.choice([other for other in question.outcomes() if other != reply])
        return reply

    def gold(self, left, right):
        """+1 when the left job fits better, -1 for the right one, 0 for a tie."""
        gap = np.zeros(len(left), dtype=int)
        for i, d in enumerate(DIMENSIONS):
            code = CODES[d][self.preferred[d]]
            gap += self.weights[d] * ((left[:, i] == code).astype(int) - (right[:, i] == code).astype(int))
        return np.sign(gap)


def accuracy(prediction, gold):
    """Share of decided pairs ordered correctly. A tied prediction earns half; pairs tied for the person are left out."""
    decided = gold != 0
    return float(np.where(prediction[decided] == 0, 0.5, prediction[decided] == gold[decided]).mean())


def auc(curve):
    """Area under rounds 1 to 10 by the trapezoid rule, divided by 9."""
    return float(np.mean([(a + b) / 2 for a, b in zip(curve, curve[1:])]))


def held_out(jobs, seed):
    pairs = sample_pairs(len(jobs), HELD_OUT_PAIRS, f"held-out:{seed}")
    return pairs, *pair_codes(job_codes(jobs), pairs)


def preference_model(settings, jobs):
    pairs = sample_pairs(len(jobs), REFERENCE_PAIRS, "reference")
    return PreferenceModel(settings, *pair_codes(job_codes(jobs), pairs))


def run_policy(policy, people, model, left, right):
    """All people advance one round at a time, so model requests of a round go out together."""
    known = {(): model.prior}
    histories = [()] * len(people)
    golds = [person.gold(left, right) for person in people]
    curves = [[] for _ in people]
    seen = {}
    for _ in range(ROUNDS):
        distinct = {history: known[history] for history in histories}
        chosen = dict(zip(distinct, policy.choose(list(distinct), list(distinct.values()))))
        following = {}
        for i, person in enumerate(people):
            question = chosen[histories[i]]
            answer = person.answer(question) if question else None
            before, histories[i] = histories[i], histories[i] + ((question, answer),)
            if histories[i] not in following:
                following[histories[i]] = model.update(known[before], question, answer) if question else known[before]
            if histories[i] not in seen:
                seen[histories[i]] = model.predict(following[histories[i]], left, right)
            curves[i].append(accuracy(seen[histories[i]], golds[i]))
        known = following
    return curves, histories
