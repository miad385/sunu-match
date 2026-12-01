from pathlib import Path

import cv2
import numpy as np

from eav.ingest import estimate_shake


def _write_motion_clip(path: Path, offsets: list[tuple[int, int]]) -> None:
    rng = np.random.default_rng(29)
    texture = rng.integers(0, 256, (180, 340), dtype=np.uint8)
    scene = cv2.GaussianBlur(texture, (5, 5), 0.9)
    with_color = cv2.cvtColor(scene, cv2.COLOR_GRAY2BGR)
    writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"MJPG"), 30, (160, 90))
    assert writer.isOpened()
    try:
        for x, y in offsets:
            writer.write(with_color[y:y + 90, x:x + 160])
    finally:
        writer.release()


def test_camera_fixe(tmp_path: Path) -> None:
    path = tmp_path / "fixe.avi"
    _write_motion_clip(path, [(30, 25)] * 90)
    assert estimate_shake(path) < 0.15


def test_camera_en_panoramique_regulier(tmp_path: Path) -> None:
    path = tmp_path / "panoramique.avi"
    _write_motion_clip(path, [(25 + index, 25) for index in range(90)])
    assert estimate_shake(path) < 0.35


def test_camera_secouee_aleatoirement(tmp_path: Path) -> None:
    path = tmp_path / "secousses.avi"
    rng = np.random.default_rng(17)
    offsets = [(int(x), int(y)) for x, y in rng.integers(10, 38, size=(90, 2))]
    _write_motion_clip(path, offsets)
    assert estimate_shake(path) > 0.6
