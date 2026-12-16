#!/usr/bin/env python3
"""Score completed paired Q1 traces. Does not generate questions or model predictions."""
from argparse import ArgumentParser
from collections import Counter, defaultdict
import json
from pathlib import Path
import random
import re
from statistics import fmean

POLICIES = ("static_cv", "fixed_form", "freeform_llm", "eig_llm")
ROUNDS = 10
ARCHETYPES = {"work_mode_first", "task_first", "level_first", "market_first", "organization_first"}
HASH = re.compile(r"[a-f0-9]{64}")


def need(condition, message):
    if not condition:
        raise ValueError(message)


def pair_key(left, right):
    need(isinstance(left, str) and isinstance(right, str) and left and right and left != right,
         "expected two distinct nonempty job IDs")
    return tuple(sorted((left, right)))


def auc(curve):
    """Trapezoidal area from rounds 1 to 10, divided by 9."""
    return (fmean([(curve[i] + curve[i + 1]) / 2 for i in range(ROUNDS - 1)]))


def profile_scores(profile):
    held = profile["held_out_pairs"]
    need(isinstance(held, list) and held, "held-out pairs must not be empty")
    keys = [pair_key(row["left"], row["right"]) for row in held]
    need(len(keys) == len(set(keys)), "duplicate held-out pair, including reversed order")
    gold = [row["gold"] for row in held]
    need(all(type(value) is int and value in (-1, 0, 1) for value in gold), "invalid gold preference sign")
    eligible = [i for i, label in enumerate(gold) if label != 0]
    need(eligible, "profile has no untied held-out pairs")
    supplied = profile["policies"]
    need(set(supplied) == set(POLICIES), "expected the four proposal policies")
    curves, pred_ties = {}, {}
    for policy in POLICIES:
        value = supplied[policy]
        # Supply the union of job pairs considered or exposed to this policy at
        # any round, not just the ones ultimately shown.
        candidates = value["candidate_pairs"]
        need(isinstance(candidates, list) and
             all(isinstance(pair, list) and len(pair) == 2 for pair in candidates),
             "candidate pairs must be an array of two-ID arrays")
        bank = {pair_key(left, right) for left, right in candidates}
        need(not bank.intersection(keys), f"{policy}: candidate/held-out leakage")
        predictions = value["predictions"]
        need(len(predictions) == ROUNDS, f"{policy}: expected exactly ten rounds")
        curves[policy], pred_ties[policy] = [], []
        for pred in predictions:
            need(len(pred) == len(held) and all(type(x) is int and x in (-1, 0, 1) for x in pred),
                 f"{policy}: predictions must align with held-out job pairs")
            curves[policy].append(fmean(0.5 if pred[i] == 0 else float(pred[i] == gold[i]) for i in eligible))
            pred_ties[policy].append(sum(pred[i] == 0 for i in eligible))
    return curves, len(eligible), len(gold) - len(eligible), pred_ties


def paired_ci(rows, baseline, samples=2000, seed=401, *, comparator="eig_llm"):
    """Resample whole profiles within seed/archetype, retaining paired variants."""
    strata = defaultdict(list)
    for row in rows:
        strata[(row["seed"], row["archetype"])].append(row["auc"][comparator] - row["auc"][baseline])
    rng = random.Random(seed)
    distribution = sorted(fmean(x for group in strata.values() for x in rng.choices(group, k=len(group)))
                          for _ in range(samples))
    rounded = [distribution[int((samples - 1) * p)] for p in (0.025, 0.975)]
    return {"delta": fmean(x for group in strata.values() for x in group), "ci95": rounded}


def score(data, *, require_full=True, samples=2000):
    need(data["schema"] == "karera-q1-trace/v1", "unsupported scorer input schema")
    need(type(samples) is int and samples >= 200, "use at least 200 bootstrap draws")
    runs = data["seeds"]
    ids = [entry["seed"] for entry in runs]
    need(ids and len(ids) == len(set(ids)) and all(type(n) is int for n in ids), "expected unique integer seeds")
    if require_full:
        need(len(runs) >= 2, "final scored trace requires more than one seed")
        need(HASH.fullmatch(data.get("job_corpus_sha256", "")), "missing pinned corpus digest")
        need(bool(data.get("job_corpus_ref")) and bool(data.get("freeform_model_revision")) and
             bool(data.get("eig_candidate_model_revision")), "pin the job corpus and both LLM revisions")
    rows = []
    held_out_order = None
    for run in runs:
        profiles = run["profiles"]
        pids = [p["profile_id"] for p in profiles]
        need(pids and len(pids) == len(set(pids)), "expected unique profiles per seed")
        if require_full:
            need(Counter(p["archetype"] for p in profiles) == {a: 10 for a in ARCHETYPES},
                 "expected 50 profiles, balanced across the five #30 archetypes")
            need(HASH.fullmatch(run.get("profile_fixture_sha256", "")), "missing pinned profile fixture digest")
        for p in profiles:
            curves, pairs, ties, pred_ties = profile_scores(p)
            if require_full:
                # Gold varies by profile, but the evaluator draws one ordered
                # test bank. A per-profile leakage check alone misses drift.
                order = [(pair["left"], pair["right"]) for pair in p["held_out_pairs"]]
                if held_out_order is None:
                    held_out_order = order
                need(order == held_out_order, "all profiles and seeds must share the same ordered held-out pairs")
            rows.append({"seed": run["seed"], "id": p["profile_id"], "archetype": p["archetype"],
                         "curves": curves, "auc": {k: auc(curves[k]) for k in POLICIES},
                         "untied_pairs": pairs, "oracle_ties": ties, "prediction_ties": pred_ties})
    return {
        "evidence": "trace scoring mechanics only; corpus provenance and adapter behavior not certified",
        "seed_count": len(runs), "profile_count": len(rows),
        "oracle_pair_ties_excluded": sum(x["oracle_ties"] for x in rows),
        "untied_pairs_scored": sum(x["untied_pairs"] for x in rows),
        "policies": {k: {"rounds": [fmean(x["curves"][k][i] for x in rows) for i in range(ROUNDS)],
                         "round_10": fmean(x["curves"][k][-1] for x in rows),
                         "auc": fmean(x["auc"][k] for x in rows),
                         "prediction_ties_by_round": [sum(x["prediction_ties"][k][i] for x in rows) for i in range(ROUNDS)]}
                     for k in POLICIES},
        "eig_paired_profile_auc_delta": {k: paired_ci(rows, k, samples=samples) for k in POLICIES if k != "eig_llm"},
    }


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("trace", type=Path)
    args = parser.parse_args()
    print(json.dumps(score(json.loads(args.trace.read_text(encoding="utf-8"))), indent=2))
