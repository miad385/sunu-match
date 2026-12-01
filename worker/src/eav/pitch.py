"""C7 (D-21) — Délimitation du terrain : filtre des acteurs du match.

Le responsable trace le contour de l'aire de jeu sur une image de l'aperçu
(table pitch_calibrations, migration 0018). Ici, ce contour sert à deux
choses :

1. ne compter QUE les personnes dont les pieds sont dans le polygone — le
   2ᵉ match en arrière-plan et la personne qui filme sont exclus (E-038) ;
2. suivre ce polygone image par image malgré les mouvements de caméra.

Le suivi compose des transformations affines partielles entre images
consécutives (Lucas-Kanade + RANSAC), ré-ancrées périodiquement par
correspondance directe ORB avec l'image de référence : la caméra d'un match
amateur fait des allers-retours constants, chaque retour sur une zone déjà
vue annule la dérive accumulée. Si l'estimation échoue, la dernière
transformation valide est conservée et l'échec est compté. Et si la chaîne
devient douteuse (trop d'échecs ou trop longue sans ancrage), le filtre est
DÉSACTIVÉ pour ces images plutôt que d'exclure à tort : un mauvais polygone
est pire que pas de polygone (dégradation gracieuse, mesure SN Boys du
01/12 : la chaîne sans ré-ancrage excluait 96 % des joueurs du match).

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
# Ré-ancrage ORB : une image clé toutes les N images échantillonnées.
KEYFRAME_EVERY = 10
# Garde-fous d'honnêteté : au-delà, le filtre est désactivé pour l'image.
MAX_FAILURES_SINCE_ANCHOR = 3
MAX_FRAMES_WITHOUT_ANCHOR = 250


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


def _sane_transform(transform: np.ndarray | None, frame_width: int,
                    *, max_translation_ratio: float, min_inlier_ratio: float,
                    inliers: np.ndarray | None) -> np.ndarray | None:
    """Garde-fou commun : la transformation est-elle physiquement plausible
    entre deux images d'un match filmé ? Sinon, mieux vaut avouer l'échec
    qu'emporter le polygone avec une estimation fausse."""
    if transform is None or not np.all(np.isfinite(transform)):
        return None
    if inliers is not None and float(np.mean(inliers)) < min_inlier_ratio:
        return None
    scale = float(np.hypot(transform[0, 0], transform[0, 1]))
    if not 0.7 <= scale <= 1.43:
        return None
    translation = float(np.hypot(transform[0, 2], transform[1, 2]))
    if translation > max_translation_ratio * max(frame_width, 1):
        return None
    return transform


def estimate_pair_transform(
    prev_gray: np.ndarray, cur_gray: np.ndarray
) -> np.ndarray | None:
    """Estime la transformation affine partielle prev → cur (2×3, pixels).

    Points du décor suivis par Lucas-Kanade pyramidal (4 niveaux, fenêtre
    31 px : un panoramique rapide reste suivi entre deux images
    échantillonnées), avec contrôle aller-retour (un point qui ne revient
    pas à sa place est écarté), puis estimation robuste RANSAC : les
    joueurs en mouvement sont des valeurs aberrantes. Renvoie None si le
    décor ne suffit pas ou si le résultat est invraisemblable — un fond
    uniforme (ciel, nuit) produit sinon une transformation « réussie »
    mais fausse (mesure SN Boys du 01/12).
    """
    import cv2

    prev_pts = cv2.goodFeaturesToTrack(prev_gray, maxCorners=400, qualityLevel=0.01, minDistance=16)
    if prev_pts is None or len(prev_pts) < 12:
        return None
    cur_pts, status, _err = cv2.calcOpticalFlowPyrLK(
        prev_gray, cur_gray, prev_pts, None, winSize=(31, 31), maxLevel=4
    )
    if cur_pts is None or status is None:
        return None
    back_pts, back_status, _ = cv2.calcOpticalFlowPyrLK(
        cur_gray, prev_gray, cur_pts, None, winSize=(31, 31), maxLevel=4
    )
    if back_pts is None or back_status is None:
        return None
    # Cohérence aller-retour : le point d'origine doit être retrouvé à 2 px.
    roundtrip = np.linalg.norm(prev_pts - back_pts, axis=2).reshape(-1)
    mask = (status.reshape(-1) == 1) & (back_status.reshape(-1) == 1) & (roundtrip < 2.0)
    if int(mask.sum()) < 12:
        return None
    transform, inliers = cv2.estimateAffinePartial2D(
        prev_pts[mask], cur_pts[mask], method=cv2.RANSAC, ransacReprojThreshold=3.0
    )
    return _sane_transform(transform, prev_gray.shape[1],
                           max_translation_ratio=0.3, min_inlier_ratio=0.4,
                           inliers=inliers)


def match_reference_affine(
    ref_pts: np.ndarray,
    ref_desc: np.ndarray,
    cur_pts: np.ndarray,
    cur_desc: np.ndarray,
    *,
    frame_width: int,
) -> np.ndarray | None:
    """Recale une image DIRECTEMENT sur la référence (ORB + RANSAC).

    C'est l'ancre qui annule la dérive de la composition en chaîne : quand
    la caméra revient sur une zone déjà vue, la transformation est recalée
    d'un coup. Renvoie None si la zone n'est pas reconnue (chevauchement
    insuffisant) : la chaîne continue alors seule.
    """
    import cv2

    if len(ref_pts) < 12 or len(cur_pts) < 12:
        return None
    matcher = cv2.BFMatcher(cv2.NORM_HAMMING)
    pairs = matcher.knnMatch(ref_desc, cur_desc, k=2)
    good = [m for m, n in (p for p in pairs if len(p) == 2) if m.distance < 0.75 * n.distance]
    if len(good) < 12:
        return None
    src = ref_pts[[m.queryIdx for m in good]]
    dst = cur_pts[[m.trainIdx for m in good]]
    transform, inliers = cv2.estimateAffinePartial2D(
        src, dst, method=cv2.RANSAC, ransacReprojThreshold=3.0
    )
    # Le ré-ancrage accepte un déplacement plus grand qu'une transition :
    # la caméra a pu parcourir tout le terrain entre deux ancres.
    return _sane_transform(transform, frame_width,
                           max_translation_ratio=1.0, min_inlier_ratio=0.25,
                           inliers=inliers)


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
    """Polygone suivi : position en pixels à chaque image analysée.

    `unreliable` : images dont la position du polygone est trop douteuse
    pour filtrer (chaîne longue sans ancrage ou échecs répétés) — l'appelant
    y désactive le filtre plutôt que d'exclure à tort."""

    polygons_px: dict[int, np.ndarray] = field(default_factory=dict)
    unreliable: set[int] = field(default_factory=set)
    failures: int = 0
    pairs: int = 0
    anchors: int = 0

    @property
    def failure_ratio(self) -> float:
        """Part des transitions dont le mouvement n'a pas pu être estimé."""
        return self.failures / self.pairs if self.pairs else 0.0


class PitchMotionEstimator:
    """Estime le mouvement de caméra au fil des images analysées.

    Pensé pour être alimenté dans la même boucle que la détection : une
    seule lecture de la vidéo. `add_frame` ne garde qu'une image réduite en
    niveaux de gris, plus les points ORB des images clés ; `finish` compose
    les transformations depuis la référence, en avant comme en arrière, avec
    ré-ancrage direct sur la référence à chaque image clé reconnue.
    """

    def __init__(
        self,
        polygon: Sequence[NormPoint],
        reference_frame: int,
        *,
        width: int,
        height: int,
        keyframe_every: int = KEYFRAME_EVERY,
    ) -> None:
        if not is_valid_polygon(list(polygon)):
            raise ValueError("polygone invalide : au moins 4 points [x, y], chacun entre 0 et 1")
        self.polygon = list(polygon)
        self.reference_frame = max(0, reference_frame)
        self.width = width
        self.height = height
        self.keyframe_every = max(1, keyframe_every)
        self.scale = min(1.0, MOTION_MAX_WIDTH / max(1, width))
        self._small_size = (max(1, round(width * self.scale)), max(1, round(height * self.scale)))
        self._orb = None
        self._indices: list[int] = []
        self._deltas: dict[int, np.ndarray | None] = {}
        self._keypoints: dict[int, tuple[np.ndarray, np.ndarray]] = {}
        self._prev_gray: np.ndarray | None = None
        self._prev_index = -1

    def _orb_extract(self, gray: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Points et descripteurs ORB de l'image réduite (création paresseuse)."""
        import cv2

        if self._orb is None:
            self._orb = cv2.ORB_create(nfeatures=500)
        keypoints, desc = self._orb.detectAndCompute(gray, None)
        if desc is None or not keypoints:
            return np.zeros((0, 2), dtype=np.float32), np.zeros((0, 32), dtype=np.uint8)
        pts = np.array([kp.pt for kp in keypoints], dtype=np.float32)
        return pts, desc

    def add_frame(self, index: int, frame_bgr: np.ndarray) -> None:
        """Enregistre une image analysée et estime la transition vers elle."""
        import cv2

        gray = cv2.resize(cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY), self._small_size,
                          interpolation=cv2.INTER_AREA)
        count = len(self._indices)
        self._indices.append(index)
        # Images clés pour le ré-ancrage, et toujours l'image la plus proche
        # de la référence (c'est l'ancre principale).
        nearest = min(self._indices, key=lambda i: abs(i - self.reference_frame))
        if count % self.keyframe_every == 0 or index == nearest:
            self._keypoints[index] = self._orb_extract(gray)
        if self._prev_gray is not None:
            small = estimate_pair_transform(self._prev_gray, gray)
            self._deltas[self._prev_index] = (
                None if small is None else _to_full_resolution(small, self.scale)
            )
        self._prev_gray, self._prev_index = gray, index

    def _direct_anchors(self, anchor: int) -> dict[int, np.ndarray]:
        """Transformations directes référence → image clé, quand la zone est
        reconnue (la caméra repasse sur un décor déjà vu)."""
        ref = self._keypoints.get(anchor)
        if ref is None or len(ref[0]) < 12:
            return {}
        out: dict[int, np.ndarray] = {}
        for index, (pts, desc) in self._keypoints.items():
            if index == anchor:
                continue
            small = match_reference_affine(ref[0], ref[1], pts, desc,
                                           frame_width=self._small_size[0])
            if small is not None:
                out[index] = _to_full_resolution(small, self.scale)
        return out

    def _walk(self, ordered: list[int], anchor: int,
              directs: dict[int, np.ndarray],
              transforms: dict[int, np.ndarray],
              unreliable: set[int], *,
              backward: bool = False) -> int:
        """Compose depuis l'ancre dans un sens, avec ré-ancrage et garde-fou.

        `ordered` part de l'ancre et s'en éloigne (croissant en avant,
        décroissant en arrière). Renvoie le nombre d'échecs de transition."""
        failures = 0
        since_anchor = 0
        fails_since_anchor = 0
        for prev, cur in itertools.pairwise(ordered):
            delta = self._deltas.get(cur) if backward else self._deltas.get(prev)
            if delta is None:
                failures += 1
                fails_since_anchor += 1
                step = np.eye(3)
            else:
                step = (np.linalg.inv(_as_homogeneous(delta)) if backward
                        else _as_homogeneous(delta))
            transforms[cur] = step @ transforms[prev]
            since_anchor += 1
            if cur in directs:
                transforms[cur] = _as_homogeneous(directs[cur])
                since_anchor = 0
                fails_since_anchor = 0
            if (fails_since_anchor >= MAX_FAILURES_SINCE_ANCHOR
                    or since_anchor > MAX_FRAMES_WITHOUT_ANCHOR):
                unreliable.add(cur)
        return failures

    def finish(self) -> PitchTrack:
        """Compose les transformations et renvoie le polygone image par image."""
        if not self._indices:
            return PitchTrack()
        ordered = sorted(self._indices)
        anchor = min(ordered, key=lambda i: abs(i - self.reference_frame))
        directs = self._direct_anchors(anchor)
        transforms: dict[int, np.ndarray] = {anchor: np.eye(3)}
        unreliable: set[int] = set()
        after = [i for i in ordered if i >= anchor]
        before = [i for i in reversed(ordered) if i <= anchor]
        failures = self._walk(after, anchor, directs, transforms, unreliable)
        failures += self._walk(before, anchor, directs, transforms, unreliable,
                               backward=True)

        base = to_pixels(self.polygon, self.width, self.height).astype(np.float64)
        result = PitchTrack(failures=failures, pairs=max(0, len(ordered) - 1),
                            unreliable=unreliable, anchors=len(directs) + 1)
        for index, transform in transforms.items():
            ones = np.ones((len(base), 1))
            moved = (transform @ np.hstack([base, ones]).T).T[:, :2]
            result.polygons_px[index] = moved.astype(np.float32)
        return result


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
