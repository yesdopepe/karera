#!/usr/bin/env python3
"""Validate structured candidate batches and replay EIG offline on the pinned Q1 grid."""
from argparse import ArgumentParser
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import sys

from multiseed import run_grid
from public_labels import serialize
from rehearsal import Belief, select_informative_question
from karera_preference.core import DOMAINS
from scoring import HASH, need
from selector_replay import QUESTIONS, resolve, unique_keys

SCHEMA = "karera-q1-candidate-batches/v1"
REPORT = "karera-q1-candidate-grid/v1"
MIN_CANDIDATES = 6
MAX_CANDIDATES = 8


def parse(raw):
    trace = json.loads(raw, object_pairs_hook=unique_keys)
    need(isinstance(trace, dict) and set(trace) == {"schema", "origin", "manifest_sha256", "batches"}
         and trace["schema"] == SCHEMA, "expected a v1 candidate batch trace only")
    origin, manifest = trace["origin"], trace["manifest_sha256"]
    need((origin == "scripted" and manifest is None) or
         (origin == "model" and isinstance(manifest, str) and HASH.fullmatch(manifest)),
         "declare scripted with null manifest or model with a pinned manifest digest")
    need(isinstance(trace["batches"], list), "batches must be a list")
    batches = {}
    for row in trace["batches"]:
        need(isinstance(row, dict) and set(row) == {"request_sha256", "candidates"},
             "only request_sha256 and candidates accepted")
        key, ids = row["request_sha256"], row["candidates"]
        need(isinstance(key, str) and HASH.fullmatch(key), "invalid request digest")
        need(key not in batches, "duplicate batch for one observation")
        need(isinstance(ids, list) and MIN_CANDIDATES <= len(ids) <= MAX_CANDIDATES,
             "expected six to eight candidate IDs")
        need(all(isinstance(code, str) and code in QUESTIONS for code in ids), "unknown question ID")
        need(len(set(ids)) == len(ids), "duplicate candidate question")
        batches[key] = tuple(QUESTIONS[code] for code in ids)
    return {"schema": SCHEMA, "origin": origin, "manifest_sha256": manifest}, batches


def select(history, offered):
    """Restore only earlier public observations, then use the service's exact EIG."""
    belief = Belief(DOMAINS, {})
    asked = tuple(QUESTIONS[code] for code, _ in history)
    for q, (_, reply) in zip(asked, history, strict=True):
        belief.update(q, reply)
    need(not set(offered).intersection(asked), "candidate was already asked")
    return select_informative_question(belief, offered, asked)


def exchange(raw, *, score=False):
    provenance, batches = parse(raw)
    replay, pending = resolve(provenance, batches, decide=select)
    if not score:
        for item in pending:
            # Limits are part of the versioned protocol; the digest continues
            # to bind schema, manifest and the exact question history.
            item["input"]["candidate_count"] = {
                "min": MIN_CANDIDATES,
                "max": min(MAX_CANDIDATES, len(item["input"]["remaining_ids"])),
            }
        return {"requests": pending}
    need(not pending, "incomplete trace: supply every reachable candidate batch before scoring")
    report = run_grid(selector=replay.__getitem__)
    report["schema"] = REPORT
    report["candidate_trace"] = {
        **provenance,
        "sha256": sha256(raw).hexdigest(),
        "distinct_decisions": len(batches),
        "batch_size_histogram": dict(sorted(Counter(map(len, batches.values())).items())),
    }
    report["evidence"] = (
        "Offline restricted-candidate EIG replay on partial public labels. Not the four-arm proposal benchmark. "
        + ("Scripted control only; no model ran."
           if provenance["origin"] == "scripted" else "Model provenance is supplied by the operator, not verified here.")
    )
    return report


def scripted_control():
    """Include the full-bank EIG winner to verify an exact known-equivalence case."""
    trace = {"schema": SCHEMA, "origin": "scripted", "manifest_sha256": None, "batches": []}
    while pending := exchange(serialize(trace))["requests"]:
        for item in pending:
            inp = item["input"]
            history = tuple((r["question_id"], r["answer"]) for r in inp["history"])
            remaining = [QUESTIONS[code] for code in inp["remaining_ids"]]
            winner = select(history, remaining)
            offered = [winner] + [q for q in remaining if q != winner][:MIN_CANDIDATES - 1]
            trace["batches"].append({"request_sha256": item["request_sha256"],
                                     "candidates": [q.code() for q in offered]})
    return trace


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--next", type=Path, help="emit outstanding requests without scores")
    mode.add_argument("--score", type=Path, help="replay a complete trace on the pinned grid")
    mode.add_argument("--scripted-control", action="store_true", help="generate known-equivalence test batches")
    args = parser.parse_args()
    try:
        result = scripted_control() if args.scripted_control else exchange(
            (args.next or args.score).read_bytes(), score=args.score is not None)
        sys.stdout.buffer.write(serialize(result))
    except (OSError, ValueError, RecursionError) as error:
        parser.error(str(error))
