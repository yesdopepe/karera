"""The compared ways of choosing the next question. None of them can see a profile, a held-out pair or a score."""
from collections import Counter

from elicitation import BANK, DIMENSIONS, DOMAINS, MAX_OPTION, MOST, TRADEOFF, VALUE, most_question, parse_question, value_question
from model_cache import parse, request_body

ROUNDS = 10
MODEL = "zai-org/GLM-5.3-Flash"

TASK = f"""You are helping to learn what one person wants from their next job. After {ROUNDS} questions at most, a program will rank job postings for them.
Each posting is described by five dimensions with the values listed in the input. The person has one preferred value per dimension, and each dimension matters to them by a different amount. A posting scores the importance of every dimension where it has the preferred value.
Three question types are possible:
- "{VALUE}": which value of one dimension do they prefer? Put that one dimension in "dimensions".
- "{MOST}": which of 2 to 5 dimensions matters most to them? List them in "dimensions".
- "{TRADEOFF}": which of two short job descriptions do they prefer? Describe each option with 1 to {MAX_OPTION} dimension values in "option_a" and "option_b". The answer is option_a, option_b or equal.
Use empty lists for the fields a question type does not need. Never repeat a question that is already in the history: it wastes a turn.
"catalogue" counts how many available postings have each value. "history" holds the questions so far with the answers."""
SELECT = TASK + "\nReturn the single next question whose answer will most improve the ranking."
PROPOSE = TASK + ("\nReturn 6 to 8 different candidate questions that are each worth asking next. A separate program computes how "
                  "much each one is expected to improve the ranking and asks the best one, so make them varied and useful.")

_DIMENSION = {"type": "string", "enum": list(DIMENSIONS)}
_OPTION = {"type": "array", "maxItems": MAX_OPTION, "items": {
    "type": "object", "additionalProperties": False, "required": ["dimension", "value"],
    "properties": {"dimension": _DIMENSION, "value": {"type": "string", "enum": sorted({v for d in DIMENSIONS for v in DOMAINS[d]})}}}}
_QUESTION = {"type": "object", "additionalProperties": False, "required": ["type", "dimensions", "option_a", "option_b"],
             "properties": {"type": {"type": "string", "enum": [VALUE, MOST, TRADEOFF]},
                            "dimensions": {"type": "array", "items": _DIMENSION, "maxItems": 5},
                            "option_a": _OPTION, "option_b": _OPTION}}
SELECT_SCHEMA = {"type": "object", "additionalProperties": False, "required": ["question"], "properties": {"question": _QUESTION}}
PROPOSE_SCHEMA = {"type": "object", "additionalProperties": False, "required": ["candidates"],
                  "properties": {"candidates": {"type": "array", "minItems": 6, "maxItems": 8, "items": _QUESTION}}}

_V = {d: value_question(d) for d in DIMENSIONS}
_CANONICAL = [_V[d] for d in DIMENSIONS]
_NEIGHBOURS = [most_question(pair) for pair in zip(DIMENSIONS, DIMENSIONS[1:] + DIMENSIONS[:1])]
# Candidate fixed forms. PROTOCOL.md names the one used, chosen on development data as the strongest.
FIXED_FORMS = {
    "values_then_pairs": _CANONICAL + _NEIGHBOURS,
    "top_then_values": [most_question(DIMENSIONS)] + _CANONICAL + _NEIGHBOURS[:4],
    "values_then_top": _CANONICAL + [most_question(DIMENSIONS)] + _NEIGHBOURS[:4],
}


def catalogue(jobs):
    return {d: {v: sum(job["features"][d] == v for job in jobs) for v in DOMAINS[d]} for d in DIMENSIONS}


class Fixed:
    def __init__(self, form):
        self.form = FIXED_FORMS[form]

    def choose(self, histories, states):
        return [self.form[len(history)] for history in histories]


class Bank:
    """Best expected gain over every plain preference and importance question. No model."""
    def __init__(self, gain):
        self.gain = gain

    def choose(self, histories, states):
        picks = []
        for history, state in zip(histories, states):
            asked = {question for question, _ in history}
            picks.append(best([q for q in BANK if q not in asked], state, self.gain))
        return picks


def best(questions, state, gain):
    scores = gain(state, questions)
    return max(zip(scores.round(9), [-i for i in range(len(questions))], questions), key=lambda row: row[:2])[2]


class ModelPolicy:
    """Shared request, validation and retry rule for the two model arms."""
    attempts = 2

    def __init__(self, cache, jobs, seed, effort="low"):
        self.cache, self.catalogue, self.seed, self.effort = cache, catalogue(jobs), seed, effort
        self.stats = Counter()

    def request(self, history, attempt):
        data = {"dimensions": {d: list(DOMAINS[d]) for d in DIMENSIONS}, "catalogue": self.catalogue,
                "questions_left": ROUNDS - len(history),
                "history": [{"question": question.as_json() if question else None, "answer": answer} for question, answer in history]}
        if attempt:
            data["note"] = "Your previous reply had no new, valid question. Follow the question types exactly and do not repeat."
        return request_body(MODEL, self.prompt, data, self.schema, self.schema_name, self.max_tokens, self.seed, self.effort)

    def choose(self, histories, states):
        picks, waiting = [None] * len(histories), list(range(len(histories)))
        for attempt in range(self.attempts):
            rows = self.cache.many([self.request(histories[i], attempt) for i in waiting])
            failed = []
            for i, row in zip(waiting, rows):
                asked = {question for question, _ in histories[i]}
                offered = self.offered(parse(row) or {})
                questions = [parse_question(raw) for raw in offered]
                fresh = list(dict.fromkeys(q for q in questions if q is not None and q not in asked))
                self.stats["turns" if attempt == 0 else "retries"] += 1
                self.stats["offered"] += len(offered)
                self.stats["malformed"] += questions.count(None)
                self.stats["repeated"] += sum(q in asked for q in questions if q is not None)
                self.stats["usable"] += len(fresh)
                if fresh:
                    picks[i] = self.decide(fresh, states[i])
                else:
                    failed.append(i)
            waiting = failed
            if not waiting:
                break
        self.stats["wasted_turns"] += len(waiting)
        return picks


class ModelSelects(ModelPolicy):
    """(c) The model picks its own next question."""
    prompt, schema, schema_name, max_tokens = SELECT, SELECT_SCHEMA, "next_question", 1_500

    def offered(self, reply):
        return [reply.get("question")]

    def decide(self, questions, state):
        return questions[0]


class ModelProposes(ModelPolicy):
    """(d) The model proposes 6 to 8 questions and expected gain picks one of them."""
    prompt, schema, schema_name, max_tokens = PROPOSE, PROPOSE_SCHEMA, "candidate_questions", 3_000

    def __init__(self, cache, jobs, seed, gain, effort="low"):
        super().__init__(cache, jobs, seed, effort)
        self.gain = gain

    def offered(self, reply):
        rows = reply.get("candidates")
        return rows[:8] if isinstance(rows, list) else []

    def decide(self, questions, state):
        return best(questions, state, self.gain)
