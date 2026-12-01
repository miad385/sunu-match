"""Tests du worker de détection C6 — SANS GPU : le détecteur est simulé.

Le vrai modèle (RF-DETR Base) n'est exercé que localement, sous le marqueur
« gpu » que la CI désélectionne avec -m "not gpu".
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path
from unittest.mock import Mock
from uuid import uuid4

import pytest

from eav import detect_worker
from eav.detect import Detection
from eav.detect_worker import run_detect, work_once_gpu
from eav.jobs import Job, JobClient
from eav.local_worker import IngestStorage


class FakeDetector:
    """Détecteur simulé : deux joueurs fixes et un ballon une image sur deux."""

    def __init__(self) -> None:
        self.calls = 0

    def infer_batch(self, frames: list, indices: list[int]) -> list[Detection]:
        self.calls += 1
        out: list[Detection] = []
        for index in indices:
            out.append(Detection(index, "player", 0.9, 10, 10, 40, 90))
            out.append(Detection(index, "player", 0.8, 100, 12, 130, 92))
            if index % 4 == 0:
                out.append(Detection(index, "ball", 0.7, 60, 60, 70, 70))
        return out


@pytest.fixture
def video(tmp_path: Path) -> Path:
    output = tmp_path / "proxy.mp4"
    subprocess.run([
        "ffmpeg", "-v", "error", "-y",
        "-f", "lavfi", "-i", "testsrc2=size=160x90:rate=25",
        "-t", "2", "-c:v", "libx264", str(output),
    ], check=True, timeout=20)
    return output


def test_run_detect_ecrit_parquet_et_resume(video: Path, tmp_path: Path) -> None:
    out = tmp_path / "out"
    result = run_detect(video, out, detector=FakeDetector(), step_fps=10.0)

    # Fichiers produits.
    assert result.detections_path.is_file() and result.detections_path.stat().st_size > 0
    assert result.tracks_path.is_file() and result.tracks_path.stat().st_size > 0
    assert result.summary_path.is_file()

    # Résumé : 25 i/s, pas de 10 i/s → stride 2 → 25 images échantillonnées.
    summary = json.loads(result.summary_path.read_text(encoding="utf-8"))
    assert summary["players_per_frame"]["median"] == 2.0
    assert summary["ball_visibility"] == 0.52  # 13 images (index % 4) sur 25
    assert summary["tracks"] >= 1
    assert 0.7 < summary["confidence"] <= 1.0
    assert summary["source"] == "auto"
    assert summary["model"] == "RF-DETR Base"
    assert summary["model_license"] == "Apache 2.0"
    assert summary["gpu_seconds"] >= 0

    # Le Parquet du ballon ne contient QUE des ballons ; les pistes, des joueurs.
    import polars as pl

    ball = pl.read_parquet(result.detections_path)
    assert set(ball["cls"].to_list()) == {"ball"}
    tracks = pl.read_parquet(result.tracks_path)
    assert tracks["track_id"].n_unique() >= 1


def test_mapping_classes_coco_brutes() -> None:
    """Verrouille la convention de classes de l'API rfdetr : pour les poids
    COCO pré-entraînés, predict renvoie les identifiants COCO BRUTS
    (1 = personne, 37 = ballon), PAS les indices contigus 0–79 de YOLO.
    Le 01/12, le mapping {0, 32} écartait 100 % des joueurs sur SN Boys."""
    import numpy as np

    from eav.detect import COCO_MAP, Detector

    assert COCO_MAP == {1: "player", 37: "ball"}

    class StubModel:
        """predict simulé : une personne (1), un ballon (37), une voiture (3)."""

        def predict(self, frame, threshold: float):  # noqa: ANN001, ANN202
            class Res:
                xyxy = np.array([[0, 0, 10, 20], [5, 5, 8, 8], [0, 0, 50, 30]], dtype=float)
                confidence = np.array([0.9, 0.8, 0.99])
                class_id = np.array([1, 37, 3])

            return Res()

    detector = Detector()
    detector._model = StubModel()  # évite le chargement des poids
    frame = np.zeros((16, 16, 3), dtype=np.uint8)
    dets = detector.infer_batch([frame], indices=[0])
    assert [d.cls for d in dets] == ["player", "ball"]  # la voiture est ignorée


def _gpu_mocks(video: Path) -> tuple[Mock, Mock, Job]:
    match, recording = str(uuid4()), str(uuid4())
    job = Job(43, "detect", match, recording, {}, 1)
    jobs, storage = Mock(spec=JobClient), Mock(spec=IngestStorage)
    jobs.claim.return_value = job
    jobs.select.return_value = [{
        "id": recording, "proxy_uri": f"proxies/{match}/{recording}/proxy.mp4", "status": "ready",
    }]
    storage.download_object.side_effect = lambda _bucket, _name, dest: shutil.copyfile(video, dest)
    return jobs, storage, job


def test_work_once_gpu_enchaine_depot_et_cloture(video: Path) -> None:
    jobs, storage, job = _gpu_mocks(video)
    status = work_once_gpu(jobs, storage, detector=FakeDetector())
    assert status == "done"

    jobs.claim.assert_called_once_with(provider="local-gpu", lease_seconds=180, types=["detect"])
    prefix = f"{job.match_id}/{job.recording_id}"
    uploads = {(c.args[0], c.args[2]): c.args[3] for c in storage.upload_object.call_args_list}
    assert uploads[("datasets", f"{prefix}/detections.parquet")] == "application/octet-stream"
    assert uploads[("datasets", f"{prefix}/tracks.parquet")] == "application/octet-stream"
    assert uploads[("proxies", f"{prefix}/summary.json")] == "application/json"

    # Une ligne par fichier Parquet, jamais de trajectoires dans Postgres.
    artifacts = jobs.insert.call_args
    assert artifacts.args[0] == "tracking_artifacts"
    kinds = {row["kind"] for row in artifacts.args[1]}
    assert kinds == {"ball_parquet", "tracks_parquet"}
    assert all(row["uri"].startswith(f"datasets/{prefix}/") for row in artifacts.args[1])

    complete = jobs.complete.call_args
    assert complete.args[0] == job.id
    assert complete.kwargs["cost_cents"] == 0
    assert complete.kwargs["gpu_seconds"] >= 0
    jobs.fail.assert_not_called()


def test_work_once_gpu_refuse_un_fichier_trop_lourd(video: Path, monkeypatch) -> None:
    jobs, storage, _job = _gpu_mocks(video)
    monkeypatch.setattr(detect_worker, "MAX_FILE_BYTES", 1024)
    status = work_once_gpu(jobs, storage, detector=FakeDetector())
    assert status == "failed"
    storage.upload_object.assert_not_called()
    jobs.insert.assert_not_called()
    jobs.complete.assert_not_called()
    assert "50 Mo par fichier" in jobs.fail.call_args.args[1]


def test_work_once_gpu_sans_aperçu_echoue_proprement() -> None:
    match, recording = str(uuid4()), str(uuid4())
    job = Job(44, "detect", match, recording, {}, 1)
    jobs, storage = Mock(spec=JobClient), Mock(spec=IngestStorage)
    jobs.claim.return_value = job
    jobs.select.return_value = [{"id": recording, "proxy_uri": None, "status": "uploaded"}]
    status = work_once_gpu(jobs, storage, detector=FakeDetector())
    assert status == "failed"
    assert "aperçu" in jobs.fail.call_args.args[1].lower()


def test_file_vide_renvoie_idle() -> None:
    jobs, storage = Mock(spec=JobClient), Mock(spec=IngestStorage)
    jobs.claim.return_value = None
    assert work_once_gpu(jobs, storage, detector=FakeDetector()) == "idle"
    storage.download_object.assert_not_called()


@pytest.mark.gpu
def test_vrai_modele_sur_clip_synthetique(video: Path, tmp_path: Path) -> None:
    """Exige le GPU local et le téléchargement des poids : jamais en CI."""
    import torch

    if not torch.cuda.is_available():
        pytest.fail("GPU CUDA attendu pour le marqueur « gpu »")
    from eav.detect import Detector

    result = run_detect(video, tmp_path / "out", detector=Detector(), step_fps=5.0)
    assert result.summary["gpu_seconds"] > 0
    assert result.summary["vram_max_mb"] is not None
