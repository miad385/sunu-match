"""Étape 2 — Géométrie : du pixel au mètre.

C'est le cœur mathématique du produit. Tant que l'homographie n'est pas juste et
stable, aucune distance, aucune vitesse et aucune heatmap n'a de sens.

Trois voies, de la meilleure à la dernière :
 1. points-clés du terrain détectés -> homographie RANSAC, lissée dans le temps ;
 2. quatre coins placés à la main par l'utilisateur (repli explicite) ;
 3. terrain sans aucune ligne : échelle estimée par la taille des joueurs.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

# Taille médiane d'un joueur adulte, en mètres. Utilisée uniquement par la voie 3.
# Valeur à ajuster par catégorie (jeunes) : c'est une hypothèse, pas une mesure.
DEFAULT_PLAYER_HEIGHT_M = 1.72


def pitch_template(length_m: float, width_m: float) -> dict[str, tuple[float, float]]:
    """Points caractéristiques du terrain, en mètres, repère (0,0) = coin haut gauche.

    Les proportions des surfaces sont bornées pour rester plausibles sur un
    terrain réduit : un 5v5 n'a pas une surface de réparation de 16,5 m.
    """
    L, W = float(length_m), float(width_m)
    box_d = min(16.5, L / 7.0)
    box_w = min(40.32, W * 0.6)
    goal_box_d = min(5.5, L / 20.0)
    goal_box_w = min(18.32, W * 0.3)
    circle_r = min(9.15, L / 10.0)
    return {
        "corner_tl": (0.0, 0.0),
        "corner_tr": (L, 0.0),
        "corner_br": (L, W),
        "corner_bl": (0.0, W),
        "mid_top": (L / 2, 0.0),
        "mid_bottom": (L / 2, W),
        "center": (L / 2, W / 2),
        "circle_top": (L / 2, W / 2 - circle_r),
        "circle_bottom": (L / 2, W / 2 + circle_r),
        "box_left_top": (box_d, (W - box_w) / 2),
        "box_left_bottom": (box_d, (W + box_w) / 2),
        "box_right_top": (L - box_d, (W - box_w) / 2),
        "box_right_bottom": (L - box_d, (W + box_w) / 2),
        "goal_left_top": (goal_box_d, (W - goal_box_w) / 2),
        "goal_left_bottom": (goal_box_d, (W + goal_box_w) / 2),
        "goal_right_top": (L - goal_box_d, (W - goal_box_w) / 2),
        "goal_right_bottom": (L - goal_box_d, (W + goal_box_w) / 2),
        "penalty_left": (min(11.0, L / 10.5), W / 2),
        "penalty_right": (L - min(11.0, L / 10.5), W / 2),
    }


@dataclass
class Homography:
    matrix: np.ndarray  # 3x3
    confidence: float
    method: str  # auto | manual | anthropometric
    inliers: int = 0

    def as_list(self) -> list[float]:
        return [float(x) for x in self.matrix.reshape(9)]


def homography_from_points(
    image_pts: np.ndarray,
    pitch_pts: np.ndarray,
    method: str = "auto",
) -> Homography | None:
    """Homographie image -> terrain (mètres), estimée par RANSAC.

    Quatre points suffisent en théorie ; on en exige six, car quatre points
    presque alignés donnent une matrice instable qui fait exploser les distances.
    """
    import cv2

    if len(image_pts) < 6 or len(image_pts) != len(pitch_pts):
        return None
    src = np.asarray(image_pts, dtype=np.float64).reshape(-1, 1, 2)
    dst = np.asarray(pitch_pts, dtype=np.float64).reshape(-1, 1, 2)
    H, mask = cv2.findHomography(src, dst, cv2.RANSAC, ransacReprojThreshold=4.0, maxIters=5000)
    if H is None:
        return None
    inliers = int(mask.sum()) if mask is not None else 0
    ratio = inliers / max(1, len(image_pts))
    # Confiance : part d'inliers, pénalisée quand il y a peu de points.
    conf = float(min(0.95, ratio * min(1.0, inliers / 10.0)))
    return Homography(matrix=H, confidence=round(conf, 2), method=method, inliers=inliers)


def project_to_pitch(H: np.ndarray, pts: np.ndarray) -> np.ndarray:
    """Projette des points image (N,2) vers le terrain en mètres (N,2)."""
    pts = np.asarray(pts, dtype=np.float64).reshape(-1, 2)
    ones = np.ones((len(pts), 1))
    hom = np.hstack([pts, ones]) @ np.asarray(H, dtype=np.float64).T
    w = hom[:, 2:3]
    # Un point à l'infini (w ~ 0) n'est pas projetable : on renvoie NaN plutôt
    # qu'une valeur absurde. NULL en base, « non mesurable » à l'écran.
    with np.errstate(divide="ignore", invalid="ignore"):
        out = hom[:, :2] / w
    out[np.abs(w).reshape(-1) < 1e-9] = np.nan
    return out


def smooth_homographies(matrices: list[np.ndarray], window: int = 5) -> list[np.ndarray]:
    """Lissage temporel des homographies.

    Un téléphone bouge en permanence : sans lissage, les trajectoires tremblent
    et les distances parcourues sont surestimées de plusieurs dizaines de
    pourcents. On lisse par médiane glissante sur les coefficients normalisés.
    """
    if not matrices:
        return []
    norm = [m / m[2, 2] if abs(m[2, 2]) > 1e-12 else m for m in matrices]
    stack = np.stack([m.reshape(9) for m in norm])
    out = np.empty_like(stack)
    half = max(1, window // 2)
    for i in range(len(stack)):
        lo, hi = max(0, i - half), min(len(stack), i + half + 1)
        out[i] = np.median(stack[lo:hi], axis=0)
    return [row.reshape(3, 3) for row in out]


def anthropometric_scale(
    boxes: np.ndarray,
    player_height_m: float = DEFAULT_PLAYER_HEIGHT_M,
) -> float | None:
    """Mètres par pixel estimés à partir de la taille apparente des joueurs.

    Voie de dernier recours, pour les terrains sans aucune ligne visible : on ne
    connaît pas la géométrie, mais on détecte des dizaines d'humains dont la
    taille médiane est connue statistiquement. La précision est faible et
    assumée ; elle fait passer de « impossible » à « indicatif ».

    boxes : tableau (N,4) de boîtes [x1, y1, x2, y2] en pixels.
    """
    boxes = np.asarray(boxes, dtype=np.float64).reshape(-1, 4)
    if len(boxes) < 5:
        return None
    heights = boxes[:, 3] - boxes[:, 1]
    heights = heights[heights > 4]
    if len(heights) < 5:
        return None
    # Médiane : robuste aux fausses détections (spectateurs, poteaux, sacs).
    median_px = float(np.median(heights))
    if median_px <= 0:
        return None
    return player_height_m / median_px


def smooth_track(points: np.ndarray, dt: float, process_var: float = 1.0, meas_var: float = 0.35) -> np.ndarray:
    """Filtre de Kalman à vitesse constante sur une trajectoire en mètres.

    Les trous (NaN) sont traversés par prédiction : un joueur caché deux
    secondes derrière un autre ne doit pas « téléporter ».
    """
    pts = np.asarray(points, dtype=np.float64).reshape(-1, 2)
    n = len(pts)
    if n == 0:
        return pts

    x = np.array([pts[0, 0] if np.isfinite(pts[0, 0]) else 0.0,
                  pts[0, 1] if np.isfinite(pts[0, 1]) else 0.0, 0.0, 0.0])
    P = np.eye(4) * 10.0
    F = np.array([[1, 0, dt, 0], [0, 1, 0, dt], [0, 0, 1, 0], [0, 0, 0, 1]], dtype=np.float64)
    Q = np.eye(4) * process_var * dt
    H = np.array([[1, 0, 0, 0], [0, 1, 0, 0]], dtype=np.float64)
    R = np.eye(2) * meas_var

    out = np.empty_like(pts)
    for i in range(n):
        x = F @ x
        P = F @ P @ F.T + Q
        z = pts[i]
        if np.all(np.isfinite(z)):
            y = z - H @ x
            S = H @ P @ H.T + R
            K = P @ H.T @ np.linalg.inv(S)
            x = x + K @ y
            P = (np.eye(4) - K @ H) @ P
        out[i] = x[:2]
    return out


@dataclass
class MovementStats:
    distance_m: float
    top_speed_kmh: float
    sprints: int
    confidence: float


def movement_stats(
    points_m: np.ndarray,
    dt: float,
    max_speed_ms: float = 10.2,
    sprint_threshold_ms: float = 5.5,
) -> MovementStats:
    """Distance, vitesse de pointe et sprints, avec rejet des aberrations.

    Un joueur amateur ne court pas à 45 km/h : tout déplacement impliquant plus
    de `max_speed_ms` est une erreur de suivi, pas une performance. On lisse la
    vitesse instantanée sur ~0,6 s pour éviter les pics sur une seule image.
    """
    pts = np.asarray(points_m, dtype=np.float64).reshape(-1, 2)
    if len(pts) < 2:
        return MovementStats(0.0, 0.0, 0, 0.0)

    deltas = np.diff(pts, axis=0)
    step = np.hypot(deltas[:, 0], deltas[:, 1])
    speed = step / dt
    valid = np.isfinite(speed) & (speed <= max_speed_ms)
    rejected = int(np.sum(np.isfinite(speed) & ~valid))

    distance = float(np.sum(step[valid]))
    valid_speeds = speed[valid]
    if len(valid_speeds):
        win = max(1, min(len(valid_speeds), round(0.6 / max(1e-3, dt))))
        if win > 1:
            kernel = np.ones(win, dtype=np.float64) / win
            top = float(np.max(np.convolve(valid_speeds, kernel, mode="valid")))
        else:
            top = float(np.max(valid_speeds))
    else:
        top = 0.0

    # Un sprint : au moins 1 seconde consécutive au-dessus du seuil.
    min_len = max(1, round(1.0 / dt))
    sprints, run = 0, 0
    for s, ok in zip(speed, valid):
        if ok and s >= sprint_threshold_ms:
            run += 1
            if run == min_len:
                sprints += 1
        else:
            run = 0

    ratio_ok = float(np.sum(valid)) / max(1, len(speed))
    conf = round(max(0.0, min(0.95, ratio_ok - 0.5 * (rejected / max(1, len(speed))))), 2)
    return MovementStats(
        distance_m=round(distance, 1),
        top_speed_kmh=round(top * 3.6, 1),
        sprints=sprints,
        confidence=conf,
    )
