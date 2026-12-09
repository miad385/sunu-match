"""Stabilité du dispositif (lot 7C) : détecter qu'un téléphone a bougé et recaler l'image.

Un téléphone fixé sur un mât peut glisser, tourner sous le vent ou être bousculé. Sans
correction, la couture du panoramique se décale et la projection sur le terrain 2D se
trompe. `MotionWatch` compare régulièrement l'image courante à l'image de référence
(début du match) sur des points ORB (Apache 2.0), estime l'homographie qui ramène
l'image courante dans la géométrie de référence et l'applique à chaque image tant
que le déplacement persiste. Les joueurs bougent, mais les lignes, buts, tribunes et
arbres restent : RANSAC écarte les points mobiles.

Également ici : la détection du « Signal de synchro » de l'app (trois bips à 2 kHz),
plus fiable que la corrélation du bruit ambiant quand le stade est calme.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import cv2
import numpy as np

# ---------------------------------------------------------------------------
# 1. Mouvement de caméra
# ---------------------------------------------------------------------------

ANALYSIS_W = 480          # largeur d'analyse (rapide, suffisante pour quelques pixels)
MOVE_THRESHOLD = 0.004    # déplacement médian des coins, en fraction de largeur (~1,5 px en 4K/10)
MIN_INLIERS = 25


@dataclass
class MotionEvent:
    """Changement d'état du recalage d'une caméra."""

    t: float                   # instant (s) depuis le début du rendu
    shift: float               # déplacement médian des coins (fraction de largeur)
    kind: str                  # "moved" | "settled" | "lost"
    inliers: int = 0


@dataclass
class MotionWatch:
    """Surveille une caméra et fournit la correction à appliquer à chaque image."""

    size: tuple[int, int]                  # taille des images surveillées (w, h)
    every_s: float = 2.0                   # période de contrôle
    fps: float = 30.0
    events: list[MotionEvent] = field(default_factory=list)

    def __post_init__(self) -> None:
        w, h = self.size
        self._k = ANALYSIS_W / float(w)
        self._small = (ANALYSIS_W, max(2, int(round(h * self._k))))
        self._orb = cv2.ORB_create(1500)
        self._matcher = cv2.BFMatcher(cv2.NORM_HAMMING)
        self._ref: tuple[list, np.ndarray] | None = None
        self._H: np.ndarray | None = None        # correction courante (taille réelle)
        self._moved = False
        self._n = 0
        self._step = max(1, int(round(self.every_s * self.fps)))

    def _features(self, frame: np.ndarray) -> tuple[list, np.ndarray | None]:
        g = cv2.cvtColor(cv2.resize(frame, self._small, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
        g = cv2.createCLAHE(2.0, (8, 8)).apply(g)
        return self._orb.detectAndCompute(g, None)

    def measure(self, frame: np.ndarray) -> tuple[np.ndarray | None, float, int]:
        """Homographie courant→référence (taille réelle), déplacement des coins, inliers."""
        kp, des = self._features(frame)
        if self._ref is None:
            if des is not None and len(kp) >= MIN_INLIERS:
                self._ref = (kp, des)
            return np.eye(3), 0.0, len(kp)
        rk, rd = self._ref
        if des is None or rd is None or len(kp) < 8:
            return None, 0.0, 0
        pairs = self._matcher.knnMatch(des, rd, k=2)
        good = [m for m, n in (p for p in pairs if len(p) == 2) if m.distance < 0.75 * n.distance]
        if len(good) < MIN_INLIERS:
            return None, 0.0, len(good)
        src = np.float32([kp[m.queryIdx].pt for m in good])
        dst = np.float32([rk[m.trainIdx].pt for m in good])
        Hs, mask = cv2.findHomography(src, dst, cv2.RANSAC, 2.0)
        if Hs is None:
            return None, 0.0, 0
        inl = int(mask.ravel().sum())
        if inl < MIN_INLIERS:
            return None, 0.0, inl
        S = np.diag([self._k, self._k, 1.0])
        H = np.linalg.inv(S) @ Hs @ S
        w, h = self.size
        corners = np.float32([[0, 0], [w, 0], [w, h], [0, h]]).reshape(-1, 1, 2)
        moved = cv2.perspectiveTransform(corners, H).reshape(-1, 2) - corners.reshape(-1, 2)
        shift = float(np.median(np.linalg.norm(moved, axis=1)) / w)
        return H, shift, inl

    def correct(self, frame: np.ndarray, t: float) -> np.ndarray:
        """Image recalée (inchangée tant que la caméra n'a pas bougé)."""
        if self._n % self._step == 0:
            H, shift, inl = self.measure(frame)
            if H is None:
                if self._moved or self._ref is not None:
                    # Trop peu de repères (nuit, pluie, objectif masqué) : on garde la dernière correction.
                    if not self.events or self.events[-1].kind != "lost":
                        self.events.append(MotionEvent(t=round(t, 2), shift=0.0, kind="lost", inliers=inl))
            elif shift > MOVE_THRESHOLD:
                self._H = H
                if not self._moved:
                    self.events.append(MotionEvent(t=round(t, 2), shift=round(shift, 4), kind="moved", inliers=inl))
                self._moved = True
            else:
                if self._moved:
                    self.events.append(MotionEvent(t=round(t, 2), shift=round(shift, 4), kind="settled", inliers=inl))
                self._moved = False
                self._H = None
        self._n += 1
        if self._H is None:
            return frame
        w, h = self.size
        return cv2.warpPerspective(frame, self._H, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)

    @property
    def moved(self) -> bool:
        return self._moved

    def summary(self) -> dict:
        """Résumé pour le rapport : nombre de déplacements, pire décalage, confiance."""
        moves = [e for e in self.events if e.kind == "moved"]
        lost = [e for e in self.events if e.kind == "lost"]
        return {
            "moves": len(moves),
            "max_shift": max((e.shift for e in moves), default=0.0),
            "lost": len(lost),
            "events": [e.__dict__ for e in self.events[:50]],
        }


# ---------------------------------------------------------------------------
# 2. Signal de synchro (trois bips 2 kHz émis par l'app)
# ---------------------------------------------------------------------------

BEEP_HZ = 2000.0


def _tone_envelope(x: np.ndarray, rate: int, hz: float = BEEP_HZ, win_s: float = 0.02) -> tuple[np.ndarray, float]:
    """Énergie relative de la bande `hz` (±60 Hz) par fenêtres de `win_s` secondes."""
    n = max(16, int(rate * win_s))
    frames = x.size // n
    if frames < 4:
        return np.zeros(0), win_s
    seg = x[: frames * n].reshape(frames, n) * np.hanning(n)
    spec = np.abs(np.fft.rfft(seg, axis=1))
    freqs = np.fft.rfftfreq(n, 1.0 / rate)
    band = (freqs > hz - 60) & (freqs < hz + 60)
    e_band = spec[:, band].sum(axis=1)
    e_all = spec.sum(axis=1) + 1e-9
    return e_band / e_all, n / rate


def find_beeps(x: np.ndarray, rate: int, beeps: int = 3, period_s: float = 0.5, tol_s: float = 0.08) -> float | None:
    """Instant (s) du premier bip d'une série de `beeps` bips espacés de `period_s`, ou None."""
    env, dt = _tone_envelope(np.asarray(x, np.float64), rate)
    if env.size == 0:
        return None
    thr = max(0.25, float(np.percentile(env, 99.5)) * 0.6)
    on = env > thr
    starts = np.flatnonzero(on & ~np.concatenate([[False], on[:-1]])) * dt
    for i, t0 in enumerate(starts):
        nxt = [t0 + k * period_s for k in range(1, beeps)]
        if all(np.any(np.abs(starts[i + 1:] - t) <= tol_s) for t in nxt):
            return float(t0)
    return None


def beep_offset(a: np.ndarray, b: np.ndarray, rate: int) -> tuple[float, float] | None:
    """Décalage B − A d'après le signal de synchro entendu par les deux téléphones."""
    ta, tb = find_beeps(a, rate), find_beeps(b, rate)
    if ta is None or tb is None:
        return None
    return tb - ta, 0.95
