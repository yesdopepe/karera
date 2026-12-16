"""The inputs below are synthetic model-shaped fixtures, not model outputs."""
import csv
from io import StringIO
import json
import unittest
import xml.etree.ElementTree as ET

from export_curves import chart, round_csv
from multiseed import REPORT
from paired_report import CANDIDATES, SCHEMA, SELECTOR, report
from public_labels import serialize
import test_paired_readiness as fixture


class PairedReport(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        source = fixture.PairedReadiness
        source.setUpClass()
        cls.manifest = source.manifest_raw
        cls.selector = source.selector
        cls.candidates = source.candidates

    def test_complete_trace_pair_uses_the_frozen_grid(self):
        result = report(self.manifest, serialize(self.selector), serialize(self.candidates))
        baseline = json.loads(REPORT.read_bytes())
        self.assertEqual(result["schema"], SCHEMA)
        self.assertIn("synthetic profiles", result["evidence"])
        self.assertIn("unverified", result["evidence"])
        self.assertIn("No inference was run", result["evidence"])
        for field in ("profile_pair_observations", "scored_observations_per_round",
                      "oracle_ties_excluded", "profiles_scored", "profiles_by_scorable_draw_count"):
            self.assertEqual(result[field], baseline[field])
        for policy, summary in baseline["policies"].items():
            expected = {k: summary[k] for k in ("rounds", "auc")}
            self.assertEqual(result["policies"][policy], {**expected, "round_10": expected["rounds"][-1]})
        # This selector fixture deliberately asks exactly the existing fixed questions.
        self.assertEqual(result["policies"][SELECTOR], result["policies"]["fixed_questions"])
        deltas = result["restricted_candidates_eig_minus_comparator_auc"]
        self.assertEqual(deltas[SELECTOR], deltas["fixed_questions"])
        self.assertAlmostEqual(deltas[SELECTOR]["delta"],
                               result["policies"][CANDIDATES]["auc"] - result["policies"][SELECTOR]["auc"])
        self.assertEqual(len(deltas[SELECTOR]["ci95"]), 2)
        self.assertNotIn("profile_traces", result)

        rows = list(csv.DictReader(StringIO(round_csv(result, "a" * 64).decode())))
        self.assertEqual(len(rows), 50)
        selector = next(r for r in rows if r["policy"] == SELECTOR)
        self.assertEqual(selector["comparator"], CANDIDATES)
        self.assertEqual(float(selector["comparator_minus_policy_auc"]), deltas[SELECTOR]["delta"])
        plot = ET.fromstring(chart(result, "a" * 64))
        self.assertIn("Model use unverified", "".join(plot.itertext()))
        self.assertEqual(len(plot.findall(".//{*}polyline")), 5)

    def test_missing_batch_refuses_to_emit_partial_report(self):
        with self.assertRaisesRegex(ValueError, "candidates: incomplete"):
            report(self.manifest, serialize(self.selector), serialize(dict(self.candidates, batches=[])))
