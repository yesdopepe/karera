import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).parent))
try:
    import numpy as np
except ImportError:
    np = None
if np is not None:
    import build_pool
    from elicitation import (BANK, COMBOS, CODES, DIMENSIONS, Settings, most_question, parse_question, value_question)
    from label_pool import squash, supported
    from model_cache import MissingResponse, ModelCache, request_body
    from policies import ModelProposes, ModelSelects, catalogue
    from simulate import Person, accuracy, generate, held_out, preference_model, run_policy

HERE = Path(__file__).parent


@unittest.skipIf(np is None, "numpy is needed for the benchmark")
class BenchmarkTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pool = json.loads((HERE / "pool.json").read_text(encoding="utf-8"))
        cls.parts = {name: [job for job in cls.pool["jobs"] if job["part"] == name] for name in ("development", "test")}
        cls.model = preference_model(Settings(), cls.parts["development"])

    def test_pool_parts_share_no_employer_and_cover_every_value(self):
        development, test = ({job["employer"] for job in self.parts[name]} for name in ("development", "test"))
        self.assertFalse(development & test)
        self.assertGreaterEqual(len(self.pool["jobs"]), 100)
        for part in self.parts.values():
            for dimension in DIMENSIONS:
                self.assertEqual({job["features"][dimension] for job in part} - {None}, set(CODES[dimension]))
        payload = (json.dumps(build_pool.build(), ensure_ascii=False, indent=1) + "\n").encode("utf-8")
        self.assertEqual(payload, build_pool.POOL.read_bytes())

    def test_label_needs_a_quote_from_the_posting(self):
        text = [squash("Location: Berlin. You will work three days a week in our office.")]
        self.assertEqual(supported({"value": "hybrid", "quote": "three days a week in our office"}, "work_mode", text)[0], "hybrid")
        self.assertIsNone(supported({"value": "remote", "quote": "work from anywhere"}, "work_mode", text)[0])
        self.assertIsNone(supported({"value": "remote", "quote": ""}, "work_mode", text)[0])

    def test_question_parser_rejects_what_it_cannot_understand(self):
        good = {"type": "tradeoff", "dimensions": [], "option_a": [{"dimension": "seniority", "value": "mid"}],
                "option_b": [{"dimension": "work_mode", "value": "remote"}]}
        swapped = {**good, "option_a": good["option_b"], "option_b": good["option_a"]}
        self.assertEqual(parse_question(good), parse_question(swapped))
        for bad in (None, {"type": "value", "dimensions": ["salary"]}, {"type": "value", "dimensions": ["seniority", "work_mode"]},
                    {"type": "most_important", "dimensions": ["seniority"]}, {**good, "option_b": good["option_a"]},
                    {**good, "option_a": [{"dimension": "seniority", "value": "remote"}]}):
            self.assertIsNone(parse_question(bad))

    def test_likelihoods_are_probabilities_and_updates_follow_answers(self):
        trade = parse_question({"type": "tradeoff", "option_a": [{"dimension": "seniority", "value": "mid"}],
                                "option_b": [{"dimension": "work_mode", "value": "remote"}]})
        for question in (*BANK, trade):
            np.testing.assert_allclose(self.model.likelihood(question).sum(-1), 1)
        after = self.model.update(self.model.prior, value_question("seniority"), "mid")
        belief = after.sum(0) @ (COMBOS[:, DIMENSIONS.index("seniority")] == CODES["seniority"]["mid"])
        self.assertAlmostEqual(belief, 1 - Settings().slip)
        after = self.model.update(self.model.prior, most_question(DIMENSIONS), "company_type")
        self.assertEqual(int(np.argmax(after.sum(1) @ self.model.weights)), DIMENSIONS.index("company_type"))

    def test_sampled_ranking_gain_agrees_with_the_exact_order_of_plain_questions(self):
        # With nothing known, a plain question is worth the share of reference pairs it can decide.
        left, right = self.model.reference
        questions = [value_question(d) for d in DIMENSIONS]
        exact = [np.mean([np.mean((left[:, i] == code) != (right[:, i] == code)) for code in range(len(CODES[d]))])
                 for i, d in enumerate(DIMENSIONS)]
        sampled = self.model.ranking_gain(self.model.prior, questions, measure="accuracy")
        self.assertEqual(int(np.argmax(sampled)), int(np.argmax(exact)))

    def test_ties_and_missing_labels_are_neutral(self):
        self.assertEqual(accuracy(np.array([1, 0, -1, 1]), np.array([1, 1, 1, 0])), 0.5)
        _, left, right = held_out(self.parts["test"], 1)
        self.assertTrue(((left < 0) == (right < 0)).all())

    def test_model_arms_never_see_the_test_part_or_the_person(self):
        class Recorder:
            bodies = []

            def many(self, bodies):
                self.bodies += bodies
                question = {"type": "value", "dimensions": ["seniority"], "option_a": [], "option_b": []}
                reply = json.dumps({"question": question, "candidates": [question] * 6})
                return [{"finish": "stop", "response": reply} for _ in bodies]

        people = [Person(profile, 7) for profile in generate(7)["profiles"][:3]]
        _, left, right = held_out(self.parts["test"], 7)
        for build in (lambda cache: ModelSelects(cache, self.parts["development"], 7),
                      lambda cache: ModelProposes(cache, self.parts["development"], 7, self.model.parameter_gain)):
            recorder = Recorder()
            policy = build(recorder)
            curves, histories = run_policy(policy, people, self.model, left, right)
            # The same reply every turn is used once; later turns are wasted, not replaced from the bank.
            self.assertTrue(all(history[0][0] and not any(q for q, _ in history[1:]) for history in histories))
            self.assertEqual({len(set(curve)) for curve in curves}, {1})
            for body in recorder.bodies:
                data = json.loads(body["messages"][1]["content"])
                self.assertLessEqual(set(data), {"dimensions", "catalogue", "questions_left", "history", "note"})
                self.assertEqual(data["catalogue"], catalogue(self.parts["development"]))

    def test_offline_cache_refuses_to_guess(self):
        cache = ModelCache(HERE / "cache" / "does-not-exist.jsonl.gz")
        with self.assertRaises(MissingResponse):
            cache.many([request_body("zai-org/GLM-5.3-Flash", "x", {}, {}, "y", 10)])


if __name__ == "__main__":
    unittest.main()
