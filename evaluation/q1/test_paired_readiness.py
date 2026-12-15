"""Synthetic model-shaped tests check the importer, not underlying model provenance."""
from copy import deepcopy
import unittest

import candidate_replay
from paired_readiness import MANIFEST_SCHEMA, digest, experiment_pins, preflight
from public_labels import serialize
from rehearsal import FIXED
import selector_replay


class PairedReadiness(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.manifest = {"schema": MANIFEST_SCHEMA, "experiment": experiment_pins(),
                        "provider": "fixture-only", "model_revision": "no-model-v1",
                        "arms": {arm: {"prompt_sha256": digest(arm.encode()),
                                       "decoding_sha256": "f" * 64}
                                 for arm in ("selector", "candidates")}}
        cls.manifest_raw = serialize(cls.manifest)
        share = {"origin": "model", "manifest_sha256": digest(cls.manifest_raw)}
        cls.selector = {"schema": selector_replay.SCHEMA, **share, "selections": []}
        for question in FIXED:
            for request in selector_replay.exchange(serialize(cls.selector))["requests"]:
                cls.selector["selections"].append({"request_sha256": request["request_sha256"],
                                                   "question_id": question.code()})
        cls.candidates = {"schema": candidate_replay.SCHEMA, **share, "batches": []}
        while requests := candidate_replay.exchange(serialize(cls.candidates))["requests"]:
            for request in requests:
                cls.candidates["batches"].append({"request_sha256": request["request_sha256"],
                                                  "candidates": request["input"]["remaining_ids"][:6]})

    def test_two_complete_traces_qualified_without_scores(self):
        result = preflight(self.manifest_raw, serialize(self.selector), serialize(self.candidates))
        self.assertEqual(result["status"], "ready_for_offline_replay")
        self.assertEqual(set(result), {"schema", "status", "manifest_sha256", "trace_sha256", "scope"})
        self.assertIn("no inference, score, or provenance attestation", result["scope"])

    def test_partial_in_either_arm(self):
        for key, selector, candidates in (
            ("selector", dict(self.selector, selections=[]), self.candidates),
            ("candidates", self.selector, dict(self.candidates, batches=[])),
        ):
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, key + ": incomplete"):
                preflight(self.manifest_raw, serialize(selector), serialize(candidates))

    def test_scripted_and_manifest_mismatch(self):
        scripted = dict(self.selector, origin="scripted", manifest_sha256=None)
        with self.assertRaisesRegex(ValueError, "scripted controls"):
            preflight(self.manifest_raw, serialize(scripted), serialize(self.candidates))
        stale = dict(self.candidates, manifest_sha256="0" * 64)
        with self.assertRaisesRegex(ValueError, "candidates: shared manifest digest differs"):
            preflight(self.manifest_raw, serialize(self.selector), serialize(stale))

    def test_changed_experiment_and_missing_arm(self):
        manifest = deepcopy(self.manifest)
        manifest["experiment"]["pair_seeds"].reverse()
        with self.assertRaisesRegex(ValueError, "experiment pins differ"):
            preflight(serialize(manifest), serialize(self.selector), serialize(self.candidates))
        manifest = deepcopy(self.manifest)
        manifest["arms"].pop("candidates")
        with self.assertRaisesRegex(ValueError, "both model arms"):
            preflight(serialize(manifest), serialize(self.selector), serialize(self.candidates))

    def test_correct_manifest_with_unreachable_trace(self):
        trace = deepcopy(self.candidates)
        trace["batches"][-1]["request_sha256"] = "0" * 64
        with self.assertRaisesRegex(ValueError, "unreachable or stale selection"):
            preflight(self.manifest_raw, serialize(self.selector), serialize(trace))
