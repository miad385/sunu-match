"""Lot 7C : détection d'un téléphone qui bouge, recalage, et signal de synchro (bips)."""
from __future__ import annotations

import numpy as np
import pytest

cv2 = pytest.importorskip("cv2")

from eav import motion, stitch  # noqa: E402


def _scene(w: int = 960, h: int = 540, seed: int = 3) -> np.ndarray:
    """Décor fixe texturé (tribune, lignes, arbres) : assez de repères pour ORB."""
    rng = np.random.default_rng(seed)
    img = np.full((h, w, 3), (40, 120, 50), np.uint8)
    for _ in range(260):
        x, y = int(rng.integers(0, w)), int(rng.integers(0, h))
        c = tuple(int(v) for v in rng.integers(0, 255, 3))
        cv2.rectangle(img, (x, y), (x + int(rng.integers(6, 40)), y + int(rng.integers(6, 30))), c, -1)
    cv2.line(img, (0, h // 2), (w, h // 2), (255, 255, 255), 3)
    return img


def _shift(img: np.ndarray, dx: float, dy: float) -> np.ndarray:
    M = np.float32([[1, 0, dx], [0, 1, dy]])
    return cv2.warpAffine(img, M, (img.shape[1], img.shape[0]), borderMode=cv2.BORDER_REPLICATE)


def test_camera_immobile_aucun_evenement():
    ref = _scene()
    w = motion.MotionWatch(size=(960, 540), every_s=1.0, fps=1.0)
    for t in range(5):
        out = w.correct(ref, float(t))
        assert out is ref
    assert w.events == []
    assert not w.moved


def test_camera_deplacee_detectee_puis_recalee():
    ref = _scene()
    moved = _shift(ref, 14, 6)
    w = motion.MotionWatch(size=(960, 540), every_s=1.0, fps=1.0)
    w.correct(ref, 0.0)
    out = w.correct(moved, 1.0)
    assert w.moved
    assert w.events[0].kind == "moved"
    assert w.events[0].shift > motion.MOVE_THRESHOLD
    # Après recalage, l'image rejoint la référence (hors bords).
    err_before = np.abs(moved[40:-40, 40:-40].astype(int) - ref[40:-40, 40:-40]).mean()
    err_after = np.abs(out[40:-40, 40:-40].astype(int) - ref[40:-40, 40:-40]).mean()
    assert err_after < err_before * 0.3


def test_retour_en_place_signale_settled():
    ref = _scene()
    w = motion.MotionWatch(size=(960, 540), every_s=1.0, fps=1.0)
    w.correct(ref, 0.0)
    w.correct(_shift(ref, 12, 0), 1.0)
    w.correct(ref, 2.0)
    assert [e.kind for e in w.events] == ["moved", "settled"]
    assert w.summary()["moves"] == 1


def test_objectif_masque_garde_la_derniere_correction():
    ref = _scene()
    w = motion.MotionWatch(size=(960, 540), every_s=1.0, fps=1.0)
    w.correct(ref, 0.0)
    w.correct(np.zeros_like(ref), 1.0)
    assert w.events[-1].kind == "lost"


def _with_beeps(rate: int, dur: float, t0: float, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    x = rng.normal(0, 800, int(rate * dur))
    t = np.arange(int(0.18 * rate)) / rate
    for k in range(3):
        i = int((t0 + 0.5 * k) * rate)
        x[i:i + t.size] += 6000 * np.sin(2 * np.pi * 2000 * t)
    return x.astype(np.float32)


def test_bips_trouves_et_decalage():
    rate = stitch.AUDIO_RATE
    a = _with_beeps(rate, 12.0, 3.2, 1)
    b = _with_beeps(rate, 12.0, 5.05, 2)
    assert motion.find_beeps(a, rate) == pytest.approx(3.2, abs=0.03)
    off, conf = motion.beep_offset(a, b, rate)
    assert off == pytest.approx(1.85, abs=0.03)
    assert conf > 0.9
    off2, conf2 = stitch.sync_offset(a, b, rate)
    assert off2 == pytest.approx(1.85, abs=0.03)
    assert conf2 > 0.9


def test_sans_bips_la_correlation_prend_le_relais():
    rng = np.random.default_rng(0)
    assert motion.find_beeps(rng.normal(0, 800, 8000 * 5).astype(np.float32), 8000) is None
