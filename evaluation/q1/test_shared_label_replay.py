import csv
from io import StringIO
import json
import unittest

from generate_profiles import fixture_bytes
from rehearsal import rehearse, DIMENSIONS
from public_labels import LABELS
from shared_label_replay import (ARTIFACT, curves_csv, original_intersection, common_intersection,
                                 common_all, replay)


class SharedLabelReplayTests(unittest.TestCase):
    def test_shared_mask_can_drop_or_reverse_labels(self):
        a = {"features": {d: None for d in DIMENSIONS}}
        b = {"features": {d: None for d in DIMENSIONS}}
        first, second = DIMENSIONS[:2]
        oracle = ({d: "preferred" for d in DIMENSIONS}, {d: 1 if d == second else 10 for d in DIMENSIONS})
        a["features"][first] = b["features"][second] = "preferred"
        a["features"][second] = "other"

        self.assertEqual(original_intersection(oracle, a, b, 1), 1)
        self.assertEqual(common_intersection(oracle, a, b, 1), -1)
        self.assertEqual(common_intersection(oracle, a, b, 0), 0)
        self.assertEqual(common_all(oracle, a, b, 0), -1)

        b["features"][second] = None
        self.assertEqual(original_intersection(oracle, a, b, 1), 0)
        self.assertEqual(common_all(oracle, a, b, 1), 0)

    def test_rescoring_does_not_change_questions(self):
        fixture, raw = fixture_bytes(401), LABELS.read_bytes()
        original = rehearse(fixture, raw, pair_seed=701)
        shared = rehearse(fixture, raw, pair_seed=701, audit_label=common_all)
        def question_traces(report):
            return [(p["profile_id"], [t["questions"] for t in p["arms"].values()])
                    for p in report["profile_traces"]]
        self.assertEqual(question_traces(original), question_traces(shared))
        self.assertGreater(shared["oracle_ties_total"], original["oracle_ties_total"])

    def test_frozen_reports_and_csv(self):
        saved = json.loads(ARTIFACT.read_bytes())
        self.assertEqual(replay(), saved)
        rows = list(csv.DictReader(StringIO(curves_csv(saved).decode())))
        self.assertEqual(len(rows), 90)
        self.assertEqual(len({(r["scenario"], r["policy"], r["round"]) for r in rows}), 90)
        self.assertTrue(all(0 <= float(r["accuracy"]) <= 1 for r in rows))


if __name__ == "__main__":
    unittest.main()
