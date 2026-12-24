"""Gold checks only; concrete policy outcomes or provider calls are not built here."""
from copy import deepcopy
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from freeze_oracle import COMMITMENT_SCHEMA, PRIVATE_SCHEMA, RECORD_SCHEMA, digest, prepare, verify_trace
from multiseed import REPORT
from public_labels import LABELS, serialize


class FreezeOracle(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.bundle = self.root / "frozen"
        self.trace_path = self.root / "trace.json"
        self.raw = LABELS.read_bytes()
        self.hash = digest(self.raw)

    def cli(self, *options):
        return subprocess.run([sys.executable, Path(__file__).with_name("freeze_oracle.py"), *options],
                              capture_output=True)

    def freeze(self, out=None, *, corpus=LABELS, pair_seed=701):
        return self.cli("freeze", "--corpus", corpus, "--corpus-sha256", digest(corpus.read_bytes()),
                        "--pair-seed", str(pair_seed), "--profile-seeds", "401", "402", "403",
                        "--out", out or self.bundle)

    def verify(self, commitment, *, record=None, corpus=LABELS, extra=()):
        return self.cli("verify", "--corpus", corpus, "--record", record or self.bundle / "record.json",
                        "--commitment-sha256", commitment, "--trace", self.trace_path, *extra)

    def demo_trace(self, gold):
        return {**deepcopy(gold), "schema": "karera-q1-trace/v1"}

    def install_trace(self, bundle=None):
        gold = json.loads(((bundle or self.bundle) / "gold.json").read_bytes())
        self.trace_path.write_text(json.dumps(self.demo_trace(gold), sort_keys=True))

    def assertRejected(self, result, typed_error):
        self.assertEqual(result.returncode, 2)
        self.assertIn(typed_error, result.stderr)
        self.assertNotIn(b"Traceback", result.stderr)
        self.assertEqual(result.stdout, b"")

    def test_pilot_gold_matches_existing_draw_without_public_seeds_or_oracle_hashes(self):
        result = self.freeze()
        self.assertEqual(result.returncode, 0, result.stderr)
        public = json.loads(result.stdout)
        record_bytes = (self.bundle / "record.json").read_bytes()
        summary = json.loads(record_bytes)
        baseline = json.loads(REPORT.read_bytes())
        self.assertEqual(public, {"schema": COMMITMENT_SCHEMA, "sha256": digest(record_bytes)})
        self.assertEqual(summary["schema"], RECORD_SCHEMA)
        self.assertEqual(summary["held_out_order_sha256"], baseline["held_out_sha256"]["701"])
        self.assertEqual(summary["profiles_sha256"], baseline["profile_fixture_sha256"])
        self.assertEqual(summary["held_out_pair_coverage"]["task_family"]["both_different"], 0)
        self.assertEqual(summary["held_out_pair_coverage"]["company_type"]["both_different"], 0)
        for count, run in zip(summary["by_profile_seed"], (r for r in baseline["runs"] if r["pair_seed"] == 701), strict=True):
            self.assertEqual((count["profile_seed"], count["profiles"], count["ties"]),
                             (run["profile_seed"], run["profiles"], run["oracle_ties"]))
            self.assertEqual(count["decisive_comparisons"] + count["ties"], 50 * 60)
        # Windows has no owner, group and other bits. There the folder's own access list applies.
        for path in (self.bundle, self.bundle / "gold.json", self.bundle / "record.json") if os.name == "posix" else ():
            self.assertEqual(path.stat().st_mode & (stat.S_IRWXG | stat.S_IRWXO), 0)
        gold = (self.bundle / "gold.json").read_bytes()
        self.assertEqual(json.loads(gold)["schema"], PRIVATE_SCHEMA)
        self.assertEqual(summary["evaluator_gold_sha256"], digest(gold))
        self.assertRejected(self.freeze(), b"File exists" if os.name == "posix" else b"file already exists")
        self.assertEqual((self.bundle / "record.json").read_bytes(), record_bytes)
        self.assertEqual((self.bundle / "gold.json").read_bytes(), gold)
        second = self.root / "another-freeze"
        self.assertNotEqual(self.freeze(second).stdout, result.stdout)
        self.assertEqual((second / "gold.json").read_bytes(), gold)

    def test_cli_requires_prior_commitment_and_checks_trace_gold_but_not_predictions(self):
        commitment = json.loads(self.freeze().stdout)["sha256"]
        self.install_trace()
        result = self.verify(commitment)
        self.assertEqual(result.returncode, 0, result.stderr)
        receipt = json.loads(result.stdout)
        self.assertEqual(receipt["commitment_sha256"], commitment)
        self.assertEqual(receipt["matched_trace_sha256"], digest(self.trace_path.read_bytes()))
        self.assertNotIn("policies", receipt)
        self.assertRejected(self.verify("0" * 64), b"previously published commitment")
        self.assertRejected(self.verify(commitment, extra=("--pair-seed", "702")), b"unrecognized arguments")
        trace = json.loads(self.trace_path.read_bytes())
        trace["seeds"][0]["profiles"][0]["held_out_pairs"][0]["gold"] = 2
        self.trace_path.write_bytes(serialize(trace))
        self.assertRejected(self.verify(commitment), b"held-out pair order or gold differs")

    def test_replacement_seed_corpus_and_inconsistent_record_are_rejected(self):
        prior = json.loads(self.freeze().stdout)["sha256"]
        replacement = self.root / "replacement"
        self.freeze(replacement, pair_seed=702)
        self.install_trace(replacement)
        self.assertRejected(self.verify(prior, record=replacement / "record.json"), b"previously published commitment")
        self.assertRejected(self.verify(prior), b"held-out pair order or gold differs")

        changed = self.root / "changed-corpus.json"
        changed.write_bytes(self.raw + b"\n")
        self.assertRejected(self.verify(prior, corpus=changed), b"declared SHA-256")

        record = json.loads((self.bundle / "record.json").read_bytes())
        record["pair_seed"] = 702
        forged = self.root / "tampered.json"
        forged.write_bytes(serialize(record))
        self.assertRejected(self.verify(digest(forged.read_bytes()), record=forged), b"regenerated evaluator record")

    def test_refuses_gold_type_substitutions_reordering_and_missing_fields(self):
        _, gold = prepare(self.raw, self.hash, 701, (401, 402))
        for change in ("order", "profile", "bool", "fixture hash", "missing seed", "corpus"):
            trace = self.demo_trace(gold)
            group = trace["seeds"][0]
            profile = group["profiles"][0]
            if change == "order":
                profile["held_out_pairs"].reverse()
            elif change == "profile":
                profile["profile_id"] = "other-profile"
            elif change == "bool":
                pair = next(pair for pair in profile["held_out_pairs"] if pair["gold"] != -1)
                pair["gold"] = bool(pair["gold"])
            elif change == "fixture hash":
                group["profile_fixture_sha256"] = "0" * 64
            elif change == "missing seed":
                trace["seeds"].pop()
            else:
                trace["job_corpus_sha256"] = "0" * 64
            with self.subTest(change=change), self.assertRaises(ValueError):
                verify_trace(trace, gold)

    def test_requires_evidence_mapping_shapes_without_raw_tracebacks(self):
        malformed = self.root / "malformed.json"
        for evidence in ([], ["#known"], "market", None):
            with self.subTest(evidence=evidence):
                corpus = json.loads(self.raw)
                corpus["jobs"][0]["evidence"] = evidence
                malformed.write_bytes(serialize(corpus))
                self.assertRejected(self.freeze(corpus=malformed), b"needs an evidence mapping object")
                self.assertFalse(self.bundle.exists())

    def test_requires_exact_corpus_bytes_external_snapshot_and_unique_seeds(self):
        with self.assertRaisesRegex(ValueError, "declared SHA-256"):
            prepare(self.raw + b"\n", self.hash, 701, (401, 402))
        with self.assertRaisesRegex(ValueError, "distinct integer profile seeds"):
            prepare(self.raw, self.hash, 701, (401, 401))
        altered = json.dumps({**json.loads(self.raw), "scope": "synthetic"}).encode()
        with self.assertRaisesRegex(ValueError, "no synthetic job stand-ins"):
            prepare(altered, digest(altered), 701, (401, 402))
