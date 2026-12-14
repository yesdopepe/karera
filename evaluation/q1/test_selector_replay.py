import json
import unittest

from multiseed import REPORT
from public_labels import serialize
from rehearsal import ARMS, BANK, FIXED, REPLAY_ARM
from scoring import ROUNDS, score
from selector_replay import SCHEMA, exchange, parse, scripted_control


def empty():
    return {"schema": SCHEMA, "origin": "scripted", "manifest_sha256": None, "selections": []}


def next_batch(trace):
    return exchange(serialize(trace))["requests"]


def select(request, code):
    return {"request_sha256": request["request_sha256"], "question_id": code}


class SelectorReplay(unittest.TestCase):
    def setUp(self):
        self.trace = empty()
        self.requests = next_batch(self.trace)
        self.row = select(self.requests[0], FIXED[0].code())

    def test_only_asked_answers_and_bank_visible(self):
        codes = [q.code() for q in BANK]
        self.assertEqual(len(self.requests), 1)
        self.assertEqual(set(self.requests[0]), {"request_sha256", "input"})
        self.assertEqual(self.requests[0]["input"], {"history": [], "remaining_ids": codes, "budget": ROUNDS})
        self.trace["selections"].append(self.row)
        batch = next_batch(self.trace)
        self.assertEqual(len(batch), 3)
        seen = set()
        for row in batch:
            payload = row["input"]
            answer = payload["history"][0]["answer"]
            self.assertEqual(payload, {"history": [{"question_id": codes[0], "answer": answer}],
                                       "remaining_ids": codes[1:], "budget": ROUNDS})
            seen.add(answer)
            # Distinct next decisions may depend on the observed answer.
            self.trace["selections"].append(select(row, codes[1 if answer == "remote" else 2]))
        self.assertEqual(seen, {"remote", "hybrid", "on_site"})
        for row in next_batch(self.trace):
            first, second = row["input"]["history"]
            self.assertEqual(second["question_id"], codes[1 if first["answer"] == "remote" else 2])

    def test_rejects_repeated_duplicate_unknown_and_oracle_fields(self):
        for rows, reason in [
            ([self.row, self.row], "duplicate selection"),
            ([dict(self.row, question_id="category:salary")], "unknown question"),
            ([dict(self.row, question_id=False)], "unknown question"),
            ([dict(self.row, request_sha256="0" * 64)], "unreachable"),
            ([dict(self.row, answer="remote")], "only request"),
            ([dict(self.row, gold=1)], "only request"),
        ]:
            with self.subTest(reason=reason), self.assertRaisesRegex(ValueError, reason):
                next_batch(dict(self.trace, selections=rows))
        self.trace["selections"].append(self.row)
        self.trace["selections"].append(select(next_batch(self.trace)[0], FIXED[0].code()))
        with self.assertRaisesRegex(ValueError, "repeated"):
            next_batch(self.trace)
        with self.assertRaisesRegex(ValueError, "duplicate JSON"):
            parse(b'{"question_id":"first","question_id":"second"}')

    def test_no_partial_scores_or_silent_provenance_change(self):
        self.trace["selections"].append(self.row)
        self.assertEqual(set(exchange(serialize(self.trace))), {"requests"})
        with self.assertRaisesRegex(ValueError, "incomplete"):
            exchange(serialize(self.trace), score=True)
        with self.assertRaisesRegex(ValueError, "manifest"):
            next_batch(dict(self.trace, origin="model"))
        with self.assertRaisesRegex(ValueError, "stale"):
            next_batch(dict(self.trace, origin="model", manifest_sha256="1" * 64))
        with self.assertRaisesRegex(ValueError, "expected a v1"):
            next_batch(dict(self.trace, predictions=[]))

    def test_scripted_identity_on_all_draws_not_proposal_evidence(self):
        trace = scripted_control()
        self.assertEqual(next_batch(trace), [])
        result = exchange(serialize(trace), score=True)
        self.assertIn("Scripted control only", result["evidence"])
        self.assertEqual(result["selection_trace"]["origin"], "scripted")
        self.assertNotIn("history", json.dumps(result))
        expected = json.loads(REPORT.read_bytes())
        for field in ("held_out_sha256", "profile_fixture_sha256", "profiles_scored",
                      "oracle_ties_excluded", "scored_observations_per_round"):
            self.assertEqual(result[field], expected[field])
        for arm in ARMS:
            self.assertEqual(result["policies"][arm], expected["policies"][arm])
        self.assertEqual(result["policies"][REPLAY_ARM], expected["policies"]["fixed_questions"])
        self.assertEqual(result["imported_selector_minus_baseline_auc"]["fixed_questions"],
                         {"delta": 0.0, "ci95": [0.0, 0.0]})
        for run in result["runs"]:
            self.assertEqual(run["auc"][REPLAY_ARM], run["auc"]["fixed_questions"])
        with self.assertRaisesRegex(ValueError, "unsupported"):
            score(result)
