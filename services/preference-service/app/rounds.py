"""One round of preference learning: update the model, then pick the next question."""

from typing import Annotated, Literal, Self

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from karera_preference.bayes import Choice, Evidence, Posterior, Statement, infer
from karera_preference.questions import Question, built_in, signature
from karera_preference.vocabulary import FEATURES, VALUES, VOCABULARY_VERSION

router = APIRouter(prefix="/v2/preferences", tags=["preference learning"])

MODEL_VERSION = "karera-bayes-logistic/v1"
# A first question is worth about 1.1 bits. In simulation with model-consistent
# answers the best remaining question falls below half a bit after about nine
# answers, and ranking accuracy then rises by under one point per answer.
STOP_THRESHOLD_BITS = 0.5

Dimension = Literal["work_mode", "task_family", "seniority", "location_market", "company_type"]
Name = Annotated[str, StringConstraints(strict=True, min_length=1, max_length=200)]


class ClosedModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _check_value(dimension: str, value: str) -> None:
    if value not in VALUES[dimension]:
        raise ValueError(f"unknown value for {dimension}")


class Option(ClosedModel):
    features: dict[Dimension, str] = Field(min_length=1, max_length=5)

    @model_validator(mode="after")
    def known_values(self) -> Self:
        for dimension, value in self.features.items():
            _check_value(dimension, value)
        return self


class Options(ClosedModel):
    options: list[Option] = Field(min_length=2, max_length=6)

    @model_validator(mode="after")
    def distinct_options(self) -> Self:
        if len(signature(self.plain())) != len(self.options):
            raise ValueError("options must differ")
        return self

    def plain(self) -> tuple[dict[str, str], ...]:
        return tuple({str(name): value for name, value in option.features.items()} for option in self.options)


class ChoiceResponse(Options):
    kind: Literal["choice"]
    # The number of the option. "none" is no preference and "skip" gives no evidence.
    answer: Annotated[int, Field(strict=True, ge=0, le=5)] | Literal["none", "skip"]

    @model_validator(mode="after")
    def existing_option(self) -> Self:
        if isinstance(self.answer, int) and self.answer >= len(self.options):
            raise ValueError("answer must name an option")
        return self


class StatementInput(ClosedModel):
    dimension: Dimension
    value: str | None
    stance: Literal["prefer", "avoid", "indifferent"]
    strength: Literal["mild", "strong"]

    @model_validator(mode="after")
    def value_fits_stance(self) -> Self:
        if (self.value is None) != (self.stance == "indifferent"):
            raise ValueError("a value is needed unless the stance is indifferent")
        if self.value is not None:
            _check_value(self.dimension, self.value)
        return self


class TextResponse(ClosedModel):
    kind: Literal["text"]
    statements: list[StatementInput] = Field(min_length=1, max_length=10)
    # The question on screen when the person wrote instead. It is not asked again.
    question: Options | None = None


class Candidate(Options):
    id: Name


class RoundRequest(ClosedModel):
    responses: list[Annotated[ChoiceResponse | TextResponse, Field(discriminator="kind")]] = Field(default_factory=list, max_length=60)
    candidates: list[Candidate] = Field(default_factory=list, max_length=8)
    # Values that occur in open jobs. A question about anything else would not change the list.
    available: dict[Dimension, list[str]] | None = None

    @model_validator(mode="after")
    def valid_lists(self) -> Self:
        if len({candidate.id for candidate in self.candidates}) != len(self.candidates):
            raise ValueError("candidate ids must differ")
        for dimension, values in (self.available or {}).items():
            for value in values:
                _check_value(dimension, value)
        return self


class Weight(ClosedModel):
    mean: float
    sd: float


class CandidateGain(ClosedModel):
    id: str
    gain_bits: float


class NextQuestion(ClosedModel):
    id: str
    source: Literal["candidate", "built_in"]
    # Only built-in questions carry a text. The caller owns the wording of its candidates.
    text: str | None
    options: list[Option]
    gain_bits: float


class RoundResult(ClosedModel):
    model_version: str
    vocabulary_version: str
    evidence_count: int
    weights: dict[str, Weight]
    importance: dict[str, float]
    question: NextQuestion | None
    candidate_gains: list[CandidateGain]
    stop_suggested: bool
    max_gain_bits: float
    stop_threshold_bits: float
    effective_samples: float


def _evidence(responses: list[ChoiceResponse | TextResponse]) -> list[Evidence]:
    evidence: list[Evidence] = []
    for response in responses:
        if isinstance(response, TextResponse):
            evidence.extend(Statement(item.dimension, item.value, item.stance, item.strength) for item in response.statements)
        elif response.answer != "skip":
            evidence.append(Choice(response.plain(), None if response.answer == "none" else response.answer))
    return evidence


def _available(request: RoundRequest) -> dict[str, tuple[str, ...]]:
    if request.available is None:
        return dict(VALUES)
    chosen = {str(dimension): set(values) for dimension, values in request.available.items()}
    return {dimension: tuple(value for value in values if value in chosen.get(dimension, set())) for dimension, values in VALUES.items()}


def _best(posterior: Posterior, questions: list[Question]) -> tuple[Question, float] | None:
    scored = [(question, posterior.expected_information(question.options)) for question in questions]
    # The first of equal questions wins, so the result does not depend on chance.
    return max(scored, key=lambda item: item[1], default=None)


@router.post("/round")
def next_round(request: RoundRequest) -> RoundResult:
    evidence = _evidence(request.responses)
    posterior = infer(evidence)
    available = _available(request)
    asked = {signature(response.plain()) for response in request.responses if isinstance(response, ChoiceResponse)}
    asked |= {
        signature(response.question.plain()) for response in request.responses if isinstance(response, TextResponse) and response.question
    }

    fresh = [Question(item.id, "", item.plain()) for item in request.candidates if signature(item.plain()) not in asked]
    gains = [(question, posterior.expected_information(question.options)) for question in fresh]
    proposed = max(gains, key=lambda item: item[1], default=None)
    bank = _best(posterior, [question for question in built_in(posterior, available) if question.signature not in asked])
    best_gain = max(proposed[1] if proposed else 0.0, bank[1] if bank else 0.0)

    # Proposed questions are preferred for their wording, unless none of them is worth asking.
    picked, source = (proposed, "candidate") if proposed and proposed[1] >= STOP_THRESHOLD_BITS else (bank, "built_in")
    stop = best_gain < STOP_THRESHOLD_BITS
    mean, sd = posterior.mean, posterior.sd
    return RoundResult(
        model_version=MODEL_VERSION,
        vocabulary_version=VOCABULARY_VERSION,
        evidence_count=len(evidence),
        weights={
            f"{dimension}:{value}": Weight(mean=float(mean[index]), sd=float(sd[index]))
            for index, (dimension, value) in enumerate(FEATURES)
        },
        importance=posterior.importance(available),
        question=None
        if picked is None
        else NextQuestion(
            id=picked[0].id,
            source="candidate" if source == "candidate" else "built_in",
            text=picked[0].text or None,
            options=[Option.model_validate({"features": dict(option)}) for option in picked[0].options],
            gain_bits=picked[1],
        ),
        candidate_gains=[CandidateGain(id=question.id, gain_bits=gain) for question, gain in gains],
        stop_suggested=stop,
        max_gain_bits=best_gain,
        stop_threshold_bits=STOP_THRESHOLD_BITS,
        effective_samples=posterior.effective_samples,
    )
