# Preference service

FastAPI boundary for Karera's preference-learning research code. The initial endpoint is intentionally minimal; Bayesian posterior sampling, EIG query selection, and benchmark hooks are tracked in issue #8.

Run locally after installing dependencies:

```bash
uvicorn app.main:app --reload --port 8000
```
