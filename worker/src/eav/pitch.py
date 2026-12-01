"""C7 (D-21) — Délimitation du terrain : filtre des acteurs du match.

Le responsable trace le contour de l'aire de jeu sur une image de l'aperçu
(table pitch_calibrations, migration 0018). Ici, ce contour sert à deux
choses :

1. ne compter QUE les personnes dont les pieds sont dans le polygone — le
   2ᵉ match en arrière-plan et la personne qui filme sont exclus (E-038) ;
2. suivre ce polygone image par image malgré les mouvements de caméra, en
   estimant une transformation affine partielle entre images consécutives
   (cv2.estimateAffinePartial2D sur des points du décor suivis par
   Lucas-Kanade). Si l'estimation échoue, la dernière transformation valide
   est conservée et l'échec est compté : l'appelant baisse la confiance.

Tout est en coordonnées normalisées (0 à 1) côté appelant, en pixels ici.
"""
from __future__ import annotations

import itertools
from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from .detect import Detection, iter_frames

NormPoint = tuple[float, float]

MIN_POLYGON_POINTS = 4
# Largeur de travail pour l'estimation du mouvement : le décor reste
# identifiable et le flux optique est bien plus rapide qu'en pleine image.
MOTION_MAX_WIDTH = 640


def parse_pitch_polygon(text: str) -> list[NormPoint]:
    """Lit un polygone au format JSON « [[x, y], …] » et le valide.

    Utilisé par la CLI ; la base impose les mêmes règles côté SQL
    (is_valid_pitch_polygon, migration 0018).
    """
    import json

    try:
        raw = json.loads(text)
    except json.JSONDecodeError as exc:
        raise ValueError(f"polygone illisible (JSON attendu) : {exc}") from None
    if not is_valid_polygon(raw):
        raise ValueError("polygone invalide : au moins 4 points [x, y], chacun entre 0 et 1")
    return [(float(p[0]), float(p[1])) for p in raw]


def is_valid_polygon(raw: object) -> bool:
    """Au moins 4 points, chacun [x, y] avec x et y entre 0 et 1."""
    if not isinstance(raw, list) or len(raw) < MIN_POLYGON_POINTS:
        return False
    for point in raw:
        if not isinstance(point, list | tuple) or len(point) != 2:
            return False
        x, y = point
        if not isinstance(x, int | float) or not isinstance(y, int | float):
            return False
        if not (0.0 <= x <= 1.0 and 0.0 <= y <= 1.0):
            return False
    return True


def to_pixels(polygon: Sequence[NormPoint], width: int, height: int) -> np.ndarray:
    """Convertit un polygone normalisé en pixels (tableau N×2 float32)."""
    pts = np.asarray(polygon, dtype=np.float32)
    return pts * np.array([width, height], dtype=np.float32)


def point_in_polygon(point: tuple[float, float], polygon_px: np.ndarray) -> bool:
    """Vrai si le point (pixels) est dans le polygone, bord compris."""
    import cv2

    dist = cv2.pointPolygonTest(polygon_px.astype(np.float32), (float(point[0]), float(point[1])), False)
    return dist >= 0.0


def foot_in_polygon(det: Detection, polygon_px: np.ndarray) -> bool:
    """Le point retenu est le milieu du bas de la boîte : les pieds."""
    return point_in_polygon(det.foot_point, polygon_px)


def filter_by_pitch(
    detections: Iterable[Detection],
    polygon_px: np.ndarray | None,
    *,
    ball_margin_px: float,
) -> tuple[list[Detection], list[Detection]]:
    """Sépare les détections qui comptent de celles hors terrain.

    - personne : gardée si ses pieds sont dans le polygone ;
    - ballon : gardé avec une marge (il rebondit, il sort du pied) —
      dedans ou à moins de `ball_margin_px` du bord ;
    - sans polygone : tout est gardé, rien n'est exclu.

    Renvoie (gardées, exclues).
    """
    import cv2

    kept: list[Detection] = []
    excluded: list[Detection] = []
    if polygon_px is None:
        return list(detections), excluded
    contour = polygon_px.astype(np.float32)
    for det in detections:
        foot = det.foot_point
        if det.cls == "ball":
            dist = cv2.pointPolygonTest(contour, (float(foot[0]), float(foot[1])), True)
            (kept if dist >= -ball_margin_px else excluded).append(det)
        else:
            (kept if point_in_polygon(foot, contour) else excluded).append(det)
    return kept, excluded


def estimate_pair_transform(
    prev_gray: np.ndarray, cur_gray: np.ndarray
) -> np.ndarray | None:
    """Estime la transformation affine partielle prev → cur (2×3, pixels).

    Points du décor (coins) suivis par Lucas-Kanade, puis estimation robuste
    RANSAC : les joueurs en mouvement sont écartés comme valeurs aberrantes.
    Renvoie None si le décor ne suffit pas (image floue, plan serré…) ou si
    le résultat est physiquement invraisemblable entre deux images d'un
    match filmé : moins de 40 % de points d'accord, zoom au-delà de ±30 %
    ou déplacement supérieur à 30 % de la largeur d'image. Sans ce garde-fou,
    un fond uniforme (ciel, nuit) produit une transformation « réussie » mais
    fausse qui emporte le polygone.
    """
    import cv2

    prev_pts = cv2.goodFeaturesToTrack(prev_gray, maxCorners=300, qualityLevel=0.01, minDistance=20)
    if prev_pts is None or len(prev_pts) < 8:
        return None
    cur_pts, status, _err = cv2.calcOpticalFlowPyrLK(prev_gray, cur_gray, prev_pts, None)
    if cur_pts is None or status is None:
        return None
    mask = status.reshape(-1) == 1
    if int(mask.sum()) < 8:
        return None
    transform, inliers = cv2.estimateAffinePartial2D(
        prev_pts[mask], cur_pts[mask], method=cv2.RANSAC, ransacReprojThreshold=3.0
    )
    if transform is None or not np.all(np.isfinite(transform)):
        return None
    if inliers is not None and float(np.mean(inliers)) < 0.4:
        return None
    scale = float(np.hypot(transform[0, 0], transform[0, 1]))
    if not 0.7 <= scale <= 1.43:
        return None
    translation = float(np.hypot(transform[0, 2], transform[1, 2]))
    if translation > 0.3 * max(prev_gray.shape[1], 1):
        return None
    return transform


def _as_homogeneous(transform: np.ndarray) -> np.ndarray:
    """Passe une matrice affine 2×3 en 3×3 pour pouvoir les composer."""
    m = np.eye(3, dtype=np.float64)
    m[:2, :] = transform
    return m


def _to_full_resolution(transform: np.ndarray, scale: float) -> np.ndarray:
    """Ramène une transformation estimée sur image réduite à la pleine image.

    Avec une réduction homothétique `scale` (< 1), la partie rotation /
    échelle est inchangée, seule la translation est divisée par `scale`.
    """
    m = transform.astype(np.float64).copy()
    m[:2, 2] /= scale
    return m


@dataclass
class PitchTrack:
    """Polygone suivi : position en pixels à chaque image analysée."""

    polygons_px: dict[int, np.ndarray] = field(default_factory=dict)
    failures: int = 0
    pairs: int = 0

    @property
    def failure_ratio(self) -> float:
        """Part des transitions dont le mouvement n'a pas pu être estimé."""
        return self.failures / self.pairs if self.pairs else 0.0


class PitchMotionEstimator:
    """Estime le mouvement de caméra au fil des images analysées.

    Pensé pour être alimenté dans la même boucle que la détection : une
    seule lecture de la vidéo. `add_frame` ne garde qu'une image réduite en
    niveaux de gris ; `finish` compose les transformations et suit le
    polygone depuis la référence, en avant comme en arrière.
    """

    def __init__(
        self,
        polygon: Sequence[NormPoint],
        reference_frame: int,
        *,
        width: int,
        height: int,
    ) -> None:
        if not is_valid_polygon(list(polygon)):
            raise ValueError("polygone invalide : au moins 4 points [x, y], chacun entre 0 et 1")
        self.polygon = list(polygon)
        self.reference_frame = max(0, reference_frame)
        self.width = width
        self.height = height
        self.scale = min(1.0, MOTION_MAX_WIDTH / max(1, width))
        self._small_size = (max(1, round(width * self.scale)), max(1, round(height * self.scale)))
        self._indices: list[int] = []
        self._deltas: dict[int, np.ndarray | None] = {}
        self._prev_gray: np.ndarray | None = None
        self._prev_index = -1

    def add_frame(self, index: int, frame_bgr: np.ndarray) -> None:
        """Enregistre une image analysée et estime la transition vers elle."""
        import cv2

        gray = cv2.resize(cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY), self._small_size,
                          interpolation=cv2.INTER_AREA)
        self._indices.append(index)
        if self._prev_gray is not None:
            small = estimate_pair_transform(self._prev_gray, gray)
            self._deltas[self._prev_index] = (
                None if small is None else _to_full_resolution(small, self.scale)
            )
        self._prev_gray, self._prev_index = gray, index

    def finish(self) -> PitchTrack:
        """Compose les transformations et renvoie le polygone image par image."""
        transforms, failures = compose_frame_transforms(
            self._indices, self._deltas, self.reference_frame
        )
        base = to_pixels(self.polygon, self.width, self.height).astype(np.float64)
        result = PitchTrack(failures=failures, pairs=max(0, len(self._indices) - 1))
        for index, transform in transforms.items():
            ones = np.ones((len(base), 1))
            moved = (transform @ np.hstack([base, ones]).T).T[:, :2]
            result.polygons_px[index] = moved.astype(np.float32)
        return result


def compose_frame_transforms(
    sampled_indices: list[int],
    deltas: dict[int, np.ndarray | None],
    reference_frame: int,
) -> tuple[dict[int, np.ndarray], int]:
    """Compose les transitions élémentaires en transformations depuis la
    référence, en avant comme en arrière.

    `deltas[k]` est la transformation 2×3 de l'image k vers la suivante
    (None = estimation échouée → transition identité : la dernière position
    valide du polygone est conservée, et l'échec est compté).
    Renvoie ({image → transformation 3×3 depuis la référence}, échecs).
    """
    ordered = sorted(sampled_indices)
    if not ordered:
        return {}, 0
    failures = sum(1 for d in deltas.values() if d is None)
    # Si la référence tombe entre deux images analysées, on part de la plus
    # proche : l'écart est inférieur au pas d'échantillonnage.
    anchor = reference_frame if reference_frame in ordered else min(ordered, key=lambda i: abs(i - reference_frame))
    transforms: dict[int, np.ndarray] = {anchor: np.eye(3)}

    # En avant : T(f) = delta(f-pas) @ T(f-pas)
    for prev, cur in itertools.pairwise(ordered):
        if prev not in transforms:
            continue
        delta = deltas.get(prev)
        transforms[cur] = _as_homogeneous(delta) @ transforms[prev] if delta is not None else transforms[prev]

    # En arrière : T(f) = inv(delta(f)) @ T(f+pas) ; pairwise sur l'ordre
    # inversé donne (image tardive, image précoce).
    for cur, prev in itertools.pairwise(reversed(ordered)):
        if cur not in transforms or prev in transforms:
            continue
        delta = deltas.get(prev)
        if delta is None:
            transforms[prev] = transforms[cur]
            continue
        try:
            transforms[prev] = np.linalg.inv(_as_homogeneous(delta)) @ transforms[cur]
        except np.linalg.LinAlgError:
            transforms[prev] = transforms[cur]
    return transforms, failures


def track_pitch_polygon(
    frames: Iterator[tuple[int, np.ndarray]],
    polygon: Sequence[NormPoint],
    reference_frame: int,
    *,
    width: int,
    height: int,
) -> PitchTrack:
    """Fait suivre le polygone sur les images analysées d'une vidéo.

    `frames` fournit (indice réel, image BGR) aux mêmes indices que la
    détection. Le mouvement est estimé sur une version réduite en niveaux de
    gris, puis appliqué au polygone en pleine résolution.
    """
    estimator = PitchMotionEstimator(polygon, reference_frame, width=width, height=height)
    for index, frame in frames:
        estimator.add_frame(index, frame)
    return estimator.finish()


def track_pitch_polygon_in_video(
    video: str | Path,
    polygon: Sequence[NormPoint],
    reference_ms: int,
    *,
    stride: int,
    fps: float,
    width: int,
    height: int,
) -> PitchTrack:
    """Version fichier : parcourt la vidéo aux images analysées (même pas
    que la détection) et suit le polygone depuis l'instant de référence."""
    reference_frame = max(0, round(reference_ms / 1000.0 * fps))
    frames = iter_frames(video, stride=stride)
    return track_pitch_polygon(frames, polygon, reference_frame, width=width, height=height)
