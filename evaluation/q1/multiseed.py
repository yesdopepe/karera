#!/usr/bin/env python3
"""Cross independent profile and pair seeds on the pinned Q1 public metadata."""
from argparse import ArgumentParser
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path
from statistics import fmean
import sys

from generate_profiles import DIMENSIONS as DOMAINS, fixture_bytes
from public_labels import CAPTURE, LABELS, coverage, serialize, snapshot
from rehearsal import ARMS, REPLAY_ARM, DIMENSIONS, PAIR_LIMIT, rehearse, sample_pairs, validate_corpus
from scoring import ROUNDS, auc, need, paired_ci

PROFILE_SEEDS = (401, 402, 403)
PAIR_SEEDS = (701, 702, 703)
BOOTSTRAP_SEED = 901
DRAWS = 2000
REPORT = Path(__file__).with_name("multiseed.v1.json")


def profile_rows(runs, arms=ARMS):
    """Collapse repeat measurements within each synthetic profile before resampling."""
    groups = defaultdict(list)
    for run in runs:
        for trace in run["profile_traces"]:
            key = (run["profile_seed"], trace["profile_id"])
            groups[key].append(trace)
    rows, counts = [], Counter()
    for (seed, _), traces in groups.items():
        valid = [t for t in traces if t["arms"][ARMS[0]]["accuracy"][0] is not None]
        counts[len(valid)] += 1
        if not valid:
            continue
        curves = {arm: [fmean(t["arms"][arm]["accuracy"][i] for t in valid) for i in range(ROUNDS)]
                  for arm in arms}
        rows.append({"seed": seed, "archetype": valid[0]["archetype"], "curves": curves,
                     "auc": {arm: auc(curve) for arm, curve in curves.items()}})
    return rows, {str(n): counts[n] for n in sorted(counts)}


def split_board(jobs, board):
    """For this pinned capture only, IDs encode provider:employer:posting."""
    training, held = [], []
    for job in jobs:
        (held if job["id"].split(":")[1] == board else training).append(job)
    counts = {d: sum(j["features"][d] is not None for j in training) for d in DIMENSIONS}
    order = sorted(DIMENSIONS, key=counts.get, reverse=True)
    return counts, order, held


def coverage_probe(corpus, fixtures):
    """Post-hoc sensitivity check. Never use a fold's test metadata to rank questions."""
    folds = []
    jobs = corpus["jobs"]
    for board in sorted({job["id"].split(":")[1] for job in jobs}):
        counts, order, held = split_board(jobs, board)
        n_pairs = len(held) * (len(held) - 1) // 2
        need(n_pairs <= PAIR_LIMIT, "probe must score all within-board pairs")
        raw = serialize({**corpus, "jobs": held})
        runs = [rehearse(fixture, raw, pair_seed=PAIR_SEEDS[0], coverage_order=order)
                for fixture in fixtures.values()]
        traces = [t for run in runs for t in run["profile_traces"]]
        valid = [t for t in traces if t["oracle_ties"] < n_pairs]
        folds.append({
            "held_out_employer": board, "held_out_jobs": len(held), "pairs_per_profile": n_pairs,
            "training_jobs": len(jobs) - len(held), "training_known_counts": counts,
            "category_order": order, "profiles_scored": len(valid),
            "profiles_all_tied": len(traces) - len(valid),
            "oracle_ties_excluded": sum(t["oracle_ties"] for t in traces),
            "auc": {arm: fmean(auc(t["arms"][arm]["accuracy"]) for t in valid)
                    for arm in (*ARMS, "coverage_first")},
        })
    return {
        "evidence": "Exploratory post-hoc hypothesis from this same pilot; not independent validation.",
        "method": "Order categories by known counts on other employers, bank order for ties, then deterministic EIG.",
        "folds": folds,
    }


def run_grid(selector=None):
    arms = ARMS if selector is None else (*ARMS, REPLAY_ARM)
    corpus = snapshot(CAPTURE.read_bytes())
    raw = LABELS.read_bytes()
    need(raw == serialize(corpus), "labels differ from the frozen source and codebook")
    jobs = validate_corpus(corpus, DOMAINS)
    pairs = {seed: sample_pairs(jobs, seed) for seed in PAIR_SEEDS}
    union = set().union(*pairs.values())
    fixtures = {seed: fixture_bytes(seed) for seed in PROFILE_SEEDS}
    runs = [rehearse(fixture, raw, pair_seed=seed, selector=selector)
            for fixture in fixtures.values() for seed in PAIR_SEEDS]
    rows, histogram = profile_rows(runs, arms)
    total = sum(r["profile_count"] * r["held_out_pairs_per_profile"] for r in runs)
    ties = sum(r["oracle_ties_total"] for r in runs)
    policies = {}
    for arm in arms:
        traces = [t["arms"][arm] for r in runs for t in r["profile_traces"]]
        policies[arm] = {
            "questions_per_draw": sorted({len(t["questions"]) for t in traces}),
            "first_five_question_sequences": [list(seq) for seq in sorted({
                tuple(t["questions"][:5]) for t in traces if t["questions"]
            })],
            "rounds": [fmean(row["curves"][arm][i] for row in rows) for i in range(ROUNDS)],
            "auc": fmean(row["auc"][arm] for row in rows),
            "prediction_ties_by_round": [sum(t["prediction_ties"][i] for t in traces) for i in range(ROUNDS)],
        }
    report = {
        "schema": "karera-q1-key-free-grid/v1",
        "evidence": "Offline rehearsal only. No CV, LLM or human feedback; not the four-arm proposal benchmark.",
        "limitations": [
            corpus["limitations"],
            "Missing metadata cannot match the oracle. Better-documented jobs may be favored.",
            "Pair draws can overlap. Intervals condition on this corpus and these draws, not new jobs or people.",
        ],
        "corpus_reference": corpus["reference"],
        "coverage": coverage(corpus),
        "profile_fixture_sha256": {str(s): sha256(data).hexdigest() for s, data in fixtures.items()},
        "held_out_sha256": {str(s): sha256(serialize([[jobs[a]["id"], jobs[b]["id"]] for a, b in draw])).hexdigest()
                            for s, draw in pairs.items()},
        "distinct_pairs_sampled": len(union),
        "possible_pairs": len(jobs) * (len(jobs) - 1) // 2,
        "distinct_jobs_sampled": len({i for pair in union for i in pair}),
        "profiles_by_scorable_draw_count": histogram,
        "profiles_scored": len(rows),
        "profile_pair_observations": total,
        "oracle_ties_excluded": ties,
        "scored_observations_per_round": total - ties,
        "policies": policies,
        "bootstrap": {"seed": BOOTSTRAP_SEED, "draws": DRAWS, "strata": ["profile_seed", "archetype"]},
        "deterministic_information_gain_minus_baseline_auc": {
            arm: paired_ci(rows, arm, DRAWS, BOOTSTRAP_SEED, comparator="deterministic_information_gain")
            for arm in ("fixed_questions", "static_prior")
        },
        "exploratory_leave_one_employer_out": coverage_probe(corpus, fixtures),
        "runs": [{
            "profile_seed": r["profile_seed"], "pair_seed": r["pair_seed"],
            "profiles": r["profile_count"], "pairs_per_profile": r["held_out_pairs_per_profile"],
            "profiles_unscored": r["profiles_without_non_tied_pairs"], "oracle_ties": r["oracle_ties_total"],
            "auc": {arm: r["policies"][arm]["auc"] for arm in arms},
        } for r in runs],
    }
    if selector is not None:
        report["schema"] = "karera-q1-selector-grid/v1"
        report["evidence"] = "Offline selector replay on partial labels. Not the four-arm proposal benchmark."
        report["imported_selector_minus_baseline_auc"] = {
            arm: paired_ci(rows, arm, DRAWS, BOOTSTRAP_SEED, comparator=REPLAY_ARM) for arm in ARMS
        }
    return report


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check", action="store_true", help="verify the committed report byte-for-byte")
    mode.add_argument("--stdout", action="store_true", help="emit the JSON report")
    args = parser.parse_args()
    try:
        payload = serialize(run_grid())
        if args.check:
            need(REPORT.read_bytes() == payload, "rehearsal report differs; review before regenerating")
            print("Verified", REPORT.name, sha256(payload).hexdigest())
        else:
            sys.stdout.buffer.write(payload)
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.error(str(error))
