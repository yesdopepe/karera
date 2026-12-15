#!/usr/bin/env python3
"""Exchange closed-bank choices offline. Never send profiles or score partial traces."""
from argparse import ArgumentParser
from hashlib import sha256
import json
from pathlib import Path
import sys

from generate_profiles import fixture_bytes
from multiseed import PROFILE_SEEDS, run_grid
from public_labels import serialize
from rehearsal import BANK, FIXED, answer, read_oracle, validate_profiles
from scoring import HASH, ROUNDS, need

SCHEMA = "karera-q1-selections/v1"
QUESTIONS = {q.code(): q for q in BANK}


def unique_keys(items):
    result = dict(items)
    need(len(result) == len(items), "duplicate JSON key")
    return result


def parse(raw):
    trace = json.loads(raw, object_pairs_hook=unique_keys)
    need(isinstance(trace, dict) and set(trace) == {"schema", "origin", "manifest_sha256", "selections"}
         and trace["schema"] == SCHEMA, "expected a v1 selection trace only")
    origin, manifest = trace["origin"], trace["manifest_sha256"]
    need((origin == "scripted" and manifest is None) or
         (origin == "model" and isinstance(manifest, str) and HASH.fullmatch(manifest)),
         "declare scripted with null manifest or model with a pinned manifest digest")
    rows = trace.pop("selections")
    need(isinstance(rows, list), "selections must be a list")
    choices = {}
    for row in rows:
        need(isinstance(row, dict) and set(row) == {"request_sha256", "question_id"},
             "only request_sha256 and question_id accepted")
        key, code = row["request_sha256"], row["question_id"]
        need(isinstance(key, str) and HASH.fullmatch(key), "invalid request digest")
        need(key not in choices, "duplicate selection for one observation")
        need(isinstance(code, str) and code in QUESTIONS, "unknown question ID")
        choices[key] = QUESTIONS[code]
    return {"schema": SCHEMA, "origin": origin, "manifest_sha256": manifest}, choices


def request(history, provenance):
    asked = {code for code, _ in history}
    # Reconstruct only from bank IDs and evaluator answers to previous choices.
    payload = {"history": [{"question_id": code, "answer": reply} for code, reply in history],
               "remaining_ids": [code for code in QUESTIONS if code not in asked],
               "budget": ROUNDS}
    key = sha256(serialize([provenance, payload])).hexdigest()
    return key, payload


def resolve(provenance, choices, *, decide=None):
    """Build the reachable decision tree without reading jobs, pairs or scores."""
    pending, replay, used = {}, {}, set()
    for seed in PROFILE_SEEDS:
        _, _, profiles = validate_profiles(fixture_bytes(seed))
        for profile in profiles:
            oracle = read_oracle(profile)
            history = ()
            for _ in range(ROUNDS):
                if history not in replay:
                    key, payload = request(history, provenance)
                    if key not in choices:
                        pending[key] = payload
                        break
                    q = choices[key] if decide is None else decide(history, choices[key])
                    need(q.code() in payload["remaining_ids"], "repeated question")
                    used.add(key)
                    replay[history] = q
                q = replay[history]
                history += ((q.code(), answer(oracle, q)),)
    need(used == set(choices), "unreachable or stale selection")
    return replay, [{"request_sha256": k, "input": pending[k]} for k in sorted(pending)]


def exchange(raw, *, score=False):
    provenance, choices = parse(raw)
    replay, pending = resolve(provenance, choices)
    if not score:
        return {"requests": pending}
    need(not pending, "incomplete trace: supply every reachable selection before scoring")
    report = run_grid(selector=replay.__getitem__)
    report["selection_trace"] = {**provenance, "sha256": sha256(raw).hexdigest(),
                                 "distinct_decisions": len(choices)}
    report["evidence"] += (" Scripted control only; no model ran." if provenance["origin"] == "scripted"
                           else " Model provenance is supplied by the operator, not verified here.")
    return report


def scripted_control():
    """Positive control: the imported curve must exactly reproduce fixed_questions."""
    trace = {"schema": SCHEMA, "origin": "scripted", "manifest_sha256": None, "selections": []}
    for q in FIXED:
        batch = exchange(serialize(trace))["requests"]
        trace["selections"].extend({"request_sha256": r["request_sha256"], "question_id": q.code()}
                                   for r in batch)
    return trace


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--next", type=Path, help="emit outstanding requests, without scores")
    mode.add_argument("--score", type=Path, help="replay a complete trace on the pinned grid")
    mode.add_argument("--scripted-control", action="store_true", help="generate fixed-policy test choices only")
    args = parser.parse_args()
    try:
        result = scripted_control() if args.scripted_control else exchange(
            (args.next or args.score).read_bytes(), score=args.score is not None)
        sys.stdout.buffer.write(serialize(result))
    except (OSError, ValueError, RecursionError) as error:
        parser.error(str(error))
