"""Worker GPU local : détection et suivi sur le proxy d'analyse (job « detect »).

C6 (D-17) : tourne sur la carte NVIDIA du poste de développement, sans aucune
dépense. Le bail est court (180 s) et renouvelé toutes les 60 s pendant le
calcul : un PC éteint est détecté en 3 minutes (E-031), et le bouton
« Relancer l'analyse » (retry_analysis) reprend proprement.

Sorties — jamais de trajectoires dans Postgres (AGENTS.md) :
- <match>/<enregistrement>/detections.parquet dans le bucket privé « datasets »
  (détections du ballon, kind 'ball_parquet') ;
- <match>/<enregistrement>/tracks.parquet, même préfixe (pistes des joueurs,
  kind 'tracks_parquet' — chaque détection de joueur aboutit dans une piste,
  rien n'est perdu) ;
- <match>/<enregistrement>/summary.json dans « proxies », lisible par
  l'équipe du match : médiane de joueurs par image, visibilité du ballon,
  nombre de pistes, confiance moyenne, modèle et licence, durée GPU et VRAM.
"""
from __future__ import annotations

import json
import logging
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Self

import httpx
import numpy as np

from .detect import Detection, Detector, detections_to_table, iter_frames
from .ingest import probe
from .jobs import JobClient
from .local_worker import IngestStorage, load_work_settings
from .track import Track, track_detections

LOGGER = logging.getLogger(__name__)

# Offre Free : 50 Mo par fichier (E-028). Un fichier plus lourd fait échouer
# le job proprement, sans dépôt partiel.
MAX_FILE_BYTES = 50_000_000

LEASE_SECONDS = 180          # bail court (E-031)
RENEW_EVERY_SECONDS = 60.0   # renouvelé pendant le calcul

MODEL_NAME = "RF-DETR Base"
MODEL_LICENSE = "Apache 2.0"

WorkStatus = str  # "idle" | "done" | "failed"


class DetectionJobError(RuntimeError):
    """Motif sans secret que l'utilisateur peut lire."""


@dataclass
class DetectResult:
    """Résultat local d'une détection : fichiers produits et mesures."""

    detections_path: Path
    tracks_path: Path
    summary_path: Path
    summary: dict[str, Any]
    tracks: list[Track] = field(default_factory=list)
    ball_detections: list[Detection] = field(default_factory=list)


def _percentile(values: list[float], q: float) -> float:
    if not values:
        return 0.0
    return float(np.percentile(np.asarray(values, dtype=float), q))


def build_summary(
    detections: list[Detection],
    tracks: list[Track],
    sampled_frames: int,
    gpu_seconds: float,
    vram_max_mb: float | None,
) -> dict[str, Any]:
    """Résumé lisible par l'équipe : volumes, confiance, modèle, coût.

    AGENTS.md : toute statistique porte `confidence` et `source`. Ici tout est
    « auto » (jamais validé humainement) et la confiance est la moyenne des
    confiances du détecteur.
    """
    players = [d for d in detections if d.cls == "player"]
    ball = [d for d in detections if d.cls == "ball"]
    per_frame: dict[int, int] = {}
    for d in players:
        per_frame[d.frame] = per_frame.get(d.frame, 0) + 1
    counts = list(per_frame.values())
    conf_mean = float(np.mean([d.conf for d in detections])) if detections else 0.0
    ball_frames = {d.frame for d in ball}
    return {
        "players_per_frame": {
            "median": _percentile(counts, 50),
            "p10": _percentile(counts, 10),
            "p90": _percentile(counts, 90),
        },
        "ball_visibility": round(len(ball_frames) / sampled_frames, 4) if sampled_frames else 0.0,
        "tracks": len(tracks),
        "confidence": round(conf_mean, 4),
        "source": "auto",
        "model": MODEL_NAME,
        "model_license": MODEL_LICENSE,
        "gpu_seconds": round(gpu_seconds, 2),
        "vram_max_mb": round(vram_max_mb, 1) if vram_max_mb is not None else None,
    }


def run_detect(
    proxy: Path,
    out_dir: Path,
    *,
    detector: Detector | None = None,
    step_fps: float = 10.0,
) -> DetectResult:
    """Détecte joueurs et ballon sur un proxy local, puis suit les joueurs.

    `detector` est injectable : les tests passent un détecteur simulé, sans
    GPU. `step_fps` est le pas d'échantillonnage (10 i/s par défaut).
    """
    if not proxy.is_file():
        raise DetectionJobError(f"Proxy introuvable : {proxy}")
    out_dir.mkdir(parents=True, exist_ok=True)
    info = probe(proxy)
    fps = float(info.fps or 25.0)
    stride = max(1, round(fps / step_fps))

    det = detector or Detector()
    vram_probe = None
    try:
        import torch

        if torch.cuda.is_available():
            torch.cuda.reset_peak_memory_stats()
            vram_probe = torch.cuda
    except ImportError:
        vram_probe = None

    start = time.monotonic()
    detections: list[Detection] = []
    batch: list[np.ndarray] = []
    batch_indices: list[int] = []
    sampled = 0
    for index, frame in iter_frames(proxy, stride=stride):
        batch.append(frame)
        batch_indices.append(index)
        if len(batch) == 4:
            detections.extend(det.infer_batch(batch, batch_indices))
            batch, batch_indices = [], []
        sampled += 1
    if batch:
        detections.extend(det.infer_batch(batch, batch_indices))
    gpu_seconds = time.monotonic() - start

    players = [d for d in detections if d.cls == "player"]
    ball = [d for d in detections if d.cls == "ball"]
    tracks = track_detections(players)
    # reject_offpitch_tracks exige une homographie (job « calibrate », pas
    # encore câblé) : sans positions en mètres il écarterait TOUTES les
    # pistes. Il sera appelé quand la calibration existera.

    vram_max_mb = None
    if vram_probe is not None:
        vram_max_mb = float(vram_probe.max_memory_allocated()) / 1_000_000

    detections_path = out_dir / "detections.parquet"
    tracks_path = out_dir / "tracks.parquet"
    summary_path = out_dir / "summary.json"

    detections_to_table(ball).write_parquet(detections_path)  # ballon : kind 'ball_parquet'
    from .track import tracks_to_table

    tracks_to_table(tracks).write_parquet(tracks_path)
    summary = build_summary(detections, tracks, sampled, gpu_seconds, vram_max_mb)
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    return DetectResult(detections_path, tracks_path, summary_path, summary, tracks, ball)


def write_annotated_excerpt(
    proxy: Path,
    result: DetectResult,
    out: Path,
    *,
    seconds: float = 30.0,
) -> Path:
    """Produit un extrait MP4 annoté (boîtes + numéros de piste), local
    uniquement : jamais envoyé, jamais dans Git (D-11, contrôle visuel C6)."""
    import cv2

    info = probe(proxy)
    fps = float(info.fps or 25.0)
    width, height = int(info.width), int(info.height)
    max_frame = int(seconds * fps)

    boxes_by_frame: dict[int, list[tuple[str, float, float, float, float]]] = {}
    for t in result.tracks:
        for f, box in zip(t.frames, t.boxes):
            boxes_by_frame.setdefault(f, []).append((f"#{t.track_id}", *box))
    for d in result.ball_detections:
        boxes_by_frame.setdefault(d.frame, []).append(("ballon", d.x1, d.y1, d.x2, d.y2))

    writer = cv2.VideoWriter(
        str(out), cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height)
    )
    try:
        for index, frame in iter_frames(proxy, stride=1, max_frames=max_frame):
            for label, x1, y1, x2, y2 in boxes_by_frame.get(index, []):
                color = (0, 215, 255) if label == "ballon" else (80, 220, 80)
                cv2.rectangle(frame, (int(x1), int(y1)), (int(x2), int(y2)), color, 2)
                cv2.putText(
                    frame, label, (int(x1), max(16, int(y1) - 6)),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, color, 2,
                )
            writer.write(frame)
    finally:
        writer.release()
    return out


def _check_size(path: Path) -> None:
    """E-028 : refuse proprement tout fichier au-delà du plafond de l'offre."""
    size = path.stat().st_size
    if size > MAX_FILE_BYTES:
        raise DetectionJobError(
            f"Fichier de {size / 1_000_000:.2f} Mo : l'offre actuelle accepte 50 Mo par fichier."
        )


class _LeaseRenewer:
    """Renouvelle le bail du job toutes les 60 s pendant le calcul (E-031)."""

    def __init__(self, jobs: JobClient, job_id: int) -> None:
        self._jobs = jobs
        self._job_id = job_id
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._loop, daemon=True)

    def __enter__(self) -> Self:
        self._thread.start()
        return self

    def __exit__(self, *_: object) -> None:
        self._stop.set()
        self._thread.join(timeout=5)

    def _loop(self) -> None:
        while not self._stop.wait(RENEW_EVERY_SECONDS):
            try:
                self._jobs.renew_lease(self._job_id, LEASE_SECONDS)
            except (httpx.HTTPError, ValueError):
                LOGGER.warning("Bail du job %s non renouvelé (réseau) ; nouvel essai dans 60 s.", self._job_id)


def work_once_gpu(
    jobs: JobClient,
    storage: IngestStorage,
    *,
    detector: Detector | None = None,
) -> WorkStatus:
    """Réserve, traite puis clôture au plus un job « detect » (provider local-gpu)."""
    job = jobs.claim(provider="local-gpu", lease_seconds=LEASE_SECONDS, types=["detect"])
    if job is None:
        return "idle"
    try:
        if job.type != "detect" or not job.match_id or not job.recording_id:
            raise DetectionJobError("Job de détection incomplet.")
        rows = jobs.select("recordings", {"id": job.recording_id}, "id,proxy_uri,status")
        if not rows or not rows[0].get("proxy_uri"):
            raise DetectionJobError("Aucun aperçu disponible pour cet enregistrement.")
        proxy_uri = str(rows[0]["proxy_uri"])
        prefix = f"{job.match_id}/{job.recording_id}"

        import tempfile

        with tempfile.TemporaryDirectory(prefix="sunu-detect-") as temporary:
            directory = Path(temporary)
            proxy = directory / "proxy.mp4"
            storage.download_object("proxies", proxy_uri.removeprefix("proxies/"), proxy)
            with _LeaseRenewer(jobs, job.id):
                result = run_detect(proxy, directory / "out", detector=detector)
            for path, content_type in (
                (result.detections_path, "application/octet-stream"),
                (result.tracks_path, "application/octet-stream"),
            ):
                _check_size(path)
                storage.upload_object("datasets", path, f"{prefix}/{path.name}", content_type)
            _check_size(result.summary_path)
            storage.upload_object(
                "proxies", result.summary_path, f"{prefix}/summary.json", "application/json"
            )

        jobs.insert("tracking_artifacts", [
            {"match_id": job.match_id, "recording_id": job.recording_id,
             "kind": "ball_parquet", "uri": f"datasets/{prefix}/detections.parquet"},
            {"match_id": job.match_id, "recording_id": job.recording_id,
             "kind": "tracks_parquet", "uri": f"datasets/{prefix}/tracks.parquet"},
        ])
        gpu_seconds = float(result.summary.get("gpu_seconds") or 0.0)
        jobs.complete(job.id, cost_cents=0, gpu_seconds=gpu_seconds)
        LOGGER.info("Job %s terminé, calcul GPU : %.2f s.", job.id, gpu_seconds)
        return "done"
    except (Exception, KeyboardInterrupt) as exc:
        if isinstance(exc, DetectionJobError):
            message = str(exc)
        elif isinstance(exc, KeyboardInterrupt):
            message = "Détection interrompue sur le poste local."
        else:
            message = "Le worker n'a pas pu terminer la détection. L'aperçu reste disponible."
        try:
            jobs.fail(job.id, message, cost_cents=0, gpu_seconds=0)
        except (httpx.HTTPError, ValueError):
            LOGGER.error("Impossible de clôturer le job %s.", job.id)
        LOGGER.warning("Job %s : %s", job.id, message)
        if isinstance(exc, KeyboardInterrupt):
            raise
        return "failed"


def run_gpu_worker(*, once: bool, poll_seconds: float) -> int:
    """Boucle du worker GPU local : expire les baux morts, puis détecte."""
    settings = load_work_settings()
    jobs = JobClient(settings)
    try:
        with IngestStorage(settings) as storage:
            while True:
                try:
                    jobs.expire_stale()
                    status = work_once_gpu(jobs, storage)
                except (httpx.HTTPError, ValueError, TypeError, KeyError):
                    LOGGER.error("Impossible d’interroger la file Supabase.")
                    if once:
                        return 1
                    status = "idle"
                if once:
                    return int(status == "failed")
                if status == "idle":
                    time.sleep(poll_seconds)
    finally:
        jobs.close()
