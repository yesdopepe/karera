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
from scoring import ARCHETYPES, POLICIES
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

    def test_invalid_sources_cannot_publish_or_fall_back_to_pilot(self):
        self.trace.write_text(json.dumps(demo_trace()))
        for mode in (("trace", self.trace),
                     ("paired", "--manifest", self.trace, "--selector", self.trace, "--candidates", self.trace)):
            with self.subTest(mode=mode):
                proc = self.cli(*mode)
                self.assertNotEqual(proc.returncode, 0)
                self.assertEqual(proc.stdout, "")
                self.assertFalse(self.out.exists())
