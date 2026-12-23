"""C9 — Calibration : de l'image au sol, en mètres (ADR-006).

Principe : le complexe est décrit UNE FOIS en mètres (grand terrain peint,
terrains de location, postes de caméra), puis chaque vidéo est recalée sur
cette carte. Les pieds des joueurs deviennent des positions au sol et
l'appartenance au match devient de la géométrie : dedans ou dehors le
rectangle loué, avec une marge.

Deux modes :
- poste de caméra CONNU (le cas visé, caméraman immobile qui pivote) :
  modèle sténopé contraint — inconnues = lacet, inclinaison, roulis, focale ;
- poste INCONNU : homographie libre image → sol (8 inconnues, D-31 : quatre
  repères obligatoires, aucun trio aligné — la base le garantit déjà).

Repère du terrain (migration 0020, D-30) : x sur la largeur (ouest → est),
y sur la longueur (nord → sud), origine au coin nord-ouest, z vers le haut.
"""
from __future__ import annotations

import itertools
import math
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np

# ── Seuils (D-26, D-31) ──────────────────────────────────────────────────────
# Une image est « calibrée » si assez de lignes peintes projetées tombent sur
# des pixels blancs, avec une erreur médiane faible.
COVERAGE_MIN = 0.35          # part des points du gabarit sur du blanc
ERROR_MAX_PX = 6.0           # erreur médiane de reprojection (px)
ON_LINE_PX = 3.0             # distance à laquelle un point est « sur » une ligne
SINGLE_LINE_CONF_CAP = 0.4   # D-31 : une seule orientation de ligne ne suffit pas
CALIBRATED_CONF_MIN = 0.5    # en dessous : l'image n'est pas calibrée
PREDICTED_MAX_SECONDS = 2.0  # prédiction seule (sans lignes) acceptée au plus 2 s
PREDICTED_CONF = 0.5         # confiance d'une image tenue par la prédiction seule
REINIT_COVERAGE_MIN = 0.5    # ré-init autour du dernier état : preuve exigée,
REINIT_ERROR_MAX_PX = 3.5    # plus stricte qu'à l'init (champ dense = glissement)
PITCH_MARGIN_M = 1.5         # marge autour du terrain loué (ADR-006 § 5)
ENTER_EXIT_FRAMES = 5        # hystérésis : images consécutives pour entrer/sortir
ANCHOR_CONF = 0.9            # image calée par des repères touchés (C10)
PERSPECTIVE_MIN_FACTOR = 0.6 # trop petit d'un facteur 0,6 → hors du match (repli)
# Validation d'une pose par la TAILLE des personnes (J3 : le chanfrein seul a
# verrouillé une pose « gabarit dans le ciel » sur SN Boys, erreur 0,0 px).
# Une personne d'environ 1,7 m mesurée h pixels se tient à ~f·1,7/h mètres.
PERSON_HEIGHT_M = 1.7        # taille de référence grossière (adulte ou enfant)
# Bornes sur la MÉDIANE du ratio (au moins 3 personnes) : la pose vraie donne
# ~1,0 ; un mélange enfants/adultes (1,3–1,9 m) et une hauteur de poste à
# ±0,3 m restent dans [0,55 ; 1,8]. Mesuré (contrôle Claude, 02/12) : pose
# « ciel » +6° → 0,43 ; +10° → 0,31 ; focale ×8 → 0,36 ; « sol » −4° → 2,48 —
# toutes rejetées. Les anciennes bornes 0,35–2,9 laissaient passer +6°.
FEET_RATIO_MIN = 0.55
FEET_RATIO_MAX = 1.8


# ── La carte du complexe ─────────────────────────────────────────────────────

@dataclass
class VenueMap:
    """Carte d'un complexe, en mètres (tables venue_fields/pitches/spots).

    pitch_polygon_m : le terrain LOUÉ, dans le repère du grand terrain.
    spot : (x, y, hauteur) du poste de caméra, None si inconnu (D-31 : la
    calibration exigera alors une homographie libre, donc 4 repères).
    """

    length_m: float                      # axe y (nord → sud)
    width_m: float                       # axe x (ouest → est)
    marking_template: str = "full_11"    # full_11 | full_7 | none | custom
    custom_lines: list[dict] = field(default_factory=list)
    pitch_polygon_m: list[tuple[float, float]] = field(default_factory=list)
    pitch_lines: list[dict] = field(default_factory=list)  # lignes propres du loué
    spot: tuple[float, float, float] | None = None

    @classmethod
    def from_json(cls, raw: dict[str, Any]) -> VenueMap:
        """Construit la carte depuis le JSON local (J3) ou la ligne de base."""
        spot_raw = raw.get("spot")
        spot = None
        if spot_raw:
            spot = (float(spot_raw["x_m"]), float(spot_raw["y_m"]),
                    float(spot_raw.get("height_m") or 1.6))
        return cls(
            length_m=float(raw["length_m"]),
            width_m=float(raw["width_m"]),
            marking_template=str(raw.get("marking_template") or "full_11"),
            custom_lines=list(raw.get("custom_lines") or []),
            pitch_polygon_m=[(float(p[0]), float(p[1]))
                             for p in (raw.get("pitch_polygon_m") or [])],
            pitch_lines=list(raw.get("pitch_lines") or []),
            spot=spot,
        )


def _sample_arc(cx: float, cy: float, r: float, a0: float, a1: float,
                n: int = 24) -> list[tuple[float, float, float, float]]:
    """Échantillonne un arc (degrés) en petits segments."""
    segs = []
    for i in range(n):
        t0 = math.radians(a0 + (a1 - a0) * i / n)
        t1 = math.radians(a0 + (a1 - a0) * (i + 1) / n)
        segs.append((cx + r * math.cos(t0), cy + r * math.sin(t0),
                     cx + r * math.cos(t1), cy + r * math.sin(t1)))
    return segs


def full_pitch_polygon(width_m: float, length_m: float) -> list[tuple[float, float]]:
    """Retourne le périmètre du terrain entier dans le repère du complexe."""
    return [(0.0, 0.0), (width_m, 0.0), (width_m, length_m), (0.0, length_m)]


# Profondeur de surface, largeur, profondeur/largeur de la surface de but,
# rayon du rond et distance du premier point de penalty, en mètres.
MARKING_DIMENSIONS = {
    "full_11": (16.5, 40.32, 5.5, 18.32, 9.15, 11.0),
    "full_9": (13.0, 32.0, 4.5, 14.0, 8.0, 9.0),
    "full_7": (10.0, 26.0, 3.5, 12.0, 6.0, 8.0),
    "full_5": (6.0, 15.0, 2.5, 8.0, 4.0, 6.0),
    "futsal": (6.0, 0.0, 0.0, 0.0, 3.0, 6.0),
}


def marking_segments(vm: VenueMap) -> list[tuple[float, float, float, float]]:
    """Toutes les lignes peintes du complexe, en segments (mètres, z = 0)."""
    segs: list[tuple[float, float, float, float]] = []
    width, length = vm.width_m, vm.length_m
    dims = MARKING_DIMENSIONS.get(vm.marking_template)
    if dims:
        box_d, box_w, goal_d, goal_w, radius, _ = dims
        segs += [(0, 0, width, 0), (width, 0, width, length), (width, length, 0, length),
                 (0, length, 0, 0), (0, length / 2, width, length / 2)]
        segs += _sample_arc(width / 2, length / 2, min(radius, length / 10, width / 4), 0, 360)
        if vm.marking_template == "futsal":
            # Deux quarts de cercle partent des montants de chaque but.
            west, east = width / 2 - min(1.58, width / 8), width / 2 + min(1.58, width / 8)
            arc = min(6.0, length / 3, west)
            segs += _sample_arc(west, 0, arc, 90, 180) + _sample_arc(east, 0, arc, 0, 90)
            segs += _sample_arc(west, length, arc, 180, 270) + _sample_arc(east, length, arc, 270, 360)
            segs += [(west, arc, east, arc), (west, length - arc, east, length - arc)]
            centre = width / 2
            for distance in (min(6.0, length / 3), min(10.0, length / 3)):
                for y in (distance, length - distance):
                    segs += [(centre - 0.06, y, centre + 0.06, y)]
        else:
            box_d, box_w = min(box_d, length / 6), min(box_w, width * 0.65)
            goal_d, goal_w = min(goal_d, length / 18), min(goal_w, width * 0.35)
            for end, direction in ((0.0, 1.0), (length, -1.0)):
                for depth, span in ((box_d, box_w), (goal_d, goal_w)):
                    left, right = (width - span) / 2, (width + span) / 2
                    inner = end + direction * depth
                    segs += [(left, end, left, inner), (left, inner, right, inner),
                             (right, inner, right, end)]
    for entry in list(vm.custom_lines) + list(vm.pitch_lines):
        if entry.get("type") == "segment":
            a, b = entry["start"], entry["end"]
            segs.append((float(a[0]), float(a[1]), float(b[0]), float(b[1])))
        elif entry.get("type") == "arc":
            c = entry["center"]
            segs += _sample_arc(float(c[0]), float(c[1]), float(entry["radius"]),
                                float(entry.get("a0", 0.0)), float(entry.get("a1", 360.0)))
    return segs


def landmark_points(vm: VenueMap) -> dict[str, tuple[float, float]]:
    """Repères visibles du gabarit, en mètres, et coins de la zone de jeu."""
    width, length = vm.width_m, vm.length_m
    pts = dict(zip(("corner_nw", "corner_ne", "corner_se", "corner_sw"),
                   full_pitch_polygon(width, length)))
    dims = MARKING_DIMENSIONS.get(vm.marking_template)
    if dims:
        radius = min(dims[4], length / 10, width / 4)
        penalty = min(dims[5], length / (3 if vm.marking_template == "futsal" else 9))
        pts.update(center=(width / 2, length / 2), mid_west=(0.0, length / 2), mid_east=(width, length / 2),
                   penalty_north=(width / 2, penalty), penalty_south=(width / 2, length - penalty),
                   circle_north=(width / 2, length / 2 - radius), circle_south=(width / 2, length / 2 + radius),
                   circle_west=(width / 2 - radius, length / 2), circle_east=(width / 2 + radius, length / 2))
        if vm.marking_template == "futsal":
            second = min(10.0, length / 3)
            pts.update(second_penalty_north=(width / 2, second),
                       second_penalty_south=(width / 2, length - second))
    for i, point in enumerate(vm.pitch_polygon_m, start=1):
        pts[f"pitch_corner_{i}"] = point
    return pts


def _resample(segs: Sequence[tuple[float, float, float, float]],
              step_m: float = 1.0) -> list[np.ndarray]:
    """Points réguliers le long de chaque segment (pour le chanfrein)."""
    out: list[np.ndarray] = []
    for x1, y1, x2, y2 in segs:
        n = max(2, int(math.hypot(x2 - x1, y2 - y1) / step_m) + 1)
        xs = np.linspace(x1, x2, n)
        ys = np.linspace(y1, y2, n)
        out.append(np.column_stack([xs, ys]))
    return out


# ── Modèle de caméra ─────────────────────────────────────────────────────────

@dataclass
class Pose:
    """Orientation de la caméra sur un poste connu (4 inconnues, ADR-006 § 4).

    yaw : lacet en degrés ; 0 = regard vers le sud (+y), positif vers l'est.
    tilt : inclinaison en degrés ; 0 = horizon, 90 = verticale vers le bas.
    roll : roulis en degrés (petit).
    focal : distance focale en pixels (cx, cy = centre de l'image).
    """

    yaw: float
    tilt: float
    roll: float
    focal: float


def pose_rotation(pose: Pose) -> np.ndarray:
    """Matrice monde → caméra (x caméra à droite, y vers le bas, z devant)."""
    psi, theta, rho = (math.radians(pose.yaw), math.radians(pose.tilt),
                       math.radians(pose.roll))
    c, s = math.cos(psi), math.sin(psi)
    yaw_m = np.array([[c, -s, 0.0], [s, c, 0.0], [0.0, 0.0, 1.0]])
    # À yaw = 0, tilt = 0, roll = 0 : x_cam = +x monde, y_cam = −z monde,
    # z_cam = +y monde (la caméra regarde vers le sud).
    base = np.array([[1.0, 0.0, 0.0], [0.0, 0.0, -1.0], [0.0, 1.0, 0.0]])
    c, s = math.cos(theta), math.sin(theta)
    tilt_m = np.array([[1.0, 0.0, 0.0], [0.0, c, -s], [0.0, s, c]])
    c, s = math.cos(rho), math.sin(rho)
    roll_m = np.array([[c, -s, 0.0], [s, c, 0.0], [0.0, 0.0, 1.0]])
    return roll_m @ tilt_m @ base @ yaw_m


class PoseProjection:
    """Projection image ↔ sol pour un poste connu (sténopé contraint)."""

    def __init__(self, pose: Pose, spot: tuple[float, float, float],
                 width: int, height: int) -> None:
        self.pose = pose
        self.spot = np.array([spot[0], spot[1], spot[2]], dtype=np.float64)
        self.width, self.height = width, height
        self.rotation = pose_rotation(pose)

    def _project(self, pts_w: np.ndarray) -> np.ndarray:
        """Points monde (N,3) → pixels (N,2) ; NaN derrière la caméra."""
        p_c = (self.rotation @ (pts_w - self.spot).T).T
        with np.errstate(divide="ignore", invalid="ignore"):
            u = self.pose.focal * p_c[:, 0] / p_c[:, 2] + self.width / 2
            v = self.pose.focal * p_c[:, 1] / p_c[:, 2] + self.height / 2
        out = np.column_stack([u, v])
        out[p_c[:, 2] <= 0.05] = np.nan
        return out

    def ground_to_image(self, pts_m: np.ndarray) -> np.ndarray:
        """Points au sol (N,2 mètres) → pixels (N,2)."""
        pts = np.asarray(pts_m, dtype=np.float64).reshape(-1, 2)
        pts_w = np.column_stack([pts, np.zeros(len(pts))])
        return self._project(pts_w)

    def image_to_ground(self, px: np.ndarray) -> np.ndarray:
        """Pixels (N,2) → points au sol (N,2 mètres) ; NaN au-dessus de
        l'horizon (le rayon ne rencontre jamais le sol)."""
        px = np.asarray(px, dtype=np.float64).reshape(-1, 2)
        dirs_c = np.column_stack([
            (px[:, 0] - self.width / 2) / self.pose.focal,
            (px[:, 1] - self.height / 2) / self.pose.focal,
            np.ones(len(px)),
        ])
        dirs_w = (self.rotation.T @ dirs_c.T).T
        with np.errstate(divide="ignore", invalid="ignore"):
            t = -self.spot[2] / dirs_w[:, 2]
        out = self.spot[:2] + t.reshape(-1, 1) * dirs_w[:, :2]
        out[dirs_w[:, 2] >= -1e-6] = np.nan
        return out


class HomographyProjection:
    """Projection image ↔ sol par homographie libre (poste inconnu, D-31)."""

    def __init__(self, image_to_ground: np.ndarray) -> None:
        self.h_ig = np.asarray(image_to_ground, dtype=np.float64)
        self.h_gi = np.linalg.inv(self.h_ig)

    def ground_to_image(self, pts_m: np.ndarray) -> np.ndarray:
        pts = np.asarray(pts_m, dtype=np.float64).reshape(-1, 2)
        hom = np.column_stack([pts, np.ones(len(pts))]) @ self.h_gi.T
        with np.errstate(divide="ignore", invalid="ignore"):
            out = hom[:, :2] / hom[:, 2:3]
        out[np.abs(hom[:, 2]) < 1e-9] = np.nan
        return out

    def image_to_ground(self, px: np.ndarray) -> np.ndarray:
        px = np.asarray(px, dtype=np.float64).reshape(-1, 2)
        hom = np.column_stack([px, np.ones(len(px))]) @ self.h_ig.T
        with np.errstate(divide="ignore", invalid="ignore"):
            out = hom[:, :2] / hom[:, 2:3]
        out[np.abs(hom[:, 2]) < 1e-9] = np.nan
        return out


class PanoramicProjection:
    """Projection cylindrique ↔ sol pour vidéos panoramiques ou 2 téléphones assemblés.

    Redresse la courbure horizontale des lignes avant d'appliquer l'homographie plane
    entre vue redressée et mètres du terrain.
    """

    def __init__(self, image_to_ground: np.ndarray, width: int, height: int,
                 focal_px: float, cy_px: float | None = None) -> None:
        h_ig = np.asarray(image_to_ground, dtype=np.float64)
        self.width = int(width)
        self.height = int(height)
        self.focal_px = max(100.0, float(focal_px))
        self.cx_px = self.width / 2.0
        self.cy_px = self.height / 2.0 if cy_px is None else float(cy_px)
        # Signe de la matrice : le bas de l'image montre le sol, donc une profondeur positive.
        # Sans cela, un point situé derrière le mât serait confondu avec son symétrique.
        depth = float(self._rays(np.array([[self.cx_px, self.height]]))[0] @ h_ig[2])
        self.h_ig = -h_ig if depth < 0 else h_ig
        self.h_gi = np.linalg.inv(self.h_ig)

    def _rays(self, px: np.ndarray) -> np.ndarray:
        """Direction de visée de chaque pixel, en coordonnées homogènes de la vue redressée.

        Contrairement à une division par cos(angle), reste exact à 90° et au-delà : trois
        téléphones en éventail voient toute la ligne de touche au pied du mât.
        """
        px = np.asarray(px, dtype=np.float64).reshape(-1, 2)
        theta = (px[:, 0] - self.cx_px) / self.focal_px
        c, s = np.cos(theta), np.sin(theta)
        return np.column_stack([self.cx_px * c + self.focal_px * s,
                                self.cy_px * c + (px[:, 1] - self.cy_px), c])

    def ground_to_image(self, pts_m: np.ndarray) -> np.ndarray:
        pts = np.asarray(pts_m, dtype=np.float64).reshape(-1, 2)
        hom = np.column_stack([pts, np.ones(len(pts))]) @ self.h_gi.T
        x = (hom[:, 0] - self.cx_px * hom[:, 2]) / self.focal_px
        y = (hom[:, 1] - self.cy_px * hom[:, 2]) / self.focal_px
        reach = np.hypot(x, hom[:, 2])
        with np.errstate(divide="ignore", invalid="ignore"):
            out = np.column_stack([self.cx_px + self.focal_px * np.arctan2(x, hom[:, 2]),
                                   self.cy_px + self.focal_px * y / reach])
        out[reach < 1e-12] = np.nan
        return out

    def image_to_ground(self, px: np.ndarray) -> np.ndarray:
        hom = self._rays(px) @ self.h_ig.T
        with np.errstate(divide="ignore", invalid="ignore"):
            out = hom[:, :2] / hom[:, 2:3]
        out[hom[:, 2] < 1e-9] = np.nan  # au-dessus de l'horizon : pas de sol
        return out


Projection = PoseProjection | HomographyProjection | PanoramicProjection


# ── Masque blanc et distance de chanfrein ────────────────────────────────────

def white_mask(frame_bgr: np.ndarray, *, relaxed: bool = False) -> np.ndarray:
    """Pixels blancs peu saturés et clairs (lignes peintes), image 0/255.

    Par défaut : seuil strict + ouverture 3×3 (zéro bruit sur gazon net).
    En mode `relaxed` : ajoute les crêtes claires peu saturées (top-hat) pour
    retrouver les lignes fines ou ombragées d'une vidéo compressée.
    """
    import cv2

    hsv = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2HSV)
    strict = cv2.inRange(hsv, (0, 0, 180), (180, 70, 255))
    opened = cv2.morphologyEx(strict, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    if not relaxed:
        return opened
    gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))
    tophat = cv2.morphologyEx(gray, cv2.MORPH_TOPHAT, kernel)
    ridge = ((tophat >= 18) & (hsv[:, :, 1] <= 95) & (hsv[:, :, 2] >= 135)).astype(np.uint8) * 255
    return cv2.bitwise_or(opened, ridge)


def _distance_to_white(mask: np.ndarray) -> np.ndarray:
    """Distance de chaque pixel au pixel blanc le plus proche (chanfrein)."""
    import cv2

    return cv2.distanceTransform(255 - mask, cv2.DIST_L2, 3)


@dataclass
class ChamferScore:
    """Qualité d'une projection face au masque blanc : à minimiser."""

    score: float
    coverage: float     # part des points visibles à moins de ON_LINE_PX
    error_px: float     # distance médiane
    orientations: int   # familles de directions de lignes effectivement vues
    visible: int        # points du gabarit projetés dans l'image


def _chamfer(dist: np.ndarray, segs_px: list[np.ndarray],
             width: int, height: int) -> ChamferScore:
    """Évalue la superposition gabarit projeté ↔ pixels blancs.

    D-31 : si toutes les lignes effectivement vues sont parallèles, elles ne
    corrigent que le décalage perpendiculaire — `orientations` le signale.
    """
    all_d: list[np.ndarray] = []
    orientations: set[int] = set()
    visible = 0
    for pts, (x1, y1, x2, y2) in segs_px:
        ok = np.isfinite(pts[:, 0]) & (pts[:, 0] >= 0) & (pts[:, 0] < width) \
            & np.isfinite(pts[:, 1]) & (pts[:, 1] >= 0) & (pts[:, 1] < height)
        if int(ok.sum()) < 2:
            continue
        xi = np.clip(np.round(pts[ok, 0]).astype(int), 0, width - 1)
        yi = np.clip(np.round(pts[ok, 1]).astype(int), 0, height - 1)
        d = dist[yi, xi]
        all_d.append(d)
        visible += len(d)
        if float(np.mean(d <= ON_LINE_PX)) >= 0.5:
            angle = math.degrees(math.atan2(y2 - y1, x2 - x1)) % 180.0
            orientations.add(int(angle // 15))
    if not all_d or visible < 40:
        return ChamferScore(float("inf"), 0.0, float("inf"), 0, visible)
    merged = np.concatenate(all_d)
    coverage = float(np.mean(merged <= ON_LINE_PX))
    error = float(np.median(merged))
    # Pénalité de couverture : une projection qui tombe « à côté » des lignes
    # a la même erreur médiane mais ne recouvre rien.
    score = error + 3.0 * (1.0 - coverage)
    return ChamferScore(score, coverage, error, len(orientations), visible)


def _feet_scale_ratio(proj: PoseProjection,
                      person_boxes: Sequence[tuple[float, float, float, float]],
                      spot: tuple[float, float, float],
                      height: int) -> float:
    """Ratio médian « distance au sol des pieds / distance attendue ».

    Le chanfrein ne mesure que la superposition au blanc : sur la vraie
    vidéo SN Boys (J3), il a verrouillé une pose qui projetait le gabarit
    DANS LE CIEL (bandeaux clairs des bâtiments) avec une erreur de 0,0 px —
    la géométrie pure ne peut pas distinguer deux poses qui projettent les
    mêmes lignes au même endroit (ambiguïté inclinaison ↔ focale). Ce qui
    les distingue : la TAILLE des personnes. Une personne de hauteur
    PERSON_HEIGHT_M mesurée à h pixels se tient à environ f·H/h mètres ;
    si la pose place ses pieds beaucoup plus loin ou plus près, elle est
    fausse. Renvoie NaN si moins de 3 personnes utilisables (on ne juge pas).
    """
    f = proj.pose.focal
    spot2 = np.array([spot[0], spot[1]], dtype=np.float64)
    ratios: list[float] = []
    for x1, _y1, x2, y2 in person_boxes:
        h = float(y2 - _y1)
        if h < 0.08 * height:
            continue  # trop petite pour une mesure de taille fiable
        feet = proj.image_to_ground(np.array([[(x1 + x2) / 2.0, float(y2)]]))
        if not np.all(np.isfinite(feet)):
            continue  # pieds au-dessus de l'horizon : pose incohérente, ignorée ici
        d_geo = float(np.hypot(*(feet[0] - spot2)))
        d_app = f * PERSON_HEIGHT_M / h
        if d_geo < 0.5:
            continue
        ratios.append(d_geo / d_app)
    if len(ratios) < 3:
        return float("nan")
    return float(np.median(ratios))


def _feet_scale_ok(proj: PoseProjection,
                   person_boxes: Sequence[tuple[float, float, float, float]],
                   spot: tuple[float, float, float], height: int) -> bool:
    """Vrai si la taille des personnes confirme la pose (ou si l'on ne peut
    pas juger). La médiane sur plusieurs personnes absorbe les écarts
    individuels (enfants, croupis, silhouettes coupées) ; voir les bornes."""
    ratio = _feet_scale_ratio(proj, person_boxes, spot, height)
    if not math.isfinite(ratio):
        return True
    return FEET_RATIO_MIN <= ratio <= FEET_RATIO_MAX


# ── Petit optimiseur déterministe (aucune dépendance nouvelle) ───────────────

def _descend(fn: Any, x0: Sequence[float], steps: Sequence[float],
             *, rounds: int = 8) -> tuple[list[float], float]:
    """Descente de coordonnées : un paramètre à la fois, pas réduit de moitié
    quand plus rien ne s'améliore. Quatre paramètres, quelques centaines de
    points : largement assez rapide, et déterministe."""
    x = [float(v) for v in x0]
    step = [float(s) for s in steps]
    best = float(fn(x))
    for _ in range(rounds):
        improved = False
        for i in range(len(x)):
            for sign in (1.0, -1.0):
                cand = list(x)
                cand[i] += sign * step[i]
                val = float(fn(cand))
                if val < best - 1e-9:
                    x, best = cand, val
                    improved = True
        if not improved:
            step = [s * 0.5 for s in step]
    return x, best


def _wrap180(deg: float) -> float:
    return (deg + 180.0) % 360.0 - 180.0


# ── Initialisation ───────────────────────────────────────────────────────────

def _pose_objective(vm_pts: list[tuple[np.ndarray, tuple[float, float, float, float]]],
                    dist: np.ndarray, spot: tuple[float, float, float],
                    width: int, height: int) -> Any:
    """Fonction objectif chanfrein pour une pose candidate."""
    def fn(params: Sequence[float]) -> float:
        pose = Pose(params[0], params[1], params[2], max(50.0, params[3]))
        proj = PoseProjection(pose, spot, width, height)
        segs_px = [(proj.ground_to_image(pts), meta) for pts, meta in vm_pts]
        return _chamfer(dist, segs_px, width, height).score
    return fn


def auto_initial_pose(
    vm: VenueMap,
    frame_bgr: np.ndarray,
    *,
    spot: tuple[float, float, float],
    around: Pose | None = None,
) -> tuple[Pose, ChamferScore] | None:
    """Cherche l'orientation qui superpose le mieux le gabarit aux lignes
    blanches : grille grossière (lacet × inclinaison) puis descente fine sur
    (lacet, inclinaison, roulis, focale). `around` restreint la recherche
    (ré-initialisation après une coupure).

    Renvoie None si le masque blanc est trop pauvre pour juger quoi que ce
    soit (terrain sans lignes, image floue) — jamais une pose inventée.
    """
    height, width = frame_bgr.shape[:2]
    dist = _distance_to_white(white_mask(frame_bgr))
    if float(np.mean(dist < 30.0)) < 0.002:  # presque aucun blanc : inutile
        return None
    vm_pts = [(pts, seg) for pts, seg in
              zip(_resample(marking_segments(vm)), marking_segments(vm))]
    objective = _pose_objective(vm_pts, dist, spot, width, height)
    f0 = float(width)  # ≈ 53° de champ horizontal : valeur de départ honnête

    if around is not None:
        yaw_grid = [around.yaw + d for d in range(-20, 21, 4)]
        tilt_grid = [around.tilt + d for d in (-6, -3, 0, 3, 6)]
        f0 = around.focal
    else:
        yaw_grid = list(range(0, 360, 15))
        # 5° et non 25° : une caméra à main levée (poste à 1,6 m, SN Boys)
        # vise presque à l'horizontale. Borner la grille à 25° revenait à
        # supposer une tribune — le terrain n'est pas standard (principe 2).
        tilt_grid = list(range(5, 80, 5))
    best_params: list[float] | None = None
    best_score = float("inf")
    for yaw in yaw_grid:
        for tilt in tilt_grid:
            score = objective([yaw, tilt, 0.0, f0])
            if score < best_score:
                best_score = score
                best_params = [float(yaw), float(tilt), 0.0, f0]
    if best_params is None:
        return None
    params, _ = _descend(objective, best_params, [4.0, 2.0, 1.0, 0.08 * f0])
    pose = Pose(params[0], params[1], params[2], params[3])
    proj = PoseProjection(pose, spot, width, height)
    segs_px = [(proj.ground_to_image(pts), meta) for pts, meta in vm_pts]
    return pose, _chamfer(dist, segs_px, width, height)


def pose_from_landmarks(
    landmarks: Sequence[dict],
    *,
    spot: tuple[float, float, float],
    width: int,
    height: int,
) -> Pose | None:
    """Pose depuis des repères image ↔ terrain (poste connu, D-31 : 3 repères
    au moins). Le poste reste EXACT : on n'ajuste que l'orientation et la
    focale, par descente sur l'erreur de reprojection des repères."""
    if len(landmarks) < 3:
        return None
    ground = np.array([[lm["ground"][0], lm["ground"][1]] for lm in landmarks],
                      dtype=np.float64)
    image = np.array([[lm["image"][0], lm["image"][1]] for lm in landmarks],
                     dtype=np.float64)
    spot_v = np.array(spot, dtype=np.float64)

    def fn(params: Sequence[float]) -> float:
        proj = PoseProjection(Pose(params[0], params[1], params[2],
                                   max(50.0, params[3])), spot, width, height)
        est = proj.ground_to_image(ground)
        err = est - image
        err[~np.isfinite(err)] = 500.0  # repère derrière la caméra : très mal
        return float(np.mean(np.sum(err ** 2, axis=1)))

    # Départ : la visée vers le barycentre des repères.
    center = ground.mean(axis=0) - spot_v[:2]
    yaw0 = math.degrees(math.atan2(center[0], center[1]))
    tilt0 = math.degrees(math.atan2(spot_v[2], float(np.hypot(*center))))
    x, _ = _descend(fn, [yaw0, tilt0, 0.0, float(width)],
                    [6.0, 3.0, 1.0, 0.1 * width], rounds=10)
    # Passe fine : les repères sont une preuve exacte, la pose doit les
    # reprojeter au pixel près (la première passe peut rester à ~0,3°).
    x, _ = _descend(fn, x, [0.3, 0.15, 0.08, 0.01 * width], rounds=12)
    return Pose(x[0], x[1], x[2], x[3])


def homography_from_landmarks(
    landmarks: Sequence[dict],
) -> HomographyProjection | None:
    """Homographie libre image → sol (poste inconnu). D-31 : QUATRE repères
    au moins — trois ne déterminent pas une homographie (E-048)."""
    import cv2

    if len(landmarks) < 4:
        return None
    image = np.array([[lm["image"][0], lm["image"][1]] for lm in landmarks],
                     dtype=np.float64).reshape(-1, 1, 2)
    ground = np.array([[lm["ground"][0], lm["ground"][1]] for lm in landmarks],
                      dtype=np.float64).reshape(-1, 1, 2)
    h_mat, _mask = cv2.findHomography(image, ground, 0)
    if h_mat is None or not np.all(np.isfinite(h_mat)):
        return None
    try:
        return HomographyProjection(h_mat)
    except np.linalg.LinAlgError:
        return None


def landmark_reproj_error_px(proj: Projection, landmarks: Sequence[dict]) -> float:
    """Erreur médiane de reprojection (en pixels) sur les repères fournis."""
    ground = np.array([lm["ground"] for lm in landmarks], dtype=np.float64)
    image = np.array([lm["image"] for lm in landmarks], dtype=np.float64)
    est = proj.ground_to_image(ground)
    if not np.isfinite(est).all():
        return float("inf")
    return float(np.median(np.hypot(*(est - image).T)))


def panoramic_known(
    landmarks: Sequence[dict],
    width: int,
    height: int,
    focal_px: float,
    cy_px: float,
) -> PanoramicProjection | None:
    """Projection d'un panoramique dont la courbure est connue (4+ repères).

    La courbure vient de l'assemblage lui-même : il ne reste qu'à situer le terrain. On cherche
    la matrice qui aligne chaque visée avec son point au sol, en pondérant pour minimiser
    l'erreur angulaire (donc en pixels) et non une erreur au sol qui favoriserait le premier plan.
    """
    if len(landmarks) < 4 or width <= 0 or height <= 0 or focal_px <= 0:
        return None
    image = np.array([lm["image"][:2] for lm in landmarks], dtype=np.float64)
    ground = np.array([lm["ground"][:2] for lm in landmarks], dtype=np.float64)
    theta = (image[:, 0] - width / 2.0) / focal_px
    rays = np.column_stack([np.sin(theta), (image[:, 1] - cy_px) / focal_px, np.cos(theta)])
    rays /= np.linalg.norm(rays, axis=1, keepdims=True)
    centre = ground.mean(axis=0)
    size = float(np.abs(ground - centre).max()) or 1.0
    norm = np.array([[1 / size, 0, -centre[0] / size], [0, 1 / size, -centre[1] / size], [0, 0, 1]])
    pts = np.column_stack([ground, np.ones(len(ground))]) @ norm.T
    weight = np.ones(len(pts))
    g = np.eye(3)
    for _ in range(8):
        rows = []
        for (a, b, c), p, w in zip(rays, pts, weight):
            z = np.zeros(3)
            rows += [w * np.r_[z, -c * p, b * p], w * np.r_[c * p, z, -a * p], w * np.r_[-b * p, a * p, z]]
        _, sv, vt = np.linalg.svd(np.asarray(rows))
        if len(sv) < 8 or sv[7] < 1e-9 * sv[0]:
            return None  # repères alignés : position du terrain indéterminée
        g = vt[-1].reshape(3, 3)
        weight = 1.0 / np.maximum(np.linalg.norm(pts @ g.T, axis=1), 1e-9)
    k = np.array([[focal_px, 0, width / 2.0], [0, focal_px, cy_px], [0, 0, 1.0]])
    try:
        projection = PanoramicProjection(np.linalg.inv(k @ g @ norm), width, height, focal_px, cy_px)
    except np.linalg.LinAlgError:
        return None
    return projection if np.isfinite(projection.h_gi).all() else None


def panoramic_from_landmarks(
    landmarks: Sequence[dict],
    width: int,
    height: int,
) -> PanoramicProjection | None:
    """Ajuste une projection panoramique dont la courbure est inconnue (4+ repères)."""
    if len(landmarks) < 4 or width <= 0 or height <= 0:
        return None
    ground = np.array([lm["ground"][:2] for lm in landmarks], dtype=np.float64)
    image = np.array([lm["image"][:2] for lm in landmarks], dtype=np.float64)

    def build_candidate(focal_px: float, cy_px: float) -> tuple[PanoramicProjection, float] | None:
        focal = max(0.25 * width, min(2.0 * width, float(focal_px)))
        proj = panoramic_known(landmarks, width, height, focal, cy_px)
        if proj is None:
            return None
        est = proj.ground_to_image(ground)
        if not np.isfinite(est).all():
            return None
        return proj, float(np.sqrt(np.mean(np.sum((est - image) ** 2, axis=1))))

    best_proj: PanoramicProjection | None = None
    best_err = float("inf")
    if len(landmarks) == 4:
        return (built[0] if (built := build_candidate(0.58 * width, height / 2.0)) is not None else None)
    for alpha in (0.30, 0.42, 0.50, 0.58, 0.70, 0.85, 1.10, 1.40):
        for cy_r in (0.0, 0.35, 0.50, 0.65):
            cand = build_candidate(alpha * width, cy_r * height)
            if cand is not None and cand[1] < best_err:
                best_proj, best_err = cand
    if best_proj is None:
        return None

    def obj(params: Sequence[float]) -> float:
        cand = build_candidate(params[0], params[1])
        return cand[1] if cand is not None else float("inf")

    opt, _ = _descend(obj, [best_proj.focal_px, best_proj.cy_px], [0.06 * width, 0.06 * height], rounds=6)
    final = build_candidate(opt[0], opt[1])
    return final[0] if final is not None else best_proj


def prefer_projection_for_landmarks(
    landmarks: Sequence[dict],
    *,
    spot: tuple[float, float, float] | None,
    width: int,
    height: int,
    capture_profile: str | None = None,
    pano_model: dict | None = None,
) -> tuple[Projection | None, bool]:
    """Choisit la projection la plus fidèle : panoramique (si profil panoramic ou
    très grand angle >= 2,2:1), sténopé si le poste explique les repères (< 12 px),
    sinon repli homographie dès 4 repères. `pano_model` : courbure exacte connue par
    l'assemblage de plusieurs téléphones, toujours prioritaire."""
    if pano_model and len(landmarks) >= 4:
        known = panoramic_known(landmarks, width, height, float(pano_model["focal_ratio"]) * width,
                                float(pano_model["cy_ratio"]) * height)
        if known is not None:
            return known, True
    is_pano = capture_profile == "panoramic" or (width > 0 and height > 0 and width >= 2.2 * height)
    if is_pano and len(landmarks) >= 4:
        pano = panoramic_from_landmarks(landmarks, width, height)
        if pano is not None:
            h_proj = homography_from_landmarks(landmarks)
            h_err = landmark_reproj_error_px(h_proj, landmarks) if h_proj is not None else float("inf")
            p_err = landmark_reproj_error_px(pano, landmarks)
            if capture_profile == "panoramic" or p_err <= h_err:
                return pano, True
    pose_proj: PoseProjection | None = None
    pose_err = float("inf")
    if spot is not None and len(landmarks) >= 3:
        pose = pose_from_landmarks(landmarks, spot=spot, width=width, height=height)
        if pose is not None:
            pose_proj = PoseProjection(pose, spot, width, height)
            pose_err = landmark_reproj_error_px(pose_proj, landmarks)
            if pose_err < 12.0:
                return pose_proj, False
    if len(landmarks) >= 4:
        h_proj = homography_from_landmarks(landmarks)
        if h_proj is not None:
            h_err = landmark_reproj_error_px(h_proj, landmarks)
            if h_err < pose_err:
                return h_proj, True
    if pose_proj is not None:
        return pose_proj, False
    return None, False


# ── Capteurs : le gyroscope comme prédiction prioritaire (D-28) ──────────────

def _interp_angle(samples: list[dict], key: str, t_ms: float) -> float | None:
    """Interpole un angle (en degrés, avec bouclage pour alpha) à t_ms."""
    if not samples:
        return None
    if t_ms <= samples[0]["t_ms"]:
        return samples[0].get(key)
    if t_ms >= samples[-1]["t_ms"]:
        return samples[-1].get(key)
    for a, b in itertools.pairwise(samples):
        if a["t_ms"] <= t_ms <= b["t_ms"]:
            va, vb = a.get(key), b.get(key)
            if va is None or vb is None:
                return None
            ratio = (t_ms - a["t_ms"]) / max(1e-6, b["t_ms"] - a["t_ms"])
            delta = vb - va
            if key == "alpha":  # boussole : le plus court chemin
                delta = _wrap180(delta)
            return va + ratio * delta
    return None


def gyro_delta(sensors: dict, t0_ms: float, t1_ms: float) -> tuple[float, float] | None:
    """Variation d'orientation entre deux instants, en degrés (lacet,
    inclinaison), lue dans sensors.json (D-28).

    Convention : l'alpha de DeviceOrientationEvent diminue quand la caméra
    panne vers la gauche (notre lacet positif) → Δlacet = −Δalpha ; la caméra
    regarde plus bas quand le haut du téléphone bascule vers l'avant
    → Δinclinaison = −Δbeta. Ajusté sur le terrain en J3 si besoin.
    """
    samples = [s for s in (sensors.get("orientation") or [])
               if s.get("alpha") is not None and s.get("beta") is not None]
    if len(samples) < 2:
        return None
    a0, a1 = _interp_angle(samples, "alpha", t0_ms), _interp_angle(samples, "alpha", t1_ms)
    b0, b1 = _interp_angle(samples, "beta", t0_ms), _interp_angle(samples, "beta", t1_ms)
    if None in (a0, a1, b0, b1):
        return None
    return (-_wrap180(a1 - a0), -(b1 - b0))


# ── Le calibrateur : une vidéo entière, image par image ──────────────────────

@dataclass
class FrameCalibration:
    """Recalage d'une image analysée."""

    index: int
    projection: Projection | None   # None = image non calibrée
    confidence: float
    reproj_error_px: float          # NaN si tenue par la prédiction seule
    calibrated: bool
    source: str                     # lignes | prediction | aucun


@dataclass
class CalibrationResult:
    """Sortie du calibrateur pour toute la vidéo."""

    frames: dict[int, FrameCalibration] = field(default_factory=dict)
    method: str = "auto"            # auto | landmarks | fallback
    needs_landmarks: bool = False
    calibrated_rate: float = 0.0

    def projection_at(self, index: int) -> FrameCalibration | None:
        return self.frames.get(index)


class Calibrator:
    """Recale chaque image analysée sur la carte du complexe (ADR-006 § 4).

    a) initialisation automatique (chanfrein) ou par repères ;
    b) propagation : homographie inter-image sur les points du décor
       (personnes exclues), ajustée en lacet/inclinaison/roulis/focale, avec
       le gyroscope en prédiction prioritaire quand il existe ;
    c) correction permanente sur les lignes blanches, acceptée seulement si
       l'erreur baisse ; D-31 : une seule orientation de ligne ne suffit pas ;
    d) coupure ou perte : ré-initialisation autour du dernier état connu ;
       la prédiction seule ne tient que 2 s (PREDICTED_MAX_SECONDS) ;
    e) lissage médian des paramètres à la fin.
    """

    def __init__(
        self,
        vm: VenueMap,
        *,
        width: int,
        height: int,
        fps: float,
        landmarks: Sequence[dict] | None = None,
        sensors: dict | None = None,
        capture_profile: str | None = None,
        pano_model: dict | None = None,
    ) -> None:
        self.vm = vm
        self.pano_model = pano_model
        self.width, self.height = width, height
        self.fps = max(1e-6, fps)
        self.capture_profile = capture_profile
        # C10 (D-32) : des repères à PLUSIEURS instants. Chaque repère peut
        # porter « frame » (index d'image du proxy) ; sans « frame », il vaut
        # pour la première image analysée (comportement de C9). Chaque groupe
        # re-cale la caméra quand l'analyse atteint son instant : avec une
        # caméra à la main, la dérive est remise à zéro à chaque ancre.
        self.landmarks = list(landmarks or [])
        groups: dict[int, list[dict]] = {}
        for lm in self.landmarks:
            groups.setdefault(int(lm.get("frame", 0) or 0), []).append(lm)
        is_fixed_wide = bool(pano_model) or capture_profile in ("panoramic", "fixed_wide") or (
            height > 0 and width >= 2.05 * height
        )
        single_manual = (
            len(groups) == 1
            and not all(mark.get("source") == "auto" for mark in next(iter(groups.values())))
        )
        self._static_locked = bool(is_fixed_wide and single_manual)
        if self._static_locked:
            self._anchors: list[tuple[int, list[dict]]] = [(0, next(iter(groups.values())))]
        else:
            self._anchors = sorted(groups.items())
        self.sensors = sensors
        self._tmpl_segs = marking_segments(vm)
        self._tmpl_pts = list(zip(_resample(self._tmpl_segs), self._tmpl_segs))
        self._pose: Pose | None = None
        self._h_ig: np.ndarray | None = None      # poste inconnu
        self._pano: tuple[float, float] | None = None  # (focal_px, cy_px) si panoramique
        self._last_solid = -10**9                 # dernier index calibré par les lignes
        self._last_conf = 0.0
        self._frames: dict[int, FrameCalibration] = {}
        self._prev_gray: np.ndarray | None = None
        self._prev_index = -1
        self._method = "auto"
        self._needs_reinit = True
        # C13 : images-clés ORB pour ré-ancrer une homographie (poste inconnu)
        # après perte, coupure ou panoramique prolongé.
        self._keyframes: list[tuple[int, Any, Any, np.ndarray, bool]] = []
        self._orb: Any = None
        self._bf: Any = None

    # ── outils internes ──────────────────────────────────────────────────

    def _chamfer_of(self, projection: Projection, dist: np.ndarray) -> ChamferScore:
        segs_px = [(projection.ground_to_image(pts), meta) for pts, meta in self._tmpl_pts]
        return _chamfer(dist, segs_px, self.width, self.height)

    def _wrap_h(self, h_ig: np.ndarray) -> Projection:
        if self._pano is not None:
            return PanoramicProjection(h_ig, self.width, self.height, self._pano[0], self._pano[1])
        return HomographyProjection(h_ig)

    def _projection(self) -> Projection | None:
        if self.vm.spot is not None and self._pose is not None:
            return PoseProjection(self._pose, self.vm.spot, self.width, self.height)
        if self._h_ig is not None:
            return self._wrap_h(self._h_ig)
        return None

    def _init_locked(self, frame_bgr: np.ndarray,
                     person_boxes: Sequence[tuple[float, float, float, float]] = ()) -> bool:
        """Première initialisation : automatique (les repères sont appliqués
        par les ancres, voir _take_anchor), ou ré-ancrage d'homographie."""
        if self.vm.spot is not None:
            found = auto_initial_pose(self.vm, frame_bgr, spot=self.vm.spot)
            if found is not None:
                pose, score = found
                if score.coverage >= COVERAGE_MIN and score.error_px <= ERROR_MAX_PX \
                        and score.orientations >= 2:
                    proj = PoseProjection(pose, self.vm.spot, self.width, self.height)
                    if not _feet_scale_ok(proj, person_boxes, self.vm.spot, self.height):
                        # J3 : chanfrein parfait mais tailles impossibles
                        # (gabarit verrouillé dans le ciel) — doute honnête.
                        return False
                    self._pose = pose
                    return True
        elif self._keyframes:
            import cv2

            gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
            ok, _conf, _err = self._reinit_homography(frame_bgr, gray, person_boxes)
            return ok
        return False

    def _apply_landmarks(self, lms: Sequence[dict]) -> bool:
        """Cale la caméra sur un groupe de repères (panoramique, sténopé ou homographie)."""
        from dataclasses import replace

        proj, used_homography = prefer_projection_for_landmarks(
            lms, spot=self.vm.spot, width=self.width, height=self.height,
            capture_profile=self.capture_profile, pano_model=self.pano_model,
        )
        if proj is None:
            return False
        if isinstance(proj, PoseProjection) and not used_homography:
            self._pose, self._h_ig, self._pano, self._method = proj.pose, None, None, "landmarks"
            return True
        if isinstance(proj, PanoramicProjection):
            if self.vm.spot is not None:
                self.vm = replace(self.vm, spot=None)
            self._h_ig, self._pose, self._pano, self._method = (
                proj.h_ig, None, (proj.focal_px, proj.cy_px), "landmarks"
            )
            return True
        if isinstance(proj, HomographyProjection):
            if self.vm.spot is not None:
                self.vm = replace(self.vm, spot=None)
            self._h_ig, self._pose, self._pano, self._method = proj.h_ig, None, None, "landmarks"
            return True
        return False

    def _take_anchor(self, index: int) -> list[dict] | None:
        """Groupe de repères à appliquer à cette image : le dernier dont
        l'instant est atteint (les images analysées sont échantillonnées, une
        ancre s'applique à la première image analysée à son instant ou après)."""
        due = None
        while self._anchors and self._anchors[0][0] <= index:
            due = self._anchors.pop(0)[1]
        return due

    def _motion_homography(self, gray: np.ndarray,
                           person_boxes: Sequence[tuple[float, float, float, float]]
                           ) -> tuple[np.ndarray, np.ndarray, np.ndarray] | None:
        """Homographie inter-image sur les points du décor (personnes
        exclues : elles bougent, elles ne sont pas le décor)."""
        import cv2

        if self._prev_gray is None:
            return None
        mask = np.full(gray.shape, 255, np.uint8)
        h_img, w_img = gray.shape[:2]
        for x1, y1, x2, y2 in person_boxes:
            pad_x, pad_y = 0.2 * (x2 - x1), 0.2 * (y2 - y1)
            xa, ya = max(0, int(x1 - pad_x)), max(0, int(y1 - pad_y))
            xb, yb = min(w_img, int(x2 + pad_x) + 1), min(h_img, int(y2 + pad_y) + 1)
            mask[ya:yb, xa:xb] = 0
        pts = cv2.goodFeaturesToTrack(self._prev_gray, maxCorners=400,
                                      qualityLevel=0.01, minDistance=12, mask=mask)
        if pts is None or len(pts) < 12:
            return None
        cur, status, _ = cv2.calcOpticalFlowPyrLK(self._prev_gray, gray, pts, None)
        good = status.reshape(-1) == 1
        p0, p1 = pts[good], cur[good]
        if len(p0) < 8:
            return None
        h_delta, inliers = cv2.findHomography(p0, p1, cv2.RANSAC, 3.0)
        if h_delta is None or inliers is None or int(inliers.sum()) < 8 or not np.all(np.isfinite(h_delta)):
            return None
        keep = inliers.reshape(-1) == 1
        # goodFeaturesToTrack rend des points (N, 1, 2) : on aplatit pour les
        # produits matriciels de la prédiction de pose.
        p0k, p1k = p0[keep].reshape(-1, 2), p1[keep].reshape(-1, 2)
        # Coupure franche : un « mouvement » dont l'amplitude médiane dépasse
        # un cinquième de l'image n'est pas une rotation de caméra, c'est un
        # changement de plan que RANSAC a raccommodé. Pas de prédiction :
        # l'image sera perdue puis ré-initialisée proprement.
        disp = float(np.median(np.hypot(p1k[:, 0] - p0k[:, 0], p1k[:, 1] - p0k[:, 1])))
        if disp > 0.2 * max(w_img, h_img):
            return None
        return h_delta, p0k, p1k

    def _predict_pose(self, motion: tuple[np.ndarray, np.ndarray, np.ndarray] | None,
                      gyro: tuple[float, float] | None) -> bool:
        """Prédit la pose de l'image courante. Renvoie vrai si une prédiction
        existe (mouvement mesuré ou gyroscope)."""
        if self.vm.spot is None:
            if motion is not None and self._h_ig is not None:
                h_delta = motion[0]
                det = float(np.linalg.det(h_delta))
                if abs(det) < 1e-4 or abs(det) > 1e4 or abs(h_delta[2, 0]) > 2e-3 or abs(h_delta[2, 1]) > 2e-3:
                    return False
                # Caméra qui pivote : l'homographie inter-image s'applique à
                # n'importe quelle profondeur. p_sol = H_ig · p(t−1) et
                # p(t) = H_delta · p(t−1) → H_ig_new = H_ig · H_delta⁻¹
                # (l'ordre compte : ces matrices ne commutent pas).
                try:
                    cand = self._h_ig @ np.linalg.inv(h_delta)
                except np.linalg.LinAlgError:
                    return False
                if np.all(np.isfinite(cand)) and abs(float(np.linalg.det(cand))) > 1e-12:
                    self._h_ig = cand
                    return True
            return False
        if self._pose is None:
            return False
        prior = self._pose
        if gyro is not None:
            prior = Pose(_wrap180(self._pose.yaw + gyro[0]),
                         self._pose.tilt + gyro[1], self._pose.roll, self._pose.focal)
        if motion is None:
            self._pose = prior
            return gyro is not None
        _h_delta, p0, p1 = motion
        prev = self._pose

        def fn(params: Sequence[float]) -> float:
            cand = Pose(params[0], params[1], params[2], max(50.0, params[3]))
            # Homographie image t−1 → t impliquée par le changement de pose
            # (exacte pour une caméra qui pivote sur place, à toute profondeur).
            r_rel = pose_rotation(cand) @ pose_rotation(prev).T
            k_prev = np.array([[prev.focal, 0, self.width / 2],
                               [0, prev.focal, self.height / 2], [0, 0, 1.0]])
            k_new = np.array([[cand.focal, 0, self.width / 2],
                              [0, cand.focal, self.height / 2], [0, 0, 1.0]])
            h_imp = k_new @ r_rel @ np.linalg.inv(k_prev)
            hom = np.column_stack([p0, np.ones(len(p0))]) @ h_imp.T
            with np.errstate(divide="ignore", invalid="ignore"):
                est = hom[:, :2] / hom[:, 2:3]
            err = est - p1
            err[~np.isfinite(err)] = 200.0
            return float(np.mean(np.sum(err ** 2, axis=1)))

        x, _ = _descend(fn, [prior.yaw, prior.tilt, prior.roll, prior.focal],
                        [1.0, 0.5, 0.3, 0.03 * prior.focal], rounds=6)
        self._pose = Pose(x[0], x[1], x[2], x[3])
        return True

    def _correct_homography_on_lines(self, h_ig: np.ndarray,
                                     dist: np.ndarray) -> tuple[np.ndarray, ChamferScore]:
        """Affine une homographie par similitude locale (dx, dy, rotation, échelle)
        sur le masque blanc, sans jamais déformer le plan projectif."""
        sc0 = self._chamfer_of(self._wrap_h(h_ig), dist)
        if sc0.coverage >= 0.44 and sc0.error_px <= 4.0 and sc0.orientations >= 2:
            return h_ig, sc0
        cx, cy = self.width / 2.0, self.height / 2.0

        def apply_sim(params: Sequence[float]) -> np.ndarray | None:
            dx, dy, deg, log_s = params
            rad = math.radians(deg)
            s = math.exp(log_s)
            c, sn = s * math.cos(rad), s * math.sin(rad)
            a = np.array([
                [c, -sn, dx + cx - c * cx + sn * cy],
                [sn, c, dy + cy - sn * cx - c * cy],
                [0.0, 0.0, 1.0],
            ], dtype=np.float64)
            try:
                return h_ig @ np.linalg.inv(a)
            except np.linalg.LinAlgError:
                return None

        def fn(params: Sequence[float]) -> float:
            if abs(params[0]) > 25.0 or abs(params[1]) > 25.0 \
                    or abs(params[2]) > 3.0 or abs(params[3]) > 0.12:
                return float("inf")
            cand = apply_sim(params)
            if cand is None or not np.all(np.isfinite(cand)):
                return float("inf")
            return self._chamfer_of(self._wrap_h(cand), dist).score

        x, after = _descend(fn, [0.0, 0.0, 0.0, 0.0], [3.0, 3.0, 0.4, 0.015], rounds=3)
        if after < sc0.score - 1e-6:
            cand = apply_sim(x)
            if cand is not None and np.all(np.isfinite(cand)) and abs(float(np.linalg.det(cand))) > 1e-12:
                return cand, self._chamfer_of(self._wrap_h(cand), dist)
        return h_ig, sc0

    def _correct_on_lines(self, dist: np.ndarray) -> ChamferScore | None:
        """Recalage du gabarit sur les pixels blancs autour de la prédiction ;
        la correction n'est acceptée que si l'erreur baisse (ADR-006 § 4c)."""
        if self.vm.spot is None:
            if self._h_ig is None:
                return None
            new_h, sc = self._correct_homography_on_lines(self._h_ig, dist)
            self._h_ig = new_h
            return sc
        if self._pose is None:
            return None
        width, height = self.width, self.height
        spot = self.vm.spot

        def fn(params: Sequence[float]) -> float:
            proj = PoseProjection(Pose(params[0], params[1], params[2],
                                       max(50.0, params[3])), spot, width, height)
            return self._chamfer_of(proj, dist).score

        before = fn([self._pose.yaw, self._pose.tilt, self._pose.roll, self._pose.focal])
        x, after = _descend(fn, [self._pose.yaw, self._pose.tilt, self._pose.roll,
                                 self._pose.focal],
                            [0.8, 0.4, 0.2, 0.02 * self._pose.focal], rounds=5)
        # Une correction ÉNORME n'est pas une correction : le chanfrein a
        # accroché un autre bassin (champ de lignes dense, coupure). On garde
        # la prédiction et on rend son score — mauvais, il déclenchera la
        # ré-initialisation au lieu d'entériner une pose fausse.
        jumped = (abs(_wrap180(x[0] - self._pose.yaw)) > 3.0
                  or abs(x[1] - self._pose.tilt) > 2.0
                  or abs(x[2] - self._pose.roll) > 1.5
                  or abs(x[3] - self._pose.focal) > 0.25 * self._pose.focal)
        if after < before - 1e-6 and not jumped:
            self._pose = Pose(x[0], x[1], x[2], x[3])
        proj = PoseProjection(self._pose, spot, width, height)
        return self._chamfer_of(proj, dist)

    # ── boucle principale ────────────────────────────────────────────────

    def _orb_features(self, gray: np.ndarray,
                      person_boxes: Sequence[tuple[float, float, float, float]] = (),
                      ) -> tuple[Any, Any]:
        """Points ORB sur le décor (personnes masquées)."""
        import cv2

        if self._orb is None:
            self._orb = cv2.ORB_create(600)
        mask = np.full(gray.shape, 255, np.uint8)
        h_img, w_img = gray.shape[:2]
        for x1, y1, x2, y2 in person_boxes:
            pad_x, pad_y = 0.2 * (x2 - x1), 0.2 * (y2 - y1)
            xa, ya = max(0, int(x1 - pad_x)), max(0, int(y1 - pad_y))
            xb, yb = min(w_img, int(x2 + pad_x) + 1), min(h_img, int(y2 + pad_y) + 1)
            mask[ya:yb, xa:xb] = 0
        return self._orb.detectAndCompute(gray, mask)

    def _save_homography_keyframe(
        self, index: int, gray: np.ndarray,
        person_boxes: Sequence[tuple[float, float, float, float]] = (),
        *, is_manual: bool = False,
    ) -> None:
        """Mémorise une image-clé ORB pour ré-ancrer l'homographie après coupure."""
        if self._h_ig is None:
            return
        auto_frames = [kf[0] for kf in self._keyframes if not kf[4]]
        if not is_manual and auto_frames and (index - auto_frames[-1]) < max(1, round(2.0 * self.fps)):
            return
        kp, des = self._orb_features(gray, person_boxes)
        if des is None or len(kp) < 12:
            return
        self._keyframes.append((index, kp, des, self._h_ig.copy(), is_manual))
        manuals = [kf for kf in self._keyframes if kf[4]][-8:]
        autos = [kf for kf in self._keyframes if not kf[4]][-12:]
        self._keyframes = manuals + autos

    def _reinit_homography(
        self, frame_bgr: np.ndarray, gray: np.ndarray,
        person_boxes: Sequence[tuple[float, float, float, float]] = (),
    ) -> tuple[bool, float, float]:
        """Ré-ancrage d'homographie par mise en correspondance ORB sur les
        images-clés mémorisées (ancres manuelles + vues déjà prouvées)."""
        import cv2

        if self.vm.spot is not None or not self._keyframes:
            return False, 0.0, float("nan")
        mask = white_mask(frame_bgr, relaxed=True)
        if float(np.mean(mask > 0)) < 0.002:
            return False, 0.0, float("nan")
        kp, des = self._orb_features(gray, person_boxes)
        if des is None or len(kp) < 12:
            return False, 0.0, float("nan")
        if self._bf is None:
            self._bf = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
        dist = _distance_to_white(mask)
        # Priorité aux images-clés les plus récentes puis aux ancres manuelles.
        ordered = list(reversed(self._keyframes))
        for _kf, kkp, kdes, kh, _is_manual in ordered:
            matches = sorted(self._bf.match(kdes, des), key=lambda m: m.distance)[:80]
            if len(matches) < 12:
                continue
            p0 = np.float32([kkp[m.queryIdx].pt for m in matches]).reshape(-1, 1, 2)
            p1 = np.float32([kp[m.trainIdx].pt for m in matches]).reshape(-1, 1, 2)
            hd, inl = cv2.findHomography(p0, p1, cv2.RANSAC, 4.0)
            if hd is None or inl is None or int(inl.sum()) < 12 or not np.all(np.isfinite(hd)):
                continue
            det = float(np.linalg.det(hd))
            if abs(det) < 0.05 or abs(det) > 20.0 or abs(hd[2, 0]) > 2e-3 or abs(hd[2, 1]) > 2e-3:
                continue
            try:
                base_h = kh @ np.linalg.inv(hd)
            except np.linalg.LinAlgError:
                continue
            if not np.all(np.isfinite(base_h)):
                continue
            cand_h, sc = self._correct_homography_on_lines(base_h, dist)
            if sc.visible < 30 or not math.isfinite(sc.error_px):
                continue
            conf = max(0.0, min(0.95, sc.coverage * (1.0 - sc.error_px / 12.0)))
            if sc.orientations < 2:
                conf = min(conf, SINGLE_LINE_CONF_CAP)
            relaxed_ok = _is_manual and int(inl.sum()) >= 20 and sc.coverage >= 0.22 and sc.error_px <= 2 * ERROR_MAX_PX
            if (sc.coverage >= COVERAGE_MIN and sc.error_px <= ERROR_MAX_PX and conf >= CALIBRATED_CONF_MIN) or relaxed_ok:
                self._h_ig = base_h if relaxed_ok and sc.coverage < COVERAGE_MIN else cand_h
                best_conf = max(conf, 0.55 if relaxed_ok else 0.0)
                self._last_solid, self._last_conf = self._current_index, best_conf
                return True, best_conf, sc.error_px
        return False, 0.0, float("nan")

    def _reinit_around(self, frame_bgr: np.ndarray, index: int,
                       person_boxes: Sequence[tuple[float, float, float, float]] = (),
                       ) -> tuple[bool, float, float]:
        """Ré-initialisation autour de la dernière pose connue (coupure,
        reprise brutale). Exige une preuve PLUS nette que l'initialisation
        pleine : une pose retrouvée « à peu près » dans un champ de lignes
        dense peut être glissée le long des lignes — plutôt perdre des
        images que calibrer faux (dégradation gracieuse)."""
        if self.vm.spot is None or self._pose is None:
            return False, 0.0, float("nan")
        found = auto_initial_pose(self.vm, frame_bgr, spot=self.vm.spot,
                                  around=self._pose)
        if found is None:
            return False, 0.0, float("nan")
        pose, sc = found
        if not (sc.coverage >= REINIT_COVERAGE_MIN
                and sc.error_px <= REINIT_ERROR_MAX_PX
                and sc.orientations >= 2):
            return False, 0.0, float("nan")
        proj = PoseProjection(pose, self.vm.spot, self.width, self.height)
        if not _feet_scale_ok(proj, person_boxes, self.vm.spot, self.height):
            return False, 0.0, float("nan")
        self._pose = pose
        conf = max(0.0, min(0.95, sc.coverage * (1.0 - sc.error_px / 12.0)))
        self._last_solid, self._last_conf = index, conf
        return True, conf, sc.error_px

    def add_frame(
        self,
        index: int,
        frame_bgr: np.ndarray,
        person_boxes: Sequence[tuple[float, float, float, float]] = (),
    ) -> None:
        """Recale une image analysée (les boîtes des personnes sont exclues
        du suivi du décor)."""
        import cv2

        gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
        self._current_index = index
        t_ms = index / self.fps * 1000.0
        prev_ms = self._prev_index / self.fps * 1000.0 if self._prev_index >= 0 else None

        just_inited_with_landmarks = False
        anchor = self._take_anchor(index)
        manual_anchor = bool(anchor and not all(mark.get("source") == "auto" for mark in anchor))
        if anchor is not None and self._apply_landmarks(anchor):
            self._needs_reinit = False
            just_inited_with_landmarks = True
            if not manual_anchor:
                self._method = "auto"
            if self.vm.spot is None:
                self._save_homography_keyframe(index, gray, person_boxes, is_manual=manual_anchor)
        elif self._needs_reinit and self._projection() is None and self._init_locked(frame_bgr, person_boxes):
            self._needs_reinit = False
            just_inited_with_landmarks = self._method == "landmarks"

        has_prediction = False
        if (self._projection() is not None and self._prev_gray is not None
                and not just_inited_with_landmarks and not self._static_locked):
            motion = self._motion_homography(gray, person_boxes)
            gyro = None
            if self.sensors and prev_ms is not None:
                gyro = gyro_delta(self.sensors, prev_ms, t_ms)
            has_prediction = self._predict_pose(motion, gyro)
        elif self._projection() is not None:
            has_prediction = True  # première image ou caméra fixe verrouillée : la pose vient d'être prouvée

        score: ChamferScore | None = None
        if self._projection() is not None:
            mask = white_mask(frame_bgr)
            if float(np.mean(mask > 0)) >= 0.002:
                dist = _distance_to_white(mask)
                if not just_inited_with_landmarks and not self._static_locked:
                    score = self._correct_on_lines(dist)
                else:
                    # Repères manuels ou caméra fixe 180° : la pose qu'ils fixent
                    # est la preuve la plus forte — le chanfrein ne doit pas la déplacer.
                    score = self._chamfer_of(self._projection(), dist)
            # Repli adaptatif : si le masque strict échoue (lignes fines ou
            # ombragées en vidéo réelle compressée), retenter avec top-hat.
            if self.vm.spot is None and (
                score is None or score.coverage < COVERAGE_MIN or score.error_px > ERROR_MAX_PX
            ):
                relaxed_mask = white_mask(frame_bgr, relaxed=True)
                if float(np.mean(relaxed_mask > 0)) >= 0.002:
                    dist_rel = _distance_to_white(relaxed_mask)
                    if not just_inited_with_landmarks and not self._static_locked:
                        score_rel = self._correct_on_lines(dist_rel)
                    else:
                        score_rel = self._chamfer_of(self._projection(), dist_rel)
                    if score_rel is not None and (
                        score is None or score_rel.score < score.score
                    ):
                        score = score_rel

        calibrated = False
        conf = 0.0
        err = float("nan")
        source = "aucun"
        if score is not None and score.visible >= 40 and math.isfinite(score.error_px):
            conf = max(0.0, min(0.95, score.coverage * (1.0 - score.error_px / 12.0)))
            # D-31 : une seule orientation de ligne ne corrige que le décalage
            # perpendiculaire — la confiance est plafonnée.
            if score.orientations < 2:
                conf = min(conf, SINGLE_LINE_CONF_CAP)
            if score.coverage >= COVERAGE_MIN and score.error_px <= ERROR_MAX_PX \
                    and conf >= CALIBRATED_CONF_MIN:
                calibrated, err, source = True, score.error_px, "lignes"
                self._last_solid, self._last_conf = index, conf
                if self.vm.spot is None and score.coverage >= 0.40:
                    self._save_homography_keyframe(index, gray, person_boxes)
        # Ancre de repères (C10) : les points touchés par l'utilisateur sont
        # la preuve la plus forte. Même si peu de lignes sont visibles à cet
        # instant, l'image est calibrée ; en mode caméra fixe / 180° verrouillée,
        # la pose reste active sur tout le match sans ré-initialisation ni perte.
        if ((just_inited_with_landmarks and manual_anchor) or self._static_locked) and not calibrated and self._projection() is not None:
            calibrated, conf, source = True, max(conf, ANCHOR_CONF), "reperes"
            self._last_solid, self._last_conf = index, conf
        # Perte de confiance immédiate : la pose existe mais ne recouvre plus
        # les lignes alors que l'image en contient (coupure, reprise brutale
        # après une occultation) → ré-initialisation autour du dernier état,
        # SANS laisser la prédiction tenir une pose prouvée fausse.
        if (not calibrated and not self._static_locked and self._projection() is not None
                and score is not None and math.isfinite(score.error_px)
                and (score.coverage < COVERAGE_MIN
                     or score.error_px > 2 * ERROR_MAX_PX)):
            if self.vm.spot is not None and self._pose is not None:
                ok_re, conf_re, err_re = self._reinit_around(frame_bgr, index, person_boxes)
            else:
                ok_re, conf_re, err_re = self._reinit_homography(frame_bgr, gray, person_boxes)
            if ok_re:
                calibrated, conf, err, source = True, conf_re, err_re, "lignes"
        if not calibrated and has_prediction and self._projection() is not None:
            gap_s = (index - self._last_solid) / self.fps
            if gap_s <= PREDICTED_MAX_SECONDS and self._last_conf > 0:
                calibrated, conf, source = True, min(PREDICTED_CONF, self._last_conf * 0.9), "prediction"
        # Perte durable : on oublie l'état, la prochaine image tentera une
        # ré-initialisation autour du dernier état connu ; si elle échoue,
        # les images suivantes repartent sur la recherche complète.
        if (not calibrated and not self._static_locked and self._projection() is not None
                and self._prev_gray is not None
                and (index - self._last_solid) / self.fps > PREDICTED_MAX_SECONDS):
            last_pose = self._pose
            self._pose, self._h_ig = None, None
            if self.vm.spot is not None and last_pose is not None:
                self._pose = last_pose
                ok_re, conf_re, err_re = self._reinit_around(frame_bgr, index, person_boxes)
                if ok_re:
                    calibrated, conf, err, source = True, conf_re, err_re, "lignes"
                else:
                    self._pose = None
                    self._needs_reinit = True
            elif self.vm.spot is None and self._keyframes:
                ok_re, conf_re, err_re = self._reinit_homography(frame_bgr, gray, person_boxes)
                if ok_re:
                    calibrated, conf, err, source = True, conf_re, err_re, "lignes"
                else:
                    self._needs_reinit = True
        self._frames[index] = FrameCalibration(
            index=index, projection=self._projection(), confidence=conf,
            reproj_error_px=err, calibrated=calibrated, source=source,
        )
        self._prev_gray, self._prev_index = gray, index

    def finish(self) -> CalibrationResult:
        """Lissage médian des paramètres sur les images calibrées, puis bilan."""
        idx = sorted(self._frames)
        solid = [i for i in idx
                 if self._frames[i].calibrated and self._frames[i].source == "lignes"]
        if self.vm.spot is not None and len(solid) >= 5:
            # Médiane glissante sur (lacet, inclinaison, roulis, focale) —
            # uniquement sur les images prouvées par les lignes, puis les
            # projections des images « prédiction » sont reconstruites depuis
            # leurs voisines lissées si elles existent encore.
            series = {k: [] for k in ("yaw", "tilt", "roll", "focal")}
            for i in solid:
                fc = self._frames[i]
                if isinstance(fc.projection, PoseProjection):
                    series["yaw"].append(fc.projection.pose.yaw)
                    series["tilt"].append(fc.projection.pose.tilt)
                    series["roll"].append(fc.projection.pose.roll)
                    series["focal"].append(fc.projection.pose.focal)
            half = 1  # fenêtre 3 : assez contre les à-coups, sans déphaser
                      # un panoramique (une fenêtre de 5 retardait la pose
                      # d'environ 0,2 s — plusieurs degrés en pleine rotation)
            smoothed: dict[int, Pose] = {}
            for pos, i in enumerate(solid):
                lo, hi = max(0, pos - half), min(len(solid), pos + half + 1)
                if not series["yaw"][lo:hi]:
                    continue
                smoothed[i] = Pose(
                    float(np.median(series["yaw"][lo:hi])),
                    float(np.median(series["tilt"][lo:hi])),
                    float(np.median(series["roll"][lo:hi])),
                    float(np.median(series["focal"][lo:hi])),
                )
            for i, pose in smoothed.items():
                fc = self._frames[i]
                self._frames[i] = FrameCalibration(
                    index=i, projection=PoseProjection(pose, self.vm.spot, self.width,
                                                       self.height),
                    confidence=fc.confidence, reproj_error_px=fc.reproj_error_px,
                    calibrated=fc.calibrated, source=fc.source,
                )
        calibrated = [i for i in idx if self._frames[i].calibrated]
        rate = len(calibrated) / len(idx) if idx else 0.0
        errors = [self._frames[i].reproj_error_px for i in calibrated
                  if math.isfinite(self._frames[i].reproj_error_px)]
        method = self._method
        needs = rate < 0.3 and not self.landmarks
        result = CalibrationResult(frames=self._frames, method=method,
                                   needs_landmarks=needs, calibrated_rate=rate)
        result.__dict__["_errors"] = errors  # consommé par le résumé
        return result


# ── Appartenance au match (ADR-006 § 5 et § 6) ───────────────────────────────

@dataclass
class MembershipResult:
    """Appartenance par piste et par image, avec la source de chaque décision."""

    in_match: dict[int, list[bool]] = field(default_factory=dict)
    sources: dict[int, list[str]] = field(default_factory=dict)
    confs: dict[int, list[float]] = field(default_factory=dict)
    positions_m: dict[int, np.ndarray] = field(default_factory=dict)
    per_frame_count: dict[int, int] = field(default_factory=dict)
    by_source: dict[str, int] = field(default_factory=dict)


def _point_in_polygon_m(x: float, y: float, polygon: Sequence[tuple[float, float]],
                        margin_m: float) -> bool:
    """Dedans/dehors en mètres avec marge (cv2.pointPolygonTest)."""
    import cv2

    poly = np.asarray(polygon, dtype=np.float32)
    return float(cv2.pointPolygonTest(poly, (float(x), float(y)), True)) >= -margin_m


class PerspectiveModel:
    """Repli ADR-006 § 6.2 : taille attendue d'un joueur selon la position de
    ses pieds dans l'image, APRISE sur les images calibrées de la vidéo.

    Sur un plan de sol filmé depuis un poste fixe, la hauteur apparente est
    proportionnelle à (y_pieds − y_horizon) : on ajuste (k, y_horizon) par
    grille robuste sur les médianes. Une personne plus petite que
    PERSPECTIVE_MIN_FACTOR × l'attendu n'est pas dans le match.
    """

    def __init__(self) -> None:
        self.k: float | None = None
        self.y_horizon: float | None = None

    @property
    def ready(self) -> bool:
        return self.k is not None

    def fit(self, samples: Sequence[tuple[float, float]], height: int) -> None:
        """samples : (y_pieds_px, hauteur_boîte_px) de joueurs du match."""
        if len(samples) < 12:
            return
        ys = np.array([s[0] for s in samples], dtype=np.float64)
        hs = np.array([s[1] for s in samples], dtype=np.float64)
        best: tuple[float, float, float] | None = None  # (résidu, k, yh)
        for yh in np.linspace(-2.0 * height, 0.9 * float(np.median(ys)), 60):
            denom = ys - yh
            ok = denom > 5.0
            if int(ok.sum()) < 8:
                continue
            k = float(np.median(hs[ok] / denom[ok]))
            resid = float(np.median(np.abs(hs[ok] - k * denom[ok]) / np.maximum(hs[ok], 1.0)))
            if best is None or resid < best[0]:
                best = (resid, k, float(yh))
        if best is not None and best[1] > 0:
            self.k, self.y_horizon = best[1], best[2]

    def too_small(self, feet_y_px: float, box_height_px: float) -> bool | None:
        """True si la personne est trop petite pour sa position ; None si le
        modèle n'est pas prêt (jamais d'exclusion inventée)."""
        if self.k is None or self.y_horizon is None:
            return None
        expected = self.k * (feet_y_px - self.y_horizon)
        if expected <= 4.0:
            return None
        return bool(box_height_px < PERSPECTIVE_MIN_FACTOR * expected)


def expected_from_format(match_format: str | None) -> tuple[int, int] | None:
    """Format « 8x8 » → (16, 18) : les deux équipes, arbitre compris (§ 5)."""
    if not match_format:
        return None
    txt = "".join(match_format.lower().split()).replace("v", "x").replace("×", "x")
    if txt == "futsal":
        return 10, 12
    parts = txt.split("x")
    if len(parts) != 2:
        return None
    try:
        teams = [int(part) for part in parts]
    except ValueError:
        return None
    if min(teams) < 1:
        return None
    players = sum(teams)
    return players, players + 2


def assign_membership(
    tracks: list[Any],
    calib: CalibrationResult,
    vm: VenueMap,
    *,
    height: int,
    pitch_filter: Any = None,
) -> MembershipResult:
    """Décide, pour chaque détection de chaque piste, si elle est dans le
    match — avec la source de la décision, image par image.

    Ordre des sources (ADR-006 § 6) : calibration → continuité de piste →
    modèle de perspective → stratégie C8 (`pitch_filter`) → pas de filtre.
    Hystérésis : il faut ENTER_EXIT_FRAMES images consécutives de même avis
    pour entrer ou sortir — une piste ne clignote pas sur une limite.
    """
    result = MembershipResult()
    polygon = vm.pitch_polygon_m

    # Passe 1 : les preuves de calibration nourrissent le modèle de
    # perspective (appris sur les images calibrées de CETTE vidéo).
    perspective = PerspectiveModel()
    learn: list[tuple[float, float]] = []
    for t in tracks:
        for frame, box in zip(t.frames, t.boxes):
            fc = calib.frames.get(frame)
            if fc is None or not fc.calibrated or fc.projection is None:
                continue
            feet = np.array([[(box[0] + box[2]) / 2.0, box[3]]])
            ground = fc.projection.image_to_ground(feet)[0]
            if np.all(np.isfinite(ground)) and polygon and \
                    _point_in_polygon_m(ground[0], ground[1], polygon, PITCH_MARGIN_M):
                learn.append((float(box[3]), float(box[3] - box[1])))
    perspective.fit(learn, height)

    # Passe 2 : état par piste avec hystérésis.
    for t in tracks:
        n = len(t.frames)
        in_match = [True] * n
        sources = ["none"] * n
        confs = [0.0] * n
        positions = np.full((n, 2), np.nan)
        state = True                # une piste naît « dans le match » : jamais
        proven: bool | None = None  # état PROUVÉ (calibration ou repli mesuré)
        opposing = 0                # d'exclusion sans preuve (dégradation gracieuse)
        proved_once = False
        for i, (frame, box) in enumerate(zip(t.frames, t.boxes)):
            feet = np.array([[(box[0] + box[2]) / 2.0, box[3]]])
            fc = calib.frames.get(frame)
            evidence: bool | None = None
            source = "none"
            conf = 0.0
            if fc is not None and fc.calibrated and fc.projection is not None and polygon:
                ground = fc.projection.image_to_ground(feet)[0]
                if np.all(np.isfinite(ground)):
                    positions[i] = ground
                    evidence = _point_in_polygon_m(ground[0], ground[1], polygon,
                                                   PITCH_MARGIN_M)
                    source = "calibration"
                    conf = fc.confidence
            if evidence is None and proven is not None:
                # Continuité : une piste reconnue dans le match y reste tant
                # qu'elle est suivie — et une piste prouvée dehors y reste.
                evidence, source, conf = proven, "track_continuity", 0.4
            if evidence is None and perspective.ready:
                small = perspective.too_small(float(box[3]), float(box[3] - box[1]))
                if small is not None:
                    evidence, source, conf = not small, "perspective_model", 0.35
            if evidence is None and pitch_filter is not None:
                verdict = pitch_filter(frame, box)
                if verdict is not None:
                    evidence, source, conf = bool(verdict), "pitch_strategy", 0.3
            if evidence is None:
                evidence = True  # pas de filtre : on garde, confiance basse
            else:
                proven = evidence
                if not proved_once:
                    # La PREMIÈRE preuve fixe l'état de naissance sans
                    # hystérésis : une piste prouvée dehors dès sa première
                    # image calibrée ne traverse jamais le match. L'hystérésis
                    # ne protège que les bascules ultérieures.
                    proved_once = True
                    state, opposing = bool(evidence), 0
            if evidence == state:
                opposing = 0
            else:
                opposing += 1
                if opposing >= ENTER_EXIT_FRAMES:
                    state, opposing = bool(evidence), 0
            in_match[i], sources[i], confs[i] = state, source, conf
            result.by_source[source] = result.by_source.get(source, 0) + 1
        result.in_match[t.track_id] = in_match
        result.sources[t.track_id] = sources
        result.confs[t.track_id] = confs
        result.positions_m[t.track_id] = positions
        for i, frame in enumerate(t.frames):
            if in_match[i]:
                result.per_frame_count[frame] = result.per_frame_count.get(frame, 0) + 1
    return result
