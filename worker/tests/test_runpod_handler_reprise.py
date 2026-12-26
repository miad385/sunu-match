"""Matchs longs sur RunPod : pause au budget de temps et reprise (#634)."""
from __future__ import annotations

import gzip
import json
from pathlib import Path

import pytest

R2 = "abc.r2.cloudflarestorage.com"


def _signed(name: str) -> str:
    return f"https://{R2}/bucket/{name}?X-Amz-Signature=x"


@pytest.fixture
def handler_module(monkeypatch):
    monkeypatch.setenv("SUNU_R2_HOST", R2)
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1] / "runpod"))
    pytest.importorskip("cv2")
    import handler

    return handler


def _payload(resume: bool) -> dict:
    return {"input": {
        "version": 1,
        "source_url": _signed("source.mp4"),
        "checkpoint_url": _signed("checkpoint.json.gz"),
        "put_urls": {name: _signed(name) for name in
                     ("summary.json", "tracks.parquet", "detections.parquet", "web-results.zip",
                      "checkpoint.json.gz")},
        "options": {"web_results": True, "time_budget_s": 60, "resume": resume},
    }}


def test_budget_atteint_renvoie_un_resultat_partiel_et_envoie_le_point(handler_module, monkeypatch):
    from eav.detect_worker import DetectionPaused

    pushed: list[bytes] = []
    monkeypatch.setattr(handler_module, "_download", lambda client, url, target, limit: target.write_bytes(b"x") or 1)
    monkeypatch.setattr(handler_module, "_fetch_checkpoint", lambda client, url, output: False)
    monkeypatch.setattr(handler_module, "_push_checkpoint",
                        lambda client, url, path: pushed.append(path.read_bytes()))

    def fake_analyze(source, output, options, *, deadline, on_checkpoint):
        assert deadline is not None
        output.mkdir(parents=True, exist_ok=True)
        ckpt = output / "detect_checkpoint.json"
        ckpt.write_text(json.dumps({"last_index": 40}), encoding="utf-8")
        raise DetectionPaused(ckpt, 40, 100)

    monkeypatch.setattr(handler_module, "analyze", fake_analyze)
    result = handler_module.handler(_payload(resume=False))
    assert result["partial"] is True
    assert result["progress"] == {"last_frame": 40, "total_frames": 100, "ratio": 0.4}
    assert pushed and json.loads(pushed[-1])["last_index"] == 40


def test_reprise_lit_le_point_seulement_si_demandee(handler_module, monkeypatch):
    calls: list[str] = []
    monkeypatch.setattr(handler_module, "_download", lambda client, url, target, limit: target.write_bytes(b"x") or 1)
    monkeypatch.setattr(handler_module, "_fetch_checkpoint",
                        lambda client, url, output: calls.append(url) or True)

    def fake_analyze(source, output, options, *, deadline, on_checkpoint):
        raise RuntimeError("stop")  # on ne teste que la lecture du point de reprise

    monkeypatch.setattr(handler_module, "analyze", fake_analyze)
    handler_module.handler(_payload(resume=False))
    assert calls == []
    handler_module.handler(_payload(resume=True))
    assert calls == [_signed("checkpoint.json.gz")]


def test_point_de_reprise_compresse_aller_retour(handler_module, tmp_path):
    class _Resp:
        status_code = 200
        content = gzip.compress(b'{"last_index": 7}')

        def raise_for_status(self):
            return None

    class _Client:
        def get(self, url):
            return _Resp()

    assert handler_module._fetch_checkpoint(_Client(), "u", tmp_path / "out") is True
    assert json.loads((tmp_path / "out" / "detect_checkpoint.json").read_text())["last_index"] == 7
