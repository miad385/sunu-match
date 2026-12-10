"""Écarte les candidats immobiles dans le repère du terrain, malgré le mouvement de caméra."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from itertools import combinations
from math import ceil, floor, hypot

import numpy as np

from ..detect import Detection

SITE_RADIUS_M = 1.1
CONTACT_RADIUS_M = 1.35
SITE_REVISIT_S = 4.8


@dataclass
class BallCandidate:
    detection: Detection
    index: int
    ground: np.ndarray | None


def stationary_ball_evidence(candidates: list[BallCandidate], players: dict[int, np.ndarray],
                             dt: float) -> tuple[set[int], set[int]]:
    """Renvoie les candidats fixes écartés et ceux corroborés par le jeu."""
    sites: dict[tuple[int, int], list[BallCandidate]] = {}
    completed: list[list[BallCandidate]] = []
    by_frame: dict[int, list[np.ndarray]] = defaultdict(list)
    for candidate in candidates:
        if candidate.ground is None:
            continue
        x, y = candidate.ground
        by_frame[candidate.index].append(candidate.ground)
        col, row = floor(x / SITE_RADIUS_M), floor(y / SITE_RADIUS_M)
        closest: list[BallCandidate] | None = None
        distance = SITE_RADIUS_M
        for c in range(col - 1, col + 2):
            for r in range(row - 1, row + 2):
                site = sites.get((c, r))
                # Une tache peut être masquée plusieurs secondes. Le taux
                # d'observations ci-dessous écarte les passages trop espacés.
                if site is None or (candidate.index - site[-1].index) * dt > SITE_REVISIT_S:
                    continue
                anchor_x, anchor_y = site[0].ground
                gap = hypot(x - anchor_x, y - anchor_y)
                if gap <= distance:
                    closest, distance = site, gap
        if closest is not None:
            closest.append(candidate)
        else:
            if (col, row) in sites:
                completed.append(sites[(col, row)])
            sites[(col, row)] = [candidate]

    rejected: set[int] = set()
    supported: set[int] = set()
    for site in [*completed, *sites.values()]:
        first, last = site[0].index, site[-1].index
        observed = {sample.index for sample in site}
        span = last - first + 1
        if len(observed) < 5 or span * dt < 3.0 or len(observed) / span < 0.6:
            continue
        center = np.median([sample.ground for sample in site], axis=0)
        touched: set[int] = set()
        edge_contact: set[int] = set()
        reach = max(1, round(0.4 / dt))
        for positions in players.values():
            near = np.flatnonzero(np.linalg.norm(positions[first:last + 1] - center, axis=1) <= CONTACT_RADIUS_M)
            touched.update(first + int(i) for i in near)
            for edge in (first, last):
                distance = np.linalg.norm(positions[max(0, edge - reach):edge + reach + 1] - center, axis=1)
                if (distance <= 2.6).any():
                    edge_contact.add(edge)
        contact = observed & touched
        if len(contact) * dt >= 0.6 and len(contact) >= 0.35 * len(observed):
            supported.update(id(sample.detection) for sample in site)
            continue

        # Un joueur doit s'approcher du point d'arrêt. Deux observations
        # cohérentes après le départ tolèrent que le ballon soit masqué au pied.
        released = False
        for edge, direction in ((first, -1), (last, 1)):
            if edge not in edge_contact:
                continue
            movement = []
            for delta in range(1, max(3, ceil(0.85 / dt)) + 1):
                for point in by_frame.get(edge + direction * delta, ()):
                    offset = point - center
                    distance = float(np.linalg.norm(offset))
                    if SITE_RADIUS_M < distance <= min(12.0, 42 * dt * delta):
                        movement.append((delta, offset, distance))
            released = any(0 < (j - i) * dt <= 0.5 and distance_b > distance_a + 0.35
                           and np.linalg.norm(b - a) <= 42 * dt * (j - i)
                           and float(a @ b) >= 0.65 * distance_a * distance_b
                           for (i, a, distance_a), (j, b, distance_b) in combinations(movement, 2))
            if released:
                break
        (supported if released else rejected).update(id(sample.detection) for sample in site)
    return rejected, supported
