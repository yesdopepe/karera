import json
import unittest

from public_labels import CAPTURE, LABELS, coverage, serialize, snapshot
from rehearsal import rehearse


class FrozenMetadataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = CAPTURE.read_bytes()
        cls.rows = json.loads(cls.raw)["jobs"]
        cls.data = snapshot(cls.raw)

    def test_pinned_input_and_reproducible_labels(self):
        self.assertEqual(LABELS.read_bytes(), serialize(self.data))
        with self.assertRaisesRegex(ValueError, "unreviewed capture"):
            snapshot(self.raw + b"\n")

    def test_no_missing_or_duplicate_ids_and_evidence_resolves_on_the_right_job(self):
        combined = self.data["jobs"] + self.data["excluded"]
        self.assertEqual(len(set(row["source"] for row in combined)), 24)
        self.assertCountEqual([row["id"] for row in combined], [row["id"] for row in self.rows])
        for item in combined:
            refs = item["evidence"]
            pointers = [refs] if isinstance(refs, str) else refs.values()
            for pointer in pointers:
                prefix, index, section, field = pointer.rsplit("/", 3)
                self.assertEqual(prefix, CAPTURE.name + "#/jobs")
                self.assertEqual(section, "metadata")
                row = self.rows[int(index)]
                self.assertEqual((row["id"], row["url"]), (item["id"], item["source"]))
                self.assertTrue(row[section][field])

    def test_coverage_and_conservative_abstentions(self):
        report = coverage(self.data)
        self.assertEqual((report["included"], report["excluded"], report["fully_labeled"]), (22, 2, 0))
        self.assertEqual({d: x["unknown"] for d, x in report["counts"].items()},
                         {"work_mode": 1, "task_family": 20, "seniority": 11,
                          "location_market": 6, "company_type": 22})
        self.assertEqual(report["counts"]["location_market"]["global_remote"], 0)
        by_id = {job["id"]: job["features"] for job in self.data["jobs"]}
        # Independent audit against the exact row order of the SHA-pinned export.
        def features(index):
            return by_id[self.rows[index]["id"]]

        self.assertNotIn(self.rows[12]["id"], by_id)  # training
        self.assertNotIn(self.rows[21]["id"], by_id)  # generic intake
        self.assertEqual(features(0)["work_mode"], "remote")
        self.assertIsNone(features(0)["location_market"])  # US-only remote
        self.assertEqual(features(3)["location_market"], "europe")
        self.assertIsNone(features(2)["work_mode"])  # city alone is not on-site
        self.assertEqual(features(2)["task_family"], "backend")
        self.assertEqual(features(2)["seniority"], "mid")
        self.assertIsNone(features(1)["task_family"])  # analytics engineering
        self.assertIsNone(features(23)["task_family"])  # data platform
        self.assertIsNone(features(7)["seniority"])  # senior staff
        self.assertEqual(features(8)["location_market"], "turkiye")
        self.assertEqual(features(8)["work_mode"], "remote")
        self.assertEqual(features(22)["work_mode"], "on_site")

    def test_offline_runner_accepts_exact_snapshot_and_reports_ties(self):
        result = rehearse(CAPTURE.with_name("profiles.v2.json").read_bytes(), LABELS.read_bytes(), pair_seed=401)
        self.assertEqual(result["job_count"], 22)
        self.assertEqual(result["corpus_sha256"], coverage(self.data)["snapshot_sha256"])
        self.assertGreater(result["oracle_ties_total"], 0)
        self.assertIn("not the four-arm", result["evidence"])
