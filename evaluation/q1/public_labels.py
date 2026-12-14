#!/usr/bin/env python3
"""Encode the pinned public metadata as partial Q1 rehearsal inputs, not benchmark gold."""
from argparse import ArgumentParser
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import sys

from generate_profiles import DIMENSIONS
from rehearsal import CORPUS_SCHEMA, validate_corpus

CAPTURE = Path(__file__).with_name("public-job-corpus.v1.json")
LABELS = CAPTURE.with_name("public-labels.v1.json")
CAPTURE_SHA256 = "bf12db6b9b22fb731b6b475e2277a86244eb4ef1bd67f27e3e871a071a2d18f9"
EXCLUSIONS = {
    "Commencis Cloud Camp 2027": "training program; internship status unclear despite Intern tag",
    "Join Midas - Talent & Culture": "general intake; no specific position in title",
}
MODES = {"remote": "remote", "hybrid": "hybrid", "onsite": "on_site"}
TURKIYE = {"Istanbul, Turkey", "İstanbul, Turkey", "Turkey"}
EUROPE = {"Remote Ireland", "Remote, France", "Remote, Germany", "Remote, Spain", "Remote, United Kingdom"}


def encode(metadata):
    """Fixed codebook for this reviewed capture, independent of app filters and profile outcomes."""
    features = dict.fromkeys(DIMENSIONS)
    sources = {}

    def record(dimension, value, field):
        features[dimension] = value
        sources[dimension] = field

    location = set((metadata["location"] or "").split("; "))
    mode = metadata["workplaceType"]
    if mode in MODES:
        record("work_mode", MODES[mode], "workplaceType")
    elif mode is None and all(place.startswith(("Remote ", "Remote,")) for place in location):
        record("work_mode", "remote", "location")
    if location <= TURKIYE:
        record("location_market", "turkiye", "location")
    elif location <= EUROPE:
        record("location_market", "europe", "location")

    title = metadata["title"]
    if "Backend Engineer" in title:
        record("task_family", "backend", "title")
    if title.startswith("Senior ") and not title.startswith("Senior Staff "):
        record("seniority", "senior", "title")
    elif title.startswith("Intermediate "):
        record("seniority", "mid", "title")
    elif title.startswith("New Grad "):
        record("seniority", "entry", "title")
    elif "Internship Program" in title:
        record("seniority", "intern", "title")
    return features, sources


def snapshot(raw):
    if sha256(raw).hexdigest() != CAPTURE_SHA256:
        raise ValueError("unreviewed capture: the frozen input digest changed")
    capture = json.loads(raw)
    jobs, excluded = [], []
    for index, item in enumerate(capture["jobs"]):
        pointer = f"{CAPTURE.name}#/jobs/{index}/metadata/"
        meta = item["metadata"]
        row = {"id": item["id"], "source": item["url"]}
        if meta["title"] in EXCLUSIONS:
            excluded.append({**row, "reason": EXCLUSIONS[meta["title"]], "evidence": pointer + "title"})
            continue
        features, fields = encode(meta)
        jobs.append({**row, "features": features, "evidence": {d: pointer + f for d, f in fields.items()}})
    result = {
        "schema": CORPUS_SCHEMA, "scope": "external_labeled",
        "reference": f"{CAPTURE.name} sha256:{CAPTURE_SHA256}; metadata codebook v1",
        "limitations": "Partial offline rehearsal only. No rights certification, applicant eligibility or independent human gold.",
        "excluded": excluded,
        "jobs": jobs,
    }
    validate_corpus(result, DIMENSIONS)
    return result


def serialize(data):
    return (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode()


def coverage(data):
    jobs = data["jobs"]
    counts = {}
    for dimension, vocabulary in DIMENSIONS.items():
        labels = Counter(job["features"][dimension] for job in jobs)
        counts[dimension] = {**{value: labels[value] for value in vocabulary}, "unknown": labels[None]}
    return {"included": len(jobs), "excluded": len(data["excluded"]), "counts": counts,
            "fully_labeled": sum(None not in job["features"].values() for job in jobs),
            "snapshot_sha256": sha256(serialize(data)).hexdigest()}


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check", action="store_true", help="verify exact regeneration and report coverage")
    mode.add_argument("--stdout", action="store_true", help="emit the labeled snapshot")
    args = parser.parse_args()
    try:
        data = snapshot(CAPTURE.read_bytes())
        payload = serialize(data)
        if args.check:
            if LABELS.read_bytes() != payload:
                parser.error("snapshot differs from the frozen source and codebook")
            print(json.dumps(coverage(data), indent=2))
        else:
            sys.stdout.buffer.write(payload)
    except (OSError, ValueError) as error:
        parser.error(str(error))
