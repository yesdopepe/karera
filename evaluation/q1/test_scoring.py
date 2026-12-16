import unittest
from scoring import POLICIES, score


def demo_trace():
    # Deliberately constructed scorer inputs, not policy outputs.
    return {"schema": "karera-q1-trace/v1", "seeds": [
        {"seed": 401, "profiles": [
            {"profile_id": "fake-profile", "archetype": "work_mode_first", "held_out_pairs": [
                {"left": "job-a", "right": "job-b", "gold": 1},
                {"left": "job-c", "right": "job-d", "gold": -1},
                {"left": "job-e", "right": "job-f", "gold": 0},
            ], "policies": {
                policy: {"candidate_pairs": [["job-g", "job-h"]],
                         "predictions": [[1, -1, 1] if policy == "eig_llm" else [1, 0, -1]] * 10}
                for policy in POLICIES
            }},
        ]},
    ]}


class ScoringTest(unittest.TestCase):
    def test_round_accuracy_area_ties_and_paired_sampling(self):
        output = score(demo_trace(), require_full=False, samples=200)
        self.assertEqual(output["untied_pairs_scored"], 2)
        self.assertEqual(output["oracle_pair_ties_excluded"], 1)
        self.assertEqual(output["policies"]["fixed_form"]["rounds"], [0.75] * 10)
        self.assertEqual(output["policies"]["fixed_form"]["prediction_ties_by_round"], [1] * 10)
        self.assertEqual(output["policies"]["eig_llm"]["auc"], 1)
        self.assertEqual(output["eig_paired_profile_auc_delta"]["freeform_llm"], {"delta": .25, "ci95": [.25, .25]})

    def test_detects_candidate_leak_in_reversed_orientation(self):
        trace = demo_trace()
        trace["seeds"][0]["profiles"][0]["policies"]["eig_llm"]["candidate_pairs"] = [["job-b", "job-a"]]
        with self.assertRaisesRegex(ValueError, "leakage"):
            score(trace, require_full=False, samples=200)

    def test_candidate_banks_are_arrays_of_pairs_not_strings_or_objects(self):
        for malformed in ("", {}, ["ab", "cd"], {"ab": ["x", "y"]}, [["a", "b"], "cd"]):
            trace = demo_trace()
            trace["seeds"][0]["profiles"][0]["policies"]["fixed_form"]["candidate_pairs"] = malformed
            with self.subTest(malformed=malformed), self.assertRaisesRegex(ValueError, "candidate pair"):
                score(trace, require_full=False, samples=200)

    def test_rejects_too_short_nonstudy_trace_by_default(self):
        with self.assertRaisesRegex(ValueError, "more than one seed"):
            score(demo_trace(), samples=200)
