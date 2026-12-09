#!/usr/bin/env python3
"""Key-free Q1 policy rehearsal. Not the four proposal arms or a product benchmark."""
from argparse import ArgumentParser
from collections import Counter
from dataclasses import dataclass
from hashlib import sha256
from itertools import combinations, permutations, product
import json
from math import log2
from pathlib import Path
import random
from statistics import fmean

from scoring import ARCHETYPES, ROUNDS, auc, need

DIMENSIONS = ("work_mode", "task_family", "seniority", "location_market", "company_type")
CATEGORY = "category"
PRIORITY = "priority"
ARMS = ("static_prior", "fixed_questions", "deterministic_information_gain")
# Prior is declared independently of the fixture's hidden permille weights.
# All 120 strict dimension orders have equal mass, with these rank weights.
RANK_WEIGHTS = (5, 4, 3, 2, 1)
PAIR_LIMIT = 60
CORPUS_SCHEMA = "karera-q1-labeled-job-snapshot/v1"


@dataclass(frozen=True)
class Question:
    kind: str
    left: str
    right: str = ""

    def code(self):
        return ":".join(filter(None, (self.kind, self.left, self.right)))


BANK = (
    *(Question(CATEGORY, d) for d in DIMENSIONS),
    *(Question(PRIORITY, a, b) for a, b in combinations(DIMENSIONS, 2)),
)
FIXED = BANK[:len(DIMENSIONS)] + tuple(
    Question(PRIORITY, *sorted((a, b), key=DIMENSIONS.index))
    for a, b in zip(DIMENSIONS, DIMENSIONS[1:] + DIMENSIONS[:1])
)
PRIOR_ORDERS = tuple(permutations(DIMENSIONS))


def sign(left, right):
    return int(left > right) - int(left < right)


def priority_answer(order, q):
    return sign(order.index(q.right), order.index(q.left))


@dataclass
class Belief:
    # No profile ID, archetype, oracle or job comparison can enter this object.
    domains: dict
    known: dict
    possible_orders: tuple = PRIOR_ORDERS

    def expected_information(self, q):
        # With a deterministic response model H(response | state) = 0;
        # expected information gain is the entropy of the response distribution.
        if q.kind == CATEGORY:
            return 0.0 if q.left in self.known else log2(len(self.domains[q.left]))
        counts = Counter(priority_answer(order, q) for order in self.possible_orders)
        total = len(self.possible_orders)
        return -sum((n / total) * log2(n / total) for n in counts.values())

    def update(self, q, reply):
        if q.kind == CATEGORY:
            need(reply in self.domains[q.left], "category answer outside the declared vocabulary")
            self.known[q.left] = reply
        elif reply != 0:
            # The strict-order prior cannot express equal importance. An oracle
            # tie consumes a turn but contributes no constraint instead of fabricating a winner.
            narrowed = tuple(order for order in self.possible_orders if priority_answer(order, q) == reply)
            need(bool(narrowed), "inconsistent strict priority observations")
            self.possible_orders = narrowed

    def snapshot(self):
        # Export only inferred category/evidence and expected rank coefficients.
        totals = {d: 0 for d in DIMENSIONS}
        for order in self.possible_orders:
            for d, weight in zip(order, RANK_WEIGHTS):
                totals[d] += weight
        return dict(self.known), totals


def select_question(arm, turn, asked, belief):
    if arm == "static_prior":
        return None
    if arm == "fixed_questions":
        return FIXED[turn]
    # Stable bank order breaks ties without using profile identity or outcomes.
    return max((q for q in BANK if q not in asked), key=belief.expected_information)


def read_oracle(profile):
    oracle = profile["oracle"]
    return oracle["preferred"], oracle["weight_permille"]


def answer(oracle, q):
    preferences, weights = oracle
    if q.kind == CATEGORY:
        return preferences[q.left]
    return sign(weights[q.left], weights[q.right])


def truth(oracle, job):
    preferences, weights = oracle
    return sum(weights[d] for d in DIMENSIONS if job["features"][d] == preferences[d])


def estimate(state, job, domains):
    known, weights = state
    total = 0.0
    for d in DIMENSIONS:
        observed = job["features"][d]
        # Unknown labels are neutral: the average match over the declared
        # categories, not a claim that the field matches or fails.
        if d not in known or observed is None:
            total += weights[d] / len(domains[d])
        elif known[d] == observed:
            total += weights[d]
    return total


def validate_profiles(raw):
    value = json.loads(raw)
    need(value["schema_version"] == "karera-q1-profiles/v2", "expected #30 v2 fixture schema")
    need(value["provenance"] == "fully_synthetic_no_personal_data", "only synthetic profile inputs are supported")
    seed = value["seed"]
    need(type(seed) is int, "profile seed must be an integer")
    domains = value["feature_values"]
    need(set(domains) == set(DIMENSIONS), "unexpected profile feature dimensions")
    need(all(isinstance(v, list) and len(v) >= 2 and all(isinstance(x, str) and x for x in v)
             and len(set(v)) == len(v) for v in domains.values()), "invalid feature vocabulary")
    profiles = value["profiles"]
    need(Counter(p["archetype"] for p in profiles) == {a: 10 for a in ARCHETYPES},
         "expected 50 profiles balanced across #30 archetypes")
    ids = [p["profile_id"] for p in profiles]
    need(all(isinstance(i, str) and i for i in ids) and len(set(ids)) == 50,
         "expected distinct profile IDs")
    for profile in profiles:
        preferred, weights = read_oracle(profile)
        need(set(preferred) == set(weights) == set(domains), "incomplete profile dimensions")
        need(all(preferred[d] in domains[d] for d in DIMENSIONS), "unrecognized profile category")
        need(all(type(w) is int and w > 0 for w in weights.values()) and sum(weights.values()) == 1000,
             "invalid oracle weights")
    return seed, domains, profiles


def synthetic_corpus(domains, seed):
    tuples = list(product(*(domains[d] for d in DIMENSIONS)))
    rng = random.Random(seed)
    rng.shuffle(tuples)
    return {
        "schema": CORPUS_SCHEMA,
        "scope": "synthetic",
        "reference": "synthetic combination rehearsal",
        "jobs": [{"id": f"sim-job-{i:02}", "features": dict(zip(DIMENSIONS, values))}
                 for i, values in enumerate(tuples[:36], 1)],
    }


def validate_corpus(corpus, domains):
    need(corpus["schema"] == CORPUS_SCHEMA, "unsupported corpus schema")
    need(corpus["scope"] in ("synthetic", "external_labeled"), "declare corpus scope")
    need(isinstance(corpus["reference"], str) and corpus["reference"].strip(), "missing snapshot reference")
    jobs = corpus["jobs"]
    need(isinstance(jobs, list) and len(jobs) >= 3, "at least three jobs required")
    ids = []
    for job in jobs:
        identifier, features = job["id"], job["features"]
        need(isinstance(identifier, str) and identifier.strip(), "missing job ID")
        ids.append(identifier)
        need(set(features) == set(DIMENSIONS), "each job needs all dimensions, using null for unknown")
        need(all(features[d] is None or features[d] in domains[d] for d in DIMENSIONS), "unknown feature category")
        if corpus["scope"] == "external_labeled":
            # Require a reference for each declared feature, but reviewed
            # provenance is still not independently certified by this runner.
            need(isinstance(job.get("source"), str) and job["source"].startswith("https://"), "missing HTTPS job source")
            evidence = job.get("evidence", {})
            need(set(evidence) == {k for k, v in features.items() if v is not None}
                 and all(isinstance(v, str) and v.strip() for v in evidence.values()),
                 "every non-null external feature needs a per-dimension evidence reference")
    need(len(ids) == len(set(ids)), "duplicate job ID")
    return sorted(jobs, key=lambda x: x["id"])


def rehearse(raw_fixture, raw_corpus=None, *, pair_seed=401):
    seed, domains, profiles = validate_profiles(raw_fixture)
    if raw_corpus is None:
        raw_corpus = json.dumps(synthetic_corpus(domains, pair_seed), sort_keys=True).encode()
    corpus = json.loads(raw_corpus)
    jobs = validate_corpus(corpus, domains)
    candidates = list(combinations(range(len(jobs)), 2))
    rng = random.Random(pair_seed)
    pairs = rng.sample(candidates, min(PAIR_LIMIT, len(candidates)))
    # This pair list, the feature catalog and the oracle are evaluator-only.
    # Policies choose structured feature questions, never job pair questions.
    rows = []
    for profile in profiles:
        oracle = read_oracle(profile)
        gold_scores = [truth(oracle, job) for job in jobs]
        truth_signs = [(a, b, sign(gold_scores[a], gold_scores[b])) for a, b in pairs]
        eligible = [(a, b, label) for a, b, label in truth_signs if label != 0]
        arms = {}
        for arm in ARMS:
            belief = Belief(domains, {})
            curve, asked, trace = [], [], []
            for turn in range(ROUNDS):
                question = select_question(arm, turn, tuple(asked), belief)
                if question is not None:
                    asked.append(question)
                    reply = answer(oracle, question)
                    belief.update(question, reply)
                    trace.append(question.code())  # No synthetic answers in the question log.
                state = belief.snapshot()
                scores = [estimate(state, job, domains) for job in jobs]
                accuracy = fmean(
                    .5 if abs(scores[a] - scores[b]) < 1e-9 else sign(scores[a], scores[b]) == label
                    for a, b, label in eligible
                ) if eligible else None
                curve.append(accuracy)
            arms[arm] = {"accuracy": curve, "questions": trace}
        rows.append({"profile_id": profile["profile_id"], "oracle_ties": len(pairs) - len(eligible), "arms": arms})
    scorable = [row for row in rows if row["oracle_ties"] < len(pairs)]
    need(bool(scorable), "corpus has no scorable non-tied comparisons")
    summary = {}
    for arm in ARMS:
        curves = [p["arms"][arm]["accuracy"] for p in scorable]
        summary[arm] = {
            "rounds": [fmean(c[i] for c in curves) for i in range(ROUNDS)],
            "auc": fmean(auc(c) for c in curves),
            "actual_questions": sorted({len(p["arms"][arm]["questions"]) for p in rows}),
        }
    return {
        "schema": "karera-q1-key-free-rehearsal/v1",
        "evidence": "key-free simulator rehearsal; not the four-arm proposal benchmark or evidence about people",
        "profile_fixture_sha256": sha256(raw_fixture).hexdigest(),
        "profile_seed": seed,
        "pair_seed": pair_seed,
        "corpus_sha256": sha256(raw_corpus).hexdigest(),
        "corpus_reference": corpus["reference"],
        "corpus_scope": corpus["scope"],
        "job_count": len(jobs),
        "held_out_pairs_per_profile": len(pairs),
        "profile_count": len(rows),
        "profiles_without_non_tied_pairs": len(rows) - len(scorable),
        "oracle_ties_total": sum(row["oracle_ties"] for row in rows),
        "policies": summary,
        "profile_traces": rows,
    }


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--profiles", type=Path, required=True, help="synthetic v2 JSON fixture from PR #30")
    parser.add_argument("--corpus", type=Path, help="labeled job JSON; absent produces a synthetic catalog")
    parser.add_argument("--pair-seed", type=int, default=401)
    args = parser.parse_args()
    try:
        output = rehearse(args.profiles.read_bytes(), args.corpus.read_bytes() if args.corpus else None,
                          pair_seed=args.pair_seed)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        parser.exit(2, f"Cannot run Q1 rehearsal: {exc}\n")
    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
