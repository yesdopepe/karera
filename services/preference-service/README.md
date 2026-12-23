# Preference service

This service learns what a person wants from their answers and picks the next
question. It holds no data: the web app sends the full answer history with every
request, checks the session, and stores the result. It never calls a language
model or a job board. Run it on an internal network only.

## Set up and check

Python 3.11 or newer. From `services/preference-service`:

```sh
python -m venv ../../.venv
../../.venv/bin/python -m pip install -e '.[dev]'     # Windows: ../../.venv/Scripts/python
../../.venv/bin/python -m pytest
../../.venv/bin/python -m ruff check .
../../.venv/bin/python -m ruff format --check .
../../.venv/bin/python -m mypy
../../.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

## The round used by the product

`POST /v2/preferences/round` takes:

- `responses`: the answers so far, at most 60. A `choice` lists the options as shown
  and an `answer`: the option number, `"none"` for no preference, or `"skip"`. A `text`
  response holds statements that the person confirmed, such as "avoid startups, strong".
- `candidates`: up to 8 questions proposed by a language model, as job facts only.
- `available`: the values that occur in open jobs. Built-in questions use only these.

It returns the mean and standard deviation of every weight, the importance of each
dimension, the gain of every candidate, the next question, and `stop_suggested`.
The dimensions and values are in `karera_preference/vocabulary.json`. The web app has
a copy, and a test there compares the two.

### Model

- Each job fact, such as `work_mode:remote`, has one weight. The prior is normal with
  mean 0 and standard deviation 2. The utility of a job is the sum of its weights.
- An answer is a noisy choice: a softmax over the options (logistic regression on the
  difference when there are two). "No preference" is a Davidson tie. A statement is a
  logistic observation against a neutral job, and "I do not care about X" pulls the
  weights of X together. A later answer can always correct an earlier one.
- Newton's method finds the mode. 4,000 fixed-seed samples around it are reweighted
  to the exact posterior. `effective_samples` shows how good that approximation is.
- The next question has the highest expected information gain: the mutual information
  between the answer and the weights, in bits. A proposed question is used when it
  reaches the threshold; otherwise the best built-in question is used.
- Stopping is suggested when the best gain is below 0.5 bits. In a simulation with 30
  people whose answers follow the model, that took about nine answers. Pairwise ranking
  accuracy was then 68% (50% is chance, random questions gave 66%), and each further
  answer added less than one point. Real people may behave differently; this has not
  been measured.

## The earlier endpoints

These stay for the Q1 evaluation, which uses the same `karera_preference/core.py`.

### `POST /v1/preferences/step`

Start with `POST /v1/preferences/step` and an empty JSON object. The response
includes `state`, the posterior summary, the next question and its allowed options,
and a shortlist if jobs were supplied. To answer, submit that returned `state`
along with an `answer` with `question_id` and `choice`, and resend the same job list.
For example:

```sh
curl -s http://127.0.0.1:8000/v1/preferences/step \
  -H 'Content-Type: application/json' \
  -d '{
    "state": {"version": "karera-preferences/v1", "answers": []},
    "answer": {"question_id": "category:task_family", "choice": "data_engineering"},
    "jobs": [
      {"id": "job-a", "features": {
        "work_mode": "hybrid", "task_family": "data_engineering",
        "seniority": "entry", "location_market": "turkiye", "company_type": null
      }}
    ]
  }'
```

IDs, dimensions and options are closed and finite. Unknown job dimensions must
be `null`; the service never infers geographic eligibility or other screening
facts. A job shortlist scores at most 50 distinct inputs, from 0 to 1. A
duplicate question, out-of-vocabulary answer or contradictory priority answer
returns HTTP 422. `skip` and equal priority consume a question without adding
evidence; the caller can intentionally start again with an empty state. The legacy
additive `POST /v1/preferences/update` remains unchanged for compatibility.

### Candidate schema and policy

`GET /v1/preferences/candidate-schema` returns the model-facing JSON Schema:
an object with one `candidates` array of 6–8 distinct canonical question IDs.
A calling agent can pass a valid selection as `candidate_batch` to the step
endpoint. The service never renders model text, and derives all display
wording/options locally. Invalid proposal payloads return 422; callers can
omit the batch to run locally. A valid but redundant or previously answered
batch cannot force a stop: the service falls back to the local bank when no
unasked candidate in the offered batch clears the gain threshold. No key or
model is needed for the deterministic path.

- The five category preferences (work arrangement, task family, seniority, job
  market and company type) begin independently uniform over their vocabulary.
  An explicit category answer conditions its marginal to a point mass.
- Relative priority starts uniform over the 120 permutations of those dimensions.
  Each permutation is one equally weighted posterior particle with rank weights
  5/4/3/2/1. Strict preference answers filter the particles exactly; the service
  does not treat the approximation as learned absolute importance.
- For deterministic answer likelihoods, expected information gain is the entropy
  of the possible answer distribution. The service enumerates surviving
  particles rather than using noisy Monte Carlo draws. It selects the best
  unasked candidate, breaking ties in canonical local question order. It
  suggests stopping when the best remaining gain across the local bank is
  below 0.15 bits. The caller owns whether to finish or start a new round.
- The shortlist uses posterior expected weighted category matches and reports
  unknown dimensions at their prior-average contribution. It is recomputed on
  every successful step, with equal-score jobs ordered by ID.

This is a simple model with one category per dimension and strict relative
importance (not a general or calibrated preference predictor). Q1's reproducible
key-free rehearsal uses this **same** posterior, EIG selection and scoring core.
It deliberately enforces equal ten-round budgets instead of applying the
interactive stop suggestion. See [Q1 protocol](../../evaluation/q1/SCORING_PROTOCOL.md).
Neither the schema nor the simulator constitutes a live LLM benchmark.
