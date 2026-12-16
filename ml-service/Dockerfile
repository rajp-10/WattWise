FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    WATTWISE_ARTIFACT_DIR=/app/artifacts \
    WATTWISE_MODEL_DIR=/app/artifacts

WORKDIR /app

RUN groupadd --system wattwise \
    && useradd --system --gid wattwise --create-home wattwise

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY --chown=wattwise:wattwise app/ ./app/
COPY --chown=wattwise:wattwise scripts/ ./scripts/
COPY --chown=wattwise:wattwise artifacts/ ./artifacts/

RUN chown wattwise:wattwise /app

USER wattwise

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD ["python", "-c", "import sys, urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3).status == 200 else 1)"]

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
