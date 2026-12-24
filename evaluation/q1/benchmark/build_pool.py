#!/usr/bin/env python3
"""Pick the fixed job pool from labels.json and split it by employer. No profile or policy is read here."""
from argparse import ArgumentParser
from collections import Counter
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "services" / "preference-service"))
from karera_preference.core import DIMENSIONS, DOMAINS  # noqa: E402

from model_cache import digest  # noqa: E402

HERE = Path(__file__).parent
LABELS = HERE / "labels.json"
POOL = HERE / "pool.json"
POOL_SIZE = 200
MIN_KNOWN = 4
EMPLOYER_CAP = 10


def order(job):
    return digest("karera-q1-pool-pick:" + job["id"])


def pick(jobs):
    """Repeatedly take the posting that adds most to the values seen least so far."""
    left = sorted((job for job in jobs if sum(v is not None for v in job["features"].values()) >= MIN_KNOWN), key=order)
    chosen, seen, employers = [], Counter(), Counter()
    while left and len(chosen) < POOL_SIZE:
        def gain(job):
            return sum(1 / (1 + seen[d, v]) for d, v in job["features"].items() if v is not None)
        best = max(left, key=gain)
        left.remove(best)
        if employers[best["employer"]] == EMPLOYER_CAP:
            continue
        employers[best["employer"]] += 1
        seen.update((d, v) for d, v in best["features"].items() if v is not None)
        chosen.append(best)
    return chosen


def split(jobs):
    """Whole employers go to 'development' or 'test', keeping every value balanced between the two."""
    groups = {}
    for job in jobs:
        groups.setdefault(job["employer"], []).append(job)
    sides = {"development": Counter(), "test": Counter()}
    place = {}
    for name in sorted(groups, key=lambda name: (-len(groups[name]), digest("karera-q1-split:" + name))):
        adds = Counter((d, v) for job in groups[name] for d, v in job["features"].items() if v is not None)
        adds["postings"] = len(groups[name])

        def imbalance(side):
            other = "test" if side == "development" else "development"
            return sum((sides[side][key] + adds[key] - sides[other][key]) ** 2 / (1 + sides[side][key] + sides[other][key] + adds[key])
                       for key in adds)
        side = min(sides, key=imbalance)
        sides[side].update(adds)
        place[name] = side
    return place


def build():
    labels = json.loads(LABELS.read_text(encoding="utf-8"))
    jobs = pick(labels["postings"])
    place = split(jobs)
    rows = [{**{key: job[key] for key in ("id", "employer", "url", "title", "text_sha256", "features", "evidence")},
             "part": place[job["employer"]]} for job in sorted(jobs, key=lambda job: job["id"])]
    coverage = {part: {d: dict(sorted(Counter(row["features"][d] or "unknown" for row in rows if row["part"] == part).items()))
                       for d in DIMENSIONS} for part in ("development", "test")}
    for part, table in coverage.items():
        missing = [f"{d}={v}" for d in DIMENSIONS for v in DOMAINS[d] if v not in table[d]]
        if missing:
            raise SystemExit(f"{part} part has no posting with {missing}")
    return {"schema": "karera-q1-pool/v2", "labels_sha256": digest(LABELS.read_bytes()), "label_source": labels["label_source"],
            "rule": f"at least {MIN_KNOWN} of 5 labels, at most {EMPLOYER_CAP} per employer, greedy balance over label values",
            "coverage": coverage, "jobs": rows}


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="compare with the committed pool instead of writing it")
    args = parser.parse_args()
    payload = (json.dumps(build(), ensure_ascii=False, indent=1) + "\n").encode("utf-8")
    if args.check:
        if POOL.read_bytes() != payload:
            raise SystemExit("pool.json differs from what labels.json produces")
        print("pool.json verified", digest(payload))
        return
    POOL.write_bytes(payload)
    pool = json.loads(payload)
    print(json.dumps(pool["coverage"], indent=1), len(pool["jobs"]), len({job["employer"] for job in pool["jobs"]}))


if __name__ == "__main__":
    main()
