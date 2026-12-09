import inspect
import json
import unittest

from rehearsal import (
    ARMS, BANK, CATEGORY, CORPUS_SCHEMA, DIMENSIONS, FIXED, PRIORITY,
    Belief, Question, estimate, rehearse, select_question, synthetic_corpus,
    validate_corpus, validate_profiles,
)
from scoring import ARCHETYPES, ROUNDS


def fixture():
    domains = {d: ["a", "b", "c"] for d in DIMENSIONS}
    profiles = []
    for group, archetype in enumerate(sorted(ARCHETYPES)):
        for row in range(10):
            profiles.append({
                "profile_id": f"synthetic-{group}-{row}", "archetype": archetype,
                "oracle": {
                    "preferred": {d: ["a", "b", "c"][(row + i + group) % 3] for i, d in enumerate(DIMENSIONS)},
                    "weight_permille": {d: (100, 160, 200, 240, 300)[(i + group) % 5] for i, d in enumerate(DIMENSIONS)},
                },
            })
    return {
        "schema_version": "karera-q1-profiles/v2", "provenance": "fully_synthetic_no_personal_data",
        "seed": 401, "feature_values": domains, "profiles": profiles,
    }


def encoded(data):
    return json.dumps(data, sort_keys=True).encode()


class Rehearsal(unittest.TestCase):
    def setUp(self):
        self.data = fixture()
        self.domains = self.data["feature_values"]

    def test_expected_information_and_update(self):
        prior = Belief(self.domains, {})
        category, pair = Question(CATEGORY, DIMENSIONS[0]), Question(PRIORITY, *DIMENSIONS[:2])
        self.assertAlmostEqual(prior.expected_information(category), 1.5849625007)
        self.assertEqual(prior.expected_information(pair), 1)
        prior.update(pair, 0)
        self.assertEqual(prior.expected_information(pair), 1, "oracle ties must not become evidence")
        prior.update(pair, 1)
        self.assertEqual(prior.expected_information(pair), 0)
        self.assertGreater(prior.snapshot()[1][DIMENSIONS[0]], prior.snapshot()[1][DIMENSIONS[1]])
        prior.update(category, "b")
        self.assertEqual(prior.expected_information(category), 0)
        self.assertEqual(prior.snapshot()[0], {DIMENSIONS[0]: "b"})

    def test_policies_never_get_oracle_catalog_or_held_out_pairs(self):
        self.assertEqual(set(inspect.signature(select_question).parameters), {"arm", "turn", "asked", "belief"})
        self.assertEqual(len(set(FIXED)), ROUNDS)
        self.assertEqual(len(set(BANK)), 15)
        raw = encoded(self.data)
        result = rehearse(raw)
        self.assertEqual(result, rehearse(raw))
        self.assertEqual(result["policies"]["static_prior"]["rounds"], [0.5] * ROUNDS)
        self.assertEqual(result["policies"]["static_prior"]["actual_questions"], [0])
        for arm in ARMS[1:]:
            self.assertEqual(result["policies"][arm]["actual_questions"], [ROUNDS])
        bank_codes = {q.code() for q in BANK}
        for row in result["profile_traces"]:
            for arm, trace in row["arms"].items():
                log = trace["questions"]
                self.assertEqual(len(log), len(set(log)))
                self.assertLessEqual(set(log), bank_codes)
                self.assertEqual(len(trace["accuracy"]), ROUNDS)
        self.assertNotIn("weight_permille", json.dumps(result))
        self.assertNotIn("held_out_pair_ids", json.dumps(result))
        self.assertIn("not the four-arm", result["evidence"])

    def test_missing_field_is_neutral(self):
        dimension = DIMENSIONS[0]
        ready = {"features": {d: "a" for d in DIMENSIONS}}
        wrong = {"features": {d: ("b" if d == dimension else "a") for d in DIMENSIONS}}
        unknown = {"features": {d: (None if d == dimension else "a") for d in DIMENSIONS}}
        prior = Belief(self.domains, {dimension: "a"})
        scores = [estimate(prior.snapshot(), x, self.domains) for x in (wrong, unknown, ready)]
        self.assertLess(scores[0], scores[1])
        self.assertLess(scores[1], scores[2])

    def test_bad_profile_and_corpus_are_rejected(self):
        self.data["profiles"][0]["oracle"]["weight_permille"][DIMENSIONS[0]] = 0
        with self.assertRaisesRegex(ValueError, "oracle weights"):
            validate_profiles(encoded(self.data))
        corpus = synthetic_corpus(self.domains, 401)
        corpus["jobs"][1]["id"] = corpus["jobs"][0]["id"]
        with self.assertRaisesRegex(ValueError, "duplicate job ID"):
            validate_corpus(corpus, self.domains)

    def test_external_corpus_can_be_audited_but_is_not_certified(self):
        rows = [{"id": f"outside-{i}", "source": "https://example.invalid",
                 "features": {d: value for d in DIMENSIONS},
                 "evidence": {d: "test-only evidence" for d in DIMENSIONS}}
                for i, value in enumerate(("a", "b", "c"))]
        corpus = {"schema": CORPUS_SCHEMA, "scope": "external_labeled", "reference": "unit fixture only", "jobs": rows}
        report = rehearse(encoded(self.data), encoded(corpus))
        self.assertEqual(report["held_out_pairs_per_profile"], 3)
        self.assertEqual(report["corpus_scope"], "external_labeled")
        del rows[0]["evidence"][DIMENSIONS[0]]
        with self.assertRaisesRegex(ValueError, "per-dimension evidence"):
            validate_corpus(corpus, self.domains)


if __name__ == "__main__":
    unittest.main()
