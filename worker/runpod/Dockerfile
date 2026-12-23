# Contexte : worker/. Le checkpoint COCO officiel est vérifié avant d’entrer dans l’image.
FROM python:3.12-slim-bookworm
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    SUNU_RFDETR_WEIGHTS=/models/rf-detr-base.pth \
    NVIDIA_VISIBLE_DEVICES=all NVIDIA_DRIVER_CAPABILITIES=compute,utility,video
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libglib2.0-0 ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN python -m pip install --upgrade "pip==26.1.2"
RUN python -m pip install --timeout 600 --retries 8 --resume-retries 10 \
    --progress-bar off --index-url https://download.pytorch.org/whl/cu128 \
    "torch==2.8.0" "torchvision==0.23.0"
COPY pyproject.toml ./
COPY src ./src
RUN python -m pip install ".[infer]" "runpod==1.8.1" "supervision==0.32.0" \
    && python -m pip install --no-deps "trackers==2.7.0" \
    && python -c "from trackers import ByteTrackTracker; from rfdetr import RFDETRBase"
ARG SUNU_WEIGHTS_SHA256=d8f70210e425a4a4234d547737f57500bcc4ac24a333b99e33d9d5a371e0b80f
RUN mkdir -p /models \
    && python -c 'import os; from urllib.request import urlretrieve; urlretrieve("https://repo.roboflow.com/rfdetr/rf-detr-base-coco.pth", os.environ["SUNU_RFDETR_WEIGHTS"])' \
    && echo "$SUNU_WEIGHTS_SHA256  $SUNU_RFDETR_WEIGHTS" | sha256sum -c -
COPY runpod/handler.py runpod/engine.py ./
CMD ["python", "-u", "handler.py"]
