#!/usr/bin/env python3
"""Prepare evaluator-only synthetic gold over a frozen external job label snapshot."""
from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
import json
import os
from secrets import token_hex
import sys

from generate_profiles import DIMENSIONS as DOMAINS, fixture_bytes
from label_audit import pair_coverage
from public_labels import serialize
from rehearsal import read_oracle, sample_pairs, sign, truth, validate_corpus, validate_profiles
from scoring import HASH, need
from selector_replay import unique_keys

PRIVATE_SCHEMA = "karera-q1-evaluator-gold/v1"
RECORD_SCHEMA = "karera-q1-private-oracle-record/v1"
COMMITMENT_SCHEMA = "karera-q1-oracle-commitment/v1"
RECEIPT_SCHEMA = "karera-q1-oracle-verification/v1"
HERE = Path(__file__).resolve().parent


def digest(raw):
    return sha256(raw).hexdigest()


def read_json(raw):
    return json.loads(raw, object_pairs_hook=unique_keys)


def prepare(corpus_bytes, corpus_sha256, pair_seed, profile_seeds):
    need(HASH.fullmatch(corpus_sha256) and digest(corpus_bytes) == corpus_sha256,
         "job corpus bytes do not match the declared SHA-256")
    need(type(pair_seed) is int, "pair seed must be an integer")
    need(len(profile_seeds) >= 2 and all(type(s) is int for s in profile_seeds)
         and len(set(profile_seeds)) == len(profile_seeds), "declare at least two distinct integer profile seeds")
    corpus = read_json(corpus_bytes)
    need(isinstance(corpus, dict) and corpus.get("scope") == "external_labeled",
         "declare an external labeled job snapshot; no synthetic job stand-ins")
    need(isinstance(corpus.get("jobs"), list) and all(isinstance(job, dict) for job in corpus["jobs"]),
         "expected an array of job objects")
    for job in corpus["jobs"]:
        need(isinstance(job.get("features"), dict), "every job needs a feature object")
        need(isinstance(job.get("evidence"), dict), "every external job needs an evidence mapping object")
    jobs = validate_corpus(corpus, DOMAINS)
    pairs = sample_pairs(jobs, pair_seed)
    job_pairs = [[jobs[a]["id"], jobs[b]["id"]] for a, b in pairs]
    groups, counts = [], []
    for seed in profile_seeds:
        raw = fixture_bytes(seed)
        _, _, profiles = validate_profiles(raw)
        rows = []
        zeros = ties = 0
        for profile in profiles:
            oracle = read_oracle(profile)
            utilities = [truth(oracle, job) for job in jobs]
            labels = [sign(utilities[a], utilities[b]) for a, b in pairs]
            ties += labels.count(0)
            zeros += not any(labels)
            rows.append({
                "profile_id": profile["profile_id"], "archetype": profile["archetype"],
                "held_out_pairs": [{"left": left, "right": right, "gold": label}
                                   for (left, right), label in zip(job_pairs, labels, strict=True)],
            })
        groups.append({"seed": seed, "profile_fixture_sha256": digest(raw), "profiles": rows})
        counts.append({"profile_seed": seed, "profiles": len(rows),
                       "profiles_without_decisive_pairs": zeros, "ties": ties,
                       "decisive_comparisons": len(rows) * len(pairs) - ties})

    gold = {"schema": PRIVATE_SCHEMA, "job_corpus_ref": corpus["reference"], "job_corpus_sha256": corpus_sha256,
            "pair_seed": pair_seed, "seeds": groups}
    summary = {
        "scope": ("Gold reproducibility checks only. External labels and source rights are operator-supplied, "
                  "not independently certified here. No policy results."),
        "gold_rule": "Sum synthetic profile weight on exact known feature matches. Equal utilities are ties.",
        "job_corpus_sha256": corpus_sha256,
        "pair_seed": pair_seed,
        "held_out_order_sha256": digest(serialize(job_pairs)),
        "evaluator_gold_sha256": digest(serialize(gold)),
        "profiles_sha256": {str(row["seed"]): row["profile_fixture_sha256"] for row in groups},
        "source_sha256": {name: digest((HERE / name).read_bytes())
                          for name in ("freeze_oracle.py", "generate_profiles.py", "rehearsal.py", "label_audit.py",
                                       "public_labels.py", "scoring.py", "selector_replay.py",
                                       "../../services/preference-service/karera_preference/core.py")},
        "jobs": len(jobs),
        "pairs_per_profile": len(pairs),
        "held_out_pair_coverage": pair_coverage(jobs, pairs),
        "by_profile_seed": counts,
    }
    return summary, gold


def stable_json(value):
    return json.dumps(value, sort_keys=True)


def verify_trace(trace, gold):
    need(isinstance(trace, dict) and trace.get("schema") == "karera-q1-trace/v1", "expected a full four-arm trace v1")
    for key in ("job_corpus_ref", "job_corpus_sha256"):
        need(trace[key] == gold[key], "trace corpus reference or digest differs from preregistration")
    traces, expected = trace["seeds"], gold["seeds"]
    need(isinstance(traces, list) and len(traces) == len(expected), "trace must contain the exact declared seed set")
    for provided, group in zip(traces, expected, strict=True):
        need(isinstance(provided, dict) and type(provided.get("seed")) is int and provided["seed"] == group["seed"] and
             provided["profile_fixture_sha256"] == group["profile_fixture_sha256"],
             "trace seed order or fixture digest differs from preregistration")
        need(isinstance(provided.get("profiles"), list) and len(provided["profiles"]) == len(group["profiles"]),
             "trace profile count differs from preregistration")
        for actual, pinned in zip(provided["profiles"], group["profiles"], strict=True):
            need(isinstance(actual, dict), "expected a trace profile object")
            projected = {key: actual.get(key) for key in pinned}
            need(stable_json(projected) == stable_json(pinned), "trace profile, held-out pair order or gold differs")


def make_record(nonce, summary):
    return {"schema": RECORD_SCHEMA, "nonce": nonce, **summary}


def write_private(path, raw):
    with open(path, "xb", opener=lambda name, flags: os.open(name, flags, 0o600)) as f:
        f.write(raw)


def freeze(corpus_bytes, corpus_sha256, pair_seed, profile_seeds, out):
    summary, gold = prepare(corpus_bytes, corpus_sha256, pair_seed, profile_seeds)
    record = serialize(make_record(token_hex(32), summary))
    # Exclusive creation: no existing directories, output symlinks or files are followed.
    # Return the commitment only after BOTH private files were written.
    out.mkdir(mode=0o700)
    write_private(out / "gold.json", serialize(gold))
    write_private(out / "record.json", record)
    return {"schema": COMMITMENT_SCHEMA, "sha256": digest(record)}


def verify_committed(corpus_bytes, record_bytes, commitment, trace_bytes):
    need(isinstance(commitment, str) and HASH.fullmatch(commitment) and digest(record_bytes) == commitment,
         "private record does not match the previously published commitment")
    record = read_json(record_bytes)
    need(isinstance(record, dict) and record.get("schema") == RECORD_SCHEMA and
         isinstance(record.get("nonce"), str) and HASH.fullmatch(record["nonce"]),
         "expected a versioned private oracle record with a nonce")
    seeds = record.get("by_profile_seed")
    need(isinstance(seeds, list) and all(isinstance(s, dict) and type(s.get("profile_seed")) is int for s in seeds),
         "invalid private profile seed records")
    summary, gold = prepare(corpus_bytes, record["job_corpus_sha256"], record["pair_seed"],
                            [s["profile_seed"] for s in seeds])
    need(stable_json(record) == stable_json(make_record(record["nonce"], summary)),
         "private record differs from the regenerated evaluator record")
    verify_trace(read_json(trace_bytes), gold)
    return {"schema": RECEIPT_SCHEMA, "commitment_sha256": commitment, "matched_trace_sha256": digest(trace_bytes),
            "scope": "Evaluator-only gold match; not a policy score or independent provenance attestation."}


def main():
    parser = ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="mode", required=True)
    freeze_parser = modes.add_parser("freeze", help="create new private gold/record; print only a salted commitment")
    freeze_parser.add_argument("--corpus", type=Path, required=True, help="reviewed external labeled job snapshot")
    freeze_parser.add_argument("--corpus-sha256", required=True, help="independently recorded digest of snapshot bytes")
    freeze_parser.add_argument("--pair-seed", type=int, required=True)
    freeze_parser.add_argument("--profile-seeds", type=int, nargs="+", required=True,
                               help="declare at least two; order is pinned")
    freeze_parser.add_argument("--out", type=Path, required=True, help="new evaluator-only directory")
    check = modes.add_parser("verify", help="confirm gold matches a previously committed private record, not score")
    check.add_argument("--corpus", type=Path, required=True, help="same external labeled snapshot")
    check.add_argument("--record", type=Path, required=True, help="private record.json from the prior freeze")
    check.add_argument("--commitment-sha256", required=True, help="SHA-256 saved independently before collection")
    check.add_argument("--trace", type=Path, required=True, help="submitted four-arm trace")
    args = parser.parse_args()
    try:
        corpus = args.corpus.read_bytes()
        if args.mode == "freeze":
            result = freeze(corpus, args.corpus_sha256, args.pair_seed, args.profile_seeds, args.out)
        else:
            result = verify_committed(corpus, args.record.read_bytes(), args.commitment_sha256, args.trace.read_bytes())
        sys.stdout.buffer.write(serialize(result))
    except (OSError, ValueError, TypeError, KeyError, IndexError, RecursionError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
