from itertools import product
import json
import unittest

from multiseed import PAIR_SEEDS, PROFILE_SEEDS, REPORT, profile_rows, run_grid, split_board
from public_labels import LABELS, serialize
from generate_profiles import fixture_bytes
from rehearsal import ARMS, DIMENSIONS, PAIR_LIMIT, rehearse, sample_pairs
from scoring import ROUNDS, auc


class CrossedSeeds(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = run_grid()

    def test_exact_frozen_report_and_independent_axes(self):
        report = self.report
        self.assertEqual(serialize(report), REPORT.read_bytes())
        self.assertEqual([(r["profile_seed"], r["pair_seed"]) for r in report["runs"]],
                         list(product(PROFILE_SEEDS, PAIR_SEEDS)))
        self.assertEqual(len(set(report["profile_fixture_sha256"].values())), 3)
        self.assertEqual(len(set(report["held_out_sha256"].values())), 3)
        jobs = sorted(json.loads(LABELS.read_bytes())["jobs"], key=lambda j: j["id"])
        draws = [sample_pairs(jobs, seed) for seed in PAIR_SEEDS]
        for draw in draws:
            self.assertEqual(len({tuple(sorted(pair)) for pair in draw}), PAIR_LIMIT)
            self.assertTrue(all(i < j for i, j in draw))
        self.assertEqual(len(set().union(*draws)), report["distinct_pairs_sampled"])
        self.assertEqual(set(report["policies"]), set(ARMS))
        self.assertNotIn("weight_permille", json.dumps(report))

    def test_ties_and_profile_level_aggregation(self):
        report = self.report
        self.assertEqual(report["profiles_scored"], 150)
        self.assertEqual(report["profiles_by_scorable_draw_count"], {"3": 150})
        self.assertEqual(report["profile_pair_observations"], 150 * 3 * PAIR_LIMIT)
        eligible = report["profile_pair_observations"] - sum(r["oracle_ties"] for r in report["runs"])
        self.assertEqual(report["scored_observations_per_round"], eligible)
        arms = report["policies"]
        self.assertEqual(arms["static_prior"]["prediction_ties_by_round"], [eligible] * ROUNDS)
        self.assertEqual(arms["static_prior"]["rounds"], [.5] * ROUNDS)
        for policy in arms.values():
            self.assertAlmostEqual(auc(policy["rounds"]), policy["auc"])
            self.assertTrue(all(0 <= n <= eligible for n in policy["prediction_ties_by_round"]))
        for baseline, stats in report["deterministic_information_gain_minus_baseline_auc"].items():
            self.assertAlmostEqual(stats["delta"], arms["deterministic_information_gain"]["auc"] - arms[baseline]["auc"])

    def test_profile_id_reuse_and_all_tied_draws(self):
        def run(seed, score):
            return {"profile_seed": seed, "profile_traces": [{
                "profile_id": "same-id", "archetype": "market_first",
                "arms": {arm: {"accuracy": [score] * ROUNDS} for arm in ARMS},
            }]}

        rows, histogram = profile_rows([run(1, .25), run(1, .75), run(1, None), run(2, 1), run(3, None)])
        self.assertEqual(histogram, {"0": 1, "1": 1, "2": 1})
        self.assertEqual([(r["seed"], r["auc"]["fixed_questions"]) for r in rows], [(1, .5), (2, 1)])

    def test_held_out_metadata_cannot_affect_category_order(self):
        jobs = json.loads(LABELS.read_bytes())["jobs"]
        probe = self.report["exploratory_leave_one_employer_out"]
        self.assertIn("post-hoc", probe["evidence"])
        self.assertEqual(len(probe["folds"]), 3)
        seen = set()
        for fold in probe["folds"]:
            board = fold["held_out_employer"]
            counts, order, held = split_board(jobs, board)
            self.assertEqual(fold["profiles_scored"] + fold["profiles_all_tied"], 150)
            self.assertEqual(fold["pairs_per_profile"], len(held) * (len(held) - 1) // 2)
            self.assertTrue(all(j["id"].split(":")[1] == board for j in held))
            seen.update(j["id"] for j in held)
            changed = [dict(j, features={}) if j in held else j for j in jobs]
            self.assertEqual(split_board(changed, board)[:2], (counts, order))
            self.assertEqual(order, sorted(DIMENSIONS, key=counts.get, reverse=True))
        self.assertEqual(seen, {j["id"] for j in jobs})

    def test_probe_only_changes_category_order(self):
        order = list(reversed(DIMENSIONS))
        fixture = fixture_bytes(401)
        with self.assertRaisesRegex(ValueError, "permutation"):
            rehearse(fixture, coverage_order=order[:-1])
        probe = rehearse(fixture, LABELS.read_bytes(), coverage_order=order)
        for trace in probe["profile_traces"]:
            eig = trace["arms"]["deterministic_information_gain"]
            extra = trace["arms"]["coverage_first"]
            self.assertEqual(extra["questions"][:5], ["category:" + d for d in order])
            self.assertEqual(extra["questions"][5:], eig["questions"][5:])
            self.assertEqual(extra["accuracy"][4:], eig["accuracy"][4:])
