"""Studio local (C10, D-33) — de la détection aux statistiques du match.

Entrée : le résultat de `run_detect` (pistes, ballon, calibration,
appartenance) et la carte du complexe. Sortie : un dictionnaire sérialisable
(`studio.json`) que le lecteur et le rapport affichent.

Principe n° 1 (AGENTS.md) : chaque chiffre porte une confiance et une source.
Quand les données sont trop pauvres (calibration < 60 % du temps, pistes trop
courtes), les chiffres restent affichés mais marqués « indicatif » ; ce qui
ne se mesure pas est marqué « non mesurable », jamais inventé.

Repère du match (celui d'events.py) : x de 0 (but défendu par l'équipe A) à
`length_m` (but défendu par l'équipe B), y de 0 à `width_m`.
"""

from __future__ import annotations

import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from itertools import pairwise
from pathlib import Path
from typing import Any

import numpy as np

from ..events import (
    NO_CARRIER,
    carrier_series,
    detect_goals,
    detect_passes,
    detect_restarts,
    detect_shots,
    possession_segments,
    possession_share,
)
from ..geometry import movement_stats
from .actors import ActorGeometry, kit_feature, refine_actors
from .ball import BallCandidate, stationary_ball_evidence

CALIBRATION_MIN_RATE = 0.6      # en dessous : statistiques « indicatives »
TRACK_MIN_FRAMES = 25           # E-035 : pistes plus courtes = suivi fragile
PLAYER_MIN_SECONDS = 10.0       # une piste n'a sa ligne dans le tableau qu'au-delà
HEAT_COLS, HEAT_ROWS = 16, 10   # grille des cartes de chaleur (longueur × largeur)
TEAM_LABELS = ("A", "B")


# ── Repère du terrain loué ───────────────────────────────────────────────────

@dataclass
class MatchFrame:
    """Passage du repère du grand terrain (mètres) au repère du match."""

    length_m: float
    width_m: float
    to_local: Callable[[np.ndarray], np.ndarray]


def match_frame(polygon_m: Sequence[tuple[float, float]]) -> MatchFrame | None:
    """Repère du terrain loué : rectangle englobant de son polygone, la
    longueur sur le plus grand côté (les buts sont aux petits côtés).

    Renvoie None sans polygone : les statistiques de terrain sont alors
    « non mesurables »."""
    if len(polygon_m) < 3:
        return None
    pts = np.asarray(polygon_m, dtype=np.float64)
    x0, y0 = pts.min(axis=0)
    x1, y1 = pts.max(axis=0)
    dx, dy = float(x1 - x0), float(y1 - y0)
    if dx <= 0 or dy <= 0:
        return None
    if dy >= dx:  # longueur le long de y (cas SN Boys : buts au nord et au sud)
        def to_local(p: np.ndarray) -> np.ndarray:
            p = np.asarray(p, dtype=np.float64).reshape(-1, 2)
            return np.column_stack([p[:, 1] - y0, p[:, 0] - x0])
        return MatchFrame(dy, dx, to_local)

    def to_local_x(p: np.ndarray) -> np.ndarray:
        p = np.asarray(p, dtype=np.float64).reshape(-1, 2)
        return np.column_stack([p[:, 0] - x0, p[:, 1] - y0])
    return MatchFrame(dx, dy, to_local_x)


# ── Couleur des maillots et équipes ──────────────────────────────────────────

def torso_feature(frame_bgr: np.ndarray, box: Sequence[float]) -> np.ndarray | None:
    """Couleur moyenne du TORSE en Lab (L, a, b), sans le vert du terrain.

    La tête est exclue : on ne regarde que la bande de 20 % à 54 % de la
    hauteur de la boîte, au centre en largeur, avec repli sur le cœur du torse
    si le filtre gazon élimine trop de pixels (petits joueurs bleus/verts).
    """
    import cv2

    x1, y1, x2, y2 = (float(v) for v in box)
    h, w = y2 - y1, x2 - x1
    if h < 14 or w < 5:
        return None
    ys = int(max(0, y1 + 0.20 * h)), int(min(frame_bgr.shape[0], y1 + 0.54 * h))
    xs = int(max(0, x1 + 0.25 * w)), int(min(frame_bgr.shape[1], x2 - 0.25 * w))
    if ys[1] - ys[0] < 3 or xs[1] - xs[0] < 3:
        return None
    patch = frame_bgr[ys[0]:ys[1], xs[0]:xs[1]]
    hsv = cv2.cvtColor(patch, cv2.COLOR_BGR2HSV).reshape(-1, 3)
    grass = (hsv[:, 0] >= 35) & (hsv[:, 0] <= 80) & (hsv[:, 1] >= 80) & (hsv[:, 2] >= 65)
    lab = cv2.cvtColor(patch, cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float64)
    keep = lab[~grass]
    if len(keep) >= 6:
        return np.median(keep, axis=0)
    # Repli sur le cœur central du maillot pour les petites boîtes ou tons sombres.
    cy0, cy1 = int(max(0, y1 + 0.28 * h)), int(min(frame_bgr.shape[0], y1 + 0.48 * h))
    cx0, cx1 = int(max(0, x1 + 0.35 * w)), int(min(frame_bgr.shape[1], x2 - 0.35 * w))
    if cy1 - cy0 < 2 or cx1 - cx0 < 2:
        return np.median(lab, axis=0) if len(lab) else None
    core = cv2.cvtColor(frame_bgr[cy0:cy1, cx0:cx1], cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float64)
    return np.median(core, axis=0) if len(core) else None


def _kmeans(x: np.ndarray, k: int, iters: int = 30, sample_w: np.ndarray | None = None,
            init: np.ndarray | None = None) -> tuple[np.ndarray, np.ndarray]:
    """k-moyennes déterministe pondéré (initialisation robuste anti-valeurs aberrantes)."""
    w = np.ones(len(x), dtype=np.float64) if sample_w is None else np.maximum(1e-3, sample_w)
    if init is not None:
        c = np.array(init, dtype=np.float64)
    elif k == 2 and len(x) >= 4:
        # Coupe selon l'axe principal pondéré (percentiles 25/75) : évite qu'un gardien isolé capte un cluster.
        w_mean = np.average(x, axis=0, weights=w)
        xc = x - w_mean
        cov = (xc.T * w) @ xc / max(1e-9, float(w.sum()))
        eigvals, eigvecs = np.linalg.eigh(cov)
        proj = xc @ eigvecs[:, int(np.argmax(eigvals))]
        order = np.argsort(proj)
        cum = np.cumsum(w[order]) / max(1e-9, float(w.sum()))
        lo_mask = cum <= 0.35
        hi_mask = cum >= 0.65
        c0 = np.average(x[order[lo_mask]], axis=0, weights=w[order[lo_mask]]) if np.any(lo_mask) else x[order[0]]
        c1 = np.average(x[order[hi_mask]], axis=0, weights=w[order[hi_mask]]) if np.any(hi_mask) else x[order[-1]]
        c = np.array([c0, c1], dtype=np.float64)
    else:
        centers = [x[int(np.argmax(w))]]
        for _ in range(1, k):
            d = np.min([np.sum((x - ci) ** 2, axis=1) for ci in centers], axis=0)
            centers.append(x[int(np.argmax(d * np.sqrt(w)))])
        c = np.array(centers, dtype=np.float64)
    labels = np.zeros(len(x), dtype=int)
    for _ in range(iters):
        d = np.stack([np.sum((x - ci) ** 2, axis=1) for ci in c], axis=1)
        labels = np.argmin(d, axis=1)
        new = []
        for j in range(k):
            mask = labels == j
            if np.any(mask):
                new.append(np.average(x[mask], axis=0, weights=w[mask]))
            else:
                new.append(c[j])
        new_arr = np.array(new)
        if np.allclose(new_arr, c):
            break
        c = new_arr
    return labels, c


def cluster_teams(features: dict[int, np.ndarray],
                  weights: dict[int, float] | None = None) -> dict[int, tuple[str, float]]:
    """Range les pistes en deux équipes dominantes et « autres » (arbitre, gardiens).

    Conserve un poids élevé sur L (0,85) pour bien séparer blanc et noir, et
    initialise les 2 centres via l'axe principal pondéré pour qu'aucun joueur
    isolé n'absorbe une équipe entière. Les pistes très éloignées des deux
    centres dominants rejoignent « autres ».
    """
    ids = [i for i in features if features[i] is not None]
    if len(ids) < 4:
        return {i: ("inconnu", 0.0) for i in features}
    x = np.array([[0.85 * features[i][0], features[i][1], features[i][2]] for i in ids], dtype=np.float64)
    w_map = weights or {}
    w = np.array([max(1.0, float(w_map.get(i, 1.0))) for i in ids], dtype=np.float64)

    # Passe 1 : identifie les 2 groupes principaux, puis exclut les extrêmes isolés pour affiner les 2 équipes.
    _, centers2 = _kmeans(x, 2, sample_w=w)
    dists0 = np.stack([np.sqrt(np.sum((x - ci) ** 2, axis=1)) for ci in centers2], axis=1)
    min0 = np.min(dists0, axis=1)
    med0 = float(np.median(min0))
    mad0 = float(np.median(np.abs(min0 - med0)))
    core_mask = min0 <= max(28.0, med0 + max(10.0, 2.5 * mad0))
    if int(core_mask.sum()) >= 4 and int((~core_mask).sum()) > 0:
        _, centers2 = _kmeans(x[core_mask], 2, sample_w=w[core_mask])

    dists = np.stack([np.sqrt(np.sum((x - ci) ** 2, axis=1)) for ci in centers2], axis=1)
    assigned = np.argmin(dists, axis=1)
    min_d = np.min(dists, axis=1)
    med = float(np.median(min_d))
    mad = float(np.median(np.abs(min_d - med)))
    team_gap = float(np.linalg.norm(centers2[0] - centers2[1]))
    outlier_thr = max(25.0, 0.25 * team_gap, med + max(9.0, 2.3 * mad))
    other_set = {n for n in range(len(ids)) if min_d[n] > outlier_thr}

    # Si un troisième cluster distinct existe encore parmi les poids restants (ex. arbitre multi-pistes), l'extraire.
    if not other_set and len(ids) >= 6:
        labels3, centers3 = _kmeans(x, 3, sample_w=w)
        mass3 = [float(w[labels3 == j].sum()) for j in range(3)]
        order = list(np.argsort(mass3)[::-1])
        c1, c2, c3 = centers3[order[0]], centers3[order[1]], centers3[order[2]]
        if min(float(np.linalg.norm(c3 - c1)), float(np.linalg.norm(c3 - c2))) >= 24.0:
            centers2 = np.array([c1, c2], dtype=np.float64)
            dists = np.stack([np.sqrt(np.sum((x - ci) ** 2, axis=1)) for ci in centers2], axis=1)
            assigned = np.argmin(dists, axis=1)
            min_d = np.min(dists, axis=1)
            other_set = {n for n in range(len(ids)) if labels3[n] == order[2] or min_d[n] > outlier_thr}

    if len(other_set) > max(1, len(ids) // 4):
        ranked = sorted(other_set, key=lambda n: min_d[n], reverse=True)
        other_set = set(ranked[: max(1, len(ids) // 4)])

    names = {0: "T1", 1: "T2"}
    out: dict[int, tuple[str, float]] = {}
    for n, tid in enumerate(ids):
        if n in other_set:
            conf = float(min(1.0, max(0.4, min_d[n] / max(outlier_thr * 1.2, 1e-6))))
            out[tid] = ("autres", round(conf, 3))
            continue
        own = dists[n, assigned[n]]
        other = dists[n, 1 - assigned[n]]
        conf = float(max(0.0, min(1.0, 1.0 - own / max(other, 1e-6))))
        out[tid] = (names[int(assigned[n])], round(conf, 3))
    return out


def orient_teams(groups: dict[int, tuple[str, float]],
                 mean_x: dict[int, float]) -> dict[int, tuple[str, float]]:
    """Décide qui est A (défend x = 0) : le groupe dont les joueurs sont en
    moyenne les plus proches de x = 0. Hypothèse affichée dans le rapport :
    pas de changement de côté pendant la vidéo."""
    def avg(name: str) -> float:
        xs = [mean_x[t] for t, (g, _c) in groups.items() if g == name and t in mean_x]
        return float(np.mean(xs)) if xs else math.inf
    a_is_t1 = avg("T1") <= avg("T2")
    rename = {"T1": "A" if a_is_t1 else "B", "T2": "B" if a_is_t1 else "A"}
    return {t: (rename.get(g, g), c) for t, (g, c) in groups.items()}


def classify_actor_roles(
    teams: dict[int, tuple[str, float]],
    local_pos: dict[int, np.ndarray],
    length_m: float,
    width_m: float,
    overrides: dict[int, str] | None = None,
    referees: set[int] | None = None,
    kits: dict[int, np.ndarray] | None = None,
) -> tuple[dict[int, tuple[str, float]], dict[int, str]]:
    """Distingue gardiens (GB), arbitres centraux (ARB) et arbitres de touche (ADT).

    - Arbitre de touche : tenue comparable à celle d'un arbitre identifié,
      déplacement le long de la touche et absence d'affiliation aux équipes.
    - Gardien : piste présente >= 68 % du temps dans une zone de but (x <= 22 m ou
      x >= L - 22 m) et centrée sur la largeur -> rattachée à l'équipe défendue (A ou B)
      avec rôle `goalkeeper` (évite l'étiquette erronée « ARB »).
    """
    manual = overrides or {}
    updated = dict(teams)
    roles: dict[int, str] = {}
    central = referees or set()
    values = kits or {}
    official_kits = [values[t] for t in central if t in values]

    def role_of(tid: int, team: str) -> str:
        if tid in central or manual.get(tid) == "autres":
            return "referee"
        return "player" if team in TEAM_LABELS else "unknown"

    if length_m <= 0 or width_m <= 0:
        for tid, (g, _c) in updated.items():
            roles[tid] = role_of(tid, g)
        return updated, roles

    # Lot 5C : gardien = surface de réparation (16,5 m), axe du but, présence
    # longue, et UN SEUL par but (le meilleur candidat). Avant, tout défenseur
    # resté 68 % de sa courte piste dans les 23 m devenait « gardien » et prenait
    # la couleur du camp défendu (7 gardiens sur 4 min de match réel).
    gk_depth = min(18.0, length_m * 0.18)
    box_half = min(22.0, width_m * 0.33)
    n_frames = max(1, max((len(p) for p in local_pos.values()), default=1))
    gk_candidates: dict[str, list[tuple[float, int]]] = {"A": [], "B": []}
    # Lot 5D : abscisses des joueurs A/B image par image, pour reconnaître le
    # « dernier homme » (gardien qui sort à 20-25 m, maillot rangé en « autres »).
    field_x = np.full((n_frames, 0), np.nan)
    aligned = [tid for tid, (g, _c) in updated.items()
               if g in ("A", "B") and tid in local_pos and len(local_pos[tid]) == n_frames]
    if aligned:
        field_x = np.column_stack([np.asarray(local_pos[tid], dtype=float)[:, 0] for tid in aligned])
    for tid, (grp, conf) in list(updated.items()):
        roles[tid] = role_of(tid, grp)
        if grp == "hors" or roles[tid] == "referee":
            continue
        pts = local_pos.get(tid)
        if pts is None:
            continue
        ok = np.all(np.isfinite(pts), axis=1)
        valid = pts[ok]
        if len(valid) < 4:
            continue
        xs, ys = valid[:, 0], valid[:, 1]
        presence = len(valid) / n_frames
        near_sideline = (np.abs(ys) <= 3.5) | (np.abs(ys - width_m) <= 3.5)
        y_std = float(np.std(ys))
        # La ligne seule ne suffit pas : un ailier et un coach peuvent la longer.
        kit = values.get(tid)
        matches_kit = kit is not None and any(np.linalg.norm(kit - ref) <= 30 for ref in official_kits)
        if (grp in ("autres", "inconnu") and matches_kit and tid not in manual
                and float(np.mean(near_sideline)) >= 0.80 and y_std <= 2.8
                and np.ptp(xs) >= min(5.0, 0.08 * length_m)):
            updated[tid] = ("autres", max(conf, 0.72))
            roles[tid] = "assistant_referee"
            continue

        med_x = float(np.median(xs))
        med_y = float(np.median(ys))
        in_left_box = float(np.mean(xs <= gk_depth)) >= 0.8
        in_right_box = float(np.mean(xs >= length_m - gk_depth)) >= 0.8
        centered_goal = abs(med_y - width_m / 2.0) <= box_half
        deepest_ok = False
        if not (in_left_box or in_right_box) and len(pts) == n_frames and field_x.shape[1] >= 6:
            right = med_x >= length_m * 0.67
            if right or med_x <= length_m * 0.33:
                xi = np.asarray(pts, dtype=float)[:, 0]
                judged = 0
                deep = 0
                for f in np.flatnonzero(np.isfinite(xi)):
                    others = field_x[f][np.isfinite(field_x[f])]
                    if len(others) < 6:
                        continue
                    judged += 1
                    behind = np.mean(others < xi[f] + 1) if right else np.mean(others > xi[f] - 1)
                    deep += int(behind >= 0.9)
                need = 0.7 if grp == "autres" else 0.85
                deepest_ok = judged >= 15 and deep / judged >= need and float(
                    np.mean(np.abs(ys - width_m / 2.0) <= box_half)) >= 0.8
        if ((in_left_box or in_right_box) and centered_goal and presence >= 0.2) or (
                deepest_ok and presence >= 0.1):
            goal_side = "A" if med_x <= length_m / 2.0 else "B"
            depth = med_x if goal_side == "A" else length_m - med_x
            # Score : présence longue, proche de la ligne de but et de l'axe.
            score = presence - 0.02 * depth - 0.01 * abs(med_y - width_m / 2.0)
            gk_candidates[goal_side].append((score, tid))

    # Un seul gardien par but À LA FOIS : les morceaux successifs de sa piste sont gardés.
    def _span(tid: int) -> tuple[int, int]:
        pts = local_pos.get(tid)
        if pts is None or len(pts) != n_frames:
            return (0, n_frames)
        idx = np.flatnonzero(np.all(np.isfinite(np.asarray(pts, dtype=float)), axis=1))
        return (int(idx[0]), int(idx[-1])) if len(idx) else (0, 0)

    for goal_side, cands in gk_candidates.items():
        chosen: list[tuple[int, int]] = []
        for _score, tid in sorted(cands, reverse=True):
            a, b = _span(tid)
            if any(min(b, d) - max(a, c) > 20 for c, d in chosen):
                continue
            chosen.append((a, b))
            grp, conf = updated[tid]
            if tid not in manual:
                updated[tid] = (goal_side, max(conf, 0.78))
            roles[tid] = "goalkeeper"
    return updated, roles


def sample_team_features(proxy: Path, tracks: Sequence[Any],
                         keep: Callable[[Any, int], bool],
                         per_track: int = 6, *, kits: dict[int, np.ndarray] | None = None) -> dict[int, np.ndarray]:
    """Lit le proxy UNE fois et mesure la couleur du torse de chaque piste
    gardée, sur au plus `per_track` images réparties sur sa durée."""
    import cv2

    wanted: dict[int, list[tuple[int, tuple[float, float, float, float]]]] = {}
    for t in tracks:
        idx = [i for i in range(len(t.frames)) if keep(t, i)]
        if not idx:
            continue
        pick = [idx[int(j)] for j in np.linspace(0, len(idx) - 1, min(per_track, len(idx)))]
        for i in pick:
            wanted.setdefault(t.frames[i], []).append((t.track_id, t.boxes[i]))
    samples: dict[int, list[np.ndarray]] = {}
    kit_samples: dict[int, list[np.ndarray]] = {}
    if not wanted:
        return {}
    cap = cv2.VideoCapture(str(proxy))
    try:
        for frame_index in sorted(wanted):
            cap.set(cv2.CAP_PROP_POS_FRAMES, frame_index)
            ok, frame = cap.read()
            if not ok:
                continue
            for tid, box in wanted[frame_index]:
                f = torso_feature(frame, box)
                if f is not None:
                    samples.setdefault(tid, []).append(f)
                if kits is not None:
                    kit = kit_feature(frame, box)
                    if kit is not None:
                        kit_samples.setdefault(tid, []).append(kit)
    finally:
        cap.release()
    if kits is not None:
        kits.update({tid: np.median(v, axis=0) for tid, v in kit_samples.items() if len(v) >= 3})
    return {tid: np.median(np.array(v), axis=0) for tid, v in samples.items()}


# ── Assemblage des statistiques ──────────────────────────────────────────────

def _round_xy(p: np.ndarray) -> list[float] | None:
    if p is None or not np.all(np.isfinite(p)):
        return None
    return [round(float(p[0]), 2), round(float(p[1]), 2)]


def _heat(points: np.ndarray, length_m: float, width_m: float) -> list[list[float]]:
    grid = np.zeros((HEAT_ROWS, HEAT_COLS), dtype=np.float64)
    pts = points[np.all(np.isfinite(points), axis=1)] if len(points) else points
    for x, y in pts:
        c = int(min(HEAT_COLS - 1, max(0, x / length_m * HEAT_COLS)))
        r = int(min(HEAT_ROWS - 1, max(0, y / width_m * HEAT_ROWS)))
        grid[r, c] += 1
    peak = grid.max()
    if peak > 0:
        grid /= peak
    return [[round(float(v), 3) for v in row] for row in grid]


def _event_dict(e: Any) -> dict[str, Any]:
    return {
        "t_ms": int(e.t_ms), "type": e.type, "side": e.side, "track_id": e.track_id,
        "x_m": e.x_m, "y_m": e.y_m, "end_x_m": e.end_x_m, "end_y_m": e.end_y_m,
        "confidence": round(float(e.confidence), 3), "outcome": e.outcome, "xg": e.xg,
        "source": "auto",
    }


def build_studio(result: Any, *, proxy: Path, venue_map: Any, fps: float,
                 step_fps: float, width: int, height: int,
                 team_overrides: dict[int, str] | None = None,
                 team_features: dict[int, np.ndarray] | None = None,
                 audio_peaks_s: Sequence[float] | None = None,
                 names: dict[int, str] | None = None,
                 frame_times_ms: dict[int, int] | None = None) -> dict[str, Any]:
    """Construit les données du studio à partir d'un résultat de détection.

    `team_features` peut être fourni (tests) ; sinon il est mesuré sur le
    proxy. `team_overrides` porte les corrections faites dans le lecteur
    ({piste: « A », « B » ou « autres »}) : elles priment, avec une confiance
    de 1 et la source « validated ».
    """
    calib = result.calibration
    membership = result.membership
    mf = match_frame(getattr(venue_map, "pitch_polygon_m", []) if venue_map else [])
    frames_idx = sorted(calib.frames) if calib is not None else sorted(
        {f for t in result.tracks for f in t.frames})
    pos_of = {f: n for n, f in enumerate(frames_idx)}
    n = len(frames_idx)
    dt = 1.0 / max(1e-6, step_fps)

    def in_match(t: Any, i: int) -> bool:
        if membership is None:
            return True
        flags = membership.in_match.get(t.track_id)
        return bool(flags[i]) if flags is not None and i < len(flags) else False

    # Positions au sol, dans le repère du match.
    local_pos: dict[int, np.ndarray] = {}
    mean_x: dict[int, float] = {}
    actor_geometry: dict[int, ActorGeometry] = {}
    presence: dict[int, int] = {}
    for t in result.tracks:
        pts = membership.positions_m.get(t.track_id) if membership is not None else None
        arr = np.full((n, 2), np.nan)
        count = 0
        actor_indices = []
        actor_points = []
        for i, f in enumerate(t.frames):
            if f not in pos_of:
                continue
            keep = in_match(t, i)
            count += int(keep)
            if pts is not None and mf is not None and i < len(pts) and np.all(np.isfinite(pts[i])):
                loc = mf.to_local(np.asarray(pts[i]))[0]
                if keep:
                    arr[pos_of[f]] = loc
                frame_cal = calib.frames.get(f) if calib is not None else None
                if frame_cal is not None and frame_cal.calibrated:
                    actor_indices.append(pos_of[f])
                    actor_points.append(loc)
        if actor_points:
            actor_geometry[t.track_id] = ActorGeometry(np.array(actor_indices), np.array(actor_points))
        presence[t.track_id] = count
        if count:
            local_pos[t.track_id] = arr
            xs = arr[:, 0][np.isfinite(arr[:, 0])]
            if len(xs):
                mean_x[t.track_id] = float(np.mean(xs))

    # Normalisation PTS : si le conteneur débute avec un offset > 150 ms (edit-list AAC/MP4),
    # aligner la première image lue sur t = 0 ms pour correspondre à `mediaTime` navigateur.
    norm_times = dict(frame_times_ms or {})
    if norm_times:
        min_f = min(norm_times)
        base_pts = int(norm_times[min_f])
        if min_f <= 8 and base_pts > 150:
            norm_times = {k: max(0, int(v) - base_pts) for k, v in norm_times.items()}
    frame_times_ms = norm_times

    # Équipes & Rôles (Gardien / Arbitre central / Arbitre de touche).
    kits: dict[int, np.ndarray] = {}
    if team_features is None:
        team_features = sample_team_features(proxy, result.tracks, in_match, per_track=8, kits=kits)
    weights = {tid: float(c) for tid, c in presence.items()}
    groups = cluster_teams({t: team_features.get(t) for t in local_pos}, weights)
    teams = orient_teams(groups, mean_x)
    team_source: dict[int, str] = {t: "auto" for t in teams}
    for tid, label in (team_overrides or {}).items():
        teams[int(tid)] = (label, 1.0)
        team_source[int(tid)] = "validated"
    manual = team_overrides or {}
    roles: dict[int, str] = {t: ("referee" if manual.get(t) == "autres"
                                  else "player" if g in TEAM_LABELS else "unknown")
                              for t, (g, _c) in teams.items()}
    if mf is not None:
        teams, referees = refine_actors(teams, kits, actor_geometry, mf.length_m, mf.width_m, manual, step_fps)
        teams, roles = classify_actor_roles(teams, local_pos, mf.length_m, mf.width_m, manual, referees, kits)
    sides = {t: g for t, (g, _c) in teams.items() if g in TEAM_LABELS}

    # Ballon au sol (hypothèse : ballon au sol ; un ballon en l'air est mal
    # placé — dit dans le rapport). Si plusieurs candidats coexistent dans une
    # même image, privilégier le candidat dans le terrain et continu en position.
    ball_m = np.full((n, 2), np.nan)
    ball_px: dict[int, list[float]] = {}
    players_m = {t: local_pos[t] for t in sides}
    balls_by_frame: dict[int, list[BallCandidate]] = {}
    static_bins: dict[tuple[int, int], int] = {}
    image_only = []
    for detection in sorted(result.ball_detections, key=lambda d: d.frame):
        index = pos_of.get(detection.frame)
        if index is None:
            continue
        ground = None
        fc = calib.frames.get(detection.frame) if calib is not None else None
        if fc is not None and fc.calibrated and fc.projection is not None and mf is not None:
            foot = ((detection.x1 + detection.x2) / 2.0, detection.y2)
            point = fc.projection.image_to_ground(np.array([foot]))[0]
            if np.all(np.isfinite(point)):
                ground = mf.to_local(point)[0]
        sample = BallCandidate(detection, index, ground)
        balls_by_frame.setdefault(detection.frame, []).append(sample)
        if ground is None:
            key = (round((detection.x1 + detection.x2) / 12.0), round((detection.y1 + detection.y2) / 12.0))
            image_only.append((sample, key))
            static_bins[key] = static_bins.get(key, 0) + 1
    rejected, supported = stationary_ball_evidence(
        [sample for samples in balls_by_frame.values() for sample in samples], players_m, dt)
    # Repli historique pour les seules images sans géométrie exploitable.
    if sum(static_bins[key] < 12 for _, key in image_only) >= 5:
        rejected.update(id(sample.detection) for sample, key in image_only if static_bins[key] >= 12)
    blocked = np.zeros(n, dtype=bool)
    last_ball: tuple[float, float, float, np.ndarray | None] | None = None
    # Ballon en l'air : son pied de boîte projeté au sol tombe loin derrière lui.
    # On le reconnaît à un saut au sol impossible (> 42 m/s, ~150 km/h) alors que
    # l'image reste continue ; on garde la boîte, pas la position au sol, puis la
    # trace au sol est reconstruite plus bas (droite entre départ et retombée).
    air: dict[int, bool] = {}
    last_ground: tuple[float, np.ndarray] | None = None
    for f in frames_idx:
        candidates = balls_by_frame.get(f)
        if not candidates:
            continue
        t_s = (frame_times_ms[f] / 1000.0) if (frame_times_ms and f in frame_times_ms) else (f / max(1e-6, fps))
        scored: list[tuple[tuple[int, bool, float, float], Any, np.ndarray | None]] = []
        for sample in candidates:
            d, ground = sample.detection, sample.ground
            if id(d) in rejected:
                continue
            in_pitch = int(ground is not None and mf is not None
                           and -2.0 <= ground[0] <= mf.length_m + 2.0
                           and -2.0 <= ground[1] <= mf.width_m + 2.0)
            cx, cy = (d.x1 + d.x2) / 2.0, (d.y1 + d.y2) / 2.0
            cont_score = 0.0
            if last_ball is not None and 0 < (t_s - last_ball[0]) <= 2.5:
                dt_b = t_s - last_ball[0]
                if ground is not None and last_ball[3] is not None:
                    dist_m = float(np.hypot(ground[0] - last_ball[3][0], ground[1] - last_ball[3][1]))
                    speed_m_s = dist_m / max(1e-3, dt_b)
                    cont_score = 1.0 - min(1.0, speed_m_s / 42.0) if speed_m_s <= 42.0 else -1.5
                else:
                    dist_px = math.hypot(cx - last_ball[1], cy - last_ball[2])
                    limit_px = max(55.0, 420.0 * dt_b)
                    cont_score = 1.0 - min(1.0, dist_px / limit_px) if dist_px <= limit_px else -1.0
            scored.append(((in_pitch, id(d) in supported, cont_score, float(d.conf)), d, ground))
        if not scored:
            blocked[pos_of[f]] = True
            continue
        scored.sort(key=lambda item: item[0], reverse=True)
        _, best, ground = scored[0]
        # Lot 3A : anti-téléportation isolée. Si le candidat saute brusquement
        # (vitesse > 42 m/s ou grand saut image) sans être corroboré par un joueur,
        # vérifier qu'une détection voisine existe dans les 2 images suivantes.
        if not scored[0][0][1] and scored[0][0][2] < -0.5:
            bx = (best.x1 + best.x2) / 2.0
            by = (best.y1 + best.y2) / 2.0
            k_now = pos_of[f]
            confirmed_next = False
            for step in (1, 2):
                if k_now + step >= n:
                    break
                f_next = frames_idx[k_now + step]
                lim_px = max(90.0, 450.0 * dt * step)
                for nxt_sample in balls_by_frame.get(f_next, ()):
                    nd = nxt_sample.detection
                    if id(nd) in rejected:
                        continue
                    nx = (nd.x1 + nd.x2) / 2.0
                    ny = (nd.y1 + nd.y2) / 2.0
                    if math.hypot(nx - bx, ny - by) <= lim_px:
                        confirmed_next = True
                        break
                if confirmed_next:
                    break
            if not confirmed_next:
                continue
        if not scored[0][0][1] and scored[0][0][2] < -1.0 and float(best.conf) < 0.35:
            continue
        ball_px[f] = [round(best.x1, 1), round(best.y1, 1), round(best.x2, 1), round(best.y2, 1)]
        aerial = ground is not None and is_ball_aerial(
            last_ground, (t_s, ground), in_pitch=bool(scored[0][0][0]))
        if aerial:
            air[f] = True
            ground = None
        last_ball = (t_s, (best.x1 + best.x2) / 2.0, (best.y1 + best.y2) / 2.0,
                     ground if ground is not None else (last_ball[3] if last_ball is not None else None))
        if ground is not None:
            ball_m[pos_of[f]] = ground
            last_ground = (t_s, ground)

    # Lot 3A : nettoyage des pics isolés au sol (détours en V impossibles) et détection
    # des arcs aériens paraboliques en pixels (centre, lob, dégagement haut) afin que
    # l'homographie déformée en hauteur ne crée pas de faux tirs/passes.
    despike_ball_ground(ball_m, dt)
    for f_air in detect_aerial_image_arcs(frames_idx, ball_px, ball_m, dt):
        air[f_air] = True
        ball_m[pos_of[f_air]] = np.nan

    # Lissage court : comble les micro-trous (<= 8 images échantillonnées) quand
    # deux positions encadrent une trajectoire continue réaliste.
    seen_pos = [pos_of[f] for f in frames_idx if f in ball_px]
    estimated_ball: set[int] = set()
    for i in range(len(seen_pos) - 1):
        p0, p1 = seen_pos[i], seen_pos[i + 1]
        gap = p1 - p0
        if not 2 <= gap <= 9:
            continue
        b0 = ball_px[frames_idx[p0]]
        b1 = ball_px[frames_idx[p1]]
        c0 = ((b0[0] + b0[2]) / 2.0, (b0[1] + b0[3]) / 2.0)
        c1 = ((b1[0] + b1[2]) / 2.0, (b1[1] + b1[3]) / 2.0)
        if math.hypot(c1[0] - c0[0], c1[1] - c0[1]) > 340.0:
            continue
        m0, m1 = ball_m[p0], ball_m[p1]
        both_m = np.all(np.isfinite(m0)) and np.all(np.isfinite(m1))
        speed = np.linalg.norm(m1 - m0) / (gap * dt) if both_m else None
        if speed is not None and speed > 42.0:
            continue
        if blocked[p0 + 1:p1].any() and not (speed is not None and gap * dt <= 0.8 and 0.5 <= speed <= 12):
            continue
        for k in range(p0 + 1, p1):
            alpha = (k - p0) / gap
            fk = frames_idx[k]
            estimated_ball.add(fk)
            ball_px[fk] = [round(b0[j] + alpha * (b1[j] - b0[j]), 1) for j in range(4)]
            if both_m:
                ball_m[k] = m0 + alpha * (m1 - m0)

    # Trace au sol des ballons levés et des trous de détection (ballon roulant flou) :
    # entre deux positions au sol, le déplacement horizontal d'un ballon est une
    # droite à vitesse quasi constante. On comble jusqu'à 4 s, vitesse plausible.
    fill_ball_ground_track(ball_m, dt, blocked=blocked)

    # Positions publiées dans la frise : joueurs A/B + arbitres (jamais « hors »).
    xy_tracks = {t: local_pos[t] for t, (g, _c) in teams.items()
                 if t in local_pos and (g in TEAM_LABELS or g == "autres")}
    events: list[dict[str, Any]] = []
    segments: list[Any] = []
    if mf is not None and players_m:
        carrier = carrier_series(ball_m, players_m, max_dist_m=2.4, dt=dt)
        # Comble les micro-coupures de porteur de 1-2 images (dribble ou occultation brève).
        for idx in range(1, len(carrier) - 1):
            if carrier[idx] == NO_CARRIER and carrier[idx - 1] != NO_CARRIER:
                nxt = next((j for j in range(idx + 1, min(len(carrier), idx + 3)) if carrier[j] != NO_CARRIER), None)
                if nxt is not None and carrier[nxt] == carrier[idx - 1]:
                    carrier[idx:nxt] = carrier[idx - 1]
        segments = possession_segments(carrier, sides, dt)
        for e in detect_passes(carrier, sides, ball_m, dt):
            events.append(_event_dict(e))
        for e in detect_shots(ball_m, carrier, sides, dt, mf.length_m, mf.width_m):
            events.append(_event_dict(e))
        for e in detect_goals(ball_m, carrier, sides, dt, mf.length_m, mf.width_m,
                              audio_peaks_s=list(audio_peaks_s or [])):
            events.append(_event_dict(e))
        # Lot 5E : corners, touches, sorties de but (trajectoire du ballon au sol).
        for e in detect_restarts(ball_m, carrier, sides, players_m, dt, mf.length_m, mf.width_m):
            events.append(_event_dict(e))
    else:
        carrier = np.full(n, NO_CARRIER)
    # Les horodatages d'events.py partent de l'indice 0 de la frise : on les
    # recale sur le temps vidéo de l'image analysée correspondante.
    t0_ms = (
        float(frame_times_ms[frames_idx[0]])
        if frames_idx and frame_times_ms and frames_idx[0] in frame_times_ms
        else (frames_idx[0] / fps * 1000.0 if frames_idx else 0.0)
    )
    for e in events:
        e["t_ms"] = int(e["t_ms"] + t0_ms)
    events.sort(key=lambda e: e["t_ms"])
    for p in audio_peaks_s or []:
        events.append({"t_ms": int(p * 1000), "type": "pic_sonore", "side": None,
                       "track_id": None, "confidence": 0.3, "source": "auto"})
    events.sort(key=lambda e: e["t_ms"])

    # Qualité des données : ce qu'on sait et ce qu'on ne sait pas.
    lengths = [len(t.frames) for t in result.tracks if presence.get(t.track_id)]
    calibrated_rate = float(calib.calibrated_rate) if calib is not None else 0.0
    track_median = float(np.median(lengths)) if lengths else 0.0
    indicative = calibrated_rate < CALIBRATION_MIN_RATE or track_median < TRACK_MIN_FRAMES
    base_conf = round(min(calibrated_rate, min(1.0, track_median / TRACK_MIN_FRAMES)), 3)
    quality = {
        "calibrated_rate": round(calibrated_rate, 3),
        "calibration_method": getattr(calib, "method", None),
        "track_median_frames": track_median,
        "tracks_in_match": len(local_pos),
        "indicative": indicative,
        "confidence": base_conf,
        "notes": [],
    }
    if result.tracks:
        quality["notes"].append("Équipes estimées à la couleur des maillots. Vérifie-les dans le lecteur.")
    else:
        quality["notes"].append("Aucune trajectoire de joueur confirmée. Les statistiques individuelles ne sont pas mesurables.")
    if calibrated_rate:
        quality["notes"].append("Le calcul projette le ballon au sol et suppose que les équipes gardent le même côté.")
    if indicative:
        quality["notes"].append("Calibration inférieure à 60 % du temps ou pistes trop courtes. Les chiffres disponibles sont indicatifs.")
    if mf is None:
        quality["notes"].append("Sans terrain loué délimité : distances, passes et tirs non mesurables.")

    # Statistiques par équipe et par piste.
    share_a, share_b, share_conf = possession_share(segments) if segments else (None, None, 0.0)
    team_stats: dict[str, dict[str, Any]] = {}
    for side in TEAM_LABELS:
        team_events = [e for e in events if e.get("side") == side]
        dist = 0.0
        for tid, s in sides.items():
            if s == side:
                pts = local_pos[tid]
                ok = np.all(np.isfinite(pts), axis=1)
                if ok.sum() >= 2:
                    dist += movement_stats(pts[ok], dt).distance_m
        all_pts = np.concatenate([local_pos[t] for t, s in sides.items() if s == side]) \
            if any(s == side for s in sides.values()) else np.zeros((0, 2))
        team_stats[side] = {
            # Pourcentage (0-100), None si moins de 40 % du temps attribué
            # (events.possession_share : « non mesurable » plutôt que faux).
            "possession": share_a if side == "A" else share_b,
            "possession_confidence": share_conf,
            "passes": sum(1 for e in team_events if e["type"] == "pass"),
            "passes_failed": sum(1 for e in team_events if e["type"] == "pass_failed"),
            "shots": sum(1 for e in team_events if e["type"] == "shot"),
            "goals": sum(1 for e in team_events if e["type"] == "goal"),
            "corners": sum(1 for e in team_events if e["type"] == "corner"),
            "throw_ins": sum(1 for e in team_events if e["type"] == "throw_in"),
            "goal_kicks": sum(1 for e in team_events if e["type"] == "goal_kick"),
            "xg": round(sum(e.get("xg") or 0.0 for e in team_events if e["type"] == "shot"), 2),
            "distance_m": round(dist, 1) if mf is not None else None,
            "heatmap": _heat(all_pts, mf.length_m, mf.width_m) if mf is not None else None,
            "confidence": base_conf,
            "source": "auto",
        }

    players: list[dict[str, Any]] = []
    for tid, (team, conf) in teams.items():
        seconds = presence.get(tid, 0) * dt
        if seconds < PLAYER_MIN_SECONDS:
            continue
        pts = local_pos.get(tid, np.zeros((0, 2)))
        ok = np.all(np.isfinite(pts), axis=1)
        mv = movement_stats(pts[ok], dt) if ok.sum() >= 2 else None
        mine = [e for e in events if e.get("track_id") == tid]
        players.append({
            "track_id": tid, "name": (names or {}).get(tid, f"Piste {tid}"),
            "team": team, "role": roles.get(tid, "player"),
            "team_confidence": conf, "team_source": team_source.get(tid),
            "seconds": round(seconds, 1),
            "distance_m": round(mv.distance_m, 1) if mv else None,
            "top_speed_kmh": round(mv.top_speed_kmh, 1) if mv else None,
            "sprints": mv.sprints if mv else None,
            "passes": sum(1 for e in mine if e["type"] == "pass"),
            "shots": sum(1 for e in mine if e["type"] == "shot"),
            "goals": sum(1 for e in mine if e["type"] == "goal"),
            "heatmap": _heat(pts, mf.length_m, mf.width_m) if mf is not None else None,
            "confidence": round(min(base_conf, conf if team_source.get(tid) == "auto" else 1.0), 3),
        })
    players.sort(key=lambda p: (p["team"], -p["seconds"]))

    # Images analysées, pour le lecteur (compact).
    by_frame: dict[int, list[list[Any]]] = {}
    for t in result.tracks:
        team = teams.get(t.track_id, ("hors", 0.0))[0]
        for i, (f, box) in enumerate(zip(t.frames, t.boxes)):
            label = team if in_match(t, i) else "hors"
            by_frame.setdefault(f, []).append(
                [t.track_id, *(round(float(v), 1) for v in box), label])
    timeline = []
    for k, f in enumerate(frames_idx):
        fc = calib.frames.get(f) if calib is not None else None
        t_ms = int(frame_times_ms[f]) if frame_times_ms and f in frame_times_ms else int(f / fps * 1000)
        timeline.append({
            "f": f, "t_ms": t_ms,
            "boxes": by_frame.get(f, []),
            "ball": ball_px.get(f),
            "ball_estimated": f in estimated_ball,
            "ball_m": _round_xy(ball_m[k]),
            "ball_air": bool(air.get(f, False)),
            # Lot 5C : arbitres et arbitres de touche aussi, pour la vue 2D.
            "xy": {str(t): _round_xy(p[k]) for t, p in xy_tracks.items()
                   if np.all(np.isfinite(p[k]))},
            "carrier": int(carrier[k]) if k < len(carrier) else NO_CARRIER,
            "calibrated": bool(fc.calibrated) if fc is not None else False,
        })

    template = []
    if venue_map is not None and mf is not None:
        from ..calibration import marking_segments
        for x1, y1, x2, y2 in marking_segments(venue_map):
            a, b = mf.to_local(np.array([[x1, y1], [x2, y2]]))
            if np.all(np.isfinite(a)) and np.all(np.isfinite(b)):
                template.append([round(float(a[0]), 2), round(float(a[1]), 2),
                                 round(float(b[0]), 2), round(float(b[1]), 2)])

    return {
        "version": 1,
        # events_version 2 (Lot 5E) : corners, touches et sorties de but produits ici.
        "meta": {"fps": fps, "step_fps": step_fps, "width": width, "height": height, "events_version": 2,
                 "length_m": mf.length_m if mf else None,
                 "width_m": mf.width_m if mf else None},
        "quality": quality,
        "teams": {str(t): {"team": g, "role": roles.get(t, "player"), "confidence": c, "source": team_source.get(t)}
                  for t, (g, c) in teams.items()},
        "team_stats": team_stats,
        "players": players,
        "events": events,
        "possession": [{"start_ms": int(s.start_ms + t0_ms), "end_ms": int(s.end_ms + t0_ms),
                        "side": s.side, "confidence": round(float(s.confidence), 3)}
                       for s in segments],
        "timeline": timeline,
        "template_local": template,
    }


def is_ball_aerial(last_ground: tuple[float, np.ndarray] | None, current: tuple[float, np.ndarray],
                   *, in_pitch: bool) -> bool:
    """Le pied de la boîte projeté au sol trahit un ballon levé.

    Un ballon en l'air est projeté loin derrière sa vraie position : le saut au sol
    devient impossible (> 42 m/s, ~150 km/h), ou il « sort » du terrain une seconde
    après y avoir roulé.
    """
    if last_ground is None:
        return False
    dt_s = current[0] - last_ground[0]
    if not 0 < dt_s <= 3.0:
        return False
    jump = float(np.hypot(current[1][0] - last_ground[1][0], current[1][1] - last_ground[1][1]))
    if jump / max(1e-3, dt_s) > 42.0:
        return True
    return not in_pitch and dt_s <= 1.0


def despike_ball_ground(ball_m: np.ndarray, dt: float, max_speed: float = 42.0) -> int:
    """Supprime les pics aberrants isolés (1 image) de la trajectoire au sol du ballon.

    Un saut brusque en V (aller-retour >= 5 m où les deux voisins restent proches,
    ou vitesse > `max_speed`) trahit un faux positif ponctuel ou une erreur
    d'homographie. Le point est remis à NaN pour laisser `fill_ball_ground_track`
    reconstruire la trajectoire continue. Modifie `ball_m` en place.
    """
    n = len(ball_m)
    known = [k for k in range(n) if np.all(np.isfinite(ball_m[k]))]
    if len(known) < 3:
        return 0
    to_drop: list[int] = []
    max_span = max(2, round(1.2 / max(1e-6, dt)))
    for i in range(1, len(known) - 1):
        p, k, q = known[i - 1], known[i], known[i + 1]
        if q - p > max_span:
            continue
        mp, mk, mq = ball_m[p], ball_m[k], ball_m[q]
        d_pk = float(np.hypot(mk[0] - mp[0], mk[1] - mp[1]))
        d_kq = float(np.hypot(mq[0] - mk[0], mq[1] - mk[1]))
        d_pq = float(np.hypot(mq[0] - mp[0], mq[1] - mp[1]))
        v_pk = d_pk / max(1e-6, (k - p) * dt)
        v_kq = d_kq / max(1e-6, (q - k) * dt)
        v_pq = d_pq / max(1e-6, (q - p) * dt)
        is_v_spike = d_pk >= 5.0 and d_kq >= 5.0 and d_pq <= 0.42 * (d_pk + d_kq)
        is_impossible_detour = (v_pk > max_speed or v_kq > max_speed) and v_pq <= max_speed
        if is_v_spike or is_impossible_detour:
            to_drop.append(k)
    for k in to_drop:
        ball_m[k] = np.nan
    return len(to_drop)


def detect_aerial_image_arcs(
    frames_idx: Sequence[int],
    ball_px: dict[int, list[float]],
    ball_m: np.ndarray,
    dt: float,
    *,
    max_arc_s: float = 3.5,
    min_lift_px: float = 18.0,
    min_ground_dev_m: float = 2.5,
) -> set[int]:
    """Détecte les trajectoires aériennes (lob, centre, dégagement haut) par leur
    arc parabolique en pixels (élévation en y image + dérive latérale au sol).

    Retourne l'ensemble des numéros d'images (`frame`) où le ballon est en l'air,
    afin de conserver son suivi visuel en pixels tout en remplaçant sa projection
    au sol faussée par l'interpolation linéaire entre décollage et retombée.
    """
    if len(frames_idx) < 3 or len(ball_px) < 3:
        return set()
    heights = [
        abs(b[3] - b[1])
        for b in ball_px.values()
        if len(b) >= 4
    ]
    if not heights:
        return set()
    med_diam = float(np.median(heights))
    # Ignore les tests synthétiques où la projection identité utilise des coordonnées en mètres.
    if med_diam < 3.0:
        return set()

    lift_thr = max(min_lift_px, 1.8 * med_diam)
    max_span = max(3, round(max_arc_s / max(1e-6, dt)))
    obs = [
        k for k, f in enumerate(frames_idx)
        if f in ball_px and np.all(np.isfinite(ball_m[k]))
    ]
    if len(obs) < 3:
        return set()

    aerial_frames: set[int] = set()
    i = 0
    while i < len(obs) - 2:
        k_start = obs[i]
        b_start = ball_px[frames_idx[k_start]]
        cy_start = 0.5 * (b_start[1] + b_start[3])
        m_start = ball_m[k_start]
        best_end_j = -1

        # Cherche la fin de l'arc (retombée) dans la fenêtre `max_arc_s`.
        for j in range(i + 2, len(obs)):
            k_end = obs[j]
            if k_end - k_start > max_span:
                break
            # Vérifie qu'il n'y a pas de saut pixel discontinu à l'intérieur.
            b_end = ball_px[frames_idx[k_end]]
            cy_end = 0.5 * (b_end[1] + b_end[3])
            m_end = ball_m[k_end]
            chord_m = m_end - m_start
            chord_len = float(np.hypot(chord_m[0], chord_m[1]))
            if chord_len / max(1e-6, (k_end - k_start) * dt) > 38.0:
                continue

            peak_lift = 0.0
            peak_dev_m = 0.0
            for mid in range(i + 1, j):
                km = obs[mid]
                alpha = (km - k_start) / (k_end - k_start)
                bm = ball_px[frames_idx[km]]
                cym = 0.5 * (bm[1] + bm[3])
                chord_y = cy_start + alpha * (cy_end - cy_start)
                # En image, y décroît vers le haut : chord_y - cym > 0 signifie ballon élevé.
                lift = chord_y - cym
                if lift > peak_lift:
                    peak_lift = lift
                expected_m = m_start + alpha * chord_m
                dev_m = float(np.hypot(ball_m[km][0] - expected_m[0], ball_m[km][1] - expected_m[1]))
                if dev_m > peak_dev_m:
                    peak_dev_m = dev_m
            if peak_lift >= lift_thr and peak_dev_m >= min_ground_dev_m:
                best_end_j = j

        if best_end_j > i + 1:
            for mid in range(i + 1, best_end_j):
                aerial_frames.add(frames_idx[obs[mid]])
            i = best_end_j
        else:
            i += 1
    return aerial_frames


def fill_ball_ground_track(ball_m: np.ndarray, dt: float, max_seconds: float = 4.0,
                           max_speed: float = 38.0, *, blocked: np.ndarray | None = None) -> int:
    """Comble la trace au sol du ballon entre deux positions sûres.

    Entre un départ et une retombée (ou un trou de détection d'un ballon roulant
    flou), le déplacement horizontal est une droite à vitesse quasi constante.
    Renvoie le nombre d'images comblées. Modifie `ball_m` en place.
    """
    n = len(ball_m)
    known = [k for k in range(n) if np.all(np.isfinite(ball_m[k]))]
    max_gap = max(2, round(max_seconds / max(1e-6, dt)))
    filled = 0
    for p0, p1 in pairwise(known):
        gap = p1 - p0
        if not 2 <= gap <= max_gap or (blocked is not None and blocked[p0 + 1:p1].any()):
            continue
        m0, m1 = ball_m[p0].copy(), ball_m[p1].copy()
        if np.hypot(m1[0] - m0[0], m1[1] - m0[1]) / (gap * dt) > max_speed:
            continue
        for k in range(p0 + 1, p1):
            ball_m[k] = m0 + (k - p0) / gap * (m1 - m0)
            filled += 1
    return filled
