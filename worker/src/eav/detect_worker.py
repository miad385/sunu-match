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
from .pitch import PitchMotionEstimator, PitchTrack, filter_by_pitch
from .track import Track, bytetrack_available, track_detections, track_detections_bytetrack

LOGGER = logging.getLogger(__name__)

# Offre Free : 50 Mo par fichier (E-028). Un fichier plus lourd fait échouer
# le job proprement, sans dépôt partiel.
MAX_FILE_BYTES = 50_000_000

LEASE_SECONDS = 180          # bail court (E-031)
RENEW_EVERY_SECONDS = 60.0   # renouvelé pendant le calcul

MODEL_NAME = "RF-DETR Base"
MODEL_LICENSE = "Apache 2.0"
TRACKER_NAME = "ByteTrack (trackers 2.7, Apache 2.0)"
TRACKER_FALLBACK = "association gloutonne (repli sans trackers)"

# D-21 : sans délimitation du terrain, des personnes hors du match peuvent
# être comptées — la confiance est plafonnée, jamais masquée.
CONFIDENCE_CAP_UNCALIBRATED = 0.5
# Marge du ballon autour du polygone : 5 % de la plus grande dimension.
BALL_MARGIN_RATIO = 0.05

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
    excluded: list[Detection] = field(default_factory=list)
    pitch: PitchTrack | None = None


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
    *,
    pitch_calibrated: bool = False,
    persons_excluded: int = 0,
    pitch_failure_ratio: float = 0.0,
    pitch_frames_unfiltered: int = 0,
    tracker_name: str = TRACKER_NAME,
) -> dict[str, Any]:
    """Résumé lisible par l'équipe : volumes, confiance, modèle, coût.

    AGENTS.md : toute statistique porte `confidence` et `source`. Ici tout est
    « auto » (jamais validé humainement) et la confiance est la moyenne des
    confiances du détecteur, plafonnée à 0,5 sans délimitation du terrain
    (D-21) et réduite de la part des transitions dont le mouvement de caméra
    n'a pas pu être estimé.
    """
    players = [d for d in detections if d.cls == "player"]
    ball = [d for d in detections if d.cls == "ball"]
    per_frame: dict[int, int] = {}
    for d in players:
        per_frame[d.frame] = per_frame.get(d.frame, 0) + 1
    counts = list(per_frame.values())
    conf_mean = float(np.mean([d.conf for d in detections])) if detections else 0.0
    if pitch_calibrated:
        conf_mean *= 1.0 - min(1.0, pitch_failure_ratio)
    else:
        conf_mean = min(conf_mean, CONFIDENCE_CAP_UNCALIBRATED)
    ball_frames = {d.frame for d in ball}
    lengths = [float(len(t.frames)) for t in tracks]
    persons_total = len(players) + persons_excluded
    return {
        "players_per_frame": {
            "median": _percentile(counts, 50),
            "p10": _percentile(counts, 10),
            "p90": _percentile(counts, 90),
        },
        "ball_visibility": round(len(ball_frames) / sampled_frames, 4) if sampled_frames else 0.0,
        "tracks": len(tracks),
        "track_median_frames": _percentile(lengths, 50),
        "track_p90_frames": _percentile(lengths, 90),
        "tracks_ge_25_frames": sum(1 for n in lengths if n >= 25),
        "pitch_calibrated": pitch_calibrated,
        "persons_excluded_offpitch": round(persons_excluded / persons_total, 4) if persons_total else 0.0,
        "pitch_frames_unfiltered": pitch_frames_unfiltered,
        "confidence": round(conf_mean, 4),
        "source": "auto",
        "model": MODEL_NAME,
        "model_license": MODEL_LICENSE,
        "tracker": tracker_name,
        "gpu_seconds": round(gpu_seconds, 2),
        "vram_max_mb": round(vram_max_mb, 1) if vram_max_mb is not None else None,
    }


def run_detect(
    proxy: Path,
    out_dir: Path,
    *,
    detector: Detector | None = None,
    step_fps: float = 10.0,
    pitch_polygon: list[tuple[float, float]] | None = None,
    reference_ms: int | None = None,
) -> DetectResult:
    """Détecte joueurs et ballon sur un proxy local, puis suit les joueurs.

    `detector` est injectable : les tests passent un détecteur simulé, sans
    GPU. `step_fps` est le pas d'échantillonnage (10 i/s par défaut).
    Avec `pitch_polygon` (D-21), le mouvement de caméra est estimé dans la
    même boucle et seules les personnes dont les pieds restent dans le
    polygone suivi comptent ; le ballon est gardé avec une marge de 5 %.
    """
    if not proxy.is_file():
        raise DetectionJobError(f"Proxy introuvable : {proxy}")
    out_dir.mkdir(parents=True, exist_ok=True)
    info = probe(proxy)
    fps = float(info.fps or 25.0)
    stride = max(1, round(fps / step_fps))

    pitch_estimator = None
    if pitch_polygon is not None:
        reference_frame = max(0, round((reference_ms or 0) / 1000.0 * fps))
        pitch_estimator = PitchMotionEstimator(
            pitch_polygon, reference_frame, width=int(info.width), height=int(info.height)
        )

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
        if pitch_estimator is not None:
            pitch_estimator.add_frame(index, frame)
        batch.append(frame)
        batch_indices.append(index)
        if len(batch) == 4:
            detections.extend(det.infer_batch(batch, batch_indices))
            batch, batch_indices = [], []
        sampled += 1
    if batch:
        detections.extend(det.infer_batch(batch, batch_indices))
    gpu_seconds = time.monotonic() - start

    # Filtre terrain (D-21) : le polygone suivi écarte le 2ᵉ match et la
    # personne qui filme (E-038) ; rien n'est écarté sans délimitation, ni
    # sur les images dont la position du polygone est douteuse (garde-fou
    # d'honnêteté : un mauvais polygone est pire que pas de polygone).
    pitch_track = pitch_estimator.finish() if pitch_estimator is not None else None
    ball_margin_px = BALL_MARGIN_RATIO * max(int(info.width), int(info.height))
    kept: list[Detection] = []
    excluded: list[Detection] = []
    if pitch_track is not None:
        by_frame: dict[int, list[Detection]] = {}
        for d in detections:
            by_frame.setdefault(d.frame, []).append(d)
        for frame, frame_dets in by_frame.items():
            polygon_px = pitch_track.polygons_px.get(frame)
            if frame in pitch_track.unreliable:
                polygon_px = None
            frame_kept, frame_excluded = filter_by_pitch(
                frame_dets, polygon_px, ball_margin_px=ball_margin_px
            )
            kept.extend(frame_kept)
            excluded.extend(frame_excluded)
        if pitch_track.unreliable:
            LOGGER.warning(
                "Polygone douteux sur %s images : filtre désactivé pour celles-ci.",
                len(pitch_track.unreliable),
            )
    else:
        kept = list(detections)

    players = [d for d in kept if d.cls == "player"]
    ball = [d for d in kept if d.cls == "ball"]
    # E-035 : ByteTrack dès qu'il est installé (groupe « infer ») ; sinon
    # repli glouton, signalé dans le résumé (dégradation gracieuse).
    if bytetrack_available():
        tracks = track_detections_bytetrack(players, frame_rate=step_fps)
        tracker_name = TRACKER_NAME
    else:
        LOGGER.warning("Paquet « trackers » absent : repli sur l'association gloutonne.")
        tracks = track_detections(players)
        tracker_name = TRACKER_FALLBACK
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
    summary = build_summary(
        kept,
        tracks,
        sampled,
        gpu_seconds,
        vram_max_mb,
        pitch_calibrated=pitch_track is not None,
        persons_excluded=sum(1 for d in excluded if d.cls != "ball"),
        pitch_failure_ratio=pitch_track.failure_ratio if pitch_track else 0.0,
        pitch_frames_unfiltered=len(pitch_track.unreliable) if pitch_track else 0,
        tracker_name=tracker_name,
    )
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    return DetectResult(
        detections_path, tracks_path, summary_path, summary, tracks, ball, excluded, pitch_track
    )


def write_annotated_excerpt(
    proxy: Path,
    result: DetectResult,
    out: Path,
    *,
    seconds: float = 30.0,
) -> Path:
    """Produit un extrait MP4 annoté, local uniquement : jamais envoyé,
    jamais dans Git (D-11).

    C7 : le polygone suivi est dessiné en bleu, les personnes exclues hors
    terrain sont en gris, les joueurs gardent leur numéro de piste (vert),
    le ballon est jaune.
    """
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
    excluded_by_frame: dict[int, list[tuple[float, float, float, float]]] = {}
    for d in result.excluded:
        excluded_by_frame.setdefault(d.frame, []).append((d.x1, d.y1, d.x2, d.y2))
    sampled_sorted = sorted(result.pitch.polygons_px) if result.pitch else []

    writer = cv2.VideoWriter(
        str(out), cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height)
    )
    try:
        for index, frame in iter_frames(proxy, stride=1, max_frames=max_frame):
            if sampled_sorted:
                # Le polygone de la dernière image analysée connue (le pas
                # d'échantillonnage est plus large que l'image affichée).
                known = max((f for f in sampled_sorted if f <= index), default=sampled_sorted[0])
                contour = result.pitch.polygons_px[known].astype(np.int32)
                cv2.polylines(frame, [contour], True, (255, 160, 40), 2)
            for x1, y1, x2, y2 in excluded_by_frame.get(index, []):
                gray = (150, 150, 150)
                cv2.rectangle(frame, (int(x1), int(y1)), (int(x2), int(y2)), gray, 1)
                cv2.putText(
                    frame, "hors terrain", (int(x1), max(16, int(y1) - 6)),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.5, gray, 1,
                )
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

        # D-21 : une délimitation du terrain, si le responsable l'a tracée,
        # filtre les personnes hors du match (table pitch_calibrations, 0018).
        calibration = jobs.select(
            "pitch_calibrations", {"recording_id": job.recording_id}, "polygon,reference_ms"
        )
        pitch_polygon = None
        reference_ms = None
        if calibration and calibration[0].get("polygon"):
            pitch_polygon = [(float(p[0]), float(p[1])) for p in calibration[0]["polygon"]]
            reference_ms = int(calibration[0].get("reference_ms") or 0)

        import tempfile

        with tempfile.TemporaryDirectory(prefix="sunu-detect-") as temporary:
            directory = Path(temporary)
            proxy = directory / "proxy.mp4"
            storage.download_object("proxies", proxy_uri.removeprefix("proxies/"), proxy)
            with _LeaseRenewer(jobs, job.id):
                result = run_detect(
                    proxy, directory / "out", detector=detector,
                    pitch_polygon=pitch_polygon, reference_ms=reference_ms,
                )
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
        LOGGER.info("Job %s · détection terminée en %.0f s", job.id, gpu_seconds)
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
