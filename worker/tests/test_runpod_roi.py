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


def test_panoramique_et_recuperation_ballon(monkeypatch):
    """Un flux panoramique est découpé et le ballon déclenche une passe ciblée basse confiance."""
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1] / "runpod"))
    from engine import BatchedDetector

    seen_calls = []
    detector = BatchedDetector({"tiles": False, "tiles_require_roi": False}, Path("fixture"), 25)
    monkeypatch.setattr(detector, "load", lambda: None)

    def fake_predict(items, threshold=None):
        seen_calls.append((len(items), threshold))
        return iter(())

    monkeypatch.setattr(detector, "_predict", fake_predict)
    detector.infer_batch([np.zeros((720, 1920, 3), dtype=np.uint8)], [0])
    # 1 passe principale + 1 passe ballon à <= 0.22
    assert len(seen_calls) == 2
    assert seen_calls[1][1] <= 0.22


def test_handler_source_url_autorise_r2_et_supabase(monkeypatch):
    """handler accepte R2 ou Supabase Storage signé en lecture, mais exige R2 en écriture."""
    import pytest

    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1] / "runpod"))
    monkeypatch.setenv("SUNU_R2_HOST", "acct.r2.cloudflarestorage.com")
    from handler import allowed_source_url, signed_r2_url

    r2_url = "https://acct.r2.cloudflarestorage.com/bucket/a.mp4?X-Amz-Signature=deadbeef"
    supa_url = "https://vxhx.supabase.co/storage/v1/object/sign/proxies/m/r/proxy.mp4?token=abc"
    evil_url = "https://evil.example/video.mp4?token=abc"

    assert allowed_source_url(r2_url) == r2_url
    assert allowed_source_url(supa_url) == supa_url
    with pytest.raises(ValueError):
        allowed_source_url(evil_url)
    with pytest.raises(ValueError):
        signed_r2_url(supa_url)


def test_recalage_translation_ou_homographie(monkeypatch):
    """Lot 7C : un point se ramène au cadre de référence par décalage ou par homographie."""
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1] / "runpod"))
    from engine import to_reference

    pts = np.array([[100.0, 200.0], [300.0, 50.0]])
    np.testing.assert_allclose(to_reference(pts, (10, -5)), [[90, 205], [290, 55]])
    H = np.array([[1, 0, -10], [0, 1, 5], [0, 0, 1]], dtype=np.float64)
    np.testing.assert_allclose(to_reference(pts, H), [[90, 205], [290, 55]], atol=1e-4)
