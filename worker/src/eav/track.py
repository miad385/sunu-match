"""Étape 4 — Suivi : donner un identifiant stable à chaque joueur.

Suivi par association gloutonne au plus proche voisin avec mémoire courte.
C'est volontairement simple : sur une vidéo de téléphone, un ByteTrack mal
réglé ne fait pas mieux qu'une association propre, et il est plus difficile à
déboguer. Le remplacement par ByteTrack ou BoT-SORT se fait derrière la même
interface, sans toucher au reste du pipeline.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from .detect import Detection


@dataclass
class Track:
    track_id: int
    frames: list[int] = field(default_factory=list)
    boxes: list[tuple[float, float, float, float]] = field(default_factory=list)
    last_seen: int = -1

    def centroid(self) -> tuple[float, float]:
        x1, _y1, x2, y2 = self.boxes[-1]
        return ((x1 + x2) / 2.0, y2)


def track_detections(
    dets: list[Detection],
    max_dist_px: float = 80.0,
    max_gap_frames: int = 12,
) -> list[Track]:
    """Associe les détections image par image en pistes continues."""
    by_frame: dict[int, list[Detection]] = {}
    for d in dets:
        if d.cls == "ball":
            continue
        by_frame.setdefault(d.frame, []).append(d)

    tracks: list[Track] = []
    active: list[Track] = []
    next_id = 1

    for frame in sorted(by_frame):
        current = by_frame[frame]
        active = [t for t in active if frame - t.last_seen <= max_gap_frames]
        used: set[int] = set()

        for t in active:
            cx, cy = t.centroid()
            best, best_d = -1, max_dist_px
            for i, d in enumerate(current):
                if i in used:
                    continue
                dx, dy = ((d.x1 + d.x2) / 2.0) - cx, d.y2 - cy
                dist = float(np.hypot(dx, dy))
                if dist < best_d:
                    best, best_d = i, dist
            if best >= 0:
                d = current[best]
                used.add(best)
                t.frames.append(frame)
                t.boxes.append((d.x1, d.y1, d.x2, d.y2))
                t.last_seen = frame

        for i, d in enumerate(current):
            if i in used:
                continue
            t = Track(track_id=next_id, frames=[frame], boxes=[(d.x1, d.y1, d.x2, d.y2)], last_seen=frame)
            next_id += 1
            tracks.append(t)
            active.append(t)

    return tracks


def reject_offpitch_tracks(
    tracks: list[Track],
    positions_m: dict[int, np.ndarray],
    length_m: float,
    width_m: float,
    margin_m: float = 5.0,
    min_inside_ratio: float = 0.6,
) -> list[int]:
    """Écarte les pistes qui ne sont pas sur le terrain.

    Spectateurs sur la touche, remplaçants sur le banc, passants : un filtre
    géométrique élimine la grande majorité du bruit, pour un coût nul.
    Renvoie les identifiants des pistes à conserver.
    """
    keep: list[int] = []
    for t in tracks:
        pts = positions_m.get(t.track_id)
        if pts is None or len(pts) == 0:
            continue
        finite = pts[np.all(np.isfinite(pts), axis=1)]
        if len(finite) == 0:
            continue
        inside = (
            (finite[:, 0] >= -margin_m)
            & (finite[:, 0] <= length_m + margin_m)
            & (finite[:, 1] >= -margin_m)
            & (finite[:, 1] <= width_m + margin_m)
        )
        if float(np.mean(inside)) >= min_inside_ratio:
            keep.append(t.track_id)
    return keep


def tracks_to_table(tracks: list[Track], positions_m: dict[int, np.ndarray] | None = None) -> object:
    import polars as pl

    rows: dict[str, list] = {"track_id": [], "frame": [], "x_px": [], "y_px": [], "x_m": [], "y_m": []}
    for t in tracks:
        pts = positions_m.get(t.track_id) if positions_m else None
        for i, frame in enumerate(t.frames):
            x1, _y1, x2, y2 = t.boxes[i]
            rows["track_id"].append(t.track_id)
            rows["frame"].append(frame)
            rows["x_px"].append((x1 + x2) / 2.0)
            rows["y_px"].append(y2)
            if pts is not None and i < len(pts):
                rows["x_m"].append(float(pts[i][0]))
                rows["y_m"].append(float(pts[i][1]))
            else:
                rows["x_m"].append(None)
                rows["y_m"].append(None)
    return pl.DataFrame(rows)
