"""Tests du lien profond sunu-studio:// et des contrôles UX setup.html."""
from __future__ import annotations

from pathlib import Path

from eav.studio.app import HOST, PORT, parse_studio_launch_arg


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
