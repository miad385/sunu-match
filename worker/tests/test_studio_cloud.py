"""Tests du client cloud Studio (authentification Supabase, matches et publication)."""
from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import Mock

import pytest

from eav.studio.cloud import StudioCloudClient


def test_cloud_session_et_sync_analyse(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VITE_SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("VITE_SUPABASE_PUBLISHABLE_KEY", "anon-key")
    cli = StudioCloudClient(tmp_path)
    assert cli.configured is True
    assert cli.status()["signed_in"] is False

    cli._write_session({
        "access_token": "tok-123",
        "refresh_token": "ref-123",
        "user": {"id": "user-1", "email": "coach@sunu.sn", "name": "Coach"},
    })
    st = cli.status()
    assert st["signed_in"] is True
    assert st["user"]["email"] == "coach@sunu.sn"
    assert "access_token" not in json.dumps(st)

    analysis_dir = tmp_path / "match_test"
    analysis_dir.mkdir()
    studio_data = {
        "meta": {"schema": 1, "fps": 10.0, "step_fps": 10.0, "width": 1280, "height": 720,
                 "duration_ms": 1000, "pitch_length_m": 105.0, "pitch_width_m": 68.0},
        "quality": {"indicative": False, "confidence": 0.9, "calibrated_frame_rate": 1.0,
                    "ball_visibility": 0.8, "ball_ground_rate": 0.8, "reproj_error_px": 1.5,
                    "capture_profile": "fixed_wide"},
        "team_stats": {"A": {"possession": 52, "distance_m": 100.0},
                       "B": {"possession": 48, "distance_m": 95.0}},
        "players": [],
        "timeline": [],
    }
    (analysis_dir / "studio.json").write_text(json.dumps(studio_data), encoding="utf-8")

    monkeypatch.setattr(
        "eav.web_results.web_payloads",
        lambda _data: {"analyse/meta.json": b'{"schema":1}'},
    )

    calls: list[tuple[str, str]] = []

    def fake_request(method: str, path: str, **_kwargs):
        calls.append((method, path))
        resp = Mock()
        resp.status_code = 200
        resp.text = "[]"
        resp.json.return_value = [{"id": "rec-1"}] if "recordings?" in path and method == "GET" else []
        return resp

    monkeypatch.setattr(cli, "_request", fake_request)
    out = cli.sync_analysis(analysis_dir, "match-1")
    assert out["match_id"] == "match-1"
    assert any(m == "POST" and "/storage/v1/object/proxies/match-1/rec-1/analyse/meta.json" in p for m, p in calls)
    assert any(m == "POST" and p == "/rest/v1/notifications" for m, p in calls)

    cli.logout()
    assert cli.status()["signed_in"] is False
