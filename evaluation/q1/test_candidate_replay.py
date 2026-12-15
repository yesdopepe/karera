import json
import unittest

from candidate_replay import REPORT, SCHEMA, exchange, parse, scripted_control, select
from multiseed import REPORT as FROZEN_GRID
from public_labels import serialize
from rehearsal import ARMS, REPLAY_ARM
from scoring import score
from selector_replay import QUESTIONS


def trace():
    return {"schema": SCHEMA, "origin": "scripted", "manifest_sha256": None, "batches": []}


class CandidateReplay(unittest.TestCase):
    def setUp(self):
        self.trace = trace()
        self.initial = exchange(serialize(self.trace))["requests"][0]
        self.row = {"request_sha256": self.initial["request_sha256"], "candidates": list(QUESTIONS)[:6]}

    def test_exposes_only_closed_bank_and_prior_answers(self):
        self.assertEqual(set(self.initial), {"request_sha256", "input"})
        self.assertEqual(self.initial["input"], {
            "history": [], "remaining_ids": list(QUESTIONS), "budget": 10,
            "candidate_count": {"min": 6, "max": 8},
        })
        self.trace["batches"].append(self.row)
        pending = exchange(serialize(self.trace))["requests"]
        self.assertEqual(len(pending), 5)  # task_family categories from the highest-information question
        for req in pending:
            inp = req["input"]
            self.assertEqual(set(inp), {"history", "remaining_ids", "budget", "candidate_count"})
            self.assertEqual(inp["history"][0]["question_id"], "category:task_family")
            self.assertNotIn("category:task_family", inp["remaining_ids"])

    def test_uses_real_eig_and_not_first_or_global_out_of_batch(self):
        codes = list(QUESTIONS)
        batch = [QUESTIONS[c] for c in codes[:6]]
        self.assertEqual(select((), batch).code(), "category:task_family")
        self.assertEqual(select((), tuple(reversed(batch))).code(), "category:task_family")
        priorities = [QUESTIONS[c] for c in codes[5:11]]
        self.assertEqual(select((), tuple(reversed(priorities))), priorities[0])
        self.assertNotEqual(select((), priorities), select((), tuple(QUESTIONS.values())))

    def test_rejects_malformed_unreachable_and_already_asked(self):
        for rows, pattern in [
            ([self.row, self.row], "duplicate batch"),
            ([dict(self.row, request_sha256="f" * 64)], "unreachable"),
            ([dict(self.row, candidates=self.row["candidates"][:5])], "six to eight"),
            ([dict(self.row, candidates=list(QUESTIONS)[:9])], "six to eight"),
            ([dict(self.row, candidates=[self.row["candidates"][0]] * 6)], "duplicate candidate"),
            ([dict(self.row, candidates=[*self.row["candidates"][:5], False])], "unknown question"),
            ([dict(self.row, candidates=[*self.row["candidates"][:5], "category:salary"])], "unknown question"),
            ([dict(self.row, chosen_id="category:task_family")], "only request_sha256"),
        ]:
            with self.subTest(pattern=pattern), self.assertRaisesRegex(ValueError, pattern):
                exchange(serialize(dict(self.trace, batches=rows)))
        self.trace["batches"].append(self.row)
        followup = exchange(serialize(self.trace))["requests"][0]
        self.trace["batches"].append(dict(self.row, request_sha256=followup["request_sha256"]))
        with self.assertRaisesRegex(ValueError, "already asked"):
            exchange(serialize(self.trace))
        with self.assertRaisesRegex(ValueError, "duplicate JSON"):
            parse(b'{"schema":1,"schema":2}')

    def test_no_partial_scoring_or_relabeling_scripted_records(self):
        self.trace["batches"].append(self.row)
        with self.assertRaisesRegex(ValueError, "incomplete"):
            exchange(serialize(self.trace), score=True)
        with self.assertRaisesRegex(ValueError, "manifest"):
            exchange(serialize(dict(self.trace, origin="model")))
        with self.assertRaisesRegex(ValueError, "stale"):
            exchange(serialize(dict(self.trace, origin="model", manifest_sha256="1" * 64)))

    def test_scripted_control_reproduces_full_bank_eig_on_pinned_grid(self):
        control = scripted_control()
        self.assertEqual(exchange(serialize(control)), {"requests": []})
        report = exchange(serialize(control), score=True)
        self.assertEqual(report["schema"], REPORT)
        self.assertEqual(report["candidate_trace"]["origin"], "scripted")
        self.assertIn("no model ran", report["evidence"])
        expected = json.loads(FROZEN_GRID.read_bytes())
        for field in ("held_out_sha256", "profile_fixture_sha256", "profiles_scored",
                      "oracle_ties_excluded", "scored_observations_per_round"):
            self.assertEqual(report[field], expected[field])
        for arm in ARMS:
            self.assertEqual(report["policies"][arm], expected["policies"][arm])
        eig = "deterministic_information_gain"
        self.assertEqual(report["policies"][REPLAY_ARM], expected["policies"][eig])
        self.assertEqual(report["imported_selector_minus_baseline_auc"][eig], {"delta": 0.0, "ci95": [0.0, 0.0]})
        self.assertNotIn('"history"', json.dumps(report))
        with self.assertRaisesRegex(ValueError, "unsupported"):
            score(report)
