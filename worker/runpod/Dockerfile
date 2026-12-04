# Contexte : worker/ ou sa copie réduite. Les poids COCO validés restent hors Git.
FROM python:3.12-slim-bookworm
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    SUNU_RFDETR_WEIGHTS=/models/rf-detr-base.pth \
    NVIDIA_VISIBLE_DEVICES=all NVIDIA_DRIVER_CAPABILITIES=compute,utility
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libglib2.0-0 ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN python -m pip install --index-url https://download.pytorch.org/whl/cu128 \
    "torch==2.8.0" "torchvision==0.23.0"
COPY pyproject.toml ./
COPY src ./src
RUN python -m pip install ".[infer]" "runpod==1.8.1" "supervision==0.32.0" \
    && python -m pip install --no-deps "trackers==2.7.0" \
    && python -c "from trackers import ByteTrackTracker; from rfdetr import RFDETRBase"
COPY runpod/handler.py runpod/engine.py ./
COPY runpod/rf-detr-base.pth /models/rf-detr-base.pth
ARG SUNU_WEIGHTS_SHA256
RUN test -n "$SUNU_WEIGHTS_SHA256" \
    && echo "$SUNU_WEIGHTS_SHA256  $SUNU_RFDETR_WEIGHTS" | sha256sum -c -
CMD ["python", "-u", "handler.py"]
