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
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any, Self

import httpx
import numpy as np

from . import simulated_detector, web_results
from .calibration import (
    CalibrationResult,
    Calibrator,
    MembershipResult,
    VenueMap,
    assign_membership,
    expected_from_format,
)
from .capture import CaptureMeasurer, CaptureMetrics, propose_profile, resolve_profile
from .detect import Detection, Detector, detections_to_table, iter_frames, iter_frames_with_pts
from .ingest import probe
from .jobs import JobClient
from .local_worker import IngestStorage, load_work_settings
from .pitch import (
    FarLineEstimator,
    FarLineTrack,
    PitchMotionEstimator,
    PitchTrack,
    exclude_foreground,
    filter_by_far_line,
    foot_in_polygon,
    point_side_of_line,
    to_pixels,
)
from .track import Track, bytetrack_available, track_ball, track_detections, track_detections_bytetrack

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

# D-25 : profils de captation reconnus (miroir de la contrainte SQL, 0019).
CAPTURE_PROFILES = ("fixed_wide", "handheld", "closed", "multi_cam", "unknown")
# D-23 : une image restée longtemps sans raccrochage perd le filtre.
# Fenêtre portée à 8 s (mesure SN Boys du 02/12 : la correction au
# raccrochage reste ≤ 37 px même après 100 images sans preuve, dans la
# bande de 40 px — la chaîne affine dérive peu, la ligne de fond d'une
# prise à main levée n'est visible que par intermittence).
UNSAPPED_SECONDS = 8.0
# E-039 : un ballon dont la trajectoire passe au-dessus de la ligne de fond
# de moins de cette hauteur reste « dans le match » (ballon en l'air).
BALL_ABOVE_LINE_PX = 60.0


class DetectionPaused(RuntimeError):
    """Budget de temps atteint : la détection s'arrête proprement, point de reprise écrit.

    Le worker RunPod le transforme en résultat « partiel » ; la tâche suivante
    reprend au même endroit au lieu de tout recalculer (matchs de 90 minutes).
    """

    def __init__(self, checkpoint: Path, last_index: int, total_frames: int) -> None:
        super().__init__(f"Pause à l'image {last_index}/{total_frames}")
        self.checkpoint = checkpoint
        self.last_index = last_index
        self.total_frames = total_frames


class DetectionJobError(RuntimeError):
    """Motif sans secret que l'utilisateur peut lire."""


class CheckpointUnavailable(DetectionJobError):
    """Le point imposé pour une reprise ne correspond pas à l’analyse."""


@dataclass
class PitchSpec:
    """Délimitation du match pour un enregistrement (D-23 / D-25).

    strategy : 'polygon' (contour fermé, C7), 'far_line' (ligne de fond,
    raccrochée si snap), 'none' (enceinte fermée : aucun filtre).
    fixed_camera : plan fixe — le contour n'est pas propagé (il ne dérive
    pas puisque la caméra ne bouge pas).
    """

    strategy: str = "none"
    polygon: list[tuple[float, float]] | None = None
    far_line: list[tuple[float, float]] | None = None
    match_side: str = "below"
    side_lines: list[tuple[list[tuple[float, float]], str]] = field(default_factory=list)
    snap: bool = True
    reference_ms: int = 0
    fixed_camera: bool = False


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
    far_line_track: FarLineTrack | None = None
    capture_metrics: CaptureMetrics | None = None
    control_paths: list[Path] = field(default_factory=list)
    calibration: CalibrationResult | None = None
    membership: MembershipResult | None = None
    frame_times_ms: dict[int, int] = field(default_factory=dict)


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
    strategy: str = "none",
    capture_profile: str = "unknown",
    profile_proposed: str = "unknown",
    profile_overridden: bool = False,
    profile_override_reason: str | None = None,
    capture_metrics: CaptureMetrics | None = None,
    lines_snap_rate: float | None = None,
    unreliable_frames: int = 0,
    foreground_excluded: int = 0,
    snap_capped: bool = False,
    cuts_ignored_motion: int | None = None,
    cuts_without_anchor: int | None = None,
    calibrated_frame_rate: float | None = None,
    reproj_error: dict[str, float] | None = None,
    membership_by_source: dict[str, int] | None = None,
    persons_in_match: dict[str, float] | None = None,
    expected_players: tuple[int, int] | None = None,
    needs_landmarks: bool | None = None,
) -> dict[str, Any]:
    """Résumé lisible par l'équipe : volumes, confiance, modèle, coût.

    AGENTS.md : toute statistique porte `confidence` et `source`. Ici tout est
    « auto » (jamais validé humainement) et la confiance est la moyenne des
    confiances du détecteur, plafonnée à 0,5 sans délimitation du terrain
    (D-21), à 0,6 sur un terrain sans lignes (D-25, snap impossible), et
    réduite de la part des transitions dont le mouvement de caméra n'a pas
    pu être estimé.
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
        if snap_capped:
            from .pitch import CONFIDENCE_CAP_NO_SNAP

            conf_mean = min(conf_mean, CONFIDENCE_CAP_NO_SNAP)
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
        # C8 (D-25) : stratégie et mesures de captation, affichées à l'équipe.
        "strategy": strategy,
        "capture_profile": capture_profile,
        "profile_proposed": profile_proposed,
        "profile_overridden": profile_overridden,
        "profile_override_reason": profile_override_reason,
        "capture_metrics": capture_metrics.to_json() if capture_metrics else None,
        "lines_snap_rate": round(lines_snap_rate, 4) if lines_snap_rate is not None else None,
        "unreliable_frames": unreliable_frames,
        "foreground_excluded": foreground_excluded,
        # C8 (02/12) : alertes d'histogramme démenties par le mouvement
        # continu (fausses coupures) et vraies coupures jamais re-prouvées.
        "cuts_ignored_motion": cuts_ignored_motion,
        "cuts_without_anchor": cuts_without_anchor,
        "shot_cuts": list(capture_metrics.shot_cuts) if capture_metrics else [],
        # C9 (ADR-006) : mesures de la voie « carte du complexe », quand elle
        # a tourné — None sinon. calibrated_frame_rate = part des images
        # recalées ; reproj_error_px = erreur médiane/p90 de reprojection ;
        # membership_by_source = qui a décidé (calibration, continuité,
        # perspective, stratégie C8, aucun filtre) ; persons_in_match =
        # effectif compté dans le match par image ; expected_from_format =
        # fourchette attendue pour le format déclaré (« 8x8 » → 16 à 18).
        "calibrated_frame_rate": round(calibrated_frame_rate, 4) if calibrated_frame_rate is not None else None,
        "reproj_error_px": reproj_error,
        "membership_by_source": membership_by_source,
        "persons_in_match": persons_in_match,
        "expected_from_format": list(expected_players) if expected_players else None,
        "needs_landmarks": needs_landmarks,
        "confidence": round(conf_mean, 4),
        "source": "auto",
        "model": MODEL_NAME,
        "model_license": MODEL_LICENSE,
        "tracker": tracker_name,
        "gpu_seconds": round(gpu_seconds, 2),
        "vram_max_mb": round(vram_max_mb, 1) if vram_max_mb is not None else None,
    }


def _ball_zone_checker(
    spec: PitchSpec | None,
    pitch_track: PitchTrack | None,
    far_track: FarLineTrack | None,
    unreliable: set[int],
    *,
    width: int,
    height: int,
) -> Any:
    """Fabrique le test « ce point est dans la zone du match » pour le ballon.

    E-039 : le ballon n'est plus filtré image par image ; sa PISTE est jugée
    — elle est gardée si elle passe au moins une fois dans la zone. Le test
    retourné prend (frame, point) ; une image non fiable compte comme « dans
    la zone » (dégradation gracieuse : jamais d'exclusion à tort).
    """
    ball_margin_px = BALL_MARGIN_RATIO * max(width, height)
    if spec is None or spec.strategy == "none":
        return lambda _frame, _point: True
    if spec.strategy == "polygon":
        import cv2

        static = None
        if spec.fixed_camera and spec.polygon is not None:
            static = to_pixels(spec.polygon, width, height).astype(np.float32)

        def in_zone_polygon(frame: int, point: tuple[float, float]) -> bool:
            if frame in unreliable:
                return True
            poly = static
            if poly is None:
                if pitch_track is None:
                    return True
                poly = pitch_track.polygons_px.get(frame)
                if poly is None:
                    return True
            dist = cv2.pointPolygonTest(poly.astype(np.float32), (float(point[0]), float(point[1])), True)
            return dist >= -ball_margin_px

        return in_zone_polygon

    def in_zone_far_line(frame: int, point: tuple[float, float]) -> bool:
        if frame in unreliable or far_track is None:
            return True
        line = far_track.lines_px.get(frame)
        if line is None:
            return True
        if point_side_of_line(point, line, spec.match_side):
            return True
        # Ballon en l'air au-dessus de la ligne : tolérance verticale.
        pts = np.asarray(line, dtype=np.float64)
        coef = np.polyfit(pts[:, 0], pts[:, 1], 1)
        gap = float(np.polyval(coef, point[0])) - point[1]
        if spec.match_side == "below":
            return gap <= BALL_ABOVE_LINE_PX
        return -gap <= BALL_ABOVE_LINE_PX

    return in_zone_far_line


def _feed_calibrator(
    calibrator: Calibrator,
    found: list[Detection],
    frames: list[np.ndarray],
    indices: list[int],
) -> None:
    """Remet au calibrateur chaque image du lot avec les boîtes des personnes
    (exclues des points de décor de l'homographie inter-image : elles
    bougent, elles ne sont pas le décor)."""
    boxes_by_frame: dict[int, list[tuple[float, float, float, float]]] = {}
    for d in found:
        if d.cls != "ball":
            boxes_by_frame.setdefault(d.frame, []).append((d.x1, d.y1, d.x2, d.y2))
    for frame_img, index in zip(frames, indices):
        calibrator.add_frame(index, frame_img, boxes_by_frame.get(index, ()))


def _venue_ball_zone_checker(
    calib: CalibrationResult,
    vm: VenueMap,
    *,
    width: int,
    height: int,
) -> Any:
    """Zone du ballon en voie carte : le polygone du terrain loué est projeté
    dans chaque image calibrée, avec la marge habituelle. Image non calibrée
    = zone acceptée (dégradation gracieuse : jamais d'exclusion à tort)."""
    import cv2

    margin_px = BALL_MARGIN_RATIO * max(width, height)
    polygon = np.asarray(vm.pitch_polygon_m, dtype=np.float64)

    def in_zone(frame: int, point: tuple[float, float]) -> bool:
        fc = calib.frames.get(frame)
        if fc is None or not fc.calibrated or fc.projection is None or not vm.pitch_polygon_m:
            return True
        poly_px = fc.projection.ground_to_image(polygon)
        finite = np.all(np.isfinite(poly_px), axis=1)
        if int(finite.sum()) < 3:
            return True
        dist = cv2.pointPolygonTest(
            poly_px[finite].astype(np.float32), (float(point[0]), float(point[1])), True
        )
        return dist >= -margin_px

    return in_zone


def _box_iou(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> float:
    ix1, iy1 = max(a[0], b[0]), max(a[1], b[1])
    ix2, iy2 = min(a[2], b[2]), min(a[3], b[3])
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    if inter <= 0.0:
        return 0.0
    area_a = max(0.0, a[2] - a[0]) * max(0.0, a[3] - a[1])
    area_b = max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])
    return inter / max(1e-9, area_a + area_b - inter)


def _split_by_membership(
    persons: list[Detection],
    tracks: list[Track],
    membership: Any,
) -> tuple[list[Detection], list[Detection]]:
    """Répartit les détections selon l'appartenance décidée PAR PISTE
    (correspondance exacte ou par meilleur recouvrement IoU, car ByteTrack
    arrondit et lisse les boîtes en float32). Une détection non rattachée
    à une piste est gardée : jamais d'exclusion sans preuve."""
    by_frame: dict[int, list[Detection]] = {}
    for d in persons:
        by_frame.setdefault(d.frame, []).append(d)
    best_match: dict[int, tuple[float, bool]] = {}
    for t in tracks:
        flags = membership.in_match.get(t.track_id) or []
        for i, (f, box) in enumerate(zip(t.frames, t.boxes)):
            flag = bool(flags[i]) if i < len(flags) else True
            for d in by_frame.get(f, []):
                d_box = (d.x1, d.y1, d.x2, d.y2)
                iou = 1.0 if d_box == box else _box_iou(d_box, box)
                if iou >= 0.35:
                    prev = best_match.get(id(d))
                    if prev is None or iou > prev[0]:
                        best_match[id(d)] = (iou, flag)
    kept = [d for d in persons if best_match.get(id(d), (0.0, True))[1]]
    excluded = [d for d in persons if not best_match.get(id(d), (0.0, True))[1]]
    return kept, excluded


def run_detect(
    proxy: Path,
    out_dir: Path,
    *,
    detector: Detector | None = None,
    step_fps: float = 10.0,
    pitch_polygon: list[tuple[float, float]] | None = None,
    reference_ms: int | None = None,
    pitch: PitchSpec | None = None,
    declared_profile: str | None = None,
    venue_map: VenueMap | None = None,
    landmarks: Sequence[dict] | None = None,
    sensors: dict | None = None,
    match_format: str | None = None,
    on_progress: Callable[[float, str], None] | None = None,
    deadline: float | None = None,
    checkpoint_every_s: float = 600.0,
    on_checkpoint: Callable[[Path], None] | None = None,
    require_checkpoint: bool = False,
    pano_model: dict | None = None,
) -> DetectResult:
    """Détecte joueurs et ballon sur un proxy local, puis suit les joueurs.

    `detector` est injectable : les tests passent un détecteur simulé, sans
    GPU. `step_fps` est le pas d'échantillonnage (10 i/s par défaut).

    D-23/D-25 : `pitch` décrit la stratégie d'appartenance au match
    ('polygon', 'far_line', 'none') ; l'ancien couple pitch_polygon /
    reference_ms est conservé pour la CLI et les tests C7. Les mesures de
    captation (mouvement, lignes, coupures) sont toujours calculées et
    proposent un profil ; `declared_profile` est la réponse de l'utilisateur.
    Le ballon est jugé sur sa trajectoire, jamais image par image (E-039).

    C9 (ADR-006) : `venue_map` active la règle principale — chaque image est
    recalée sur la carte du complexe (poste connu ou repères), les pieds
    deviennent des mètres et l'appartenance est décidée au sol, avec
    hystérésis par piste et replis mesurés (continuité, perspective). Les
    stratégies C8 restent le repli quand aucune carte n'existe.

    Matchs longs : `deadline` (horloge time.monotonic) arrête la détection
    proprement avec DetectionPaused ; le point de reprise est écrit toutes les
    `checkpoint_every_s` secondes et confié à `on_checkpoint` (envoi sur R2).

    `pano_model` : courbure de la vue assemblée (2 ou 3 téléphones), voir Rig.pano_model.
    """
    if not proxy.is_file():
        raise DetectionJobError(f"Proxy introuvable : {proxy}")
    if pitch is None and pitch_polygon is not None:
        pitch = PitchSpec(strategy="polygon", polygon=pitch_polygon,
                          reference_ms=reference_ms or 0)
    out_dir.mkdir(parents=True, exist_ok=True)
    info = probe(proxy)
    fps = float(info.fps or 25.0)
    stride = max(1, round(fps / step_fps))
    sampled_fps = fps / stride
    width, height = int(info.width), int(info.height)

    measurer = CaptureMeasurer(width=width, height=height)
    pitch_estimator = None
    far_estimator = None
    reference_frame = 0
    if pitch is not None:
        reference_frame = max(0, round(pitch.reference_ms / 1000.0 * fps))
        if pitch.strategy == "polygon":
            # L'estimateur tourne même en plan fixe DÉCLARÉ : filet de
            # sécurité peu coûteux. Si la mesure contredit la déclaration
            # (caméra en mouvement), le contour suivra la caméra au lieu de
            # rester figé sur l'image de référence (voir plus bas).
            pitch_estimator = PitchMotionEstimator(
                pitch.polygon or [], reference_frame, width=width, height=height
            )
        elif pitch.strategy == "far_line":
            far_estimator = FarLineEstimator(
                pitch.far_line or [], reference_frame, width=width, height=height,
                snap=pitch.snap,
                max_unsnapped_frames=max(1, round(UNSAPPED_SECONDS * sampled_fps)),
                side_lines=pitch.side_lines,
            )

    det = detector or Detector()
    # C9 : la carte du complexe active le calibrateur — chaque image analysée
    # est recalée (poste connu ou repères, gyro en prédiction prioritaire).
    calibrator = None
    if venue_map is not None:
        calibrator = Calibrator(
            venue_map, width=width, height=height, fps=fps,
            landmarks=landmarks, sensors=sensors,
            capture_profile=declared_profile, pano_model=pano_model,
        )
    vram_probe = None
    try:
        import torch

        if torch.cuda.is_available():
            torch.cuda.reset_peak_memory_stats()
            vram_probe = torch.cuda
    except ImportError:
        vram_probe = None

    # Images de contrôle (D-25) : début, milieu, fin de l'échantillonnage.
    total_frames = max(1, int(info.duration_s * fps))
    control_targets = [round(total_frames * r) for r in (0.1, 0.5, 0.9)]
    control_frames: dict[int, np.ndarray] = {}

    ckpt_path = out_dir / "detect_checkpoint.json"
    cached_by_frame: dict[int, list[Detection]] = {}
    resume_until = -1
    if ckpt_path.is_file():
        try:
            ckpt = json.loads(ckpt_path.read_text(encoding="utf-8"))
            if ckpt.get("stride") == stride and ckpt.get("proxy") == proxy.name:
                resume_until = int(ckpt.get("last_index", -1))
                for row in ckpt.get("detections", []):
                    d = Detection(int(row[0]), str(row[1]), float(row[2]),
                                  float(row[3]), float(row[4]), float(row[5]), float(row[6]))
                    cached_by_frame.setdefault(d.frame, []).append(d)
                if ckpt.get("detector_state") and hasattr(det, "restore_state"):
                    det.restore_state(ckpt["detector_state"])
                LOGGER.info("Reprise détectée depuis la sauvegarde locale jusqu'à l'image %s.", resume_until)
        except (OSError, ValueError, TypeError, IndexError):
            cached_by_frame, resume_until = {}, -1
    if require_checkpoint and not 0 <= resume_until < total_frames:
        raise CheckpointUnavailable("Point de reprise incompatible avec cette vidéo ou cette cadence. Aucun nouveau calcul lancé.")

    def save_checkpoint(last_idx: int) -> None:
        payload = {
            "proxy": proxy.name,
            "stride": stride,
            "last_index": last_idx,
            "detections": [
                [d.frame, d.cls, round(d.conf, 4), round(d.x1, 2), round(d.y1, 2), round(d.x2, 2), round(d.y2, 2)]
                for d in detections
            ],
        }
        if hasattr(det, "checkpoint_state"):
            payload["detector_state"] = det.checkpoint_state()
        tmp = ckpt_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
        tmp.replace(ckpt_path)
        if on_checkpoint is not None:
            try:
                on_checkpoint(ckpt_path)
            except Exception:  # noqa: BLE001 — un envoi raté ne doit pas tuer l'analyse
                LOGGER.warning("Envoi du point de reprise impossible ; nouvel essai au prochain.")

    start = time.monotonic()
    last_ckpt_time = start
    detections: list[Detection] = []
    batch: list[np.ndarray] = []
    batch_indices: list[int] = []
    sampled = 0
    last_ckpt_idx = resume_until
    first_frame: np.ndarray | None = None
    frame_times_ms: dict[int, int] = {}
    if on_progress is not None:
        on_progress(0.0, 'Début de la détection')
    try:
        for index, pts_ms, frame in iter_frames_with_pts(proxy, stride=stride):
            frame_times_ms[index] = max(0, round(pts_ms))
            measurer.add_frame(index, frame)
            if venue_map is not None and first_frame is None:
                # C9 / D-31 : la première image analysée sert de surface à la
                # tâche des repères — le calibrateur y initialise la pose, les
                # coordonnées touchées par l'utilisateur sont donc exactes.
                first_frame = frame.copy()
            if pitch_estimator is not None:
                pitch_estimator.add_frame(index, frame)
            if far_estimator is not None:
                # Les segments blancs déjà calculés par le mesureur (même largeur
                # de travail) sont réutilisés : un Hough de moins par image.
                far_estimator.add_frame(index, frame, white_segments=measurer.last_segments)
            if control_targets and index >= control_targets[0] and len(control_frames) < 3:
                control_targets.pop(0)
                # Clé = l'indice réellement ÉCHANTILLONNÉ : détections, géométrie
                # et annotations sont toutes indexées sur les images lues, pas sur
                # la cible théorique (qui tombe entre deux images dès stride > 1).
                control_frames[index] = frame.copy()
            if index <= resume_until:
                replayed = cached_by_frame.get(index, [])
                detections.extend(replayed)
                if calibrator is not None:
                    _feed_calibrator(calibrator, replayed, [frame], [index])
                if on_progress is not None and sampled % 16 == 0:
                    on_progress(min(0.94, 0.94 * (index + 1) / total_frames), 'Reprise et recalage')
                sampled += 1
                continue
            batch.append(frame)
            batch_indices.append(index)
            if len(batch) == 4:
                if hasattr(det, "set_frame_times"):
                    det.set_frame_times({idx: frame_times_ms[idx] for idx in batch_indices if idx in frame_times_ms})
                found = det.infer_batch(batch, batch_indices)
                detections.extend(found)
                if calibrator is not None:
                    _feed_calibrator(calibrator, found, batch, batch_indices)
                last_ckpt_idx = batch_indices[-1]
                batch, batch_indices = [], []
                now = time.monotonic()
                if deadline is not None and now >= deadline:
                    save_checkpoint(last_ckpt_idx)
                    LOGGER.info("Budget de temps atteint à l'image %s/%s : pause et reprise.",
                                last_ckpt_idx, total_frames)
                    raise DetectionPaused(ckpt_path, last_ckpt_idx, total_frames)
                if now - last_ckpt_time >= checkpoint_every_s:
                    # Toutes les N secondes (et non toutes les 24 images) : sur 90 minutes,
                    # réécrire le fichier entier à chaque lot coûtait cher.
                    save_checkpoint(last_ckpt_idx)
                    last_ckpt_time = now
                if on_progress is not None:
                    on_progress(min(0.94, 0.94 * (index + 1) / total_frames), 'Détection et recalage')
            sampled += 1
        if batch:
            if hasattr(det, "set_frame_times"):
                det.set_frame_times({idx: frame_times_ms[idx] for idx in batch_indices if idx in frame_times_ms})
            found = det.infer_batch(batch, batch_indices)
            detections.extend(found)
            if calibrator is not None:
                _feed_calibrator(calibrator, found, batch, batch_indices)
            last_ckpt_idx = batch_indices[-1]
    except DetectionPaused:
        raise
    except BaseException:
        if last_ckpt_idx > resume_until:
            save_checkpoint(last_ckpt_idx)
        raise
    if on_checkpoint is not None and last_ckpt_idx > resume_until:
        # En cas de coupure durant le suivi ou le rapport, la détection est déjà sauvegardée en entier.
        save_checkpoint(last_ckpt_idx)
    ckpt_path.unlink(missing_ok=True)
    gpu_seconds = time.monotonic() - start
    if on_progress is not None:
        on_progress(0.95, 'Suivi des pistes et images de contrôle')

    metrics = measurer.finish()
    # La calibration court sur toute la vidéo : les poses lissées (médiane)
    # ne sont connues qu'une fois toutes les images vues.
    calib_result = calibrator.finish() if calibrator is not None else None
    if calib_result is not None:
        LOGGER.info(
            "Calibration : %.0f %% des images recalées (méthode %s%s).",
            100.0 * calib_result.calibrated_rate, calib_result.method,
            " · repères à saisir" if calib_result.needs_landmarks else "",
        )
    proposed, _proposed_snap, propose_reason = propose_profile(metrics, width=width)
    profile, overridden, override_reason = resolve_profile(declared_profile, proposed, metrics)
    LOGGER.info("Captation : proposé=%s (%s) · retenu=%s%s", proposed, propose_reason,
                profile, " · contredit la réponse" if overridden else "")
    # Plan fixe DÉCLARÉ mais caméra en mouvement mesurée : la mesure gagne —
    # le contour suit la caméra (l'estimateur a tourné, cf. plus haut) au
    # lieu de rester figé sur l'image de référence pendant les panoramiques.
    if (pitch is not None and pitch.strategy == "polygon" and pitch.fixed_camera
            and profile != "fixed_wide"):
        pitch = replace(pitch, fixed_camera=False)

    # Filtre d'appartenance au match. Les images non fiables (recalage
    # douteux, jamais raccrochées, plan sans ancre) ne filtrent PAS :
    # un mauvais filtre est pire que pas de filtre (dégradation gracieuse).
    pitch_track = pitch_estimator.finish() if pitch_estimator is not None else None
    far_track = None
    if far_estimator is not None:
        far_estimator.shot_cuts = set(metrics.shot_cuts)  # multi_cam : reset
        far_track = far_estimator.finish()
    unreliable: set[int] = set()
    if pitch_track is not None:
        unreliable |= pitch_track.unreliable
    if far_track is not None:
        unreliable |= far_track.unreliable
    if unreliable:
        LOGGER.warning("Géométrie douteuse sur %s images : filtre désactivé pour celles-ci.",
                       len(unreliable))

    persons = [d for d in detections if d.cls != "ball"]
    all_ball = [
        d for d in detections
        if d.cls == "ball"
        and (d.y2 - d.y1) > 0 and (d.x2 - d.x1) > 0
        and 0.3 <= (d.x2 - d.x1) / (d.y2 - d.y1) <= 3.3
        and max(d.x2 - d.x1, d.y2 - d.y1) <= 0.15 * max(width, height)
    ]
    kept_persons: list[Detection] = []
    excluded: list[Detection] = []
    foreground_excluded = 0
    venue_mode = venue_map is not None and calib_result is not None
    if venue_mode:
        # C9 : PAS de pré-filtre image par image — on suit TOUTES les
        # personnes, puis l'appartenance est décidée par piste (hystérésis)
        # après le suivi, plus bas.
        kept_persons = persons
    elif pitch is None or pitch.strategy == "none":
        kept_persons = persons
    else:
        by_frame: dict[int, list[Detection]] = {}
        for d in persons:
            by_frame.setdefault(d.frame, []).append(d)
        side_lines_px = [
            (to_pixels(line, width, height).astype(np.float32), side)
            for line, side in pitch.side_lines
        ]
        for frame, frame_dets in by_frame.items():
            if frame in unreliable:
                kept_persons.extend(frame_dets)
                continue
            if pitch.strategy == "polygon":
                if pitch.fixed_camera and pitch.polygon is not None:
                    polygon_px = to_pixels(pitch.polygon, width, height).astype(np.float32)
                else:
                    polygon_px = pitch_track.polygons_px.get(frame) if pitch_track else None
                for d in frame_dets:
                    (kept_persons if polygon_px is not None and foot_in_polygon(d, polygon_px)
                     else excluded if polygon_px is not None else kept_persons).append(d)
            else:  # far_line
                line_px = far_track.lines_px.get(frame) if far_track else None
                # Limites latérales SUIVIES image par image (même propagation
                # que la ligne de fond) ; repli sur la position tracée si le
                # suivi n'a rien enregistré pour cette image.
                frame_side_px = (
                    far_track.side_lines_px.get(frame) if far_track else None
                ) or side_lines_px
                frame_kept, frame_excluded = filter_by_far_line(
                    frame_dets, line_px, pitch.match_side, frame_side_px
                )
                kept_persons.extend(frame_kept)
                excluded.extend(frame_excluded)
        # Premier plan (D-23.4) : la personne qui filme et les spectateurs
        # très près sont écartés par une règle à part, tous profils sauf
        # 'none' — et seulement là où le filtre a tourné.
        kept_persons, fg = exclude_foreground(kept_persons, width=width, height=height)
        foreground_excluded = len(fg)
        excluded.extend(fg)

    # E-039 : le ballon est jugé sur sa trajectoire. Une piste qui passe au
    # moins une fois dans la zone du match est gardée entière ; les
    # détections isolées hors du match (oiseau, ballon du terrain voisin)
    # sont écartées.
    in_zone = (
        _venue_ball_zone_checker(calib_result, venue_map, width=width, height=height)
        if venue_mode
        else _ball_zone_checker(pitch, pitch_track, far_track, unreliable,
                                width=width, height=height)
    )
    ball_tracks = track_ball(all_ball)
    ball_by_frame: dict[int, list[Detection]] = {}
    for d in all_ball:
        ball_by_frame.setdefault(d.frame, []).append(d)
    # Une piste jugée « dans le match » ne garde que SES détections : deux
    # ballons (match + terrain voisin) partagent souvent les mêmes images.
    kept_ball_ids: set[int] = set()
    for t in ball_tracks:
        centers = [((b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0) for b in t.boxes]
        if any(in_zone(f, c) for f, c in zip(t.frames, centers)):
            for f, box in zip(t.frames, t.boxes):
                for d in ball_by_frame.get(f, []):
                    if (d.x1, d.y1, d.x2, d.y2) == box:
                        kept_ball_ids.add(id(d))
    ball = [d for d in all_ball if id(d) in kept_ball_ids]
    ball_dropped = len(all_ball) - len(ball)
    if ball_dropped:
        LOGGER.info("Ballon : %s détections hors match écartées (pistes isolées).", ball_dropped)

    kept = kept_persons + ball
    players = kept_persons
    # E-035 : ByteTrack dès qu'il est installé (groupe « infer ») ; sinon
    # repli glouton, signalé dans le résumé (dégradation gracieuse).
    if bytetrack_available():
        tracks = track_detections_bytetrack(players, frame_rate=sampled_fps)
        tracker_name = TRACKER_NAME
    else:
        LOGGER.warning("Paquet « trackers » absent : repli sur l'association gloutonne.")
        tracks = track_detections(players)
        tracker_name = TRACKER_FALLBACK
    if tracks and proxy.is_file():
        from .studio.analysis import sample_team_features
        from .track import stitch_tracks

        raw_feats = sample_team_features(proxy, tracks, lambda _t, _i: True, per_track=4)
        tracks = stitch_tracks(tracks, fps=fps, frame_height=float(height), features=raw_feats)
    # reject_offpitch_tracks exige une homographie (job « calibrate », pas
    # encore câblé) : sans positions en mètres il écarterait TOUTES les
    # pistes. Il sera appelé quand la calibration existera.

    # C9 : l'appartenance est décidée ici, par piste, une fois le suivi fait.
    # Les pistes parquet gardent TOUTES les personnes suivies, avec les
    # colonnes in_match / membership_source / calib_conf — rien n'est perdu.
    membership = None
    if venue_mode:
        membership = assign_membership(tracks, calib_result, venue_map, height=height)
        kept_persons, out_persons = _split_by_membership(persons, tracks, membership)
        excluded.extend(out_persons)
        # Premier plan (D-23.4) : la règle à part s'applique aussi en voie
        # carte — la personne qui filme n'est pas sur le terrain loué.
        kept_persons, fg = exclude_foreground(kept_persons, width=width, height=height)
        foreground_excluded = len(fg)
        excluded.extend(fg)
        kept = kept_persons + ball
        LOGGER.info(
            "Appartenance (carte) : %s détections gardées, %s écartées — %s.",
            len(kept_persons), len(out_persons) + foreground_excluded,
            membership.by_source,
        )

    vram_max_mb = None
    if vram_probe is not None:
        vram_max_mb = float(vram_probe.max_memory_allocated()) / 1_000_000

    detections_path = out_dir / "detections.parquet"
    tracks_path = out_dir / "tracks.parquet"
    summary_path = out_dir / "summary.json"

    detections_to_table(ball).write_parquet(detections_path)  # ballon : kind 'ball_parquet'
    from .track import tracks_to_table

    if membership is not None:
        tracks_to_table(
            tracks, membership.positions_m,
            in_match=membership.in_match, sources=membership.sources,
            confs=membership.confs,
        ).write_parquet(tracks_path)
    else:
        tracks_to_table(tracks).write_parquet(tracks_path)
    strategy = pitch.strategy if pitch is not None else "none"

    # Mesures propres à la voie carte (None hors C9).
    calibrated_rate = None
    reproj_error = None
    persons_in_match = None
    expected = None
    needs_landmarks = None
    if calib_result is not None:
        calibrated_rate = calib_result.calibrated_rate
        errors = [fc.reproj_error_px for fc in calib_result.frames.values()
                  if np.isfinite(fc.reproj_error_px)]
        if errors:
            reproj_error = {"median": _percentile(errors, 50), "p90": _percentile(errors, 90)}
        needs_landmarks = calib_result.needs_landmarks or (
            calibrated_rate < 0.3 and venue_map is not None and venue_map.spot is None
        )
    if membership is not None:
        counts = list(membership.per_frame_count.values())
        persons_in_match = {
            "median": _percentile(counts, 50),
            "p10": _percentile(counts, 10),
            "p90": _percentile(counts, 90),
        }
        expected = expected_from_format(match_format)
    summary = build_summary(
        kept,
        tracks,
        sampled,
        gpu_seconds,
        vram_max_mb,
        pitch_calibrated=strategy != "none" or (calibrated_rate or 0.0) > 0.0,
        persons_excluded=len(excluded),
        pitch_failure_ratio=(
            (1.0 - calibrated_rate) if calibrated_rate is not None
            else pitch_track.failure_ratio if pitch_track else 0.0
        ),
        pitch_frames_unfiltered=(
            sum(1 for fc in calib_result.frames.values() if not fc.calibrated)
            if calib_result is not None
            else len(pitch_track.unreliable) if pitch_track else 0
        ),
        tracker_name=tracker_name,
        strategy=strategy,
        capture_profile=profile,
        profile_proposed=proposed,
        profile_overridden=overridden,
        profile_override_reason=override_reason,
        capture_metrics=metrics,
        lines_snap_rate=far_track.snap_rate if far_track else None,
        unreliable_frames=len(unreliable),
        foreground_excluded=foreground_excluded,
        snap_capped=pitch is not None and pitch.strategy == "far_line" and not pitch.snap,
        cuts_ignored_motion=far_track.cuts_ignored_motion if far_track else None,
        cuts_without_anchor=far_track.cuts_without_anchor if far_track else None,
        calibrated_frame_rate=calibrated_rate,
        reproj_error=reproj_error,
        membership_by_source=membership.by_source if membership else None,
        persons_in_match=persons_in_match,
        expected_players=expected,
        needs_landmarks=needs_landmarks,
    )
    summary.update(sample_fps=sampled_fps, requested_sample_fps=step_fps)
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")

    # D-25 : 3 images de contrôle (début, milieu, fin), JPEG < 200 Ko.
    control_paths = write_control_images(
        control_frames, out_dir, pitch, pitch_track, far_track,
        tracks, excluded, metrics.shot_cuts, stride=stride,
        calib=calib_result, venue_map=venue_map,
    )
    if first_frame is not None:
        # Surface de la tâche des repères (J4) : déposée à côté des images
        # de contrôle, jamais affichée parmi elles (l'interface lit 1 à 3).
        import cv2

        ok, buf = cv2.imencode(".jpg", first_frame, [cv2.IMWRITE_JPEG_QUALITY, 85])
        if ok:
            zero = out_dir / "control-0.jpg"
            zero.write_bytes(buf.tobytes())
            control_paths.insert(0, zero)
    if on_progress is not None:
        on_progress(1.0, 'Détection terminée')
    return DetectResult(
        detections_path, tracks_path, summary_path, summary, tracks, ball, excluded,
        pitch_track, far_track, metrics, control_paths, calib_result, membership,
        frame_times_ms=frame_times_ms,
    )


def write_control_images(
    control_frames: dict[int, np.ndarray],
    out_dir: Path,
    pitch: PitchSpec | None,
    pitch_track: PitchTrack | None,
    far_track: FarLineTrack | None,
    tracks: list[Track],
    excluded: list[Detection],
    shot_cuts: list[int],
    *,
    stride: int,
    calib: CalibrationResult | None = None,
    venue_map: VenueMap | None = None,
) -> list[Path]:
    """Écrit les 3 images de contrôle (D-25.3) : ligne ou contour dessiné,
    joueurs comptés en vert, exclus en gris, coupure signalée. JPEG < 200 Ko.

    C9 : quand la carte du complexe a tourné, le gabarit des lignes (blanc)
    et le polygone du terrain loué (bleu) sont PROJETÉS depuis l'image
    calibrée la plus proche — l'équipe voit le recalage, pas seulement un
    contour.
    """
    import cv2

    from .calibration import marking_segments

    paths: list[Path] = []
    if not control_frames:
        return paths
    boxes_by_frame: dict[int, list[tuple[str, float, float, float, float]]] = {}
    for t in tracks:
        for f, box in zip(t.frames, t.boxes):
            boxes_by_frame.setdefault(f, []).append((f"#{t.track_id}", *box))
    excluded_by_frame: dict[int, list[tuple[float, float, float, float]]] = {}
    for d in excluded:
        excluded_by_frame.setdefault(d.frame, []).append((d.x1, d.y1, d.x2, d.y2))
    known_poly = sorted(pitch_track.polygons_px) if pitch_track else []
    known_line = sorted(far_track.lines_px) if far_track else []
    template_segs = marking_segments(venue_map) if venue_map is not None else []

    for n, (sampled, frame) in enumerate(sorted(control_frames.items()), start=1):
        image = frame.copy()
        if venue_map is not None and calib is not None:
            current = calib.frames.get(sampled)
            if current is not None and current.calibrated and current.projection is not None:
                projection = current.projection
                for x1, y1, x2, y2 in template_segs:
                    pts = projection.ground_to_image(
                        np.array([[x1, y1], [x2, y2]], dtype=np.float64))
                    if np.all(np.isfinite(pts)):
                        cv2.polylines(image, [pts.astype(np.int32)], False,
                                      (200, 200, 200), 1)
                if venue_map.pitch_polygon_m:
                    pts = projection.ground_to_image(
                        np.asarray(venue_map.pitch_polygon_m, dtype=np.float64))
                    finite = np.all(np.isfinite(pts), axis=1)
                    if int(finite.sum()) >= 3:
                        cv2.polylines(image, [pts[finite].astype(np.int32)], True,
                                      (255, 160, 40), 2)
            else:
                cv2.putText(image, "image non recalee", (10, 30),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.8, (60, 120, 255), 2)
        elif pitch is not None and pitch.strategy == "polygon":
            if pitch.fixed_camera and pitch.polygon is not None:
                contour = to_pixels(pitch.polygon, image.shape[1], image.shape[0]).astype(np.int32)
                cv2.polylines(image, [contour], True, (255, 160, 40), 2)
            elif known_poly:
                known = max((f for f in known_poly if f <= sampled), default=known_poly[0])
                contour = pitch_track.polygons_px[known].astype(np.int32)
                cv2.polylines(image, [contour], True, (255, 160, 40), 2)
        elif known_line:
            known = max((f for f in known_line if f <= sampled), default=known_line[0])
            points = far_track.lines_px[known].astype(np.int32)
            cv2.polylines(image, [points], False, (255, 160, 40), 2)
        for x1, y1, x2, y2 in excluded_by_frame.get(sampled, []):
            gray = (150, 150, 150)
            cv2.rectangle(image, (int(x1), int(y1)), (int(x2), int(y2)), gray, 1)
        for label, x1, y1, x2, y2 in boxes_by_frame.get(sampled, []):
            cv2.rectangle(image, (int(x1), int(y1)), (int(x2), int(y2)), (80, 220, 80), 2)
            cv2.putText(image, label, (int(x1), max(16, int(y1) - 6)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.6, (80, 220, 80), 2)
        if any(abs(c - sampled) <= 2 * stride for c in shot_cuts):
            cv2.putText(image, "coupure de plan", (10, 30),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.8, (60, 120, 255), 2)
        # JPEG < 200 Ko : on baisse la qualité jusqu'à passer sous le plafond.
        encoded = None
        for quality in (85, 75, 65, 55, 45):
            ok, buf = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, quality])
            if ok and buf.nbytes <= 200_000:
                encoded = buf
                break
        if encoded is None:
            ok, encoded = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, 40])
        path = out_dir / f"control-{n}.jpg"
        path.write_bytes(encoded.tobytes())
        paths.append(path)
    return paths


def write_annotated_excerpt(
    proxy: Path,
    result: DetectResult,
    out: Path,
    *,
    seconds: float = 30.0,
    venue_map: VenueMap | None = None,
) -> Path:
    """Produit un extrait MP4 annoté, local uniquement : jamais envoyé,
    jamais dans Git (D-11).

    C7 : le polygone suivi est dessiné en bleu, les personnes exclues hors
    terrain sont en gris, les joueurs gardent leur numéro de piste (vert),
    le ballon est jaune.

    C9 : avec la carte du complexe, le gabarit des lignes (gris clair) et le
    terrain loué (bleu) sont PROJETÉS image par image depuis la pose calibrée
    la plus proche ; chaque personne est verte si elle est dans le match,
    grise sinon (appartenance par piste) — le juge visuel est immédiat.
    """
    import bisect

    import cv2

    from .calibration import marking_segments

    info = probe(proxy)
    fps = float(info.fps or 25.0)
    width, height = int(info.width), int(info.height)
    max_frame = int(seconds * fps)

    venue_mode = (
        venue_map is not None
        and result.calibration is not None
        and result.membership is not None
    )
    membership = result.membership
    calibration_indices: list[int] = []
    template_segs: list[tuple[float, float, float, float]] = []
    if venue_mode:
        calibration_indices = sorted(result.calibration.frames)
        template_segs = marking_segments(venue_map)
    sample_gap = max(1, round(fps / float(result.summary.get("sample_fps") or fps)))

    # label, boîte, in_match (None = inconnu : couleur par défaut)
    boxes_by_frame: dict[int, list[tuple[str, float, float, float, float, bool | None]]] = {}
    for t in result.tracks:
        flags = membership.in_match.get(t.track_id) if membership is not None else None
        for i, (f, box) in enumerate(zip(t.frames, t.boxes)):
            in_match = bool(flags[i]) if flags is not None and i < len(flags) else None
            boxes_by_frame.setdefault(f, []).append((f"#{t.track_id}", *box, in_match))
    for d in result.ball_detections:
        boxes_by_frame.setdefault(d.frame, []).append(("ballon", d.x1, d.y1, d.x2, d.y2, None))
    excluded_by_frame: dict[int, list[tuple[float, float, float, float]]] = {}
    if not venue_mode:
        # En voie carte, les personnes hors match sont déjà dessinées en gris
        # par l'appartenance — pas de double cadre.
        for d in result.excluded:
            excluded_by_frame.setdefault(d.frame, []).append((d.x1, d.y1, d.x2, d.y2))
    sampled_sorted = sorted(result.pitch.polygons_px) if result.pitch else []

    writer = cv2.VideoWriter(
        str(out), cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height)
    )
    try:
        for index, frame in iter_frames(proxy, stride=1, max_frames=max_frame):
            if venue_mode:
                projection = None
                pos = bisect.bisect_right(calibration_indices, index) - 1
                if pos >= 0 and index - calibration_indices[pos] < sample_gap:
                    current = result.calibration.frames[calibration_indices[pos]]
                    if current.calibrated:
                        projection = current.projection
                if projection is None:
                    cv2.putText(frame, "image non recalee", (10, 30),
                                cv2.FONT_HERSHEY_SIMPLEX, 0.8, (60, 120, 255), 2)
                if projection is not None:
                    for x1, y1, x2, y2 in template_segs:
                        pts = projection.ground_to_image(
                            np.array([[x1, y1], [x2, y2]], dtype=np.float64))
                        if np.all(np.isfinite(pts)):
                            cv2.polylines(frame, [pts.astype(np.int32)], False,
                                          (200, 200, 200), 1)
                    if venue_map.pitch_polygon_m:
                        pts = projection.ground_to_image(
                            np.asarray(venue_map.pitch_polygon_m, dtype=np.float64))
                        finite = np.all(np.isfinite(pts), axis=1)
                        if int(finite.sum()) >= 3:
                            cv2.polylines(frame, [pts[finite].astype(np.int32)], True,
                                          (255, 160, 40), 2)
            elif sampled_sorted:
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
            for label, x1, y1, x2, y2, in_match in boxes_by_frame.get(index, []):
                if label == "ballon":
                    color, thickness = (0, 215, 255), 2
                elif in_match is False:
                    color, thickness = (150, 150, 150), 1
                else:
                    color, thickness = (80, 220, 80), 2
                cv2.rectangle(frame, (int(x1), int(y1)), (int(x2), int(y2)), color, thickness)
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


def _venue_map_for_job(
    jobs: JobClient,
    pitch_id: str,
    spot_id: Any,
) -> VenueMap | None:
    """Reconstruit la carte du complexe pour un job « detect » (ADR-006).

    Terrain loué (venue_pitches) + grand terrain (venue_fields) + poste de
    caméra (venue_camera_spots, si le match en déclare un). Renvoie None si
    la carte est incomplète — la détection retombe alors sur les stratégies
    C8, jamais sur une erreur (dégradation gracieuse).
    """
    pitches = jobs.select("venue_pitches", {"id": pitch_id},
                          "field_id,polygon_m,custom_lines")
    if not pitches:
        return None
    pitch_row = pitches[0]
    fields = jobs.select("venue_fields", {"id": pitch_row["field_id"]},
                         "length_m,width_m,marking_template,custom_lines")
    if not fields:
        return None
    field_row = fields[0]
    raw: dict[str, Any] = {
        "length_m": field_row["length_m"],
        "width_m": field_row["width_m"],
        "marking_template": field_row.get("marking_template") or "full_11",
        "custom_lines": field_row.get("custom_lines") or [],
        "pitch_polygon_m": pitch_row.get("polygon_m") or [],
        "pitch_lines": pitch_row.get("custom_lines") or [],
    }
    if spot_id:
        spots = jobs.select("venue_camera_spots", {"id": str(spot_id)},
                            "x_m,y_m,height_m")
        if spots:
            raw["spot"] = {
                "x_m": spots[0]["x_m"],
                "y_m": spots[0]["y_m"],
                "height_m": spots[0].get("height_m") or 1.6,
            }
    try:
        return VenueMap.from_json(raw)
    except (KeyError, TypeError, ValueError):
        LOGGER.warning("Carte du complexe illisible (pitch %s) : repli C8.", pitch_id)
        return None


STEP_FPS = 10.0


def landmarks_to_frames(landmarks: Sequence[dict[str, Any]], *, fps: float,
                        reference_ms: int = 0) -> list[dict[str, Any]]:
    """Repères en ligne (instant `t_ms`, sinon reference_ms) → index d'image de
    l'aperçu, comme le Studio local (« frame »). Un repère qui porte déjà
    « frame » le garde."""
    out = []
    for lm in landmarks:
        item = dict(lm)
        if "frame" not in item:
            t_ms = item.get("t_ms", reference_ms)
            item["frame"] = max(0, round(float(t_ms or 0) / 1000.0 * fps))
        out.append(item)
    return out


def _audio_peaks(storage: IngestStorage, prefix: str, directory: Path) -> list[float]:
    """Pics sonores de l'ingestion (highlights_candidates.json), s'ils existent."""
    path = directory / "highlights_candidates.json"
    try:
        storage.download_object("proxies", f"{prefix}/highlights_candidates.json", path)
        raw = json.loads(path.read_text(encoding="utf-8"))
        return [float(c["t_s"]) for c in raw.get("candidates", [])]
    except (FileNotFoundError, OSError, ValueError, KeyError, TypeError, httpx.HTTPError):
        return []


def _team_overrides(jobs: JobClient, recording_id: str) -> dict[int, str]:
    """Corrections d'équipe (0021). Table absente ou vide : aucune correction."""
    try:
        rows = jobs.select("analysis_team_overrides", {"recording_id": recording_id},
                           "track_id,team")
    except (httpx.HTTPError, ValueError):
        return {}
    return {int(r["track_id"]): str(r["team"]) for r in rows or []
            if str(r.get("team")) in ("A", "B", "autres")}


def _build_and_upload(storage: IngestStorage, prefix: str, *, result: Any, proxy: Path,
                      venue_map: Any, fps: float, width: int, height: int,
                      overrides: dict[int, str], peaks: list[float]) -> list[str]:
    from .studio.analysis import build_studio

    sampled_fps = (getattr(result, "summary", None) or {}).get("sample_fps", STEP_FPS)
    data = build_studio(result, proxy=proxy, venue_map=venue_map, fps=fps, step_fps=sampled_fps,
                        width=width, height=height, team_overrides=overrides,
                        audio_peaks_s=peaks,
                        frame_times_ms=getattr(result, "frame_times_ms", None) or None)
    files = web_results.web_payloads(data)
    return web_results.publish(
        lambda path, key, ctype: storage.upload_object("proxies", path, key, ctype),
        prefix, files)


def _publish_analysis(jobs: JobClient, storage: IngestStorage, *, match_id: str,
                      recording_id: str, result: Any, proxy: Path, venue_map: Any,
                      fps: float, width: int, height: int) -> list[str]:
    """Calcule les statistiques (même moteur que le Studio), publie les
    fichiers web et garde le cache local pour le job 'stats'."""
    prefix = f"{match_id}/{recording_id}"
    peaks = _audio_peaks(storage, prefix, proxy.parent)
    names = _build_and_upload(storage, prefix, result=result, proxy=proxy, venue_map=venue_map,
                              fps=fps, width=width, height=height,
                              overrides=_team_overrides(jobs, recording_id), peaks=peaks)
    try:
        web_results.save_cache(recording_id, {
            "result": result, "venue_map": venue_map, "fps": fps,
            "width": width, "height": height, "peaks": peaks,
        })
    except (OSError, TypeError, AttributeError, ValueError) as exc:
        LOGGER.warning("Cache d'analyse non écrit (%s) : une correction relancera la détection.", exc)
    return names


def _work_stats(jobs: JobClient, storage: IngestStorage, job: Any) -> WorkStatus:
    """Job 'stats' : recalcule les statistiques après une correction d'équipe.
    Sans cache local, il remet en file une détection (plus lente, mais juste)."""
    import tempfile

    try:
        if not job.match_id or not job.recording_id:
            raise DetectionJobError("Job de statistiques incomplet.")
        match_id, recording_id = str(job.match_id), str(job.recording_id)
        cache = web_results.load_cache(recording_id)
        if cache is None:
            jobs.insert("jobs", [{"match_id": match_id, "recording_id": recording_id,
                                  "type": "detect", "max_attempts": 1}])
            jobs.complete(job.id, cost_cents=0, gpu_seconds=0)
            LOGGER.info("Job %s : pas de cache, détection remise en file.", job.id)
            return "done"
        rows = jobs.select("recordings", {"id": recording_id}, "proxy_uri")
        if not rows or not rows[0].get("proxy_uri"):
            raise DetectionJobError("Aucun aperçu disponible pour cet enregistrement.")
        with tempfile.TemporaryDirectory(prefix="sunu-stats-") as temporary:
            proxy = Path(temporary) / "proxy.mp4"
            storage.download_object("proxies", str(rows[0]["proxy_uri"]).removeprefix("proxies/"),
                                    proxy)
            with _LeaseRenewer(jobs, job.id):
                _build_and_upload(
                    storage, f"{match_id}/{recording_id}", result=cache["result"], proxy=proxy,
                    venue_map=cache.get("venue_map"), fps=float(cache["fps"]),
                    width=int(cache["width"]), height=int(cache["height"]),
                    overrides=_team_overrides(jobs, recording_id),
                    peaks=list(cache.get("peaks") or []))
        jobs.complete(job.id, cost_cents=0, gpu_seconds=0)
        LOGGER.info("Job %s · statistiques recalculées", job.id)
        return "done"
    except (Exception, KeyboardInterrupt) as exc:
        message = str(exc) if isinstance(exc, DetectionJobError) else \
            "Le worker n'a pas pu recalculer les statistiques."
        try:
            jobs.fail(job.id, message, cost_cents=0, gpu_seconds=0)
        except (httpx.HTTPError, ValueError):
            LOGGER.error("Impossible de clôturer le job %s.", job.id)
        LOGGER.warning("Job %s : %s", job.id, message)
        if isinstance(exc, KeyboardInterrupt):
            raise
        return "failed"


def work_once_gpu(
    jobs: JobClient,
    storage: IngestStorage,
    *,
    detector: Detector | None = None,
) -> WorkStatus:
    """Réserve, traite puis clôture au plus un job « detect » ou « stats »
    (provider local-gpu). Le type 'stats' n'est servi qu'une fois la
    migration 0021 appliquée ; avant, la base ne le donne jamais."""
    job = jobs.claim(provider="local-gpu", lease_seconds=LEASE_SECONDS, types=["detect", "stats"])
    if job is None:
        return "idle"
    if job.type == "stats":
        return _work_stats(jobs, storage, job)
    try:
        if job.type != "detect" or not job.match_id or not job.recording_id:
            raise DetectionJobError("Job de détection incomplet.")
        rows = jobs.select("recordings", {"id": job.recording_id},
                           "id,proxy_uri,status,capture_profile")
        if not rows or not rows[0].get("proxy_uri"):
            raise DetectionJobError("Aucun aperçu disponible pour cet enregistrement.")
        proxy_uri = str(rows[0]["proxy_uri"])
        declared_profile = rows[0].get("capture_profile") or None
        prefix = f"{job.match_id}/{job.recording_id}"

        # D-23/D-25 : la stratégie d'appartenance au match, si le responsable
        # l'a tracée (table pitch_calibrations, 0018 + 0019). Le contour de
        # C7 ('polygon') reste lu tel quel ; 'far_line' et 'none' sont C8.
        calibration = jobs.select(
            "pitch_calibrations", {"recording_id": job.recording_id},
            "strategy,polygon,far_line,match_side,side_lines,snap,reference_ms",
        )
        pitch_spec = None
        if calibration:
            row = calibration[0]
            strategy = str(row.get("strategy") or "polygon")
            if strategy == "none":
                pitch_spec = PitchSpec(strategy="none")
            elif strategy == "far_line" and row.get("far_line"):
                side_lines = [
                    ([(float(p[0]), float(p[1])) for p in entry["points"]],
                     str(entry.get("side") or "left"))
                    for entry in (row.get("side_lines") or [])
                ]
                pitch_spec = PitchSpec(
                    strategy="far_line",
                    far_line=[(float(p[0]), float(p[1])) for p in row["far_line"]],
                    match_side=str(row.get("match_side") or "below"),
                    side_lines=side_lines,
                    snap=bool(row.get("snap", True)),
                    reference_ms=int(row.get("reference_ms") or 0),
                )
            elif row.get("polygon"):
                pitch_spec = PitchSpec(
                    strategy="polygon",
                    polygon=[(float(p[0]), float(p[1])) for p in row["polygon"]],
                    reference_ms=int(row.get("reference_ms") or 0),
                    fixed_camera=declared_profile == "fixed_wide",
                )

        # C9 (ADR-006) : la carte du complexe prime sur les stratégies C8.
        # matches.venue_pitch_id mène au terrain loué, au grand terrain et
        # (via camera_spot_id) au poste ; recording_calibrations porte les
        # repères manuels (D-31) ; sensors.json (captation dans
        # l'application) donne le gyroscope.
        venue_map = None
        landmarks = None
        match_format = None
        match_rows = jobs.select("matches", {"id": job.match_id},
                                 "venue_pitch_id,camera_spot_id,format,pitch_profiles(length_m,width_m,marking)")
        if match_rows:
            match_format = match_rows[0].get("format") or None
            pitch_id = match_rows[0].get("venue_pitch_id")
            if pitch_id:
                venue_map = _venue_map_for_job(
                    jobs, str(pitch_id), match_rows[0].get("camera_spot_id"))
            if venue_map is None and isinstance(match_rows[0].get("pitch_profiles"), dict):
                pp = match_rows[0]["pitch_profiles"]
                lm = float(pp.get("length_m") or 0)
                wm = float(pp.get("width_m") or 0)
                if lm > 0 and wm > 0:
                    mk = str(pp.get("marking") or "full")
                    tmpl = "half_pitch" if mk == "half" else "none" if mk == "none" else "full_11"
                    try:
                        venue_map = VenueMap.from_json({
                            "length_m": lm,
                            "width_m": wm,
                            "marking_template": tmpl,
                            "custom_lines": [],
                            "pitch_polygon_m": [[0.0, 0.0], [wm, 0.0], [wm, lm], [0.0, lm]],
                            "pitch_lines": [],
                        })
                    except (KeyError, TypeError, ValueError):
                        venue_map = None
        rec_cal = jobs.select("recording_calibrations",
                              {"recording_id": job.recording_id},
                              "method,landmarks,reference_ms")
        reference_ms = 0
        if rec_cal and rec_cal[0].get("landmarks"):
            landmarks = list(rec_cal[0]["landmarks"])
            reference_ms = int(rec_cal[0].get("reference_ms") or 0)

        import tempfile

        with tempfile.TemporaryDirectory(prefix="sunu-detect-") as temporary:
            directory = Path(temporary)
            proxy = directory / "proxy.mp4"
            storage.download_object("proxies", proxy_uri.removeprefix("proxies/"), proxy)
            info = probe(proxy)
            fps = float(info.fps or 25.0)
            if landmarks:
                landmarks = landmarks_to_frames(landmarks, fps=fps, reference_ms=reference_ms)
            sensors = None
            sensors_path = directory / "sensors.json"
            try:
                storage.download_object(
                    "segments", f"{job.match_id}/{job.recording_id}/sensors.json",
                    sensors_path)
                sensors = json.loads(sensors_path.read_text(encoding="utf-8"))
            except (FileNotFoundError, OSError, ValueError):
                # Import hors application : pas de capteurs. Un fichier
                # corrompu ne fait jamais échouer le job (repli sans gyro).
                sensors = None
            with _LeaseRenewer(jobs, job.id):
                result = run_detect(
                    proxy, directory / "out", detector=detector,
                    pitch=pitch_spec, declared_profile=declared_profile,
                    venue_map=venue_map, landmarks=landmarks, sensors=sensors,
                    match_format=match_format,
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
            for control in result.control_paths:
                storage.upload_object("proxies", control, f"{prefix}/{control.name}", "image/jpeg")
            # C12 (D-38) : résultats pour la fiche du match en ligne. Un échec
            # ici ne fait jamais échouer la détection (dégradation gracieuse).
            try:
                _publish_analysis(
                    jobs, storage, match_id=str(job.match_id), recording_id=str(job.recording_id),
                    result=result, proxy=proxy, venue_map=venue_map, fps=fps,
                    width=int(info.width), height=int(info.height),
                )
            except Exception:  # journalisé : la détection reste valable
                LOGGER.exception("Job %s : résultats web non publiés.", job.id)

        artifacts = [
            {"match_id": job.match_id, "recording_id": job.recording_id,
             "kind": "ball_parquet", "uri": f"datasets/{prefix}/detections.parquet"},
            {"match_id": job.match_id, "recording_id": job.recording_id,
             "kind": "tracks_parquet", "uri": f"datasets/{prefix}/tracks.parquet"},
        ]
        # Les images de contrôle ne sont PAS inscrites dans tracking_artifacts :
        # la contrainte CHECK de 0001 n'accepte que les Parquet, et l'application
        # les retrouve par convention (proxies/<match>/<enregistrement>/control-N.jpg).
        jobs.insert("tracking_artifacts", artifacts)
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
    fake = None
    if simulated_detector.enabled():
        LOGGER.warning("EAV_FAKE_DETECTOR=1 : détecteur SIMULÉ (essais seulement).")
        fake = simulated_detector.SimulatedDetector()
    try:
        with IngestStorage(settings) as storage:
            while True:
                try:
                    jobs.expire_stale()
                    status = work_once_gpu(jobs, storage, detector=fake)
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
