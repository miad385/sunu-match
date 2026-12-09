"""Vérifications du convertisseur SoccerTrack v2 -> manifeste benchmark.py."""
from __future__ import annotations

import json
from pathlib import Path


def test_convertisseur_gsr_vers_manifeste_benchmark(tmp_path: Path, monkeypatch):
    """Un GSR JSON 4K se convertit en manifeste 720p compatible avec benchmark.score."""
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1] / "runpod"))
    from benchmark import score
    from soccertrack import build_manifest, load_gsr_annotations

    gsr = tmp_path / "gsr.json"
    gsr.write_text(json.dumps({
        "images": [
            {"image_id": "1", "width": 3840, "height": 2160},
            {"image_id": "2", "width": 3840, "height": 2160},
            {"image_id": "6", "width": 3840, "height": 2160},
        ],
        "categories": [{"id": 1, "name": "player"}, {"id": 4, "name": "ball"}],
        "annotations": [
            {"image_id": "1", "category_id": 1, "bbox_image": {"x": 300, "y": 600, "w": 90, "h": 240}},
            {"image_id": "2", "category_id": 1, "bbox_image": {"x": 310, "y": 600, "w": 90, "h": 240}},
            {"image_id": "6", "category_id": 1, "bbox_image": {"x": 600, "y": 600, "w": 90, "h": 240}},
            {"image_id": "6", "category_id": 4, "bbox_image": {"x": 1500, "y": 900, "w": 30, "h": 30}},
        ],
    }), encoding="utf-8")

    frames, detected = load_gsr_annotations(gsr)
    assert detected == (3840, 2160)
    manifest = build_manifest(
        source_key="benchmarks/soccertrack/match_01_720p.mp4",
        raw_frames=frames,
        src_size=detected,
        dst_size=(1280, 720),
        source_fps=25.0,
        sample_fps=5.0,
    )
    assert set(manifest["annotations"].keys()) == {"0", "5"}
    # Frame 0 : [300, 600, 390, 840] en 4K -> /3 en 720p = [100, 200, 130, 280]
    assert manifest["annotations"]["0"] == [{"cls": "player", "xyxy": [100.0, 200.0, 130.0, 280.0]}]
    assert manifest["annotations"]["5"][1] == {"cls": "ball", "xyxy": [500.0, 300.0, 510.0, 310.0]}

    predictions = {
        "0": [{"cls": "player", "conf": 0.9, "x1": 100.0, "y1": 200.0, "x2": 130.0, "y2": 280.0}],
        "5": [
            {"cls": "player", "conf": 0.9, "x1": 200.0, "y1": 200.0, "x2": 230.0, "y2": 280.0},
            {"cls": "ball", "conf": 0.8, "x1": 500.0, "y1": 300.0, "x2": 510.0, "y2": 310.0},
        ],
    }
    assert score(manifest["annotations"], predictions, "player")["recall"] == 1.0
    assert score(manifest["annotations"], predictions, "ball")["precision"] == 1.0


def test_convertisseur_mot_avec_ballon_et_plafond(tmp_path: Path, monkeypatch):
    """Les fichiers MOT joueurs + ballon se fusionnent et gardent le ballon sous plafond."""
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1] / "runpod"))
    from soccertrack import build_manifest, load_mot_annotations

    players = tmp_path / "gt_players.csv"
    players.write_text(
        "frame,id,bb_left,bb_top,bb_width,bb_height,conf\n"
        "1,7,300,300,60,180,1\n"
        "6,7,330,300,60,180,1\n"
        "11,7,360,300,60,180,1\n",
        encoding="utf-8",
    )
    ball = tmp_path / "gt_ball.txt"
    ball.write_text("11,1,900,450,30,30,1,-1,-1,-1\n", encoding="utf-8")

    frames = load_mot_annotations(players)
    for frame_idx, items in load_mot_annotations(ball, default_cls="ball").items():
        frames.setdefault(frame_idx, []).extend(items)

    manifest = build_manifest(
        source_key="benchmarks/soccertrack/match_02_720p.mp4",
        raw_frames=frames,
        src_size=(3840, 2160),
        dst_size=(1280, 720),
        source_fps=25.0,
        sample_fps=5.0,
        max_frames=1,
    )
    assert "0" in manifest["annotations"]
    assert "10" in manifest["annotations"]
    assert any(item["cls"] == "ball" for item in manifest["annotations"]["10"])


def test_convertisseur_mot_index_zero_base(tmp_path: Path, monkeypatch):
    """Un MOT déjà indexé à 0 (comme les clips SoccerTrack v2) conserve la frame 0."""
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1] / "runpod"))
    from soccertrack import build_manifest, load_mot_annotations

    mot = tmp_path / "128057.txt"
    mot.write_text("0,1,400,200,40,80,-1,-1,-1,-1\n5,1,420,200,40,80,-1,-1,-1,-1\n", encoding="utf-8")
    frames = load_mot_annotations(mot)
    assert set(frames.keys()) == {0, 5}
    manifest = build_manifest("benchmarks/test.mp4", frames, src_size=(4096, 1080), dst_size=(1280, 338))
    assert set(manifest["annotations"].keys()) == {"0", "5"}
