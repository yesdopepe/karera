"""FastAPI route smoke checks with no network, database, or secrets."""

import asyncio
from collections.abc import Callable
from typing import Any

import httpx
import pytest

from app.main import app

RequestApi = Callable[..., httpx.Response]


@pytest.fixture
def request_api() -> RequestApi:
    def request(method: str, path: str, **kwargs: Any) -> httpx.Response:
        async def run() -> httpx.Response:
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
                return await client.request(method, path, **kwargs)

        return asyncio.run(run())

    return request


def test_health(request_api: RequestApi) -> None:
    response = request_api("GET", "/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_update_clamps_both_directions_and_preserves_unchanged_weights(request_api: RequestApi) -> None:
    response = request_api(
        "POST",
        "/v1/preferences/update",
        json={
            "state": {"weights": {"work_mode": 0.8, "task": -0.7, "location": 0.3}},
            "evidence": {"work_mode": 0.7, "task": -0.9},
        },
    )

    assert response.status_code == 200
    assert response.json()["weights"] == {"work_mode": 1.0, "task": -1.0, "location": 0.3}


def test_default_state_and_unknown_evidence_dimension(request_api: RequestApi) -> None:
    response = request_api(
        "POST",
        "/v1/preferences/update",
        json={"state": {}, "evidence": {"work_mode": 0.25, "unknown_dimension": 0.8}},
    )

    assert response.status_code == 200
    assert response.json()["weights"] == {
        "work_mode": 0.25,
        "task": 0.0,
        "seniority": 0.0,
        "location": 0.0,
        "company_type": 0.0,
    }


@pytest.mark.parametrize(
    ("payload", "invalid_field"),
    [
        ({"state": {}}, ["body", "evidence"]),
        ({"state": {"weights": {"work_mode": "invalid"}}, "evidence": {}}, ["body", "state", "weights", "work_mode"]),
        ({"state": {}, "evidence": {"work_mode": ["invalid"]}}, ["body", "evidence", "work_mode"]),
    ],
)
def test_invalid_payload_is_rejected(request_api: RequestApi, payload: dict[str, Any], invalid_field: list[str]) -> None:
    response = request_api("POST", "/v1/preferences/update", json=payload)

    assert response.status_code == 422
    assert invalid_field in [item["loc"] for item in response.json()["detail"]]
