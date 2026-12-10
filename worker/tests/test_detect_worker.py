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
    # C7 (D-21) : sans délimitation du terrain, la confiance est plafonnée
    # à 0,5 — la moyenne du détecteur simulé (≈ 0,83) est donc plafonnée.
    assert summary["confidence"] == 0.5
    assert summary["pitch_calibrated"] is False
    assert summary["persons_excluded_offpitch"] == 0.0
    assert summary["track_median_frames"] >= 1
    assert summary["tracks_ge_25_frames"] >= 0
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


def test_images_de_controle_portent_les_boites(video: Path, tmp_path: Path) -> None:
    """D-25.3 : les images de contrôle portent les boîtes des joueurs —
    cléydes par l'indice ÉCHANTILLONNÉ (à stride 2, les cibles théoriques
    5/25/45 tombent entre deux images et doivent être rapportées à l'image
    réellement lue, sinon aucune boîte n'y est dessinée)."""
    import cv2
    import numpy as np

    result = run_detect(video, tmp_path / "out", detector=FakeDetector(), step_fps=10.0)
    assert len(result.control_paths) == 3
    cible_vert = np.array([80, 220, 80], dtype=np.int16)  # BGR des boîtes joueurs
    for path in result.control_paths:
        img = cv2.imread(str(path))
        assert img is not None
        dist = np.abs(img.astype(np.int16) - cible_vert).sum(axis=2)
        assert int((dist < 60).sum()) > 50, f"aucune boîte joueur dans {path.name}"


class PitchFakeDetector:
    """Un joueur dans le pentagone, un joueur profond dans le triangle
    exclu, un ballon dedans et un ballon loin du bord (une image sur quatre).
    Les positions sont à 30 px ou plus des bords : testsrc2 a un décor en
    mouvement que le suivi de caméra suit légitimement (~15 px de glissement
    sur 2 s), sans que cela change le verdict dedans/dehors."""

    def infer_batch(self, frames: list, indices: list[int]) -> list[Detection]:
        out: list[Detection] = []
        for index in indices:
            out.append(Detection(index, "player", 0.9, 30, 30, 50, 60))    # pieds (40, 60)
            out.append(Detection(index, "player", 0.85, 140, 55, 160, 85))  # pieds (150, 85)
            if index % 4 == 0:
                out.append(Detection(index, "ball", 0.7, 54, 44, 66, 50))    # dedans (60, 50)
                out.append(Detection(index, "ball", 0.6, 140, 78, 160, 88))  # loin (> marge)
        return out


def test_run_detect_avec_polygone_exclut_le_hors_terrain(video: Path, tmp_path: Path) -> None:
    """D-21 : seules les personnes dont les pieds sont dans le polygone
    comptent (E-038) ; E-039 (C8) : le ballon est jugé sur sa TRAJECTOIRE —
    une piste qui entre dans la zone est gardée, une détection isolée loin
    du match est écartée. Le polygone est resserré des bords pour que le
    glissement naturel du suivi (~15 px sur testsrc2) ne puisse pas amener
    la zone jusqu'au ballon lointain."""
    pentagone = [(0.15, 0.15), (0.85, 0.15), (0.85, 0.55), (0.5, 0.85), (0.15, 0.85)]
    result = run_detect(
        video, tmp_path / "out", detector=PitchFakeDetector(), step_fps=10.0,
        pitch_polygon=pentagone, reference_ms=0,
    )
    summary = json.loads(result.summary_path.read_text(encoding="utf-8"))
    assert summary["pitch_calibrated"] is True
    assert summary["players_per_frame"]["median"] == 1.0   # un seul joueur compté
    assert summary["persons_excluded_offpitch"] == 0.5     # un joueur sur deux exclu
    assert summary["ball_visibility"] == 0.52              # le ballon proche est gardé
    assert 0.6 < summary["confidence"] <= 0.85             # pas de plafond, pas de maquillage
    # Les exclus sont conservés pour l'extrait de contrôle (grisés).
    assert any(d.cls == "player" for d in result.excluded)
    # Le Parquet du ballon ne contient que les ballons gardés (13 images).
    import polars as pl

    ball = pl.read_parquet(result.detections_path)
    assert len(ball) == 13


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

        def predict(self, frame, threshold: float):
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

    jobs.claim.assert_called_once_with(provider="local-gpu", lease_seconds=180, types=["detect", "stats"])
    prefix = f"{job.match_id}/{job.recording_id}"
    uploads = {(c.args[0], c.args[2]): c.args[3] for c in storage.upload_object.call_args_list}
    assert uploads[("datasets", f"{prefix}/detections.parquet")] == "application/octet-stream"
    assert uploads[("datasets", f"{prefix}/tracks.parquet")] == "application/octet-stream"
    assert uploads[("proxies", f"{prefix}/summary.json")] == "application/json"

    # Une ligne par fichier Parquet, jamais de trajectoires dans Postgres.
    # Les images de contrôle restent hors de la table (contrainte CHECK de
    # 0001) : l'application les lit par convention control-N.jpg.
    artifacts = jobs.insert.call_args
    assert artifacts.args[0] == "tracking_artifacts"
    kinds = {row["kind"] for row in artifacts.args[1]}
    assert kinds == {"ball_parquet", "tracks_parquet"}
    assert all(
        row["uri"].startswith(f"datasets/{prefix}/") or row["uri"].startswith(f"proxies/{prefix}/")
        for row in artifacts.args[1]
    )

    complete = jobs.complete.call_args
    assert complete.args[0] == job.id
    assert complete.kwargs["cost_cents"] == 0
    assert complete.kwargs["gpu_seconds"] >= 0
    jobs.fail.assert_not_called()


def test_work_once_gpu_lit_la_delimitation_du_terrain(video: Path) -> None:
    """D-21 : si le responsable a tracé le terrain, le worker le lit dans
    pitch_calibrations et filtre avec (E-038)."""
    jobs, storage, _job = _gpu_mocks(video)
    recordings_rows = jobs.select.return_value

    def _select(table: str, filtres: dict, colonnes: str, **kwargs: object) -> list:
        if table == "pitch_calibrations":
            return [{"polygon": [[0, 0], [1, 0], [1, 0.5], [0.5, 1], [0, 1]], "reference_ms": 0}]
        return recordings_rows

    jobs.select.side_effect = _select
    status = work_once_gpu(jobs, storage, detector=PitchFakeDetector())
    assert status == "done"
    tables = {call.args[0] for call in jobs.select.call_args_list}
    assert "pitch_calibrations" in tables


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


def test_work_once_gpu_carte_du_complexe(video: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """C9 : un match rattaché à un terrain loué → la carte du complexe est
    reconstruite depuis la base (terrain, grand terrain, poste) et passée à
    run_detect, avec les repères manuels et le format du match."""
    match, recording = str(uuid4()), str(uuid4())
    pitch_id, spot_id = str(uuid4()), str(uuid4())
    job = Job(44, "detect", match, recording, {}, 1)
    jobs, storage = Mock(spec=JobClient), Mock(spec=IngestStorage)
    jobs.claim.return_value = job

    def _select(table: str, _match: dict, _fields: str, order: str | None = None) -> list:
        if table == "recordings":
            return [{"id": recording,
                     "proxy_uri": f"proxies/{match}/{recording}/proxy.mp4",
                     "status": "ready"}]
        if table == "matches":
            return [{"venue_pitch_id": pitch_id, "camera_spot_id": spot_id,
                     "format": "8x8"}]
        if table == "venue_pitches":
            return [{"field_id": "f1",
                     "polygon_m": [[33.75, 52.75], [67.5, 52.75],
                                   [67.5, 105.5], [33.75, 105.5]],
                     "custom_lines": None}]
        if table == "venue_fields":
            return [{"length_m": 105.5, "width_m": 67.5,
                     "marking_template": "full_11", "custom_lines": None}]
        if table == "venue_camera_spots":
            return [{"x_m": 68.5, "y_m": 78.0, "height_m": 1.6}]
        if table == "pitch_calibrations":
            return []
        if table == "recording_calibrations":
            return [{"method": "landmarks",
                     "landmarks": [{"image": [10, 20], "ground": [50.0, 60.0]}]}]
        if table == "analysis_team_overrides":
            return []
        raise AssertionError(f"table inattendue : {table}")

    jobs.select.side_effect = _select
    storage.download_object.side_effect = \
        lambda _bucket, _name, dest: shutil.copyfile(video, dest)

    captured: dict = {}

    def _fake_run_detect(proxy: Path, out_dir: Path, **kwargs: object):
        captured.update(kwargs)
        out_dir.mkdir(parents=True, exist_ok=True)
        det = out_dir / "detections.parquet"
        det.write_bytes(b"det")
        tracks = out_dir / "tracks.parquet"
        tracks.write_bytes(b"trk")
        summary = out_dir / "summary.json"
        summary.write_text("{}", encoding="utf-8")
        return detect_worker.DetectResult(det, tracks, summary, {})

    monkeypatch.setattr(detect_worker, "run_detect", _fake_run_detect)
    status = work_once_gpu(jobs, storage, detector=FakeDetector())

    assert status == "done"
    vm = captured["venue_map"]
    assert vm is not None
    assert vm.length_m == 105.5 and vm.width_m == 67.5
    assert vm.pitch_polygon_m[0] == (33.75, 52.75)
    assert vm.spot == (68.5, 78.0, 1.6)
    # C12 : un repère sans instant vaut pour reference_ms (0) → image 0.
    assert captured["landmarks"] == [{"image": [10, 20], "ground": [50.0, 60.0], "frame": 0}]
    assert captured["match_format"] == "8x8"
    # La doublure copie la vidéo pour TOUT objet : le sensors.json est donc
    # illisible, et le job continue sans gyro (dégradation gracieuse).
    assert captured["sensors"] is None


def test_work_once_gpu_sans_carte_repli_c8(video: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """C9 : un match sans terrain rattaché → aucune carte, le job tourne
    exactement comme en C8 (venue_map, repères et format à None)."""
    jobs, storage, _job = _gpu_mocks(video)
    captured: dict = {}

    def _fake_run_detect(proxy: Path, out_dir: Path, **kwargs: object):
        captured.update(kwargs)
        out_dir.mkdir(parents=True, exist_ok=True)
        det = out_dir / "detections.parquet"
        det.write_bytes(b"det")
        tracks = out_dir / "tracks.parquet"
        tracks.write_bytes(b"trk")
        summary = out_dir / "summary.json"
        summary.write_text("{}", encoding="utf-8")
        return detect_worker.DetectResult(det, tracks, summary, {})

    monkeypatch.setattr(detect_worker, "run_detect", _fake_run_detect)
    status = work_once_gpu(jobs, storage, detector=FakeDetector())

    assert status == "done"
    assert captured["venue_map"] is None
    assert captured["landmarks"] is None
    assert captured["match_format"] is None


def test_cadence_reelle_et_image_non_recalee(tmp_path: Path) -> None:
    """sample_fps reflète fps/stride (12,5 i/s à 25 i/s avec step_fps=10) et
    write_control_images n'hérite pas d'une projection distante sur une image non recalée."""
    import cv2
    import numpy as np

    from eav.calibration import CalibrationResult, FrameCalibration, HomographyProjection, VenueMap

    clip = tmp_path / "clip.mp4"
    writer = cv2.VideoWriter(str(clip), cv2.VideoWriter_fourcc(*"mp4v"), 25.0, (160, 90))
    for _ in range(25):
        writer.write(np.full((90, 160, 3), (30, 110, 30), dtype=np.uint8))
    writer.release()

    result = run_detect(clip, tmp_path / "out", detector=FakeDetector(), step_fps=10.0)
    assert result.summary["requested_sample_fps"] == 10.0
    assert result.summary["sample_fps"] == pytest.approx(12.5)

    vm = VenueMap(105.0, 68.0, "full_11", pitch_polygon_m=[(0.0, 0.0), (68.0, 0.0), (68.0, 105.0), (0.0, 105.0)])
    proj = HomographyProjection(np.eye(3))
    calib = CalibrationResult(frames={
        0: FrameCalibration(0, proj, 0.9, 1.0, True, "reperes"),
        12: FrameCalibration(12, None, 0.0, float("nan"), False, "aucun"),
    })
    blank = np.zeros((90, 160, 3), dtype=np.uint8)
    ctrl_dir = tmp_path / "ctrl"
    ctrl_dir.mkdir()
    paths = detect_worker.write_control_images(
        {12: blank}, ctrl_dir, None, None, None, [], [], [], stride=2, calib=calib, venue_map=vm,
    )
    rendered = cv2.imread(str(paths[0]))
    assert rendered is not None
    # L'avertissement orange « image non recalee » est dessiné en haut (y < 40), aucun gabarit en bas.
    assert np.any(rendered[:40, :, 2] > 180)
    assert np.all(rendered[40:, :, :] < 20)


def test_split_by_membership_apparie_boites_lissees_par_iou() -> None:
    """ByteTrack renvoie des boîtes float32 légèrement lissées : _split_by_membership
    doit exclure les détections hors match même sans égalité exacte des flottants."""
    from eav.calibration import MembershipResult
    from eav.detect import Detection
    from eav.track import Track

    d_in = Detection(0, "player", 0.9, 10.0, 10.0, 30.0, 60.0)
    d_out = Detection(0, "player", 0.9, 100.0, 10.0, 120.0, 60.0)
    tracks = [
        Track(track_id=1, frames=[0], boxes=[(10.4, 10.2, 30.3, 60.1)], last_seen=0),
        Track(track_id=2, frames=[0], boxes=[(100.5, 9.8, 120.2, 59.9)], last_seen=0),
    ]
    mem = MembershipResult(in_match={1: [True], 2: [False]})
    kept, excluded = detect_worker._split_by_membership([d_in, d_out], tracks, mem)
    assert kept == [d_in] and excluded == [d_out]


def test_source_detector_reprend_le_ballon_sur_tuile_ciblee(video: Path) -> None:
    """Lorsque le ballon disparaît 1 image, SourceDetector le cherche sur une tuile
    prédite avec seuil 0,22 et restaure le seuil initial ensuite."""
    import numpy as np

    from eav.detect import SourceDetector

    class _StubDet:
        def __init__(self) -> None:
            self.conf = 0.35
            self.confs_seen: list[float] = []

        def infer_batch(self, frames: list[np.ndarray], indices: list[int]) -> list[Detection]:
            self.confs_seen.append(float(self.conf))
            _h, w = frames[0].shape[:2]
            idx = indices[0]
            # Image 0 pleine taille : joueurs + ballon ; image 1 : détecte ballon uniquement sur tuile (< pleine largeur)
            out = [Detection(idx, "player", 0.9, 10, 10, 30, 50)]
            if idx == 0 or w < 160:
                out.append(Detection(idx, "ball", 0.28, 30, 30, 38, 38))
            return out

    inner = _StubDet()
    sd = SourceDetector(inner, video, proxy_fps=25.0, tiled=True)
    try:
        frame = np.zeros((90, 160, 3), dtype=np.uint8)
        d0 = sd.infer_batch([frame], [0])
        assert any(d.cls == "ball" for d in d0)
        d1 = sd.infer_batch([frame], [1])
        assert any(d.cls == "ball" for d in d1)
        # Lot 4A : seuil de la passe ciblée abaissé à 0,16 (ballon lointain en 180°).
        assert 0.16 in inner.confs_seen
        assert inner.conf == pytest.approx(0.35)
    finally:
        sd.close()


def test_panoramic_strips_et_dedup_sur_4k(tmp_path: Path) -> None:
    """Un flux panoramique (>= 2.1x ratio) est découpé en 3 bandes horizontales avec chevauchement."""
    import cv2
    import numpy as np

    from eav.detect import SourceDetector, panoramic_strips

    strips = panoramic_strips(4096, 1080)
    assert len(strips) == 3
    assert strips[0][0] == 0
    assert strips[-1][2] == 4096
    assert strips[0][2] > strips[1][0]  # chevauchement effectif

    pano_vid = tmp_path / "pano.mp4"
    writer = cv2.VideoWriter(str(pano_vid), cv2.VideoWriter_fourcc(*"mp4v"), 25.0, (1280, 360))
    for _ in range(3):
        writer.write(np.zeros((360, 1280, 3), dtype=np.uint8))
    writer.release()

    class _PanoStub:
        def __init__(self) -> None:
            self.conf = 0.35
            self.calls = 0

        def infer_batch(self, frames: list[np.ndarray], indices: list[int]) -> list[Detection]:
            self.calls += len(frames)
            return [Detection(indices[0], "player", 0.9, 10, 10, 40, 80)]

    inner = _PanoStub()
    sd = SourceDetector(inner, pano_vid, proxy_fps=25.0, tiled=True)
    try:
        proxy = np.zeros((360, 1280, 3), dtype=np.uint8)
        dets = sd.infer_batch([proxy], [0])
        assert inner.calls >= 3  # 3 bandes panoramiques évaluées
        assert any(d.cls == "player" for d in dets)
    finally:
        sd.close()



def test_reprise_detect_checkpoint_saute_les_frames_deja_traitees(tmp_path: Path) -> None:
    """detect_checkpoint.json permet de reprendre l'analyse sans ré-inférer les frames déjà sauvées."""
    import cv2
    import numpy as np

    vid = tmp_path / "resume.mp4"
    writer = cv2.VideoWriter(str(vid), cv2.VideoWriter_fourcc(*"mp4v"), 10.0, (160, 90))
    for _ in range(10):
        writer.write(np.zeros((90, 160, 3), dtype=np.uint8))
    writer.release()

    out_dir = tmp_path / "out"
    out_dir.mkdir()
    ckpt = {
        "proxy": "resume.mp4",
        "stride": 1,
        "last_index": 5,
        "detections": [[2, "ball", 0.9, 10.0, 10.0, 18.0, 18.0]],
    }
    (out_dir / "detect_checkpoint.json").write_text(json.dumps(ckpt), encoding="utf-8")

    class _ResumeDet:
        def __init__(self) -> None:
            self.seen: list[int] = []

        def infer_batch(self, _frames: list[np.ndarray], indices: list[int]) -> list[Detection]:
            self.seen.extend(indices)
            return [Detection(idx, "ball", 0.85, 12.0, 12.0, 20.0, 20.0) for idx in indices]

    import pyarrow.parquet as pq

    from eav.detect_worker import CheckpointUnavailable

    det = _ResumeDet()
    with pytest.raises(CheckpointUnavailable):
        run_detect(vid, out_dir, detector=det, step_fps=5.0, require_checkpoint=True)
    assert not det.seen
    snapshots: list[int] = []
    res = run_detect(vid, out_dir, detector=det, step_fps=10.0, pitch=None, require_checkpoint=True,
                     on_checkpoint=lambda path: snapshots.append(json.loads(path.read_text())["last_index"]))
    assert snapshots == [det.seen[-1]]
    assert det.seen and all(idx > 5 for idx in det.seen)
    assert not (out_dir / "detect_checkpoint.json").exists()
    table = pq.read_table(res.detections_path)
    frames_written = sorted(set(table["frame"].to_pylist()))
    assert 2 in frames_written and all(idx in frames_written for idx in det.seen)


def test_interruption_sauve_checkpoint_immediat(tmp_path: Path) -> None:
    """Une interruption en cours de détection écrit aussitôt detect_checkpoint.json."""
    import cv2
    import numpy as np

    vid = tmp_path / "pause_ckpt.mp4"
    writer = cv2.VideoWriter(str(vid), cv2.VideoWriter_fourcc(*"mp4v"), 10.0, (160, 90))
    for _ in range(8):
        writer.write(np.zeros((90, 160, 3), dtype=np.uint8))
    writer.release()

    out_dir = tmp_path / "out"
    out_dir.mkdir()

    class _InterruptDet:
        def infer_batch(self, _frames: list[np.ndarray], indices: list[int]) -> list[Detection]:
            return [Detection(idx, "ball", 0.9, 10.0, 10.0, 18.0, 18.0) for idx in indices]

    def stop_after_first_batch(frac: float, _msg: str) -> None:
        if frac > 0.0:
            raise RuntimeError("interrompu")

    with pytest.raises(RuntimeError, match="interrompu"):
        run_detect(vid, out_dir, detector=_InterruptDet(), step_fps=10.0, pitch=None, on_progress=stop_after_first_batch)

    ckpt_file = out_dir / "detect_checkpoint.json"
    assert ckpt_file.is_file()
    saved = json.loads(ckpt_file.read_text(encoding="utf-8"))
    assert saved["last_index"] == 3 and len(saved["detections"]) == 4


def test_budget_de_temps_met_en_pause_puis_reprend_a_l_identique(tmp_path: Path) -> None:
    """Match long (#634) : au budget atteint, pause propre + point de reprise ; la reprise
    termine sans ré-inférer et donne les mêmes détections qu'une passe continue."""
    import cv2
    import numpy as np
    import pyarrow.parquet as pq

    from eav.detect_worker import DetectionPaused

    vid = tmp_path / "long.mp4"
    writer = cv2.VideoWriter(str(vid), cv2.VideoWriter_fourcc(*"mp4v"), 10.0, (160, 90))
    for _ in range(24):
        writer.write(np.zeros((90, 160, 3), dtype=np.uint8))
    writer.release()

    class _Det:
        def __init__(self) -> None:
            self.seen: list[int] = []
            self.state: dict = {}

        def infer_batch(self, _frames: list[np.ndarray], indices: list[int]) -> list[Detection]:
            self.seen.extend(indices)
            return [Detection(i, "ball", 0.9, 10.0 + i, 10.0, 18.0 + i, 18.0) for i in indices]

        def checkpoint_state(self) -> dict:
            return {"vu": len(self.seen)}

        def restore_state(self, state: dict) -> None:
            self.state = state

    sent: list[Path] = []
    first = _Det()
    out = tmp_path / "out"
    with pytest.raises(DetectionPaused) as pause:
        run_detect(vid, out, detector=first, step_fps=10.0, pitch=None,
                   deadline=0.0, on_checkpoint=sent.append)
    assert pause.value.last_index == 3 and first.seen == [0, 1, 2, 3]
    assert sent and sent[-1].is_file()
    saved = json.loads(sent[-1].read_text(encoding="utf-8"))
    assert saved["detector_state"] == {"vu": 4}

    second = _Det()
    res = run_detect(vid, out, detector=second, step_fps=10.0, pitch=None)
    assert second.state == {"vu": 4}
    assert second.seen and min(second.seen) == 4
    resumed = sorted(set(pq.read_table(res.detections_path)["frame"].to_pylist()))

    continuous = run_detect(vid, tmp_path / "ref", detector=_Det(), step_fps=10.0, pitch=None)
    assert resumed == sorted(set(pq.read_table(continuous.detections_path)["frame"].to_pylist()))


def test_point_de_reprise_periodique_confie_a_l_envoi(tmp_path: Path) -> None:
    """Le point de reprise part sur R2 à intervalle de temps, sans arrêter l'analyse."""
    import cv2
    import numpy as np

    vid = tmp_path / "periodique.mp4"
    writer = cv2.VideoWriter(str(vid), cv2.VideoWriter_fourcc(*"mp4v"), 10.0, (160, 90))
    for _ in range(12):
        writer.write(np.zeros((90, 160, 3), dtype=np.uint8))
    writer.release()

    class _Det:
        def infer_batch(self, _frames: list[np.ndarray], indices: list[int]) -> list[Detection]:
            return []

    sent: list[int] = []

    def boom(path: Path) -> None:
        sent.append(json.loads(path.read_text(encoding="utf-8"))["last_index"])
        raise OSError("réseau coupé")  # un envoi raté ne doit pas arrêter l'analyse

    run_detect(vid, tmp_path / "out", detector=_Det(), step_fps=10.0, pitch=None,
               checkpoint_every_s=0.0, on_checkpoint=boom)
    assert sent[:2] == [3, 7]
