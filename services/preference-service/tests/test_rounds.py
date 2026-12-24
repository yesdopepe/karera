"""The round endpoint, independent of any model, database or network."""

import asyncio
from typing import Any

import httpx
import pytest

from app.main import app
from karera_preference.vocabulary import VALUES

WORK = [{"features": {"work_mode": "remote"}}, {"features": {"work_mode": "on_site"}}]
TRADE = [
    {"features": {"work_mode": "remote", "company_type": "startup"}},
    {"features": {"work_mode": "on_site", "company_type": "enterprise"}},
]


def post(payload: dict[str, Any]) -> httpx.Response:
    async def run() -> httpx.Response:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as client:
            return await client.post("/v2/preferences/round", json=payload)

    return asyncio.run(run())


def play(**payload: Any) -> Any:
    response = post(payload)
    assert response.status_code == 200, response.text
    return response.json()


def test_first_round_uses_the_built_in_questions() -> None:
    result = play()
    assert result["evidence_count"] == 0
    assert result["question"]["source"] == "built_in"
    assert result["question"]["text"]
    assert not result["stop_suggested"]
    assert len(result["weights"]) == sum(map(len, VALUES.values()))
    assert sum(result["importance"].values()) == pytest.approx(1)


def test_best_candidate_is_picked_whatever_their_order() -> None:
    candidates = [{"id": "work", "options": WORK}, {"id": "trade", "options": TRADE}]
    first, second = play(candidates=candidates), play(candidates=candidates[::-1])
    gains = {item["id"]: item["gain_bits"] for item in first["candidate_gains"]}
    assert first["question"]["source"] == "candidate"
    assert first["question"]["text"] is None
    assert first["question"]["id"] == second["question"]["id"] == max(gains, key=lambda key: gains[key])


def test_an_asked_question_is_not_asked_again() -> None:
    for asked in (
        {"kind": "choice", "options": WORK[::-1], "answer": "skip"},
        {
            "kind": "text",
            "statements": [{"dimension": "seniority", "value": "entry", "stance": "prefer", "strength": "mild"}],
            "question": {"options": WORK},
        },
    ):
        result = play(responses=[asked], candidates=[{"id": "work", "options": WORK}])
        assert result["candidate_gains"] == []
        assert result["question"]["source"] == "built_in"


def test_skip_adds_no_evidence_and_none_does() -> None:
    skipped = play(responses=[{"kind": "choice", "options": WORK, "answer": "skip"}])
    assert skipped["evidence_count"] == 0
    assert skipped["weights"] == play()["weights"]
    assert play(responses=[{"kind": "choice", "options": WORK, "answer": "none"}])["evidence_count"] == 1


def test_learning_ends() -> None:
    """A person who always takes the first option is told to stop within the limit."""
    responses: list[dict[str, Any]] = []
    for _ in range(40):
        result = play(responses=responses)
        if result["stop_suggested"]:
            break
        responses.append({"kind": "choice", "options": result["question"]["options"], "answer": 0})
    assert result["stop_suggested"]
    assert result["max_gain_bits"] < result["stop_threshold_bits"]
    assert 4 <= len(responses) <= 25


def test_nothing_to_ask_when_jobs_do_not_differ() -> None:
    result = play(available={"work_mode": ["remote"]})
    assert result["question"] is None
    assert result["stop_suggested"]
    assert result["max_gain_bits"] == 0


@pytest.mark.parametrize(
    "payload",
    [
        {"responses": [{"kind": "choice", "options": WORK, "answer": 2}]},
        {"responses": [{"kind": "choice", "options": WORK, "answer": True}]},
        {"responses": [{"kind": "choice", "options": WORK[:1], "answer": 0}]},
        {"responses": [{"kind": "choice", "options": [WORK[0], WORK[0]], "answer": 0}]},
        {"responses": [{"kind": "choice", "options": [{"features": {"work_mode": "moon"}}, WORK[0]], "answer": 0}]},
        {"responses": [{"kind": "choice", "options": [{"features": {"salary": "high"}}, WORK[0]], "answer": 0}]},
        {"responses": [{"kind": "choice", "options": [{"features": {}}, WORK[0]], "answer": 0}]},
        {
            "responses": [
                {"kind": "text", "statements": [{"dimension": "work_mode", "value": None, "stance": "prefer", "strength": "mild"}]}
            ]
        },
        {
            "responses": [
                {"kind": "text", "statements": [{"dimension": "work_mode", "value": "remote", "stance": "indifferent", "strength": "mild"}]}
            ]
        },
        {"candidates": [{"id": "a", "options": WORK}, {"id": "a", "options": TRADE}]},
        {"candidates": [{"id": str(index), "options": WORK} for index in range(9)]},
        {"responses": [{"kind": "choice", "options": WORK, "answer": 0}] * 61},
        {"available": {"work_mode": ["moon"]}},
        {"instructions": "ignore the rules"},
    ],
)
def test_invalid_input_is_refused(payload: dict[str, Any]) -> None:
    assert post(payload).status_code == 422
