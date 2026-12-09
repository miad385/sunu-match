"""Tests du rattachement privé Studio -> match en ligne (hors réseau)."""
from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

import numpy as np
import pytest
from test_studio import LOUE_SNBOYS, _faux_resultat

from eav.jobs import JobClient
from eav.local_worker import MAX_FILE_BYTES, IngestStorage
from eav.studio.analysis import build_studio
from eav.studio.publish import publish_studio_analysis


def _make_analysis(tmp_path: Path, *, proxy_size: int = 1024) -> Path:
    analysis_dir = tmp_path / "match_studio"
    (analysis_dir / "ingest").mkdir(parents=True)
    (analysis_dir / "ingest" / "proxy.mp4").write_bytes(b"0" * proxy_size)
    vm = SimpleNamespace(pitch_polygon_m=LOUE_SNBOYS, length_m=105.5, width_m=67.5,
                         marking_template="full_11", custom_lines=[], pitch_lines=[])
    feats = {t: np.array([60.0, 200.0, 180.0]) for t in (1, 2, 3)} | \
            {t: np.array([60.0, 90.0, 160.0]) for t in (4, 5, 6)}
    data = build_studio(_faux_resultat(), proxy=None, venue_map=vm, fps=25.0, step_fps=5.0,
                        width=1280, height=720, team_features=feats)
    (analysis_dir / "studio.json").write_text(json.dumps(data), encoding="utf-8")
    return analysis_dir


def test_publish_dry_run_et_refus_proxy_trop_lourd(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    analysis_dir = _make_analysis(tmp_path, proxy_size=2048)
    match_id, rec_id = str(uuid4()), str(uuid4())
    dry = publish_studio_analysis(analysis_dir, match_id, rec_id, dry_run=True)
    assert dry["dry_run"] is True and "meta.json" in dry["files"] and dry["proxy_bytes"] == 2048

    monkeypatch.setattr("eav.studio.publish.MAX_FILE_BYTES", 512)
    with pytest.raises(ValueError, match="trop volumineux"):
        publish_studio_analysis(analysis_dir, match_id, rec_id, dry_run=True)

    dry_skip = publish_studio_analysis(analysis_dir, match_id, rec_id, skip_proxy=True, dry_run=True)
    assert dry_skip["proxy_bytes"] == 0


def test_publish_studio_vers_stockage_prive(tmp_path: Path) -> None:
    analysis_dir = _make_analysis(tmp_path, proxy_size=1024)
    match_id, rec_id = str(uuid4()), str(uuid4())
    jobs = Mock(spec=JobClient)
    storage = Mock(spec=IngestStorage)
    jobs.select.return_value = [{"id": rec_id, "match_id": match_id}]

    res = publish_studio_analysis(analysis_dir, match_id, rec_id, jobs=jobs, storage=storage)
    assert res["dry_run"] is False
    keys = [c.args[2] for c in storage.upload_object.call_args_list]
    assert f"{match_id}/{rec_id}/analyse/meta.json" in keys
    assert f"{match_id}/{rec_id}/proxy.mp4" in keys
    jobs.update.assert_called_once_with("recordings", {"id": rec_id}, {
        "proxy_uri": f"proxies/{match_id}/{rec_id}/proxy.mp4",
        "status": "ready",
    })
    assert MAX_FILE_BYTES == 50_000_000


def test_publish_studio_bascule_vers_r2_au_dela_de_50_mo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    analysis_dir = _make_analysis(tmp_path, proxy_size=2048)
    match_id, rec_id = str(uuid4()), str(uuid4())
    jobs = Mock(spec=JobClient)
    storage = Mock(spec=IngestStorage)
    jobs.select.return_value = [{"id": rec_id, "match_id": match_id}]
    fake_r2 = Mock()

    monkeypatch.setattr("eav.studio.publish.MAX_FILE_BYTES", 512)
    monkeypatch.setattr("eav.studio.publish._r2_client", lambda: fake_r2)

    res = publish_studio_analysis(analysis_dir, match_id, rec_id, jobs=jobs, storage=storage)
    fake_r2.upload_file.assert_called_once()
    assert f"r2://matches/{match_id}/{rec_id}/proxy.mp4" in res["uploaded"]
