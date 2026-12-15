#!/usr/bin/env python3
"""Measure Q1 policy sensitivity to the metadata oracle, offline."""
from argparse import ArgumentParser
import csv
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
from statistics import fmean
import sys

from generate_profiles import fixture_bytes, DIMENSIONS as DOMAINS
from label_audit import AUDIT, common_sign
from multiseed import ARMS, BOOTSTRAP_SEED, DRAWS, PAIR_SEEDS, PROFILE_SEEDS, REPORT, profile_rows
from public_labels import CAPTURE, LABELS, serialize, snapshot
from rehearsal import rehearse, sample_pairs, validate_corpus
from scoring import ROUNDS, need, paired_ci

ARTIFACT = Path(__file__).with_name("shared-label-replay.v1.json")
CSV = ARTIFACT.with_suffix(".csv")
EIG = "deterministic_information_gain"
FIXED = "fixed_questions"


def original_intersection(oracle, a, b, original):
    return original if common_sign(oracle, a, b) else 0


def common_intersection(oracle, a, b, original):
    return common_sign(oracle, a, b) if original else 0


def common_all(oracle, a, b, _original):
    return common_sign(oracle, a, b)


def measure(fixtures, raw, label):
    runs = [rehearse(fixture, raw, pair_seed=seed, audit_label=label)
            for fixture in fixtures.values() for seed in PAIR_SEEDS]
    rows, histogram = profile_rows(runs)
    return {
        "observations_per_round": sum(x["held_out_pairs_per_profile"] * x["profile_count"] -
                                      x["oracle_ties_total"] for x in runs),
        "profiles_scored": len(rows),
        "profiles_by_scorable_draw_count": histogram,
        "policies": {
            arm: {"rounds": [fmean(row["curves"][arm][i] for row in rows) for i in range(ROUNDS)],
                  "auc": fmean(row["auc"][arm] for row in rows)}
            for arm in ARMS
        },
        "eig_minus_fixed_auc": paired_ci(rows, FIXED, DRAWS, BOOTSTRAP_SEED, comparator=EIG),
    }


def replay():
    baseline_bytes = REPORT.read_bytes()
    baseline = json.loads(baseline_bytes)
    audit_bytes = AUDIT.read_bytes()
    audit = json.loads(audit_bytes)
    raw = LABELS.read_bytes()
    need(sha256(baseline_bytes).hexdigest() == audit["baseline_sha256"], "different frozen baseline")
    need(raw == serialize(snapshot(CAPTURE.read_bytes())) and
         sha256(raw).hexdigest() == baseline["coverage"]["snapshot_sha256"], "different frozen labels")
    jobs = validate_corpus(json.loads(raw), DOMAINS)
    pairs = {str(seed): sha256(serialize([[jobs[a]["id"], jobs[b]["id"]]
             for a, b in sample_pairs(jobs, seed)])).hexdigest() for seed in PAIR_SEEDS}
    need(pairs == baseline["held_out_sha256"] == audit["held_out_sha256"], "different pair draws")
    fixtures = {seed: fixture_bytes(seed) for seed in PROFILE_SEEDS}
    need({str(seed): sha256(data).hexdigest() for seed, data in fixtures.items()} ==
         baseline["profile_fixture_sha256"] == audit["profile_fixture_sha256"], "different profiles")

    original = measure(fixtures, raw, original_intersection)
    common = measure(fixtures, raw, common_intersection)
    all_shared = measure(fixtures, raw, common_all)
    totals = audit["original_to_common_known"]
    intersection_n = totals["same_winner"] + totals["reversed"]
    need(original["observations_per_round"] == common["observations_per_round"] == intersection_n and
         original["profiles_by_scorable_draw_count"] == common["profiles_by_scorable_draw_count"],
         "intersection drift")
    need(all_shared["observations_per_round"] == intersection_n + totals["tie_resolved"],
         "shared-label count drift")
    return {
        "schema": "karera-q1-shared-label-replay/v1",
        "scope": "Post-hoc synthetic sensitivity on the frozen partial labels, not a final Q1 result.",
        "limitations": [
            "Policies are unchanged. Masking applies only to the oracle, not to predictions.",
            "Original and shared intersection curves score identical pairs and profiles.",
            "Shared-all adds originally tied comparisons resolved by the shared oracle.",
            "Intervals resample existing synthetic profiles, not new people, jobs, or employers.",
            "Neither oracle establishes human preferences; task and company type remain untested.",
        ],
        "baseline_sha256": sha256(baseline_bytes).hexdigest(),
        "audit_sha256": sha256(audit_bytes).hexdigest(),
        "held_out_sha256": pairs,
        "original_ties_now_decisive": totals["tie_resolved"],
        "original_and_shared_decisive_with_reversed_label": totals["reversed"],
        "bootstrap": {"seed": BOOTSTRAP_SEED, "draws": DRAWS, "strata": ["profile_seed", "archetype"]},
        "scenarios": {"original_intersection": original, "shared_intersection": common, "shared_all": all_shared},
    }


def curves_csv(report):
    target = StringIO(newline="")
    writer = csv.writer(target, lineterminator="\n")
    writer.writerow(("scenario", "policy", "round", "accuracy", "profiles_scored", "observations_per_round"))
    for name, scenario in sorted(report["scenarios"].items()):
        for policy, values in sorted(scenario["policies"].items()):
            for i, accuracy in enumerate(values["rounds"], start=1):
                writer.writerow((name, policy, i, format(accuracy, ".12f"),
                                 scenario["profiles_scored"], scenario["observations_per_round"]))
    return target.getvalue().encode("utf-8")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--stdout", choices=("json", "csv"))
    args = parser.parse_args()
    try:
        result = replay()
        report, curves = serialize(result), curves_csv(result)
        if args.check:
            need(ARTIFACT.read_bytes() == report and CSV.read_bytes() == curves,
                 "shared-label replay differs; review before regenerating")
            print("Verified", ARTIFACT.name, sha256(report).hexdigest(), CSV.name, sha256(curves).hexdigest())
        else:
            sys.stdout.buffer.write(report if args.stdout == "json" else curves)
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.error(str(error))
