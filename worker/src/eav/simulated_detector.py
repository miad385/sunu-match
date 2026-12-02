"""Détecteur simulé, réservé aux essais de bout en bout (C12).

Activé par la variable d'environnement EAV_FAKE_DETECTOR=1 : le worker GPU
traite alors un vrai job « detect » sans carte graphique ni poids de modèle.
Les boîtes sont déterministes : dix joueurs (cinq maillots clairs à gauche,
cinq foncés à droite) qui oscillent, et un ballon qui va de l'un à l'autre.
Jamais utilisé en production : sans la variable, rien ne change.
"""

from __future__ import annotations

import math
import os

import numpy as np

from .detect import Detection


def enabled() -> bool:
    """Vrai si le mode simulé est explicitement demandé."""
    return os.environ.get("EAV_FAKE_DETECTOR", "").strip() == "1"


class SimulatedDetector:
    """Même interface que Detector.infer_batch, sans modèle."""

    def load(self) -> None:  # parité avec Detector
        return None

    def infer_batch(self, frames: list[np.ndarray], indices: list[int] | None = None,
                    start_index: int = 0) -> list[Detection]:
        out: list[Detection] = []
        idx = indices if indices is not None else [start_index + i for i in range(len(frames))]
        for frame, index in zip(frames, idx, strict=False):
            h, w = frame.shape[:2]
            bh, bw = max(8.0, h * 0.18), max(4.0, w * 0.035)
            players = []
            for k in range(10):
                side = 0 if k < 5 else 1
                x = w * (0.12 + 0.07 * k + 0.08 * side) + w * 0.02 * math.sin(index / 25 + k)
                y = h * (0.35 + 0.1 * (k % 5)) + h * 0.02 * math.cos(index / 30 + k)
                players.append((x, y))
                out.append(Detection(index, "player", 0.9, x - bw / 2, y - bh, x + bw / 2, y))
            a, b = players[(index // 50) % 10], players[(index // 50 + 1) % 10]
            u = (index % 50) / 50
            bx, by = a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u
            r = max(2.0, w * 0.006)
            out.append(Detection(index, "ball", 0.7, bx - r, by - r, bx + r, by + r))
        return out
