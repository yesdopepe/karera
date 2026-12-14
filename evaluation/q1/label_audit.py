#!/usr/bin/env python3
"""Exploratory Q1 documentation bias audit; never modifies the benchmark."""
from argparse import ArgumentParser
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path
from statistics import fmean
import sys

from generate_profiles import DIMENSIONS as DOMAINS, fixture_bytes
from multiseed import PAIR_SEEDS, PROFILE_SEEDS, REPORT
from public_labels import CAPTURE, LABELS, serialize, snapshot
from rehearsal import DIMENSIONS, read_oracle, sample_pairs, sign, truth, validate_corpus, validate_profiles
from scoring import need

AUDIT = Path(__file__).with_name("label-audit.v1.json")


def documentation_count(job):
    return sum(job["features"][d] is not None for d in DIMENSIONS)


def common_sign(oracle, left, right):
    preferred, weights = oracle
    a, b = left["features"], right["features"]
    delta = sum(weights[d] * ((a[d] == preferred[d]) - (b[d] == preferred[d]))
                for d in DIMENSIONS if a[d] is not None and b[d] is not None)
    return sign(delta, 0)


def pair_coverage(jobs, pairs):
    result = {}
    for d in DIMENSIONS:
        counts = Counter()
        for i, j in pairs:
            a, b = jobs[i]["features"][d], jobs[j]["features"][d]
            if a is None or b is None:
                counts["neither_known" if a is b else "one_known"] += 1
            else:
                counts["both_same" if a == b else "both_different"] += 1
        result[d] = {k: counts[k] for k in ("both_different", "both_same", "one_known", "neither_known")}
    return result


def transition(original, common):
    if not original:
        return "tie_resolved" if common else "still_tied"
    if not common:
        return "became_tie"
    return "same_winner" if original == common else "reversed"


def audit():
    baseline = json.loads(REPORT.read_bytes())
    raw = LABELS.read_bytes()
    need(raw == serialize(snapshot(CAPTURE.read_bytes())) and
         sha256(raw).hexdigest() == baseline["coverage"]["snapshot_sha256"], "snapshot changed")
    jobs = validate_corpus(json.loads(raw), DOMAINS)
    draws = {s: sample_pairs(jobs, s) for s in PAIR_SEEDS}
    hashes = {str(s): sha256(serialize([[jobs[a]["id"], jobs[b]["id"]] for a, b in pairs])).hexdigest()
              for s, pairs in draws.items()}
    need(hashes == baseline["held_out_sha256"], "different held-out draws")
    counts = [documentation_count(job) for job in jobs]
    totals = Counter()
    wins = Counter()
    profile_scores = defaultdict(list)
    runs = []
    for seed in PROFILE_SEEDS:
        raw_profiles = fixture_bytes(seed)
        need(sha256(raw_profiles).hexdigest() == baseline["profile_fixture_sha256"][str(seed)],
             "different profile fixture")
        _, _, profiles = validate_profiles(raw_profiles)
        for draw, pairs in draws.items():
            outcomes = Counter()
            for profile in profiles:
                oracle = read_oracle(profile)
                gold = [truth(oracle, job) for job in jobs]
                credits = []
                for i, j in pairs:
                    original = sign(gold[i], gold[j])
                    common = common_sign(oracle, jobs[i], jobs[j])
                    outcomes[transition(original, common)] += 1
                    if original:
                        predicted = sign(counts[i], counts[j])
                        wins[predicted * original] += 1
                        credits.append(0.5 if not predicted else float(predicted == original))
                if credits:
                    profile_scores[seed, profile["profile_id"]].append(fmean(credits))
            totals.update(outcomes)
            runs.append({"profile_seed": seed, "pair_seed": draw, "outcomes": dict(sorted(outcomes.items()))})
    eligible = sum(wins.values())
    need(eligible == baseline["scored_observations_per_round"] and
         sum(totals.values()) == baseline["profile_pair_observations"], "oracle count mismatch")
    union = sorted(set().union(*draws.values()))
    return {
        "schema": "karera-q1-label-audit/v1",
        "scope": "Post-hoc sensitivity only. Not a ranking policy, new gold standard or human validation.",
        "baseline_sha256": sha256(REPORT.read_bytes()).hexdigest(),
        "held_out_sha256": hashes,
        "profile_fixture_sha256": baseline["profile_fixture_sha256"],
        "draw_coverage": {str(s): pair_coverage(jobs, pairs) for s, pairs in draws.items()},
        "distinct_pairs": len(union),
        "distinct_pair_coverage": pair_coverage(jobs, union),
        "documentation_control": {
            "profiles_scored": len(profile_scores),
            "original_non_ties": eligible,
            "higher_count_won": wins[1], "lower_count_won": wins[-1], "equal_counts": wins[0],
            "macro_accuracy": fmean(fmean(v) for v in profile_scores.values()),
            "pooled_accuracy": (wins[1] + wins[0] / 2) / eligible,
        },
        "original_to_common_known": dict(sorted(totals.items())),
        "runs": runs,
    }


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--stdout", action="store_true")
    args = parser.parse_args()
    try:
        payload = serialize(audit())
        if args.check:
            need(AUDIT.read_bytes() == payload, "audit differs; review before regenerating")
            print("Verified", AUDIT.name, sha256(payload).hexdigest())
        else:
            sys.stdout.buffer.write(payload)
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.error(str(error))
