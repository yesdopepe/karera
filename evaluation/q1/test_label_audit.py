from itertools import product
import json
import unittest

from label_audit import AUDIT, audit, common_sign, documentation_count, pair_coverage, transition
from multiseed import PAIR_SEEDS, PROFILE_SEEDS, REPORT
from public_labels import serialize
from rehearsal import DIMENSIONS, sign, truth


def job(**features):
    return {"features": {**dict.fromkeys(DIMENSIONS), **features}}


class LabelAudit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = audit()
        cls.baseline = json.loads(REPORT.read_bytes())

    def test_exact_grid_and_every_transition_counted(self):
        report = self.report
        self.assertEqual(serialize(report), AUDIT.read_bytes())
        for field in ("profile_fixture_sha256", "held_out_sha256"):
            self.assertEqual(report[field], self.baseline[field])
        self.assertEqual([(r["profile_seed"], r["pair_seed"]) for r in report["runs"]],
                         list(product(PROFILE_SEEDS, PAIR_SEEDS)))
        for run, baseline in zip(report["runs"], self.baseline["runs"], strict=True):
            outcomes = run["outcomes"]
            self.assertEqual(sum(outcomes.values()), baseline["profiles"] * baseline["pairs_per_profile"])
            self.assertEqual(outcomes["still_tied"] + outcomes.get("tie_resolved", 0), baseline["oracle_ties"])
        totals = report["original_to_common_known"]
        for key in totals:
            self.assertEqual(totals[key], sum(r["outcomes"].get(key, 0) for r in report["runs"]))
        control = report["documentation_control"]
        self.assertEqual(control["profiles_scored"], self.baseline["profiles_scored"])
        self.assertEqual(control["original_non_ties"], self.baseline["scored_observations_per_round"])
        self.assertEqual(control["original_non_ties"], sum(control[k] for k in
                         ("higher_count_won", "lower_count_won", "equal_counts")))
        self.assertAlmostEqual(control["pooled_accuracy"],
                               (control["higher_count_won"] + control["equal_counts"] / 2) / control["original_non_ties"])
        self.assertAlmostEqual(control["macro_accuracy"], 0.6767178955240927)

    def test_contrasts_not_merely_available_labels(self):
        report = self.report
        self.assertEqual(report["distinct_pairs"], self.baseline["distinct_pairs_sampled"])
        for draw in report["draw_coverage"].values():
            self.assertTrue(all(sum(row.values()) == 60 for row in draw.values()))
        self.assertTrue(all(sum(row.values()) == 138 for row in report["distinct_pair_coverage"].values()))
        jobs = [job(), job(), job(work_mode="remote"), job(work_mode="remote"), job(work_mode="hybrid")]
        self.assertEqual(pair_coverage(jobs, [(0, 1), (0, 2), (2, 3), (3, 4)])["work_mode"],
                         {"both_different": 1, "both_same": 1, "one_known": 1, "neither_known": 1})

    def test_one_sided_match_can_reverse_or_disappear(self):
        left = job(work_mode="remote", seniority="mid")
        right = job(seniority="entry")
        self.assertEqual(documentation_count(left), 2)
        self.assertEqual(documentation_count(right), 1)
        oracle = (dict.fromkeys(DIMENSIONS, "entry") | {"work_mode": "remote"},
                  dict.fromkeys(DIMENSIONS, 100) | {"work_mode": 600})
        original = sign(truth(oracle, left), truth(oracle, right))
        self.assertEqual(original, 1)
        self.assertEqual(common_sign(oracle, left, right), -1)
        self.assertEqual(common_sign(oracle, right, left), 1)
        self.assertEqual(common_sign(oracle, left, job()), 0)
        self.assertEqual(transition(1, -1), "reversed")
        self.assertEqual(transition(-1, 0), "became_tie")
        self.assertEqual(transition(0, -1), "tie_resolved")
