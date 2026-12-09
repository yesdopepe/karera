FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY services/preference-service/pyproject.toml ./
COPY services/preference-service/app/ app/
COPY services/preference-service/karera_preference/ karera_preference/
RUN python -m pip install --no-cache-dir .
USER 10001
CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
