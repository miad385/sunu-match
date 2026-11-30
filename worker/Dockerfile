# Image du worker d'analyse SUNU MATCH.
# Base CUDA pour l'inférence, ffmpeg pour tout le traitement vidéo.
FROM nvidia/cuda:12.4.1-runtime-ubuntu22.04

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

RUN apt-get update && apt-get install -y --no-install-recommends \
      python3.12 python3-pip ffmpeg libgl1 libglib2.0-0 ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY pyproject.toml ./
COPY src ./src
# Les extras « infer » sont installés séparément pour garder une image de base
# légère, utilisable pour l'ingestion seule (pas de GPU requis).
RUN python3 -m pip install --break-system-packages -e ".[infer]"

ENTRYPOINT ["python3", "-m", "eav.cli"]
