FROM node:22-alpine AS web-build

WORKDIR /web
COPY services/web/package.json services/web/package-lock.json* ./
RUN npm ci
COPY services/web/ ./
RUN npx tsc --noEmit && npx vite build --outDir /web/dist


FROM python:3.12-slim

WORKDIR /app
COPY services/api/pyproject.toml ./
COPY services/api/src ./src
COPY --from=web-build /web/dist ./src/callsight/static
# Add diarize for speaker separation in mono recordings (CPU PyTorch):
#   docker compose build --build-arg EXTRAS=asr,diarize
ARG EXTRAS=asr
# PyPI's torch bundles ~4 GB of CUDA libraries; the worker runs on CPU, so add the CPU index
# (its +cpu builds win on version). Resolved in one pass: preinstalling torch made pip backtrack.
RUN case ",${EXTRAS}," in *,diarize,*) cpu="--extra-index-url https://download.pytorch.org/whl/cpu" ;; esac; \
    pip install --no-cache-dir $cpu ".[${EXTRAS}]"

RUN useradd --create-home appuser
USER appuser
# Whisper models download here on first use; compose mounts a volume so they persist.
RUN mkdir -p /home/appuser/.cache

EXPOSE 8000
CMD ["uvicorn", "callsight.api:app", "--host", "0.0.0.0", "--port", "8000"]
