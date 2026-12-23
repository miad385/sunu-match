"""Étape 3 — Détection des joueurs, gardiens, arbitres et ballon.

CONTRAINTE DE LICENCE (AGENTS.md) : le détecteur de production est RF-DETR,
sous Apache 2.0. Ultralytics / YOLO est en AGPL-3.0 et ne doit JAMAIS entrer
dans le chemin de production d'un SaaS propriétaire.

Le ballon est traité à part : sur une vidéo de téléphone il fait une quinzaine
de pixels, invisible pour une inférence plein cadre redimensionnée. On passe
donc par une inférence en fenêtre glissante, en pleine résolution locale.
"""
from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass, replace
from pathlib import Path

import numpy as np

CLASSES = ("player", "goalkeeper", "referee", "ball")

# Poids COCO pré-entraînés de RF-DETR : l'API predict renvoie les
# identifiants de catégorie COCO BRUTS (1–90, non contigus) — 1 = personne,
# 37 = ballon de sport. Ce n'est PAS la convention contiguë 0–79 de YOLO
# (0 = personne, 32 = ballon) : vérifié sur la vidéo SN Boys, où le mauvais
# mapping écartait 100 % des joueurs. Toute autre classe COCO est ignorée
# (voitures, chaises… hors sujet).
COCO_MAP = {1: "player", 37: "ball"}


@dataclass
class Detection:
    frame: int
    cls: str
    conf: float
    x1: float
    y1: float
    x2: float
    y2: float

    @property
    def foot_point(self) -> tuple[float, float]:
        """Point d'appui au sol : c'est lui qu'on projette, pas le centre du corps."""
        return ((self.x1 + self.x2) / 2.0, self.y2)


class Detector:
    """Enveloppe du modèle. L'import est différé pour que le reste du worker
    reste utilisable sans GPU ni poids téléchargés."""

    def __init__(
        self,
        weights: str | None = None,
        device: str = "cuda",
        conf: float = 0.35,
        class_map: dict[int, str] | None = None,
    ) -> None:
        self.weights = weights
        self.device = device
        self.conf = conf
        # Par défaut : les classes COCO utiles (personne, ballon de sport).
        self.class_map = COCO_MAP if class_map is None else class_map
        self._model = None

    def load(self) -> None:
        if self._model is not None:
            return
        from rfdetr import RFDETRBase  # dépendance optionnelle « infer »

        self._model = RFDETRBase(pretrain_weights=self.weights) if self.weights else RFDETRBase()

    def infer_batch(
        self,
        frames: list[np.ndarray],
        indices: list[int] | None = None,
        start_index: int = 0,
    ) -> list[Detection]:
        """Infère sur un lot. `indices` porte les vrais numéros d'image
        (avec un pas d'échantillonnage, ils ne sont pas contigus)."""
        self.load()
        assert self._model is not None
        if indices is None:
            indices = [start_index + i for i in range(len(frames))]
        out: list[Detection] = []
        for index, frame in zip(indices, frames):
            # OpenCV lit en BGR ; rfdetr attend du RGB (comme PIL). La vue
            # inversée est copiée en interne si besoin (documentation rfdetr).
            res = self._model.predict(frame[:, :, ::-1], threshold=self.conf)
            for box, score, label in zip(res.xyxy, res.confidence, res.class_id):
                name = self.class_map.get(int(label))
                if name is None:
                    continue  # classe COCO hors sujet
                out.append(
                    Detection(
                        frame=index,
                        cls=name,
                        conf=float(score),
                        x1=float(box[0]), y1=float(box[1]), x2=float(box[2]), y2=float(box[3]),
                    )
                )
        return out


def iter_frames_with_pts(
    video: str | Path, stride: int = 1, max_frames: int | None = None
) -> Iterator[tuple[int, float, np.ndarray]]:
    """Parcourt la vidéo en sautant `stride` images et renvoie l'horodatage réel (ms)."""
    import cv2

    cap = cv2.VideoCapture(str(video))
    if not cap.isOpened():
        raise RuntimeError(f"vidéo illisible : {video}")
    fps = float(cap.get(cv2.CAP_PROP_FPS) or 25.0)
    if not np.isfinite(fps) or fps <= 0:
        fps = 25.0
    i = 0
    yielded = 0
    base_pts_ms: float | None = None
    last_pts_ms = -1.0
    try:
        while cap.grab():
            if i % stride == 0:
                ok, frame = cap.retrieve()
                if not ok:
                    break
                raw_ms = float(cap.get(cv2.CAP_PROP_POS_MSEC) or 0.0)
                if np.isfinite(raw_ms) and raw_ms >= 0.0 and (raw_ms > 0.0 or i == 0):
                    if base_pts_ms is None:
                        base_pts_ms = raw_ms if 0.0 < raw_ms < 60_000.0 else 0.0
                    pts_ms = max(0.0, raw_ms - base_pts_ms)
                else:
                    pts_ms = (i / fps) * 1000.0
                if pts_ms <= last_pts_ms:
                    pts_ms = (i / fps) * 1000.0 if (i / fps) * 1000.0 > last_pts_ms else last_pts_ms + (1000.0 / fps)
                last_pts_ms = pts_ms
                yield i, pts_ms, frame
                yielded += 1
                if max_frames and yielded >= max_frames:
                    break
            i += 1
    finally:
        cap.release()


def iter_frames(video: str | Path, stride: int = 1, max_frames: int | None = None) -> Iterator[tuple[int, np.ndarray]]:
    """Parcourt la vidéo en sautant `stride` images. Jamais tout en mémoire."""
    for index, _pts_ms, frame in iter_frames_with_pts(video, stride=stride, max_frames=max_frames):
        yield index, frame


def sliding_windows(width: int, height: int, tile: int = 640, overlap: float = 0.2) -> list[tuple[int, int, int, int]]:
    """Découpe une image en tuiles qui se chevauchent, pour retrouver le ballon.

    Sans ce découpage, un ballon de 15 px disparaît au redimensionnement du
    modèle. Avec, il est détecté dans sa résolution d'origine.
    """
    step = int(tile * (1 - overlap))
    boxes: list[tuple[int, int, int, int]] = []
    for y in range(0, max(1, height - tile + step), step):
        for x in range(0, max(1, width - tile + step), step):
            x2, y2 = min(x + tile, width), min(y + tile, height)
            boxes.append((max(0, x2 - tile), max(0, y2 - tile), x2, y2))
    return boxes


def overlapping_quadrants(width: int, height: int) -> list[tuple[int, int, int, int]]:
    """Quatre tuiles avec 15 % de recouvrement dans chaque direction."""
    tile_w, tile_h = round(width / 1.85), round(height / 1.85)
    return [(x, y, x + tile_w, y + tile_h)
            for y in (0, height - tile_h) for x in (0, width - tile_w)]


def suppress_overlaps(detections: list[Detection], threshold: float = 0.45) -> list[Detection]:
    """Garde la meilleure boîte de chaque groupe de doublons de même classe."""
    if not detections:
        return []
    ordered = sorted(detections, key=lambda det: -det.conf)
    boxes = np.asarray([(d.x1, d.y1, d.x2, d.y2) for d in ordered])
    areas = np.prod(np.maximum(0, boxes[:, 2:] - boxes[:, :2]), axis=1)
    groups = np.asarray([(d.frame, d.cls) for d in ordered])
    remaining = np.arange(len(ordered))
    kept = []
    while remaining.size:
        best = remaining[0]
        kept.append(ordered[best])
        rest = remaining[1:]
        lo = np.maximum(boxes[rest, :2], boxes[best, :2])
        hi = np.minimum(boxes[rest, 2:], boxes[best, 2:])
        intersection = np.prod(np.maximum(0, hi - lo), axis=1)
        iou = intersection / np.maximum(areas[rest] + areas[best] - intersection, 1e-9)
        same = np.all(groups[rest] == groups[best], axis=1)
        remaining = rest[~(same & (iou > threshold))]
    return kept


def panoramic_strips(width: int, height: int, *, dense: bool = False) -> list[tuple[int, int, int, int]]:
    """Découpe une vue panoramique large en 3 fenêtres chevauchantes (~16:9).

    `dense` : vue assemblée de plusieurs téléphones, haute autant que large ; trois fenêtres
    étroites gardent une taille lisible aux joueurs éloignés, pour le même coût de calcul.
    """
    strip_w = max(1, min(width, round(height * 1.85)))
    if dense:
        strip_w = min(strip_w, round(width * 0.42))
    if strip_w >= width:
        return [(0, 0, width, height)]
    xs = [0, max(0, (width - strip_w) // 2), max(0, width - strip_w)]
    return [(x, 0, x + strip_w, height) for x in xs]


def scale_detection(detection: Detection, sx: float, sy: float, x: int = 0, y: int = 0) -> Detection:
    """Ramène une boîte de la tuile ou de la source aux pixels du lecteur."""
    return replace(detection, x1=(detection.x1 + x) * sx, x2=(detection.x2 + x) * sx,
                   y1=(detection.y1 + y) * sy, y2=(detection.y2 + y) * sy)


class SourceDetector(Detector):
    """Détecte sur l’original jusqu’à 1080p et rend les boîtes dans le repère de l’aperçu."""

    def __init__(self, detector: Detector, video: Path, proxy_fps: float, *, tiled: bool = True) -> None:
        import cv2

        self.detector = detector
        self.tiled = tiled
        self.proxy_fps = proxy_fps
        self.capture = cv2.VideoCapture(str(video))
        self.source_fps = self.capture.get(cv2.CAP_PROP_FPS) or proxy_fps
        self.next_index = 0
        self.source = None
        self._frame_times_ms: dict[int, int] = {}
        self._last_ball_center: tuple[float, float] | None = None
        self._last_ball_vel: tuple[float, float] = (0.0, 0.0)
        self._last_ball_frame: int | None = None
        self._missed_ball_streak = 0
        if not self.capture.isOpened():
            self.close()
            raise RuntimeError("La vidéo d’origine est illisible.")

    def set_frame_times(self, times_ms: dict[int, int]) -> None:
        """Enregistre les horodatages PTS exacts (ms) lus sur l'aperçu."""
        self._frame_times_ms.update(times_ms)

    def close(self) -> None:
        """Libère la vidéo d’origine même si l’analyse est interrompue."""
        self.capture.release()

    def _original(self, index: int, fallback: np.ndarray) -> np.ndarray:
        import cv2

        pts_ms = self._frame_times_ms.get(index)
        if pts_ms is not None and pts_ms > 0:
            cur_ms = float(self.capture.get(cv2.CAP_PROP_POS_MSEC) or 0.0)
            # Recale directement sur le PTS exact si le flux dérive (> 120 ms) ou saute en arrière.
            if pts_ms < cur_ms - 80.0 or pts_ms > cur_ms + 1500.0:
                self.capture.set(cv2.CAP_PROP_POS_MSEC, float(pts_ms))
            frame = None
            for _ in range(120):
                ok, cand = self.capture.read()
                if not ok:
                    break
                frame = cand
                now_ms = float(self.capture.get(cv2.CAP_PROP_POS_MSEC) or 0.0)
                if now_ms >= pts_ms - 25.0:
                    break
            if frame is None:
                return fallback
            self.source = frame
        else:
            target = round(index * self.source_fps / self.proxy_fps)
            if target < self.next_index - 1 or target > self.next_index + 30:
                self.capture.set(cv2.CAP_PROP_POS_FRAMES, target)
                self.next_index = target
            while self.next_index <= target:
                ok, frame = self.capture.read()
                self.next_index += 1
                self.source = frame if ok else None
                if not ok:
                    return fallback
            frame = self.source if self.source is not None else fallback
        height, width = frame.shape[:2]
        max_w = 3840 if width >= 2.1 * height else 1920
        factor = min(1.0, 1080 / height, max_w / width)
        if factor < 1:
            frame = cv2.resize(frame, (round(width * factor), round(height * factor)),
                               interpolation=cv2.INTER_AREA)
        return frame

    def infer_batch(
        self, frames: list[np.ndarray], indices: list[int] | None = None, start_index: int = 0,
    ) -> list[Detection]:
        """Cherche aussi le ballon dans chaque tuile lorsque les joueurs sont petits."""
        actual = indices if indices is not None else list(range(start_index, start_index + len(frames)))
        out = []
        for proxy, index in zip(frames, actual):
            frame = self._original(index, proxy)
            height, width = frame.shape[:2]
            is_pano = width >= 2.1 * height
            full = [] if (self.tiled and is_pano) else self.detector.infer_batch([frame], [index])
            if self.tiled and is_pano:
                for left, top, right, bottom in panoramic_strips(width, height):
                    tile = frame[top:bottom, left:right]
                    full.extend(scale_detection(d, 1, 1, left, top)
                                for d in self.detector.infer_batch([tile], [index]))
                full = suppress_overlaps(full)
            player_heights = [d.y2 - d.y1 for d in full if d.cls == "player"]
            has_confident_ball = any(d.cls == "ball" and d.conf >= 0.25 for d in full)
            if self.tiled and not is_pano and (not player_heights or np.median(player_heights) < 30):
                for left, top, right, bottom in overlapping_quadrants(width, height):
                    tile = frame[top:bottom, left:right]
                    full.extend(scale_detection(d, 1, 1, left, top)
                                for d in self.detector.infer_batch([tile], [index]))
                full = suppress_overlaps(full)
            elif self.tiled and not has_confident_ball and (is_pano or not player_heights or float(np.median(player_heights)) < 95):
                tiles: list[tuple[int, int, int, int]] = []
                if self._last_ball_center is not None and self._missed_ball_streak < 12:
                    # Fenêtre ciblée prédite par la vitesse autour du dernier ballon vu.
                    df = max(1, index - self._last_ball_frame) if self._last_ball_frame is not None else 1
                    vx, vy = self._last_ball_vel
                    cx = self._last_ball_center[0] + max(-240.0, min(240.0, vx * df))
                    cy = self._last_ball_center[1] + max(-150.0, min(150.0, vy * df))
                    tw = round(width / (2.4 if is_pano else 1.85))
                    th = round(height / (1.25 if is_pano else 1.85))
                    left = max(0, min(width - tw, round(cx - tw / 2)))
                    top = max(0, min(height - th, round(cy - th / 2)))
                    tiles = [(left, top, left + tw, top + th)]
                elif is_pano or self._missed_ball_streak % 2 == 0:
                    tiles = panoramic_strips(width, height) if is_pano else overlapping_quadrants(width, height)
                base_conf = getattr(self.detector, "conf", None)
                if tiles and isinstance(base_conf, (int, float)):
                    self.detector.conf = min(float(base_conf), 0.16)
                try:
                    max_ball_px = max(64.0, round(height * 0.08))
                    min_ball_y = height * 0.05
                    for left, top, right, bottom in tiles:
                        tile = frame[top:bottom, left:right]
                        for d in self.detector.infer_batch([tile], [index]):
                            if d.cls != "ball":
                                continue
                            bw, bh = d.x2 - d.x1, d.y2 - d.y1
                            if bw <= 0 or bh <= 0 or max(bw, bh) > max_ball_px or max(bw / bh, bh / bw) > 2.4:
                                continue
                            scaled = scale_detection(d, 1, 1, left, top)
                            if scaled.y1 < min_ball_y:
                                continue
                            full.append(scaled)
                finally:
                    if tiles and isinstance(base_conf, (int, float)):
                        self.detector.conf = base_conf
                if tiles:
                    full = suppress_overlaps(full)
            balls = [d for d in full if d.cls == "ball"]
            if balls:
                best = max(balls, key=lambda d: d.conf)
                center = ((best.x1 + best.x2) / 2.0, (best.y1 + best.y2) / 2.0)
                if self._last_ball_center is not None and self._last_ball_frame is not None and index > self._last_ball_frame:
                    df = index - self._last_ball_frame
                    if df <= 12:
                        self._last_ball_vel = (
                            (center[0] - self._last_ball_center[0]) / df,
                            (center[1] - self._last_ball_center[1]) / df,
                        )
                else:
                    self._last_ball_vel = (0.0, 0.0)
                self._last_ball_center = center
                self._last_ball_frame = index
                self._missed_ball_streak = 0
            else:
                self._missed_ball_streak += 1
            out.extend(scale_detection(d, proxy.shape[1] / width, proxy.shape[0] / height) for d in full)
        return out


def detections_to_table(dets: list[Detection]) -> object:
    """Sortie en Parquet : jamais de tracking brut dans Postgres."""
    import polars as pl

    return pl.DataFrame(
        {
            "frame": [d.frame for d in dets],
            "cls": [d.cls for d in dets],
            "conf": [d.conf for d in dets],
            "x1": [d.x1 for d in dets],
            "y1": [d.y1 for d in dets],
            "x2": [d.x2 for d in dets],
            "y2": [d.y2 for d in dets],
        }
    )
