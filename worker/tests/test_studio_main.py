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
