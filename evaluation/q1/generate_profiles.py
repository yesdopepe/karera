#!/usr/bin/env python3
"""Generate Karera's offline Q1 synthetic preference fixture (standard library only)."""

from argparse import ArgumentParser
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import sys

SCHEMA_VERSION = "karera-q1-profiles/v2"
# Keep the v1 weight stream fixed to isolate changes to category assignment.
WEIGHT_DRAW_VERSION = "karera-q1-profiles/v1"
CANONICAL_SEED = 401
FIXTURE = Path(__file__).with_name("profiles.v2.json")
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
PAIR_COVERAGE = (("work_mode", "location_market"), ("seniority", "company_type"))
MAX_ASSIGNMENT_ATTEMPTS = 1024


def stable_draw(seed, profile_id, label, version=SCHEMA_VERSION):
    key = f"{version}|{seed}|{profile_id}|{label}"
    return int.from_bytes(sha256(key.encode("utf-8")).digest()[:8], "big")


def weights_for(seed, profile_id, priority):
    raw = {
        name: (42 if name == priority else 7) + (stable_draw(seed, profile_id, f"weight:{name}", WEIGHT_DRAW_VERSION) % 8)
        for name in DIMENSIONS
    }
    total = sum(raw.values())
    units = {name: 1000 * weight // total for name, weight in raw.items()}
    # Largest-remainder allocation keeps the exact total version-independent.
    remainder_order = sorted(raw, key=lambda name: (-(1000 * raw[name] % total), name))
    for name in remainder_order[: 1000 - sum(units.values())]:
        units[name] += 1
    return units


def balanced_column(seed, archetype, name, attempt=0):
    """Independently order balanced category slots for one feature."""
    options = DIMENSIONS[name]
    ranked = sorted(
        options,
        key=lambda option: (stable_draw(seed, archetype, f"extras:{name}:{option}"), option),
    )
    copies, extras = divmod(PROFILES_PER_ARCHETYPE, len(ranked))
    slots = ranked * copies + ranked[:extras]
    indexes = sorted(
        range(len(slots)),
        key=lambda index: (stable_draw(seed, archetype, f"slots:{name}:{attempt}:{index}"), index),
    )
    return [slots[index] for index in indexes]


def coverage_target(left, right):
    return min(PROFILES_PER_ARCHETYPE, len(DIMENSIONS[left]) * len(DIMENSIONS[right]))


def balanced_assignments(seed, archetype):
    columns = {name: balanced_column(seed, archetype, name) for name in DIMENSIONS}
    # Preserve margins and independently seeded ordering; condition only the second
    # column of each guarded pair to rule out deterministic cross-feature shortcuts.
    for left, right in PAIR_COVERAGE:
        for attempt in range(MAX_ASSIGNMENT_ATTEMPTS):
            candidate = columns[right] if attempt == 0 else balanced_column(seed, archetype, right, attempt)
            if len(set(zip(columns[left], candidate))) == coverage_target(left, right):
                columns[right] = candidate
                break
        else:
            raise ValueError(f"{archetype}: unable to satisfy coverage for {left} x {right} (seed {seed})")
    return columns


def generate(seed):
    profiles = []
    for archetype, priority in ARCHETYPES.items():
        first_index = len(profiles) + 1
        columns = balanced_assignments(seed, archetype)
        for group_index in range(PROFILES_PER_ARCHETYPE):
            profile_id = f"synthetic-{first_index + group_index:03d}"
            preferred = {name: values[group_index] for name, values in columns.items()}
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
    if result["schema_version"] != SCHEMA_VERSION:
        raise ValueError("unexpected fixture version")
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
        for left, right in PAIR_COVERAGE:
            pairs = {(entry["oracle"]["preferred"][left], entry["oracle"]["preferred"][right]) for entry in group}
            expected = coverage_target(left, right)
            if len(pairs) != expected:
                raise ValueError(f"{archetype}: expected {expected} distinct preference pairs for {left} x {right}")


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
