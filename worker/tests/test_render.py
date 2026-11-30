"""Tests du montage, sur de vrais fichiers produits par ffmpeg."""
from __future__ import annotations

import shutil
from pathlib import Path

import pytest

from eav.ingest import probe
from eav.render import Highlight, build_reel, cut_clip, find_font, select_highlights

pytestmark = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg absent")
FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture(scope="module")
def clip() -> Path:
    from tests.make_fixtures import make_clip

    path = FIXTURES / "match30s.mp4"
    if not path.exists():
        make_clip(path)
    return path


def test_selection_fusionne_les_fenetres_qui_se_chevauchent():
    """Deux buts à 3 secondes d'écart ne donnent pas deux clips redondants."""
    events = [
        {"type": "goal", "t_ms": 60_000, "side": "A"},
        {"type": "goal", "t_ms": 63_000, "side": "A"},
        {"type": "shot", "t_ms": 300_000, "side": "B"},
    ]
    hl = select_highlights(events, audio_peaks_s=[], duration_s=600)
    assert len(hl) == 2
    buts = [h for h in hl if h.kind == "goal"]
    assert len(buts) == 1
    assert buts[0].end_s - buts[0].start_s >= 20


def test_selection_priorise_les_buts_puis_les_occasions():
    events = [
        {"type": "shot", "t_ms": 10_000, "side": "A"},
        {"type": "goal", "t_ms": 400_000, "side": "B"},
    ]
    hl = select_highlights(events, audio_peaks_s=[], duration_s=600)
    assert hl[0].kind == "goal", "un but doit passer avant une occasion"


def test_pic_audio_isole_devient_un_moment_fort():
    hl = select_highlights([], audio_peaks_s=[120.0], duration_s=600)
    assert len(hl) == 1
    assert hl[0].label == "Moment fort"
    assert hl[0].start_s == 112.0 and hl[0].end_s == 132.0


def test_pic_audio_deja_expliqué_par_un_but_nest_pas_duplique():
    events = [{"type": "goal", "t_ms": 120_000, "side": "A"}]
    hl = select_highlights(events, audio_peaks_s=[121.0], duration_s=600)
    assert len(hl) == 1 and hl[0].kind == "goal"


def test_clip_16_9_habille(clip: Path, tmp_path: Path):
    h = Highlight(start_s=10.0, end_s=20.0, label="BUT", kind="goal", minute=0)
    out = cut_clip(clip, h, tmp_path / "but.mp4", aspect="16:9", team_a="Sacré-Cœur", team_b="Point E")
    info = probe(out)
    assert (info.width, info.height) == (1280, 720)
    assert 9.0 <= info.duration_s <= 11.0


def test_clip_vertical_pour_les_reseaux(clip: Path, tmp_path: Path):
    """Le 9:16 doit vraiment faire 1080x1920, recadré, pas une vidéo étirée."""
    h = Highlight(start_s=12.0, end_s=22.0, label="BUT", kind="goal", focus_x=0.7, minute=0)
    out = cut_clip(clip, h, tmp_path / "but_vertical.mp4", aspect="9:16")
    info = probe(out)
    assert (info.width, info.height) == (1080, 1920)
    assert info.is_portrait is True


def test_bobine_assemble_les_moments_dans_lordre(clip: Path, tmp_path: Path):
    hl = [
        Highlight(start_s=2.0, end_s=7.0, label="Occasion", kind="shot", minute=0),
        Highlight(start_s=14.0, end_s=24.0, label="BUT", kind="goal", minute=0),
    ]
    out = build_reel(clip, hl, tmp_path / "temps_forts.mp4", team_a="A", team_b="B")
    info = probe(out)
    # 5 s + 10 s, à la marge d'encodage près
    assert 13.0 <= info.duration_s <= 17.0
    assert not (tmp_path / "temps_forts" / "_reel").exists(), "les fichiers temporaires doivent être nettoyés"


def test_montage_fonctionne_meme_sans_police(clip: Path, tmp_path: Path, monkeypatch):
    """Sans police installée, on habille sans texte plutôt que d'échouer."""
    monkeypatch.setattr("eav.render.FONT_CANDIDATES", ())
    assert find_font() is None
    h = Highlight(start_s=5.0, end_s=9.0, label="BUT", kind="goal")
    out = cut_clip(clip, h, tmp_path / "sans_police.mp4")
    assert out.exists() and out.stat().st_size > 10_000
