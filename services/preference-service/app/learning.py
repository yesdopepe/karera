"""Typed API for the bounded, read-only preference-learning loop."""

from enum import StrEnum
from typing import Annotated, Any, Final, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from karera_preference.core import (
    BANK,
    CATEGORY,
    DOMAINS,
    QUESTION_BY_ID,
    RANK_WEIGHTS,
    Belief,
    Question,
    estimate,
    select_informative_question,
)

router = APIRouter(prefix="/v1/preferences", tags=["preference learning"])
STOP_THRESHOLD_BITS = 0.15
STATE_VERSION: Final = "karera-preferences/v1"
# The members come from the question bank, so mypy cannot list them.
QuestionId = StrEnum("QuestionId", {key.replace(":", "_").upper(): key for key in QUESTION_BY_ID})  # type: ignore[misc]
Choice = Annotated[str, StringConstraints(strict=True, min_length=1, max_length=32, pattern=r"^[a-z_]+$")]
JobId = Annotated[str, StringConstraints(strict=True, min_length=1, max_length=96, pattern=r"^[A-Za-z0-9_.:-]+$")]
TITLES = {
    "work_mode": "work arrangement",
    "task_family": "type of work",
    "seniority": "seniority level",
    "location_market": "job market",
    "company_type": "type of organization",
}


class ClosedModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CandidateBatch(ClosedModel):
    """Model-facing response schema. No text, job data, answers or tool calls."""

    candidates: list[QuestionId] = Field(min_length=6, max_length=8)

    @field_validator("candidates")
    @classmethod
    def unique_candidates(cls, candidates: list[QuestionId]) -> list[QuestionId]:
        if len(set(candidates)) != len(candidates):
            raise ValueError("candidate questions must be distinct")
        return candidates


class Observation(ClosedModel):
    question_id: QuestionId
    choice: Choice


class LearningState(ClosedModel):
    version: Literal["karera-preferences/v1"] = STATE_VERSION
    answers: list[Observation] = Field(default_factory=list, max_length=len(BANK))


class JobFeatures(ClosedModel):
    work_mode: Literal["remote", "hybrid", "on_site"] | None
    task_family: Literal["data_engineering", "applied_ml", "backend", "analytics", "research"] | None
    seniority: Literal["intern", "entry", "mid", "senior"] | None
    location_market: Literal["turkiye", "europe", "global_remote"] | None
    company_type: Literal["startup", "scaleup", "enterprise", "public_research"] | None


class Job(ClosedModel):
    id: JobId
    features: JobFeatures


class LearningStep(ClosedModel):
    state: LearningState = Field(default_factory=LearningState)
    answer: Observation | None = None
    candidate_batch: CandidateBatch | None = None
    jobs: list[Job] = Field(default_factory=list, max_length=50)

    @field_validator("jobs")
    @classmethod
    def unique_jobs(cls, jobs: list[Job]) -> list[Job]:
        if len({job.id for job in jobs}) != len(jobs):
            raise ValueError("job IDs must be distinct")
        return jobs


class QuestionPrompt(ClosedModel):
    id: QuestionId
    text: str
    choices: list[str]
    gain_bits: float


class PosteriorSummary(ClosedModel):
    rank_particles: int
    category_probabilities: dict[str, dict[str, float]]
    expected_dimension_weights: dict[str, float]


class RankedJob(ClosedModel):
    id: JobId
    score: float


class LearningResult(ClosedModel):
    state: LearningState
    posterior: PosteriorSummary
    shortlist: list[RankedJob]
    next_question: QuestionPrompt | None
    candidate_source: Literal["model_candidates", "local_bank"]
    stop_suggested: bool
    max_remaining_gain_bits: float
    stop_threshold_bits: float


def restore(state: LearningState, answer: Observation | None) -> tuple[Belief, set[Question], LearningState]:
    belief = Belief(DOMAINS, {})
    asked: set[Question] = set()
    answers = state.answers + ([answer] if answer is not None else [])
    for event in answers:
        question = QUESTION_BY_ID[event.question_id]
        if question in asked:
            raise HTTPException(422, "This question has already been answered or skipped.")
        asked.add(question)
        if event.choice == "skip":
            continue
        if question.kind == CATEGORY:
            reply: str | int = event.choice
        else:
            choices = {"left": 1, "right": -1, "equal": 0}
            if event.choice not in choices:
                raise HTTPException(422, "Choose left, right, equal or skip for a priority question.")
            reply = choices[event.choice]
        try:
            belief.update(question, reply)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None
    return belief, asked, LearningState(answers=answers)


def render_question(question: Question, gain: float) -> QuestionPrompt:
    if question.kind == CATEGORY:
        text = f"Which {TITLES[question.left]} do you prefer?"
        choices = [*DOMAINS[question.left], "skip"]
    else:
        text = f"Which matters more: {TITLES[question.left]} (left) or {TITLES[question.right]} (right)?"
        choices = ["left", "right", "equal", "skip"]
    return QuestionPrompt(id=QuestionId(question.code()), text=text, choices=choices, gain_bits=gain)


@router.get("/candidate-schema")
def candidate_schema() -> dict[str, Any]:
    schema = CandidateBatch.model_json_schema()
    # Keep uniqueness explicit in the provider-facing schema as well as runtime.
    schema["properties"]["candidates"]["uniqueItems"] = True
    return schema


@router.post("/step")
def step(payload: LearningStep) -> LearningResult:
    belief, asked, state = restore(payload.state, payload.answer)
    overall = select_informative_question(belief, BANK, asked)
    max_gain = belief.expected_information(overall) if overall else 0.0
    stopped = max_gain < STOP_THRESHOLD_BITS
    selected = overall
    source = "local_bank"
    if payload.candidate_batch is not None and not stopped:
        candidates = [QUESTION_BY_ID[key] for key in payload.candidate_batch.candidates]
        provided = select_informative_question(belief, candidates, asked)
        # A stale, redundant or narrow proposal cannot force a false stop.
        if provided and belief.expected_information(provided) >= STOP_THRESHOLD_BITS:
            selected = provided
            source = "model_candidates"

    snapshot = belief.snapshot()
    known, totals = snapshot
    weight_mass = len(belief.possible_orders) * sum(RANK_WEIGHTS)
    shortlist = [RankedJob(id=job.id, score=estimate(snapshot, job.model_dump(), DOMAINS) / weight_mass) for job in payload.jobs]
    shortlist.sort(key=lambda job: (-job.score, job.id))
    return LearningResult(
        state=state,
        posterior=PosteriorSummary(
            rank_particles=len(belief.possible_orders),
            category_probabilities={
                dimension: {value: float(value == known[dimension]) if dimension in known else 1 / len(values) for value in values}
                for dimension, values in DOMAINS.items()
            },
            expected_dimension_weights={dimension: mass / weight_mass for dimension, mass in totals.items()},
        ),
        shortlist=shortlist,
        next_question=render_question(selected, belief.expected_information(selected)) if selected and not stopped else None,
        candidate_source=source,
        stop_suggested=stopped,
        max_remaining_gain_bits=max_gain,
        stop_threshold_bits=STOP_THRESHOLD_BITS,
    )
