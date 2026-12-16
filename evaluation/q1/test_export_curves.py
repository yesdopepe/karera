"""Offline exports. Fabricated prediction traces here exercise scoring mechanics only."""
from copy import deepcopy
import csv
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
import xml.etree.ElementTree as ET

from export_curves import TRACE, chart, export
from multiseed import REPORT
from scoring import ARCHETYPES, POLICIES, score
from test_scoring import demo_trace


def scorer_fixture():
    template = demo_trace()["seeds"][0]["profiles"][0]
    return {
        "schema": "karera-q1-trace/v1", "job_corpus_ref": "scorer fixture only",
        "job_corpus_sha256": "f" * 64, "freeform_model_revision": "fixture",
        "eig_candidate_model_revision": "fixture",
        "seeds": [{"seed": seed, "profile_fixture_sha256": str(seed) * 64,
                   "profiles": [dict(deepcopy(template), profile_id=f"{name}-{i}", archetype=name)
                                for name in sorted(ARCHETYPES) for i in range(10)]}
                  for seed in (1, 2)],
    }


class ExportCurves(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.out = Path(temp.name) / "bundle"
        self.trace = self.out.parent / "trace.json"

    def cli(self, *args):
        return subprocess.run([sys.executable, Path(__file__).with_name("export_curves.py"),
                               "--out", self.out, *args], capture_output=True, text=True)

    def test_pilot_figure_matches_frozen_grid_and_cannot_overwrite(self):
        raw = REPORT.read_bytes()
        report = json.loads(raw)
        expected = chart(report, sha256(raw).hexdigest())
        self.assertEqual(expected, REPORT.with_name("pilot-curves.v1.svg").read_bytes())
        export(report, self.out)
        self.assertEqual((self.out / "report.json").read_bytes(), raw)
        self.assertIn(b"No CV or LLM", expected)
        with self.assertRaisesRegex(ValueError, "new output directory"):
            export(report, self.out)

    def test_full_trace_cli_keeps_scope_deltas_and_denominators(self):
        self.trace.write_text(json.dumps(scorer_fixture()))
        proc = self.cli("trace", self.trace)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        raw = (self.out / "report.json").read_bytes()
        report = json.loads(raw)
        self.assertEqual(report["schema"], TRACE)
        self.assertEqual(report["trace_sha256"], sha256(self.trace.read_bytes()).hexdigest())
        sha = sha256(raw).hexdigest()
        with (self.out / "curves.csv").open(newline="") as source:
            rows = list(csv.DictReader(source))
        self.assertEqual(len(rows), 40)
        for policy in POLICIES:
            selected = [r for r in rows if r["policy"] == policy]
            self.assertEqual([int(r["round"]) for r in selected], list(range(1, 11)))
            for row in selected:
                self.assertEqual(row["report_sha256"], sha)
                self.assertEqual(row["evidence"], report["evidence"])
                self.assertEqual([row["profiles"], row["observations_per_round"],
                                  row["oracle_ties_excluded"]], ["100", "200", "100"])
                self.assertEqual(float(row["accuracy"]), 1.0 if policy == "eig_llm" else .75)
                for col in ("comparator_minus_policy_auc", "delta_ci95_low", "delta_ci95_high"):
                    self.assertEqual(row[col], "" if policy == "eig_llm" else "0.25")
        svg = ET.parse(self.out / "curves.svg")
        self.assertIn(sha, "".join(svg.getroot().itertext()))
        self.assertIn("unverified", "".join(svg.getroot().itertext()))
        self.assertEqual(len(svg.findall(".//{*}polyline")), 4)

    def test_shared_pairs_allow_distinct_gold_labels_and_empty_candidate_banks(self):
        trace = scorer_fixture()
        profile = trace["seeds"][-1]["profiles"][-1]
        profile["held_out_pairs"][0]["gold"] = 0
        profile["policies"]["static_cv"]["candidate_pairs"] = []
        self.assertEqual(score(trace, samples=200)["untied_pairs_scored"], 199)

    def test_rejects_drift_from_one_held_out_draw_before_export(self):
        for change in ("late profile", "late seed", "reordered", "reversed"):
            with self.subTest(change=change):
                self.out = self.trace.parent / change
                trace = scorer_fixture()
                run = trace["seeds"][0 if change == "late profile" else -1]
                held = run["profiles"][-1]["held_out_pairs"]
                if change in ("late profile", "late seed"):
                    # Earlier profiles exposed g/h. Alter a single profile or
                    # an entire seed; local intersection checks miss both.
                    changed = run["profiles"] if change == "late seed" else run["profiles"][-1:]
                    for profile in changed:
                        for policy in profile["policies"].values():
                            policy["candidate_pairs"] = []
                        profile["held_out_pairs"][-1].update(left="job-h", right="job-g")
                elif change == "reordered":
                    held.reverse()
                else:
                    held[0].update(left="job-b", right="job-a", gold=-1)
                self.trace.write_text(json.dumps(trace))
                proc = self.cli("trace", self.trace)
                self.assertEqual(proc.returncode, 2)
                self.assertIn("same ordered held-out pairs", proc.stderr)
                self.assertEqual(proc.stdout, "")
                self.assertFalse(self.out.exists())

    def test_invalid_sources_cannot_publish_or_fall_back_to_pilot(self):
        self.trace.write_text(json.dumps(demo_trace()))
        for mode in (("trace", self.trace),
                     ("paired", "--manifest", self.trace, "--selector", self.trace, "--candidates", self.trace)):
            with self.subTest(mode=mode):
                proc = self.cli(*mode)
                self.assertNotEqual(proc.returncode, 0)
                self.assertEqual(proc.stdout, "")
                self.assertFalse(self.out.exists())
