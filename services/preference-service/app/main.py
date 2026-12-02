from fastapi import FastAPI
from pydantic import BaseModel, Field

app = FastAPI(title="Karera Preference Service", version="0.1.0")

DIMENSIONS = ["work_mode", "task", "seniority", "location", "company_type"]

class PreferenceState(BaseModel):
    weights: dict[str, float] = Field(default_factory=lambda: {key: 0.0 for key in DIMENSIONS})

class PreferenceUpdate(BaseModel):
    state: PreferenceState
    evidence: dict[str, float]

@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}

@app.post("/v1/preferences/update", response_model=PreferenceState)
def update_preferences(payload: PreferenceUpdate) -> PreferenceState:
    weights = payload.state.weights.copy()
    for key, delta in payload.evidence.items():
        if key in weights:
            weights[key] = max(-1.0, min(1.0, weights[key] + delta))
    return PreferenceState(weights=weights)
