"""C8 (D-25) — Mesures de captation : comment la vidéo a été filmée.

La règle « qui fait partie du match » dépend de la façon de filmer, qui est
une DONNÉE D'ENTRÉE (principe n° 2) : trépied, à la main, terrain fermé,
montage… Ces mesures sont calculées sur l'aperçu, dans la même passe que la
détection, et servent à PROPOSER un profil. La réponse de l'utilisateur est
prise, sauf si la mesure la contredit nettement (alors profile_overridden).

Quatre mesures, toutes bon marché et sans GPU :
- mouvement de caméra : translation entre images échantillonnées (même
  estimateur que le suivi de terrain) ;
- lignes blanches : part des images où un masque blanc peu saturé donne de
  longs segments (HoughLinesP) ;
- coupures de plan : rupture d'histogramme entre images successives ;
- part du sol vert ou terre : indice de couleur simple.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from .pitch import estimate_pair_transform

# Largeur de travail des mesures : le décor reste identifiable et tout est
# bien plus rapide qu'en pleine image.
MEASURE_MAX_WIDTH = 640
# Ligne blanche : segment d'au moins cette fraction de la largeur réduite.
LINE_MIN_LENGTH_RATIO = 0.25
# Coupure de plan : corrélation d'histogrammes sous ce seuil.
SHOT_CORRELATION_THRESHOLD = 0.5

PROFILES = ("fixed_wide", "handheld", "closed", "multi_cam", "unknown")


@dataclass
class CaptureMetrics:
    """Mesures brutes de captation, écrites telles quelles dans summary.json."""

    frames: int = 0
    translation_median_px: float = 0.0
    translation_p90_px: float = 0.0
    lines_ratio: float = 0.0        # part des images avec une longue ligne blanche
    ground_ratio: float = 0.0       # part moyenne de sol vert/terre à l'image
    shot_cuts: list[int] = field(default_factory=list)  # indices d'images de coupure
    motion_pairs: int = 0           # transitions dont le mouvement a été estimé

    def to_json(self) -> dict:
        """Version JSON : les coupures en indices d'images échantillonnées."""
        return {
            "frames": self.frames,
            "translation_median_px": round(self.translation_median_px, 2),
            "translation_p90_px": round(self.translation_p90_px, 2),
            "lines_ratio": round(self.lines_ratio, 4),
            "ground_ratio": round(self.ground_ratio, 4),
            "shot_cuts": list(self.shot_cuts),
            "motion_pairs": self.motion_pairs,
        }


def white_line_segments(frame_bgr: np.ndarray, min_length_px: float) -> list[tuple[float, float, float, float]]:
    """Longs segments blancs peu saturés de l'image (lignes de terrain).

    Masque HSV « blanc » (forte valeur, faible saturation), ouverture pour
    écarter le bruit, puis Hough probabiliste. Renvoie des segments
    (x1, y1, x2, y2) en pixels de l'image fournie.
    """
    import cv2

    hsv = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2HSV)
    mask = cv2.inRange(hsv, (0, 0, 180), (180, 70, 255))
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    raw = cv2.HoughLinesP(
        mask, 1, np.pi / 180, threshold=40,
        minLineLength=max(10, int(min_length_px)), maxLineGap=12,
    )
    if raw is None:
        return []
    return [(float(x1), float(y1), float(x2), float(y2))
            for x1, y1, x2, y2 in raw.reshape(-1, 4)]


def ground_share(frame_bgr: np.ndarray) -> float:
    """Part de pixels « sol de foot » : vert d'herbe ou terre/sable."""
    import cv2

    hsv = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2HSV)
    green = cv2.inRange(hsv, (35, 40, 30), (95, 255, 255))
    earth = cv2.inRange(hsv, (5, 40, 40), (28, 255, 220))
    mask = cv2.bitwise_or(green, earth)
    total = mask.shape[0] * mask.shape[1]
    return float(np.count_nonzero(mask)) / max(1, total)


def _frame_histogram(gray: np.ndarray) -> np.ndarray:
    """Histogramme niveaux de gris normalisé (robuste et rapide)."""
    import cv2

    hist = cv2.calcHist([gray], [0], None, [64], [0, 256])
    cv2.normalize(hist, hist)
    return hist


class CaptureMeasurer:
    """Accumule les mesures au fil des images analysées (une seule passe)."""

    def __init__(self, *, width: int, height: int) -> None:
        self.width = width
        self.height = height
        self.scale = min(1.0, MEASURE_MAX_WIDTH / max(1, width))
        self._small_size = (max(1, round(width * self.scale)), max(1, round(height * self.scale)))
        self._prev_gray: np.ndarray | None = None
        self._prev_hist: np.ndarray | None = None
        self._prev_index = -1
        self._translations: list[float] = []
        self._lines = 0
        self._ground: list[float] = []
        self._cuts: list[int] = []
        self._frames = 0
        self._motion_pairs = 0
        # Segments blancs de la DERNIÈRE image mesurée : le suivi de la
        # ligne de fond les réutilise au lieu de les recalculer (même
        # largeur de travail, 640 px) — un Hough de moins par image.
        self.last_segments: list[tuple[float, float, float, float]] = []

    def add_frame(self, index: int, frame_bgr: np.ndarray) -> None:
        """Mesure une image échantillonnée (mêmes indices que la détection)."""
        import cv2

        small = cv2.resize(frame_bgr, self._small_size, interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
        hist = _frame_histogram(gray)
        w = self._small_size[0]

        if self._prev_gray is not None:
            transform = estimate_pair_transform(self._prev_gray, gray)
            if transform is not None:
                self._motion_pairs += 1
                # Translation en pixels pleine image, normée par la largeur.
                tx, ty = float(transform[0, 2]), float(transform[1, 2])
                self._translations.append(float(np.hypot(tx, ty)) / max(1.0, self.scale))
            corr = float(cv2.compareHist(self._prev_hist, hist, cv2.HISTCMP_CORREL))
            if corr < SHOT_CORRELATION_THRESHOLD:
                self._cuts.append(index)

        self.last_segments = white_line_segments(small, LINE_MIN_LENGTH_RATIO * w)
        if self.last_segments:
            self._lines += 1
        self._ground.append(ground_share(small))
        self._prev_gray, self._prev_hist, self._prev_index = gray, hist, index
        self._frames += 1

    def finish(self) -> CaptureMetrics:
        """Mesures finales : médianes et parts sur les images accumulées."""
        translations = np.asarray(self._translations, dtype=float)
        return CaptureMetrics(
            frames=self._frames,
            translation_median_px=float(np.median(translations)) if len(translations) else 0.0,
            translation_p90_px=float(np.percentile(translations, 90)) if len(translations) else 0.0,
            lines_ratio=self._lines / self._frames if self._frames else 0.0,
            ground_ratio=float(np.mean(self._ground)) if self._ground else 0.0,
            shot_cuts=list(self._cuts),
            motion_pairs=self._motion_pairs,
        )


def propose_profile(metrics: CaptureMetrics, *, width: int) -> tuple[str, bool, str]:
    """Règle de proposition, lisible et documentée (D-25) — renvoie
    (profil, snap, raison en français).

    - des coupures de plan nettes → 'multi_cam' (chaque plan est traité à
      part) ;
    - mouvement faible → 'fixed_wide' (trépied, tribune : contour fermé sans
      propagation) ;
    - mouvement fort AVEC lignes blanches → 'handheld' avec raccrochage
      (D-23) ;
    - mouvement fort SANS lignes → 'handheld' sans raccrochage (terrain non
      tracé : confiance plafonnée, images de contrôle obligatoires).

    Seuils en pixels pleine image par image échantillonnée : sous 0,5 % de la
    largeur en médiane, la caméra est tenue fixe ; au-delà, elle suit le jeu.
    """
    if metrics.shot_cuts:
        return "multi_cam", True, "coupures de plan détectées : chaque plan a sa stratégie"
    if not metrics.motion_pairs:
        # Mouvement jamais mesurable (décor illisible) : on ne tranche pas.
        return "unknown", True, "mouvement de caméra non mesurable"
    threshold = 0.005 * max(1, width)
    if metrics.translation_median_px < threshold:
        return "fixed_wide", True, "caméra quasi fixe : plan large, contour fermé"
    if metrics.lines_ratio >= 0.5:
        return "handheld", True, "la caméra bouge et des lignes blanches sont visibles"
    return "handheld", False, "la caméra bouge et aucune ligne blanche n'est visible"


def resolve_profile(
    declared: str | None,
    proposed: str,
    metrics: CaptureMetrics,
) -> tuple[str, bool, str | None]:
    """Arbitre entre la réponse de l'utilisateur et la mesure (D-25).

    La réponse est prise, sauf contradiction nette sur une mesure ROBUSTE —
    dans ce cas la mesure gagne et c'est écrit (profile_overridden, raison).
    Seule la contradiction de mouvement est robuste : déclaré fixe alors que
    la caméra bouge beaucoup, ou déclaré « à la main » alors qu'elle ne
    bouge pas. Les coupures d'histogramme, elles, se trompent sur les
    panoramiques brutaux avec saut d'exposition (mesure SN Boys du 02/12 :
    44 fausses « coupures » sur une prise continue) : elles n'ont PAS le
    droit de contredire la parole de l'utilisateur. 'unknown' et None
    laissent la mesure proposer.
    Renvoie (profil retenu, profile_overridden, raison ou None).
    """
    if not declared or declared == "unknown":
        return proposed, False, None
    if declared == proposed:
        return declared, False, None
    if declared == "fixed_wide" and proposed == "handheld":
        return "handheld", True, "caméra en mouvement net alors que « plan fixe » était déclaré"
    if declared == "handheld" and proposed == "fixed_wide":
        return "fixed_wide", True, "caméra quasi fixe alors que « à la main » était déclaré"
    # 'closed' est une propriété du lieu, pas mesurable à l'image : la
    # réponse de l'utilisateur fait foi.
    return declared, False, None


def strategy_for_profile(profile: str, *, snap: bool) -> dict:
    """Traduit un profil en stratégie de délimitation proposée (D-25)."""
    if profile == "fixed_wide":
        return {"strategy": "polygon", "snap": True}
    if profile == "handheld":
        return {"strategy": "far_line", "snap": snap}
    if profile == "closed":
        return {"strategy": "none", "snap": False}
    if profile == "multi_cam":
        return {"strategy": "far_line", "snap": snap, "shot_cuts": True}
    return {"strategy": "none", "snap": False, "unknown": True}
