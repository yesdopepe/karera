"""FastAPI route smoke checks with no network, database, or secrets."""

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


def test_health(client):
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_update_clamps_both_directions_and_preserves_unchanged_weights(client):
    response = client.post(
        "/v1/preferences/update",
        json={
            "state": {"weights": {"work_mode": 0.8, "task": -0.7, "location": 0.3}},
            "evidence": {"work_mode": 0.7, "task": -0.9},
        },
    )

    assert response.status_code == 200
    assert response.json()["weights"] == {"work_mode": 1.0, "task": -1.0, "location": 0.3}


def test_default_state_and_unknown_evidence_dimension(client):
    response = client.post(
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
def test_invalid_payload_is_rejected(client, payload, invalid_field):
    response = client.post("/v1/preferences/update", json=payload)

    assert response.status_code == 422
    assert invalid_field in [item["loc"] for item in response.json()["detail"]]
