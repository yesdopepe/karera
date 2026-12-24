"""(a) Static CV baseline: rank postings by how many facts they share with a synthetic CV. It asks nothing.

The CV shows a role, a level and a market. Each equals the hidden preference with
probability 0.7 (an assumption, fixed before scoring), because what people did is
not always what they want next. A CV says nothing about work mode or company type.

The proposal names multilingual E5 embeddings for this score. No hosted embedding
model was reachable with the project's key on 2026-12-24, so the baseline reads the
CV facts and posting labels directly. That is the more favourable reading for it:
an embedding can only recover those facts imperfectly from the text.
"""
from hashlib import sha256
import random

import numpy as np

from elicitation import CODES, DOMAINS, INDEX

MATCH_RATE = 0.7
CV_DIMENSIONS = ("task_family", "seniority", "location_market")


def cv_facts(profile, seed):
    preferred = profile["oracle"]["preferred"]
    rng = random.Random(int(sha256(f"cv:{seed}:{profile['profile_id']}".encode()).hexdigest(), 16))
    facts = {}
    for name in CV_DIMENSIONS:
        same = rng.random() < MATCH_RATE
        facts[name] = preferred[name] if same else rng.choice([value for value in DOMAINS[name] if value != preferred[name]])
    return facts


def predict(facts, left, right):
    gap = np.zeros(len(left), dtype=int)
    for name, value in facts.items():
        i, code = INDEX[name], CODES[name][value]
        gap += (left[:, i] == code).astype(int) - (right[:, i] == code).astype(int)
    return np.sign(gap)
