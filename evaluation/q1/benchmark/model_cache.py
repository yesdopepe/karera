"""Together chat calls with an on-disk response cache.

Every response is stored under the SHA-256 of the exact request body, with the
model name, the system prompt hash and the token counts. A rerun that finds
every key in the cache needs no network and no API key.
"""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import gzip
from hashlib import sha256
import json
import os
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ENDPOINT = "https://api.together.ai/v1/chat/completions"
KEY_NAME = "KARERA_ASSISTANT_TOGETHER_API_KEY"
# USD per million tokens (input, output), read from the provider's model list on 2026-12-24.
PRICES = {
    "zai-org/GLM-5.3-Flash": (0.15, 0.50),
    "deepseek-ai/DeepSeek-V4.1-Flash-1214": (0.24, 0.96),
}


class MissingResponse(RuntimeError):
    """An offline run asked for a response that is not in the cache."""


class BudgetReached(RuntimeError):
    pass


def digest(value):
    data = value if isinstance(value, bytes) else value.encode("utf-8")
    return sha256(data).hexdigest()


def request_body(model, system, user, schema, schema_name, max_tokens, seed=0, effort="low"):
    # GLM-5.3-Flash ignores {"reasoning": {"enabled": false}} (checked 2026-12-24) but honours reasoning_effort.
    thinking = {"reasoning_effort": effort} if "GLM" in model else {"reasoning": {"enabled": False}}
    return {
        "model": model, "temperature": 0, "seed": seed, "max_tokens": max_tokens,
        "messages": [{"role": "system", "content": system},
                     {"role": "user", "content": json.dumps(user, ensure_ascii=False, sort_keys=True)}],
        **thinking,
        "response_format": {"type": "json_schema",
                            "json_schema": {"name": schema_name, "strict": True, "schema": schema}},
    }


class ModelCache:
    def __init__(self, path, *, live=False, budget_usd=0.0, workers=16):
        self.path, self.live, self.budget, self.workers = path, live, budget_usd, workers
        self.rows, self.lock, self.used = {}, threading.Lock(), set()
        self.journal = path.with_suffix(".journal")
        path.parent.mkdir(exist_ok=True)
        if path.exists():
            with gzip.open(path, "rt", encoding="utf-8") as handle:
                self._load(handle)
        if self.journal.exists():
            with self.journal.open(encoding="utf-8") as handle:
                self._load(handle)
        self.new_calls = 0

    def _load(self, handle):
        for line in handle:
            row = json.loads(line)
            self.rows[row["key"]] = row

    @staticmethod
    def cost(row):
        price_in, price_out = PRICES[row["model"]]
        return (row["tokens_in"] * price_in + row["tokens_out"] * price_out) / 1e6

    def spent(self):
        return sum(self.cost(row) for row in self.rows.values())

    def _post(self, body):
        key = os.environ.get(KEY_NAME, "").strip()
        if not key:
            raise RuntimeError(f"{KEY_NAME} is not set; a live run needs it")
        payload = json.dumps(body).encode("utf-8")
        for attempt in range(6):
            try:
                request = Request(ENDPOINT, payload, {"Authorization": f"Bearer {key}", "Content-Type": "application/json",
                                                      "User-Agent": "karera-evaluation/2"})
                with urlopen(request, timeout=90) as response:
                    return json.load(response)
            except HTTPError as error:
                if error.code not in (408, 429, 500, 502, 503, 504) or attempt == 5:
                    raise RuntimeError(f"provider returned HTTP {error.code}") from None
            except (URLError, TimeoutError, ConnectionError):
                if attempt == 5:
                    raise RuntimeError("provider could not be reached") from None
            time.sleep(1.5 * 2 ** attempt)

    def _one(self, body):
        key = digest(json.dumps(body, ensure_ascii=False, sort_keys=True))
        with self.lock:
            self.used.add(key)
            if key in self.rows:
                return self.rows[key]
            if not self.live:
                raise MissingResponse(f"no cached response for {key[:12]} ({body['model']})")
            if self.spent() >= self.budget:
                raise BudgetReached(f"stopped at the ${self.budget:.2f} limit")
        started = time.monotonic()
        answer = self._post(body)
        choice, usage = answer["choices"][0], answer["usage"]
        row = {"key": key, "model": body["model"], "prompt_sha256": digest(body["messages"][0]["content"]),
               "finish": choice.get("finish_reason"), "response": choice["message"].get("content") or "",
               "tokens_in": usage["prompt_tokens"], "tokens_out": usage["completion_tokens"],
               "ms": round((time.monotonic() - started) * 1000)}
        with self.lock:
            self.rows[key] = row
            self.new_calls += 1
            with self.journal.open("a", encoding="utf-8", newline="\n") as handle:
                handle.write(json.dumps(row, ensure_ascii=False) + "\n")
        return row

    def many(self, bodies):
        """Responses in request order. Identical requests are sent once."""
        unique = {digest(json.dumps(body, ensure_ascii=False, sort_keys=True)): body for body in bodies}
        if self.live:
            with ThreadPoolExecutor(self.workers) as pool:
                list(pool.map(self._one, unique.values()))
        return [self._one(body) for body in bodies]

    def save(self, *, only_used=False):
        """Fold the journal into one deterministic gzip file."""
        rows = [self.rows[key] for key in sorted(self.rows) if not only_used or key in self.used]
        payload = "".join(json.dumps(row, ensure_ascii=False, sort_keys=True) + "\n" for row in rows).encode("utf-8")
        self.path.write_bytes(gzip.compress(payload, 9, mtime=0))
        self.journal.unlink(missing_ok=True)

    def usage(self):
        rows = [self.rows[key] for key in self.used if key in self.rows]
        ms = sorted(row["ms"] for row in rows)
        return {"distinct_calls": len(rows), "models": dict(Counter(row["model"] for row in rows)),
                "tokens_in": sum(row["tokens_in"] for row in rows), "tokens_out": sum(row["tokens_out"] for row in rows),
                "cost_usd": round(sum(self.cost(row) for row in rows), 4),
                "latency_ms_median": ms[len(ms) // 2] if ms else None,
                "latency_ms_p95": ms[int(len(ms) * 0.95)] if ms else None}


def parse(row):
    """The JSON object in a response, or None when it is cut off or malformed."""
    if row["finish"] == "length":
        return None
    try:
        value = json.loads(row["response"])
    except ValueError:
        return None
    return value if isinstance(value, dict) else None
