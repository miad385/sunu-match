"""Orientation de 2 ou 3 téléphones posés sur le même mât, d'après leurs zones communes.

L'assembleur d'OpenCV choisit ses points au hasard sur une seule image : avec les 10 à 20 % de
recouvrement d'un vrai mât, il échoue ou se trompe d'une exécution à l'autre. Ici on réunit les
correspondances de plusieurs instants, on suppose des objectifs semblables (même modèle de
téléphone ou presque), et le résultat est le même à chaque calcul.
"""
from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

import cv2
import numpy as np

# Champs horizontaux essayés, en degrés : du capteur principal stabilisé au très grand angle.
FIELDS = (42, 48, 54, 60, 66, 72, 79, 86, 93, 100, 108, 116)
THRESHOLD = 1 / 240   # écart toléré, en fraction de la largeur d'image (8 px en 1080p)


@dataclass
class Link:
    """Points communs entre deux vues, en pixels centrés (origine au milieu de l'image)."""

    i: int
    j: int
    a: np.ndarray
    b: np.ndarray


def features(image: np.ndarray, sift) -> tuple[np.ndarray, np.ndarray | None]:
    """Points remarquables d'une image et leurs descripteurs."""
    gray = cv2.createCLAHE(2.0, (8, 8)).apply(cv2.cvtColor(image, cv2.COLOR_BGR2GRAY))
    keys, des = sift.detectAndCompute(gray, None)
    return np.float64([k.pt for k in keys]).reshape(-1, 2), des


def match_views(moments: Sequence[Sequence[np.ndarray]]) -> list[Link]:
    """Correspondances entre chaque paire de vues, réunies sur plusieurs instants."""
    if not moments:
        return []
    n = len(moments[0])
    sift = cv2.SIFT_create(3500)
    found: dict[tuple[int, int], list[np.ndarray]] = {}
    for frames in moments:
        points = [features(f, sift) for f in frames]
        for i in range(n):
            for j in range(i + 1, n):
                (pa, da), (pb, db) = points[i], points[j]
                if da is None or db is None or len(pa) < 8 or len(pb) < 8:
                    continue
                forward = cv2.BFMatcher().knnMatch(da, db, k=2)
                back = {m[0].queryIdx: m[0].trainIdx for m in cv2.BFMatcher().knnMatch(db, da, k=1) if m}
                rows = [np.r_[pa[m.queryIdx], pb[m.trainIdx]] for m, s in (p for p in forward if len(p) == 2)
                        if m.distance < 0.75 * s.distance and back.get(m.trainIdx) == m.queryIdx]
                if rows:
                    found.setdefault((i, j), []).append(np.asarray(rows))
    links = []
    for (i, j), parts in found.items():
        rows = np.concatenate(parts)
        # Un décor fixe redonne le même point à chaque instant : on n'en garde qu'un.
        _, keep = np.unique(np.round(rows / 3), axis=0, return_index=True)
        rows = rows[np.sort(keep)]
        ci = np.array([moments[0][i].shape[1], moments[0][i].shape[0]]) / 2
        cj = np.array([moments[0][j].shape[1], moments[0][j].shape[0]]) / 2
        links.append(Link(i, j, rows[:, :2] - ci, rows[:, 2:] - cj))
    return links


def _rays(points: np.ndarray, focal: float) -> np.ndarray:
    rays = np.column_stack([points / focal, np.ones(len(points))])
    return rays / np.linalg.norm(rays, axis=1, keepdims=True)


def _align(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Rotation R minimisant |a − R b| (Kabsch)."""
    u, _, vt = np.linalg.svd(a.T @ b)
    return u @ np.diag([1, 1, np.sign(np.linalg.det(u @ vt))]) @ vt


def _relative(link: Link, fa: float, fb: float, limit: float, rng) -> tuple[int, float, np.ndarray]:
    """Meilleure rotation vue j → vue i pour des focales données : (points d'accord, erreur, R)."""
    ra, rb = _rays(link.a, fa), _rays(link.b, fb)
    best = (0, 1.0, np.eye(3))
    n = len(ra)
    for _ in range(60):
        pick = rng.choice(n, 2, replace=False)
        r = _align(ra[pick], rb[pick])
        gap = np.linalg.norm(ra - rb @ r.T, axis=1)
        ok = gap < limit
        if ok.sum() > best[0]:
            best = (int(ok.sum()), float(gap[ok].mean()), r)
    if best[0] >= 6:
        r = best[2]
        for _ in range(3):
            ok = np.linalg.norm(ra - rb @ r.T, axis=1) < limit
            if ok.sum() < 6:
                break
            r = _align(ra[ok], rb[ok])
        gap = np.linalg.norm(ra - rb @ r.T, axis=1)
        ok = gap < limit
        if ok.sum() >= 6:
            best = (int(ok.sum()), float(gap[ok].mean()), r)
    return best


def _rotation(v: np.ndarray) -> np.ndarray:
    return cv2.Rodrigues(np.asarray(v, np.float64).reshape(3, 1))[0]


def solve_rig(links: Sequence[Link], widths: Sequence[int], minimum: int = 20
              ) -> tuple[list[float], list[np.ndarray], int] | None:
    """Focales (px), rotations caméra → repère commun et points communs du lien le plus faible.

    None si les vues ne peuvent pas toutes être reliées de façon fiable.
    """
    n = len(widths)
    rng = np.random.default_rng(0)
    limit_px = [w * THRESHOLD for w in widths]
    usable = [k for k in links if len(k.a) >= minimum]
    if not usable:
        return None

    def focal(field: float, w: float) -> float:
        return w / 2 / math.tan(math.radians(field / 2))

    # 1. Champ commun à tous les téléphones qui accorde le plus de points.
    best_score, start = -1.0, None
    for field in FIELDS:
        pairs = []
        for k in usable:
            fa, fb = focal(field, widths[k.i]), focal(field, widths[k.j])
            limit = max(limit_px[k.i] / fa, limit_px[k.j] / fb)
            count, gap, r = _relative(k, fa, fb, limit, rng)
            pairs.append((count, k, r, gap / limit))
        score = sum(c * (1.2 - 0.5 * g) for c, _, _, g in pairs)
        if score > best_score:
            best_score, start = score, (field, pairs)
    field, pairs = start

    # 2. Arbre reliant toutes les vues par leurs liens les plus solides.
    rot: dict[int, np.ndarray] = {}
    group = list(range(n))
    tree = []
    for count, k, r, _ in sorted(pairs, key=lambda p: -p[0]):
        if count >= minimum and group[k.i] != group[k.j]:
            old, new = group[k.j], group[k.i]
            group = [new if g == old else g for g in group]
            tree.append((k, r))
    if len(tree) < n - 1:
        return None
    rot[0] = np.eye(3)
    while len(rot) < n:
        for k, r in tree:
            if k.i in rot and k.j not in rot:
                rot[k.j] = rot[k.i] @ r
            elif k.j in rot and k.i not in rot:
                rot[k.i] = rot[k.j] @ r.T

    # 3. Ajustement fin de toutes les orientations et focales ensemble.
    params = np.zeros(3 * (n - 1) + n)
    base = [rot[i] for i in range(n)]
    f0 = [focal(field, w) for w in widths]

    def unpack(p: np.ndarray) -> tuple[list[float], list[np.ndarray]]:
        fs = [f0[i] * math.exp(p[3 * (n - 1) + i]) for i in range(n)]
        rs = [base[0]] + [base[i] @ _rotation(p[3 * (i - 1):3 * i]) for i in range(1, n)]
        return fs, rs

    def gaps(p: np.ndarray, k: Link) -> np.ndarray:
        fs, rs = unpack(p)
        mean_f = math.sqrt(fs[k.i] * fs[k.j])
        return (_rays(k.a, fs[k.i]) @ rs[k.i].T - _rays(k.b, fs[k.j]) @ rs[k.j].T) * mean_f  # ≈ pixels

    def limit_of(k: Link) -> float:
        return max(limit_px[k.i], limit_px[k.j])

    def inliers(p: np.ndarray, factor: float) -> list[np.ndarray]:
        return [np.linalg.norm(gaps(p, k), axis=1) < factor * limit_of(k) for k in usable]

    def residuals(p: np.ndarray, keep: list[np.ndarray]) -> np.ndarray:
        parts = []
        for k, ok in zip(usable, keep):
            if ok.sum() < minimum:
                continue
            e = gaps(p, k)[ok]
            size = np.linalg.norm(e, axis=1, keepdims=True)
            soft = limit_of(k) / 4
            parts.append((e * np.sqrt(np.minimum(1.0, soft / np.maximum(size, 1e-9)))).ravel())
        logs = p[3 * (n - 1):]
        # Téléphones d'un même mât : champs semblables à 3 % près, sauf preuve du contraire.
        parts.append((logs - logs.mean()) / 0.03 * 3.0)
        parts.append(np.array([logs.mean() / 0.25]))
        return np.concatenate(parts)

    for factor in (2.0, 1.4, 1.0, 1.0):
        keep = inliers(params, factor)
        damp = 1e-3
        cost = residuals(params, keep)
        for _ in range(25):
            jac = np.empty((cost.size, params.size))
            for c in range(params.size):
                step = params.copy()
                step[c] += 1e-6
                jac[:, c] = (residuals(step, keep) - cost) / 1e-6
            normal = jac.T @ jac
            move = np.linalg.solve(normal + damp * np.diag(np.diag(normal) + 1e-9), -jac.T @ cost)
            trial = residuals(params + move, keep)
            if trial @ trial < cost @ cost:
                gain = cost @ cost - trial @ trial
                params, cost, damp = params + move, trial, damp * 0.3
                if gain < 1e-7 * (cost @ cost + 1e-9):
                    break
            else:
                damp *= 8
                if damp > 1e6:
                    break
    counts = {(k.i, k.j): int(ok.sum()) for k, ok in zip(usable, inliers(params, 1.0))}
    weakest = min(counts[(k.i, k.j)] for k, _ in tree)
    if weakest < minimum:
        return None
    fs, rs = unpack(params)
    return fs, level(rs), weakest


def level(rotations: Sequence[np.ndarray]) -> list[np.ndarray]:
    """Redresse l'ensemble : horizon à plat, regard moyen au centre."""
    right = np.stack([r[:, 0] for r in rotations])
    down = np.linalg.eigh(right.T @ right)[1][:, 0]  # perpendiculaire à toutes les horizontales
    if down @ np.sum([r[:, 1] for r in rotations], axis=0) < 0:
        down = -down
    ahead = np.sum([r[:, 2] for r in rotations], axis=0)
    ahead = ahead - (ahead @ down) * down
    ahead /= np.linalg.norm(ahead)
    world = np.stack([np.cross(down, ahead), down, ahead])
    return [world @ r for r in rotations]
