"""Tests du lien profond sunu-studio:// et des contrôles UX setup.html."""
from __future__ import annotations

import json
import threading
from pathlib import Path
from urllib.request import Request, urlopen

from eav.studio.app import HOST, PORT, AppServer, StudioApp, parse_studio_launch_arg
from eav.studio.server import StudioState


def test_parse_studio_launch_arg_with_valid_match() -> None:
    url = parse_studio_launch_arg(["sunu-studio://open?match=81c24fe2-0795-4e1d-95f3-73f6b061f29a"])
    assert url == f"http://{HOST}:{PORT}/?match=81c24fe2-0795-4e1d-95f3-73f6b061f29a"


def test_parse_studio_launch_arg_rejects_invalid_match() -> None:
    base = f"http://{HOST}:{PORT}/"
    assert parse_studio_launch_arg([]) == base
    assert parse_studio_launch_arg(["sunu-studio://open?match=not-a-uuid"]) == base
    assert parse_studio_launch_arg(["https://evil.example/?match=123"]) == base


def test_setup_html_contains_zoom_pan_legend_and_ai_modes() -> None:
    setup = (Path(__file__).resolve().parents[1] / "src" / "eav" / "studio" / "static" / "setup.html").read_text(encoding="utf-8")
    for marker in ("stageViewport", "toolPan", "zoomBy(", "pointList", "setCalibMode('auto')", "applyAiAsEditable", "smartContinue()"):
        assert marker in setup


def test_reouverture_depuis_la_bibliotheque_sans_serveur_de_session(tmp_path: Path) -> None:
    app = StudioApp(tmp_path)
    folder = app.analyses / "match-terminé"
    folder.mkdir()
    video = folder / "ingest" / "proxy.mp4"
    video.parent.mkdir()
    video.write_bytes(b"12345678")
    (folder / "analyse.json").write_text('{"phase":"ready"}', encoding="utf-8")
    (folder / "player.html").touch()
    (folder / "rapport.html").touch()
    (folder / "studio-data.js").write_text('window.STUDIO = {};', encoding="utf-8")
    state = StudioState(folder, video, {}, None)
    state.phase = "ready"
    # Le catalogue ne doit pas dépendre de ce serveur, même lorsqu'il est encore enregistré.
    app.sessions[folder.name] = state, object()
    with AppServer((HOST, 0), app.handler()) as httpd:
        service = threading.Thread(target=httpd.serve_forever, daemon=True)
        service.start()
        base = f"http://{HOST}:{httpd.server_port}"
        try:
            with urlopen(base + "/api/library", timeout=5) as response:
                entry = json.load(response)["analyses"][0]
            assert entry["player"] == "/analyses/match-termin%C3%A9/player.html"
            app.sessions.clear()
            with urlopen(base + entry["player"], timeout=5) as response:
                assert b"SUNU MATCH" in response.read()
            location = base + entry["player"].removesuffix("player.html")
            with urlopen(location + "studio-data.js", timeout=5) as response:
                assert response.headers["Cache-Control"] == "no-store"
            with urlopen(Request(location + "ingest/proxy.mp4", headers={"Range": "bytes=2-3"}), timeout=5) as response:
                assert response.status == 206
                assert response.read() == b"34"
        finally:
            httpd.shutdown()
            service.join(timeout=5)
