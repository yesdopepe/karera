#!/usr/bin/env python3
"""Generate Karera's offline Q1 synthetic preference fixture (standard library only)."""

from argparse import ArgumentParser
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import sys

SCHEMA_VERSION = "karera-q1-profiles/v1"
CANONICAL_SEED = 401
FIXTURE = Path(__file__).with_name("profiles.v1.json")
DIMENSIONS = {
    "work_mode": ("remote", "hybrid", "on_site"),
    "task_family": ("data_engineering", "applied_ml", "backend", "analytics", "research"),
    "seniority": ("intern", "entry", "mid", "senior"),
    "location_market": ("turkiye", "europe", "global_remote"),
    "company_type": ("startup", "scaleup", "enterprise", "public_research"),
}
ARCHETYPES = {
    "work_mode_first": "work_mode",
    "task_first": "task_family",
    "level_first": "seniority",
    "market_first": "location_market",
    "organization_first": "company_type",
}
PROFILES_PER_ARCHETYPE = 10


def stable_draw(seed, profile_id, label):
    key = f"{SCHEMA_VERSION}|{seed}|{profile_id}|{label}"
    return int.from_bytes(sha256(key.encode("utf-8")).digest()[:8], "big")


def weights_for(seed, profile_id, priority):
    raw = {
        name: (42 if name == priority else 7) + stable_draw(seed, profile_id, f"weight:{name}") % 8
        for name in DIMENSIONS
    }
    total = sum(raw.values())
    units = {name: 1000 * weight // total for name, weight in raw.items()}
    # Largest-remainder allocation keeps the exact total version-independent.
    remainder_order = sorted(raw, key=lambda name: (-(1000 * raw[name] % total), name))
    for name in remainder_order[: 1000 - sum(units.values())]:
        units[name] += 1
    return units


def generate(seed):
    profiles = []
    for archetype, priority in ARCHETYPES.items():
        first_index = len(profiles) + 1
        for group_index in range(PROFILES_PER_ARCHETYPE):
            profile_id = f"synthetic-{first_index + group_index:03d}"
            preferred = {}
            for name, options in DIMENSIONS.items():
                # Balanced category coverage per group, with a stable seeded permutation.
                ranked = sorted(
                    options,
                    key=lambda option: (stable_draw(seed, archetype, f"{name}:{option}"), option),
                )
                preferred[name] = ranked[group_index % len(ranked)]
            profiles.append({
                "profile_id": profile_id,
                "archetype": archetype,
                "oracle": {
                    "preferred": preferred,
                    "weight_permille": weights_for(seed, profile_id, priority),
                },
            })
    result = {
        "schema_version": SCHEMA_VERSION,
        "seed": seed,
        "provenance": "fully_synthetic_no_personal_data",
        "feature_values": {name: list(options) for name, options in DIMENSIONS.items()},
        "profiles": profiles,
    }
    validate(result)
    return result


def validate(result):
    profiles = result["profiles"]
    if len(profiles) != 50 or len({entry["profile_id"] for entry in profiles}) != 50:
        raise ValueError("expected exactly 50 distinct profiles")
    counts = Counter(entry["archetype"] for entry in profiles)
    if counts != {name: PROFILES_PER_ARCHETYPE for name in ARCHETYPES}:
        raise ValueError("unexpected archetype balance")
    for entry in profiles:
        oracle = entry["oracle"]
        preferred, weights = oracle["preferred"], oracle["weight_permille"]
        if preferred.keys() != DIMENSIONS.keys() or weights.keys() != DIMENSIONS.keys():
            raise ValueError(f"{entry['profile_id']}: invalid feature set")
        if any(preferred[name] not in options for name, options in DIMENSIONS.items()):
            raise ValueError(f"{entry['profile_id']}: unknown category")
        if sum(weights.values()) != 1000 or any(type(weight) is not int or weight <= 0 for weight in weights.values()):
            raise ValueError(f"{entry['profile_id']}: weights must be positive integer permille summing to 1000")
        if max(weights, key=weights.get) != ARCHETYPES[entry["archetype"]]:
            raise ValueError(f"{entry['profile_id']}: priority weight does not match its archetype")
    for archetype in ARCHETYPES:
        group = [entry for entry in profiles if entry["archetype"] == archetype]
        for name, options in DIMENSIONS.items():
            counts = Counter(entry["oracle"]["preferred"][name] for entry in group)
            if set(counts) != set(options) or max(counts.values()) - min(counts.values()) > 1:
                raise ValueError(f"{archetype}: unbalanced categories for {name}")


def fixture_bytes(seed):
    return (json.dumps(generate(seed), ensure_ascii=True, indent=2) + "\n").encode("utf-8")


def main():
    parser = ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check", action="store_true", help="check canonical committed fixture byte-for-byte")
    mode.add_argument("--stdout", action="store_true", help="print generated JSON to stdout")
    parser.add_argument("--seed", type=int, default=CANONICAL_SEED)
    args = parser.parse_args()
    if args.check and args.seed != CANONICAL_SEED:
        parser.error("--check runs only against the canonical seed")
    expected = fixture_bytes(args.seed)
    if args.stdout:
        sys.stdout.buffer.write(expected)
        return
    try:
        actual = FIXTURE.read_bytes()
    except OSError as exc:
        raise SystemExit(f"Cannot read {FIXTURE.name}: {exc.strerror}") from exc
    if actual != expected:
        raise SystemExit(f"{FIXTURE.name}: does not match the canonical generator output")
    print(f"{FIXTURE.name}: 50 profiles verified; SHA-256 {sha256(actual).hexdigest()}")


if __name__ == "__main__":
    main()
