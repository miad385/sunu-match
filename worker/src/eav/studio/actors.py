"""Équipe, arbitre et personnes en dehors du jeu à partir de la tenue et du terrain."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

# Le contraste maillot/short sépare notamment une tenue claire à short noir
# d'un ensemble blanc. La luminance est pondérée pour limiter l'effet de l'ombre.
KIT_WEIGHTS = np.array([0.8, 1.0, 1.0, 0.65, 0.6, 0.6])


@dataclass
class ActorGeometry:
    indices: np.ndarray
    points: np.ndarray


def kit_feature(frame: np.ndarray, box: Sequence[float]) -> np.ndarray | None:
    """Mesure séparément la partie éclairée du maillot et la couleur du short."""
    import cv2

    x1, y1, x2, y2 = map(float, box)
    w, h = x2 - x1, y2 - y1
    left, right = max(0, round(x1 + 0.30 * w)), min(frame.shape[1], round(x1 + 0.70 * w))
    if right - left < 2 or h < 12:
        return None
    patches = [frame[max(0, round(y1 + start * h)):min(frame.shape[0], round(y1 + end * h)), left:right]
               for start, end in ((0.15, 0.40), (0.49, 0.68))]
    if min(p.size for p in patches) < 9:
        return None
    jersey, shorts = (cv2.cvtColor(p, cv2.COLOR_BGR2LAB).reshape(-1, 3) for p in patches)
    jersey = jersey[jersey[:, 0] >= np.quantile(jersey[:, 0], 0.64)]
    return np.r_[np.median(jersey, axis=0), np.median(shorts, axis=0)] * KIT_WEIGHTS


def refine_actors(teams: dict[int, tuple[str, float]], kits: dict[int, np.ndarray],
                  geometry: dict[int, ActorGeometry], length: float, width: float,
                  manual: dict[int, str], step_fps: float) -> tuple[dict[int, tuple[str, float]], set[int]]:
    """Confirme une tenue distincte en jeu et laisse les rôles ambigus en attente."""
    updated = dict(teams)
    eligible: dict[int, ActorGeometry] = {}
    for tid, g in geometry.items():
        if tid not in updated or len(g.points) < 4 or tid in manual:
            continue
        x, y = g.points.T
        outside = (x < -0.85) | (x > length + 0.85) | (y < -0.85) | (y > width + 0.85)
        if np.mean(outside) >= 0.8:
            updated[tid] = ("hors", max(0.75, updated[tid][1]))
        elif np.mean(outside) <= 0.2:
            eligible[tid] = g

    prototypes = {}
    for side in ("A", "B"):
        samples = [kits[t] for t, (label, c) in updated.items()
                   if label == side and t in kits and (t in eligible or t in manual) and c >= 0.45]
        if len(samples) < 3:
            return updated, set()
        center = np.median(samples, axis=0)
        d = np.linalg.norm(samples - center, axis=1)
        typical = float(np.median(d))
        spread = max(5.0, float(np.median(np.abs(d - typical))))
        prototypes[side] = (center, max(30.0, typical + 2.5 * spread))

    candidates: list[tuple[float, int]] = []
    min_samples = max(5, int(1.2 * step_fps))
    for tid, g in eligible.items():
        kit = kits.get(tid)
        if kit is None:
            continue
        ratios = {side: float(np.linalg.norm(kit - center) / radius) for side, (center, radius) in prototypes.items()}
        side = min(ratios, key=ratios.get)
        score = ratios[side]
        orig_team = updated[tid][0]
        if score <= 1.05:
            # Un écart de luminosité seul ne fait pas d'un joueur un arbitre.
            if orig_team in ("autres", "inconnu") and max(ratios.values()) - score >= 0.45:
                updated[tid] = (side, min(0.8, 1.0 - score / max(ratios.values())))
            continue
        x, y = g.points.T
        midfield = (x >= length * 0.13) & (x <= length * 0.87) & (y > width * 0.09) & (y < width * 0.91)
        movement = np.linalg.norm(np.quantile(g.points, 0.9, axis=0) - np.quantile(g.points, 0.1, axis=0))
        if len(x) >= min_samples and score >= 1.2 and np.mean(midfield) >= 0.75 and movement >= 1.5:
            # Une piste longue est un meilleur témoin qu'une brève occlusion.
            candidates.append((score * min(1.0, len(x) / max(min_samples * 2, 6 * step_fps)), tid))

    referees: set[int] = set()
    active_frames = {int(i) for tid, team in manual.items() if team == "autres" and tid in geometry
                     for i in geometry[tid].indices}
    reference = next((kits[tid] for tid, team in manual.items() if team == "autres" and tid in kits), None)
    for score, tid in sorted(candidates, reverse=True):
        frames = set(eligible[tid].indices.tolist())
        if frames & active_frames or (reference is not None and np.linalg.norm(kits[tid] - reference) > 37):
            continue
        reference = kits[tid] if reference is None else reference
        referees.add(tid)
        active_frames.update(frames)
        updated[tid] = ("autres", min(0.88, 0.6 + 0.08 * score))
    return updated, referees
