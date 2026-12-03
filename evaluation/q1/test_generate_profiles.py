"""Regression checks for the reproducible Q1 simulation inputs."""

from copy import deepcopy
from collections import Counter
import unittest

from generate_profiles import (
    ARCHETYPES,
    CANONICAL_SEED,
    DIMENSIONS,
    FIXTURE,
    PAIR_COVERAGE,
    PROFILES_PER_ARCHETYPE,
    coverage_target,
    fixture_bytes,
    generate,
    validate,
)


class FixtureTests(unittest.TestCase):
    def test_committed_canonical_bytes(self):
        self.assertEqual(FIXTURE.read_bytes(), fixture_bytes(CANONICAL_SEED))

    def test_alternate_seed_is_repeatable_but_changes_assignments(self):
        seed = CANONICAL_SEED + 1
        self.assertEqual(fixture_bytes(seed), fixture_bytes(seed))
        current = [row["oracle"]["preferred"] for row in generate(seed)["profiles"]]
        canonical = [row["oracle"]["preferred"] for row in generate(CANONICAL_SEED)["profiles"]]
        self.assertNotEqual(current, canonical)

    def test_balanced_margins_and_joint_coverage(self):
        for seed in (CANONICAL_SEED, -1, 0, 1, 97, 402, 9999):
            for archetype in ARCHETYPES:
                with self.subTest(seed=seed, archetype=archetype):
                    group = [row["oracle"]["preferred"] for row in generate(seed)["profiles"]
                             if row["archetype"] == archetype]
                    self.assertEqual(len(group), PROFILES_PER_ARCHETYPE)
                    for feature, values in DIMENSIONS.items():
                        counts = Counter(item[feature] for item in group)
                        self.assertEqual(set(counts), set(values))
                        self.assertLessEqual(max(counts.values()) - min(counts.values()), 1)
                    for left, right in PAIR_COVERAGE:
                        self.assertEqual(len({(item[left], item[right]) for item in group}),
                                         coverage_target(left, right))

    def test_rejects_balanced_but_coupled_pairs(self):
        fixture = generate(CANONICAL_SEED)
        for left, right in PAIR_COVERAGE:
            with self.subTest(pair=(left, right)):
                result = deepcopy(fixture)
                # Pair each value with one value from the equally sized right domain.
                # This preserves marginal balance but has the old cross-feature shortcut.
                mapping = dict(zip(DIMENSIONS[left], DIMENSIONS[right]))
                for row in result["profiles"]:
                    chosen = row["oracle"]["preferred"]
                    chosen[right] = mapping[chosen[left]]
                with self.assertRaisesRegex(ValueError, f"distinct preference pairs for {left} x {right}"):
                    validate(result)


if __name__ == "__main__":
    unittest.main()
