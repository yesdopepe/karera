#!/usr/bin/env python3
"""Compare complete paired Q1 traces on a synthetic-profile, partial-label grid."""
from argparse import ArgumentParser
from pathlib import Path
from statistics import fmean
import sys

from generate_profiles import fixture_bytes
from multiseed import BOOTSTRAP_SEED, DRAWS, PAIR_SEEDS, PROFILE_SEEDS, profile_rows
from paired_readiness import checked_replays, digest
from public_labels import LABELS, serialize
from rehearsal import ARMS, REPLAY_ARM, rehearse
from scoring import ROUNDS, need, paired_ci

SCHEMA = "karera-q1-paired-offline-report/v1"
SELECTOR = "restricted_selector"
CANDIDATES = "restricted_candidates_eig"
POLICIES = (*ARMS, SELECTOR, CANDIDATES)


def paired_run(fixture, corpus, pair_seed, replays):
    selected = rehearse(fixture, corpus, pair_seed=pair_seed,
                        selector=replays["selector"].__getitem__)
    candidates = rehearse(fixture, corpus, pair_seed=pair_seed,
                          selector=replays["candidates"].__getitem__)
    need({k: v for k, v in selected.items() if k not in ("profile_traces", "policies")} ==
         {k: v for k, v in candidates.items() if k not in ("profile_traces", "policies")},
         "paired runs disagree on grid or eligibility")
    rows = []
    for first, second in zip(selected["profile_traces"], candidates["profile_traces"], strict=True):
        need({k: v for k, v in first.items() if k != "arms"} ==
             {k: v for k, v in second.items() if k != "arms"} and
             all(first["arms"][arm] == second["arms"][arm] for arm in ARMS),
             "paired runs disagree on row identities, eligibility or baselines")
        rows.append({**first, "arms": {
            **{arm: first["arms"][arm] for arm in ARMS},
            SELECTOR: first["arms"][REPLAY_ARM],
            CANDIDATES: second["arms"][REPLAY_ARM],
        }})
    return {**selected, "profile_traces": rows}


def report(manifest_raw, selector_raw, candidate_raw):
    preflight, replays = checked_replays(manifest_raw, selector_raw, candidate_raw)
    corpus = LABELS.read_bytes()
    runs = [paired_run(fixture_bytes(ps), corpus, js, replays)
            for ps in PROFILE_SEEDS for js in PAIR_SEEDS]
    rows, draw_histogram = profile_rows(runs, POLICIES)
    pairs = sum(run["profile_count"] * run["held_out_pairs_per_profile"] for run in runs)
    excluded = sum(run["oracle_ties_total"] for run in runs)
    return {
        "schema": SCHEMA,
        "evidence": ("Offline replay on synthetic profiles and partial public labels. "
                     "Model provenance is operator-declared and unverified. "
                     "No inference was run; not the full proposal benchmark or evidence about people."),
        "preflight": preflight,
        "reporter_code_sha256": {name: digest(Path(__file__).with_name(name).read_bytes())
                                 for name in ("paired_report.py", "paired_readiness.py")},
        "profile_seeds": list(PROFILE_SEEDS),
        "pair_seeds": list(PAIR_SEEDS),
        "profiles_scored": len(rows),
        "profiles_by_scorable_draw_count": draw_histogram,
        "profile_pair_observations": pairs,
        "oracle_ties_excluded": excluded,
        "scored_observations_per_round": pairs - excluded,
        "bootstrap": {"seed": BOOTSTRAP_SEED, "draws": DRAWS, "strata": ["profile_seed", "archetype"],
                      "unit": "whole synthetic profile; average eligible repeated pair draws first"},
        "policies": {arm: {
            "rounds": [fmean(p["curves"][arm][i] for p in rows) for i in range(ROUNDS)],
            "round_10": fmean(p["curves"][arm][-1] for p in rows),
            "auc": fmean(p["auc"][arm] for p in rows),
        } for arm in POLICIES},
        "restricted_candidates_eig_minus_comparator_auc": {
            arm: paired_ci(rows, arm, DRAWS, BOOTSTRAP_SEED, comparator=CANDIDATES)
            for arm in (*ARMS, SELECTOR)
        },
        "limitations": [
            "Restricted question selection is not the proposal’s free-form model arm.",
            "Static prior is not a CV model. Deterministic EIG is an additional reference.",
            "Intervals condition on this partial corpus, label construction and these pair draws.",
        ],
    }


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--selector", type=Path, required=True)
    parser.add_argument("--candidates", type=Path, required=True)
    args = parser.parse_args()
    try:
        result = report(*(path.read_bytes() for path in (args.manifest, args.selector, args.candidates)))
        sys.stdout.buffer.write(serialize(result))
    except (OSError, ValueError, RecursionError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
