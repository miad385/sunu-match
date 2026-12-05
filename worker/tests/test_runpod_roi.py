"""Vérifications CPU des replis de découpage du worker RunPod."""
from pathlib import Path

import numpy as np


def test_polygone_et_homographie(monkeypatch):
    """Un contour à cinq points peut rogner, une homographie exige quatre coins."""
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1] / "runpod"))
    from engine import normalized_corners, normalized_polygon

    points = [[0.1, 0.2], [0.5, 0.2], [0.9, 0.2], [0.9, 0.7], [0.1, 0.7]]
    assert normalized_polygon(points).shape == (5, 2)
    assert normalized_corners({"polygon": points}) is None
    assert normalized_polygon([[0.2, 0.3], [1]]) is None
    corners = normalized_corners({"polygon": [points[3], points[2], points[0], points[4]]})
    np.testing.assert_allclose(corners, [points[0], points[2], points[3], points[4]])


def test_tuiles_attendent_roi_stable(monkeypatch):
    """Le repli sans ancrage garde la détection globale et suspend le découpage."""
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1] / "runpod"))
    from engine import BatchedDetector

    detector = BatchedDetector({"tiles": True, "tiles_require_roi": True}, Path("fixture"), 25)
    monkeypatch.setattr(detector, "load", lambda: None)
    monkeypatch.setattr(detector, "_predict", lambda items: iter(()))
    detector.infer_batch([np.zeros((720, 1280, 3), dtype=np.uint8)], [0])
    assert detector.frames_seen == 1
    assert detector.tiles_sent == 0
