from fastapi import FastAPI
from pydantic import BaseModel, Field

from app.learning import router as preference_learning
from app.rounds import router as preference_rounds

app = FastAPI(title="Karera Preference Service", version="0.3.0")
app.include_router(preference_learning)
app.include_router(preference_rounds)

DIMENSIONS = ["work_mode", "task", "seniority", "location", "company_type"]


class PreferenceState(BaseModel):
    weights: dict[str, float] = Field(default_factory=lambda: dict.fromkeys(DIMENSIONS, 0.0))


class PreferenceUpdate(BaseModel):
    state: PreferenceState
    evidence: dict[str, float]


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/v1/preferences/update")
def update_preferences(payload: PreferenceUpdate) -> PreferenceState:
    weights = payload.state.weights.copy()
    for key, delta in payload.evidence.items():
        if key in weights:
            weights[key] = max(-1.0, min(1.0, weights[key] + delta))
    return PreferenceState(weights=weights)
