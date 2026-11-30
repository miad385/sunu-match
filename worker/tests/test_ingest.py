"""Tests de l'ingestion, sur de vrais fichiers produits par ffmpeg.

Le test central est `test_pic_audio_retrouve` : la vidéo d'essai contient une
montée sonore entre 15 et 18 secondes, exactement la signature d'un but dans un
match amateur. L'ingestion doit la retrouver sans rien savoir du contenu.
"""
from __future__ import annotations

import shutil
from pathlib import Path

import pytest

from eav.ingest import (
    audio_energy,
    concat_segments,
    estimate_shake,
    make_proxy,
    make_thumbs,
    probe,
)

pytestmark = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg absent")
FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture(scope="module")
def clip() -> Path:
    from tests.make_fixtures import make_clip

    path = FIXTURES / "match30s.mp4"
    if not path.exists():
        make_clip(path)
    return path


@pytest.fixture(scope="module")
def segments() -> list[Path]:
    from tests.make_fixtures import make_segments

    existing = sorted(FIXTURES.glob("segment_*.mp4"))
    return existing if len(existing) >= 3 else make_segments()


def test_probe_lit_les_metadonnees_reelles(clip: Path):
    info = probe(clip)
    assert 29 <= info.duration_s <= 31
    assert (info.width, info.height) == (960, 540)
    assert 24 <= info.fps <= 26
    assert info.has_audio is True
    assert info.is_portrait is False
    assert info.codec == "h264"


def test_recollage_des_segments_de_la_capture_mobile(segments: list[Path], tmp_path: Path):
    out = concat_segments(segments, tmp_path / "recolle.mp4")
    info = probe(out)
    # 3 segments de 4 s : on doit retrouver la durée totale, à la marge d'encodage près.
    assert 11.0 <= info.duration_s <= 13.0
    assert info.has_audio is True


def test_proxy_danalyse_a_la_bonne_hauteur_et_sans_audio(clip: Path, tmp_path: Path):
    out = make_proxy(clip, tmp_path / "proxy.mp4", height=360, fps=25)
    info = probe(out)
    assert info.height == 360
    assert info.width % 2 == 0, "largeur impaire : certains décodeurs refusent"
    assert info.has_audio is False, "le proxy d'analyse n'a pas besoin de la piste audio"


def test_vignettes_reparties_sur_toute_la_duree(clip: Path, tmp_path: Path):
    thumbs = make_thumbs(clip, tmp_path / "thumbs", count=6)
    assert len(thumbs) == 6
    assert all(t.exists() and t.stat().st_size > 1000 for t in thumbs)


def test_pic_audio_retrouve(clip: Path):
    """La montée sonore de 15-18 s doit être détectée, et elle seule."""
    energy = audio_energy(clip, window_s=1.0)
    assert energy.rms.size >= 25, "courbe d'énergie trop courte"
    assert energy.peaks_s, "aucun pic détecté alors que le clip en contient un"
    assert any(14.0 <= p <= 19.0 for p in energy.peaks_s), (
        f"pic attendu entre 15 et 18 s, obtenu : {energy.peaks_s}"
    )
    assert len(energy.peaks_s) <= 2, f"trop de faux pics : {energy.peaks_s}"


def test_energie_audio_vide_si_pas_de_piste_sonore(clip: Path, tmp_path: Path):
    """Une vidéo muette ne doit pas faire planter l'étape, juste ne rien produire."""
    muet = make_proxy(clip, tmp_path / "muet.mp4", height=180, fps=10)
    energy = audio_energy(muet)
    assert energy.rms.size == 0
    assert energy.peaks_s == []


def test_indice_de_stabilite_borne(clip: Path):
    shake = estimate_shake(clip, sample_frames=20)
    assert 0.0 <= shake <= 1.0
