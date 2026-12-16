#!/usr/bin/env python3
"""Offline preflight for paired Q1 model trace imports. Never runs or scores a model."""
from argparse import ArgumentParser
from hashlib import sha256
import json
from pathlib import Path
import sys

import candidate_replay
from generate_profiles import DIMENSIONS, fixture_bytes
from multiseed import BOOTSTRAP_SEED, DRAWS, PAIR_SEEDS, PROFILE_SEEDS
from public_labels import CAPTURE, LABELS, serialize, snapshot
from rehearsal import sample_pairs, validate_corpus
from scoring import HASH, ROUNDS, need
from selector_replay import parse as parse_selector, resolve, unique_keys

MANIFEST_SCHEMA = "karera-q1-paired-model-manifest/v1"
REPORT_SCHEMA = "karera-q1-paired-readiness/v1"
ARMS = ("selector", "candidates")
HERE = Path(__file__).resolve().parent
PINNED = ("generate_profiles.py", "public_labels.py", "rehearsal.py", "multiseed.py",
          "scoring.py", "selector_replay.py", "candidate_replay.py",
          "../../services/preference-service/karera_preference/core.py")


def digest(raw):
    return sha256(raw).hexdigest()


def experiment_pins():
    capture = CAPTURE.read_bytes()
    labels = LABELS.read_bytes()
    corpus = snapshot(capture)
    need(labels == serialize(corpus), "labels differ from the frozen source and codebook")
    jobs = validate_corpus(corpus, DIMENSIONS)
    return {
        "capture_sha256": digest(capture),
        "labels_sha256": digest(labels),
        "profiles_sha256": {str(seed): digest(fixture_bytes(seed)) for seed in PROFILE_SEEDS},
        "pair_seeds": list(PAIR_SEEDS),
        "held_out_sha256": {str(seed): digest(serialize([[jobs[a]["id"], jobs[b]["id"]]
                                                       for a, b in sample_pairs(jobs, seed)]))
                            for seed in PAIR_SEEDS},
        "rounds": ROUNDS,
        "bootstrap": {"seed": BOOTSTRAP_SEED, "draws": DRAWS},
        "code_sha256": {name: digest((HERE / name).read_bytes()) for name in PINNED},
    }


def checked_replays(manifest_raw, selector_raw, candidate_raw):
    manifest = json.loads(manifest_raw, object_pairs_hook=unique_keys)
    need(isinstance(manifest, dict)
         and set(manifest) == {"schema", "experiment", "provider", "model_revision", "arms"}
         and manifest["schema"] == MANIFEST_SCHEMA, "expected a paired model manifest v1")
    need(json.dumps(manifest["experiment"], sort_keys=True) == json.dumps(experiment_pins(), sort_keys=True),
         "experiment pins differ")
    for key in ("provider", "model_revision"):
        val = manifest[key]
        need(isinstance(val, str) and bool(val.strip()), "declare provider and exact model revision")
    arms = manifest["arms"]
    need(isinstance(arms, dict) and set(arms) == set(ARMS), "declare both model arms")
    for arm in ARMS:
        spec = arms[arm]
        need(isinstance(spec, dict) and set(spec) == {"prompt_sha256", "decoding_sha256"}
             and all(isinstance(val, str) and HASH.fullmatch(val) for val in spec.values()),
             "declare both prompt and decoding settings digests for each arm")

    manifest_hash = digest(manifest_raw)
    replays = {}
    for arm, raw, parse, decide in (
        ("selector", selector_raw, parse_selector, None),
        ("candidates", candidate_raw, candidate_replay.parse, candidate_replay.select),
    ):
        meta, decisions = parse(raw)
        need(meta["origin"] == "model", f"{arm}: scripted controls are not model traces")
        need(meta["manifest_sha256"] == manifest_hash, f"{arm}: shared manifest digest differs")
        replay, outstanding = resolve(meta, decisions, decide=decide)
        need(not outstanding, f"{arm}: incomplete reachable trace")
        replays[arm] = replay

    report = {
        "schema": REPORT_SCHEMA,
        "status": "ready_for_offline_replay",
        "manifest_sha256": manifest_hash,
        "trace_sha256": {"selector": digest(selector_raw), "candidates": digest(candidate_raw)},
        "scope": "Operator declarations and structural completeness only; no inference, score, or provenance attestation.",
    }


    return report, replays


def preflight(manifest_raw, selector_raw, candidate_raw):
    return checked_replays(manifest_raw, selector_raw, candidate_raw)[0]


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--pins", action="store_true", help="emit current experiment pins only")
    parser.add_argument("--manifest", type=Path)
    parser.add_argument("--selector", type=Path)
    parser.add_argument("--candidates", type=Path)
    args = parser.parse_args()
    inputs = (args.manifest, args.selector, args.candidates)
    if not (args.pins and not any(inputs) or not args.pins and all(inputs)):
        parser.error("provide --pins alone or all of --manifest, --selector, and --candidates")
    try:
        result = experiment_pins() if args.pins else preflight(*(path.read_bytes() for path in inputs))
        sys.stdout.buffer.write(serialize(result))
    except (OSError, ValueError, RecursionError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
