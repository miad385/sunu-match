"""Studio local de bout en bout (C10) : vraie vidéo, vraie ingestion FFmpeg,
vrai serveur ; seule la détection GPU est remplacée par un faux résultat."""

from __future__ import annotations

import json
import threading
import time
import urllib.request
from pathlib import Path

import cv2
import numpy as np
import pytest
from test_studio import LOUE_SNBOYS, _faux_resultat

import eav.detect_worker
import eav.studio.__main__ as studio_main

VENUE = {"length_m": 105.5, "width_m": 67.5, "marking_template": "full_11",
         "pitch_polygon_m": LOUE_SNBOYS}


def test_studio_complet(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    video = tmp_path / "match.mp4"
    out = cv2.VideoWriter(str(video), cv2.VideoWriter_fourcc(*"mp4v"), 25, (320, 180))
    for i in range(75):
        out.write(np.full((180, 320, 3), (40, 120 + i % 50, 40), dtype=np.uint8))
    out.release()

    seen: dict = {}
    real_serve = studio_main.serve

    def spy_serve(state, port=0):
        seen["state"] = state
        seen["httpd"] = real_serve(state, port)
        return seen["httpd"]

    calls: dict = {}

    def fake_detect(proxy, out_dir, **kw):
        calls.update(kw)
        return _faux_resultat()

    monkeypatch.setattr(studio_main, "serve", spy_serve)
    monkeypatch.setattr(eav.detect_worker, "run_detect", fake_detect)

    outdir = tmp_path / "sortie"
    rc: list[int] = []
    th = threading.Thread(target=lambda: rc.append(studio_main.main(
        [str(video), "--out", str(outdir), "--no-browser", "--format", "8x8"])), daemon=True)
    th.start()
    for _ in range(600):
        if "httpd" in seen:
            break
        time.sleep(0.1)
    state = seen["state"]
    base = f"http://127.0.0.1:{seen['httpd'].server_address[1]}"
    assert (outdir / "ingest" / "proxy.mp4").is_file()

    lms = [{"frame": 0, "name": "pitch_corner_1", "image": [10, 10], "ground": [33.75, 52.75]}]
    req = urllib.request.Request(base + "/api/config", method="POST",
                                 data=json.dumps({"venue": VENUE, "landmarks": lms,
                                                  "capture_profile": "fixed_wide"}).encode())
    assert json.loads(urllib.request.urlopen(req, timeout=5).read())["ok"]
    for _ in range(300):
        if state.phase in ("ready", "error"):
            break
        time.sleep(0.1)
    assert state.phase == "ready", state.message
    assert calls["landmarks"] == lms and calls["match_format"] == "8x8"
    assert calls["venue_map"] is not None

    for name in ("studio.json", "studio-data.js", "player.html", "rapport.html",
                 "studio.css", "studio-common.js"):
        assert (outdir / name).is_file(), name
    data = json.loads((outdir / "studio.json").read_text(encoding="utf-8"))
    assert data["meta"]["video"] == "ingest/proxy.mp4"
    assert data["meta"]["capture_profile"] == "fixed_wide"
    # Le lecteur trouve la vidéo par le serveur, avec lecture par morceaux.
    r = urllib.request.urlopen(urllib.request.Request(
        base + "/ingest/proxy.mp4", headers={"Range": "bytes=0-99"}), timeout=5)
    assert r.status == 206 and len(r.read()) == 100

    # Correction d'équipe : recalcul et enregistrement.
    req = urllib.request.Request(base + "/api/teams", method="POST",
                                 data=json.dumps({"4": "autres"}).encode())
    assert json.loads(urllib.request.urlopen(req, timeout=10).read())["ok"]
    data = json.loads((outdir / "studio.json").read_text(encoding="utf-8"))
    assert data["teams"]["4"]["source"] == "validated"
    assert json.loads((outdir / "equipes.json").read_text()) == {"4": "autres"}

    state.stop.set()
    th.join(timeout=10)
    assert rc == [0]


def test_progression_ne_change_pas_la_detection(tmp_path: Path) -> None:
    """La notification suit les images réellement lues et préserve les résultats."""
    from test_detect_worker import FakeDetector

    video = tmp_path / "clip.mp4"
    writer = cv2.VideoWriter(str(video), cv2.VideoWriter_fourcc(*"mp4v"), 25, (160, 90))
    for _ in range(13):
        writer.write(np.full((90, 160, 3), (0, 128, 0), dtype=np.uint8))
    writer.release()
    first = eav.detect_worker.run_detect(video, tmp_path / "cli", detector=FakeDetector())
    progress: list[tuple[float, str]] = []
    other = eav.detect_worker.run_detect(video, tmp_path / "app", detector=FakeDetector(),
                                        on_progress=lambda fraction, msg: progress.append((fraction, msg)))
    assert first.ball_detections == other.ball_detections
    for key in ("players_per_frame", "ball_visibility", "track_median_frames", "confidence"):
        assert first.summary[key] == other.summary[key]
    fractions = [fraction for fraction, _ in progress]
    assert fractions[0] == 0 and fractions[-1] == 1
    assert len(fractions) >= 4 and fractions == sorted(fractions)


def test_application_bibliotheque_locale(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """L’accueil ne sert que la bibliothèque et exige une requête de même origine."""
    import urllib.error
    from functools import partial

    from eav.studio import app

    monkeypatch.setattr(app, "REPO", tmp_path)
    studio = app.StudioApp(tmp_path / "studio")
    (studio.venues / "test.json").write_text('{"width_m": 68}', encoding="utf-8")
    studio.map_action("test.json", "copie", duplicate=True)
    studio.map_action("copie.json", "terrain", duplicate=False)
    server = app.AppServer(("127.0.0.1", 0), studio.handler())
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.server_port}"
    request = partial(urllib.request.urlopen, timeout=5)
    try:
        assert b"Mes analyses" in request(base + "/").read()
        assert json.loads(request(base + "/api/library").read())["venues"] == ["terrain.json", "test.json"]
        bad_origin = urllib.request.Request(base + "/api/new", method="POST", data=b"{}")
        with pytest.raises(urllib.error.HTTPError) as exc:
            request(bad_origin)
        assert exc.value.code == 403
        unconfirmed = urllib.request.Request(base + "/api/trash", method="POST",
                                             data=b"{}", headers={"Origin": base})
        with pytest.raises(urllib.error.HTTPError) as exc:
            request(unconfirmed)
        assert exc.value.code == 400
        studio.last_activity -= 61
        assert studio.expired()
        studio.busy = True
        assert not studio.expired()
    finally:
        server.shutdown()
        server.server_close()


def test_gabarits_et_formats() -> None:
    """Chaque préréglage donne un gabarit borné et les points du futsal sont à 6 et 10 m."""
    from eav.calibration import (
        VenueMap,
        expected_from_format,
        full_pitch_polygon,
        landmark_points,
        marking_segments,
    )
    from eav.studio.match import FORMATS

    for fmt, expected in [("11x11", 22), ("9x9", 18), ("8x8", 16), ("7x7", 14), ("5x5", 10), ("futsal", 10)]:
        length, width, template = FORMATS[fmt]
        venue = VenueMap(length, width, template, pitch_polygon_m=full_pitch_polygon(width, length))
        assert venue.pitch_polygon_m == [(0, 0), (width, 0), (width, length), (0, length)]
        assert expected_from_format(fmt) == (expected, expected + 2)
        segments = marking_segments(venue)
        assert len(segments) > 30
        assert all(0 <= x <= width and 0 <= y <= length for s in segments for x, y in (s[:2], s[2:]))
    futsal = landmark_points(VenueMap(40, 20, "futsal"))
    assert futsal["penalty_north"] == (10, 6) and futsal["second_penalty_north"] == (10, 10)
    assert marking_segments(VenueMap(50, 30, FORMATS["custom"][2])) == []
    assert expected_from_format("6 × 6") == (12, 14) and expected_from_format("custom") is None


def test_profils_de_camera_et_reperes() -> None:
    """Poste connu, inconnu, drone et caméra mobile appliquent les règles de D-31."""
    from eav.studio.match import required_landmark_count, validate_configuration

    assert [required_landmark_count("fixed_wide", seen) for seen in (True, False)] == [3, 4]
    assert required_landmark_count("overhead", True) == 4
    venue = {**VENUE, "spot": {"x_m": 2, "y_m": 5, "height_m": 3}}
    names = ["corner_nw", "corner_ne", "corner_se", "corner_sw"]
    series = [{"frame": 0, "name": name} for name in names]
    fixed = {"capture_profile": "fixed_wide", "venue": venue, "landmarks": series[:3]}
    assert validate_configuration(fixed, 10_000) == [series[:3]]
    for profile in ("handheld", "broadcast"):
        with pytest.raises(ValueError, match="deuxième"):
            validate_configuration({**fixed, "capture_profile": profile}, 10_000)
        assert len(validate_configuration({**fixed, "capture_profile": profile,
                  "landmarks": series + [{**point, "frame": 20} for point in series]}, 10_000)) == 2
    drone = {**fixed, "capture_profile": "overhead", "landmarks": series}
    assert validate_configuration(drone, 10_000) == [series]
    assert "spot" not in drone["venue"]


def test_tuiles_source_et_echelle_de_l_apercu(tmp_path: Path) -> None:
    """Le détecteur voit l’original et les quatre quarts, le lecteur reçoit ses pixels."""
    from eav.detect import Detection, SourceDetector, overlapping_quadrants, suppress_overlaps

    source = tmp_path / "source.mp4"
    writer = cv2.VideoWriter(str(source), cv2.VideoWriter_fourcc(*"mp4v"), 20, (320, 180))
    writer.write(np.zeros((180, 320, 3), dtype=np.uint8))
    writer.release()

    class FakeSource:
        def __init__(self):
            self.shapes = []

        def infer_batch(self, frames, indices):
            self.shapes.append(frames[0].shape[:2])
            return [Detection(indices[0], "player", 0.9, 10, 8, 32, 28),
                    Detection(indices[0], "ball", 0.8, 40, 30, 48, 38)]

    model = FakeSource()
    detector = SourceDetector(model, source, 20)
    try:
        found = detector.infer_batch([np.zeros((90, 160, 3), dtype=np.uint8)], [0])
    finally:
        detector.close()
    assert model.shapes == [(180, 320), *[(97, 173)] * 4]
    assert overlapping_quadrants(320, 180)[-1] == (147, 83, 320, 180)
    assert len(found) == 8
    assert any(d.cls == "ball" and d.x1 == 93.5 and d.y1 == 56.5 for d in found)
    same_box = [Detection(0, "ball", 0.9, 1, 1, 10, 10), Detection(0, "ball", 0.6, 2, 1, 10, 10)]
    assert suppress_overlaps(same_box) == same_box[:1]


def test_tuiles_adaptatives_ballon_uniquement_si_absent(tmp_path: Path) -> None:
    """Si les joueurs font 30-85 px et le ballon manque en plein cadre, les tuiles
    ne tournent que pour le chercher ; s'il est déjà trouvé, aucun tuilage inutile."""
    from eav.detect import Detection, SourceDetector

    source = tmp_path / "source.mp4"
    writer = cv2.VideoWriter(str(source), cv2.VideoWriter_fourcc(*"mp4v"), 20, (320, 180))
    for _ in range(3):
        writer.write(np.zeros((180, 320, 3), dtype=np.uint8))
    writer.release()

    class AdaptiveFake:
        def __init__(self, emit_ball_on_full: bool) -> None:
            self.emit_ball_on_full = emit_ball_on_full
            self.shapes: list[tuple[int, int]] = []

        def infer_batch(self, frames, indices):
            shape = frames[0].shape[:2]
            self.shapes.append(shape)
            if shape == (180, 320):
                out = [Detection(indices[0], "player", 0.9, 10, 10, 30, 55)]  # hauteur 45 px
                if self.emit_ball_on_full:
                    out.append(Detection(indices[0], "ball", 0.8, 50, 50, 56, 56))
                return out
            return [Detection(indices[0], "ball", 0.7, 20, 20, 26, 26)]

    # Ballon déjà trouvé en plein cadre -> 1 passe seulement.
    m1 = AdaptiveFake(emit_ball_on_full=True)
    d1 = SourceDetector(m1, source, 20)
    try:
        found1 = d1.infer_batch([np.zeros((90, 160, 3), dtype=np.uint8)], [0])
    finally:
        d1.close()
    assert m1.shapes == [(180, 320)]
    assert any(d.cls == "ball" for d in found1)

    # Ballon manquant en plein cadre -> 4 tuiles, seul le ballon est ajouté.
    m2 = AdaptiveFake(emit_ball_on_full=False)
    d2 = SourceDetector(m2, source, 20)
    try:
        found2 = d2.infer_batch([np.zeros((90, 160, 3), dtype=np.uint8)], [0])
    finally:
        d2.close()
    assert len(m2.shapes) == 5
    assert sum(1 for d in found2 if d.cls == "player") == 1
    assert any(d.cls == "ball" for d in found2)
