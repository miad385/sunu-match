"""Tests C7 (D-21) — délimitation du terrain, sans GPU.

- point dans le polygone et pieds de la boîte ;
- filtre joueurs / ballon avec marge ;
- polygone qui suit une translation simulée ;
- échec d'estimation géré (dernière position valide conservée) ;
- ByteTrack sur détections simulées (marqueur « infer », paquets locaux).
"""
from __future__ import annotations

import numpy as np
import pytest

from eav.detect import Detection
from eav.pitch import (
    filter_by_pitch,
    foot_in_polygon,
    is_valid_polygon,
    parse_pitch_polygon,
    point_in_polygon,
    to_pixels,
    track_pitch_polygon,
)
from eav.track import track_detections_bytetrack

# Pentagone qui exclut le triangle bas-droit d'une image 160×90.
POLYGONE_NORM = [(0.0, 0.0), (1.0, 0.0), (1.0, 0.5), (0.5, 1.0), (0.0, 1.0)]
W, H = 160, 90


def _polygone_px() -> np.ndarray:
    return to_pixels(POLYGONE_NORM, W, H)


def test_parse_pitch_polygon_valide_et_refus() -> None:
    poly = parse_pitch_polygon("[[0, 0], [1, 0], [1, 1], [0, 1]]")
    assert poly == [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    with pytest.raises(ValueError):
        parse_pitch_polygon("[[0, 0], [1, 0], [1, 1]]")  # 3 points
    with pytest.raises(ValueError):
        parse_pitch_polygon("[[0, 0], [1, 0], [1, 1.5], [0, 1]]")  # hors 0–1
    with pytest.raises(ValueError):
        parse_pitch_polygon("pas du json")
    assert is_valid_polygon([[0, 0], [1, 0], [1, 1], [0, 1]])
    assert not is_valid_polygon([[0, 0], [1, 0], [1, 1]])


def test_point_dans_polygone_et_pieds_de_boite() -> None:
    polygone = _polygone_px()
    assert point_in_polygon((40, 70), polygone)          # dedans
    assert not point_in_polygon((140, 80), polygone)     # triangle exclu
    # Les pieds sont le milieu du BAS de la boîte, pas son centre.
    dedans = Detection(0, "player", 0.9, 30, 30, 50, 70)    # pieds (40, 70)
    dehors = Detection(0, "player", 0.9, 130, 50, 150, 80)  # pieds (140, 80)
    assert foot_in_polygon(dedans, polygone)
    assert not foot_in_polygon(dehors, polygone)
    # Un grand joueur dont le buste dépasse mais les pieds sont dedans compte.
    buste_dehors = Detection(0, "player", 0.9, 20, -50, 60, 70)  # pieds (40, 70)
    assert foot_in_polygon(buste_dehors, polygone)


def test_filtre_terrain_joueurs_et_ballon_avec_marge() -> None:
    polygone = _polygone_px()
    marge = 0.05 * max(W, H)  # 8 px
    detections = [
        Detection(0, "player", 0.9, 30, 30, 50, 70),      # pieds dedans
        Detection(0, "player", 0.8, 130, 50, 150, 80),    # pieds dehors
        Detection(0, "ball", 0.7, 94, 54, 106, 60),       # ballon dedans (100, 60)
        Detection(0, "ball", 0.6, 140, 78, 160, 88),      # ballon loin (150, 88) > marge
        Detection(0, "ball", 0.6, 108, 70, 120, 76),      # ballon à ~3 px du bord < marge
    ]
    kept, excluded = filter_by_pitch(detections, polygone, ball_margin_px=marge)
    assert [d.cls for d in kept] == ["player", "ball", "ball"]
    assert [d.cls for d in excluded] == ["player", "ball"]
    # Sans polygone : rien n'est écarté (dégradation gracieuse).
    kept_all, excluded_none = filter_by_pitch(detections, None, ball_margin_px=marge)
    assert len(kept_all) == len(detections) and excluded_none == []


def _frames_translatees(decalage: tuple[int, int], count: int = 8, size: int = 200):
    """Images synthétiques : un nuage de points fixes qui se déplace comme
    le décor d'un panoramique (translation pure, caméra simulée)."""
    rng = np.random.default_rng(7)
    base = np.zeros((size, size), dtype=np.uint8)
    points = rng.integers(20, size - 20, size=(120, 2))
    for x, y in points:
        base[y, x] = 255
    import cv2

    for k in range(count):
        moved = np.roll(base, shift=(decalage[1] * k, decalage[0] * k), axis=(0, 1))
        yield k, cv2.cvtColor(cv2.GaussianBlur(moved, (5, 5), 0), cv2.COLOR_GRAY2BGR)


def test_polygone_suit_une_translation_simulee() -> None:
    dx, dy = 5, 2
    polygone = [(0.2, 0.2), (0.8, 0.2), (0.8, 0.8), (0.2, 0.8)]
    frames = list(_frames_translatees((dx, dy)))
    result = track_pitch_polygon(iter(frames), polygone, 0, width=200, height=200)
    assert result.failures == 0
    derniere = frames[-1][0]
    depart = result.polygons_px[0]
    arrivee = result.polygons_px[derniere]
    # La translation estimée doit suivre le décor à quelques pixels près.
    deplacement = arrivee.mean(axis=0) - depart.mean(axis=0)
    attendu = np.array([dx * derniere, dy * derniere], dtype=float)
    assert np.allclose(deplacement, attendu, atol=3.0)


def test_echec_estimation_garde_la_derniere_position() -> None:
    """Images sans décor : l'estimation échoue, l'échec est compté, le
    polygone conserve sa dernière position valide, et au bout de 3 échecs
    l'image est marquée non fiable (filtre désactivé par l'appelant)."""
    frames = list(_frames_translatees((0, 0), count=3))
    vide = np.zeros((200, 200, 3), dtype=np.uint8)
    frames += [(k, vide.copy()) for k in range(3, 9)]
    polygone = [(0.2, 0.2), (0.8, 0.2), (0.8, 0.8), (0.2, 0.8)]
    result = track_pitch_polygon(iter(frames), polygone, 0, width=200, height=200)
    assert result.failures >= 5  # les transitions vers le vide échouent
    # Position conservée : identique à celle de la dernière image texturée.
    np.testing.assert_allclose(result.polygons_px[8], result.polygons_px[2], atol=1.0)
    # Garde-fou : non fiable à partir du 3ᵉ échec consécutif, pas avant.
    assert 3 not in result.unreliable and 4 not in result.unreliable
    assert {5, 6, 7, 8} <= result.unreliable


def test_reancrage_orb_annule_la_derive() -> None:
    """La caméra revient sur un décor déjà vu : la correspondance directe
    avec la référence recale le polygone, même si la chaîne est restée
    figée (transition trop brusque pour le flux optique)."""
    from eav.pitch import PitchMotionEstimator

    base = next(iter(_frames_translatees((0, 0), count=1)))[1]
    # Saut de 80 px : au-delà du garde-fou des transitions (0,3 × 200) —
    # la chaîne se fige, seul le ré-ancrage peut recaler.
    import cv2

    saute = cv2.warpAffine(base, np.float32([[1, 0, 80], [0, 1, 0]]), (200, 200),
                           borderMode=cv2.BORDER_REPLICATE)
    estimator = PitchMotionEstimator(
        [(0.2, 0.2), (0.5, 0.2), (0.5, 0.5), (0.2, 0.5)], 0,
        width=200, height=200, keyframe_every=6,
    )
    estimator.add_frame(0, base)            # référence
    for k in range(1, 7):
        estimator.add_frame(k, saute.copy())  # décor décalé, chaîne figée
    result = estimator.finish()
    # Seule la transition 0 → 1 (saut de 80 px) est refusée par le garde-fou ;
    # les images suivantes, identiques entre elles, produisent l'identité.
    assert result.failures == 1
    # Sans ré-ancrage : le polygone est resté à sa position de référence.
    np.testing.assert_allclose(result.polygons_px[1].mean(axis=0),
                               np.array([70.0, 70.0]), atol=2.0)
    # Avec ré-ancrage sur l'image clé 6 : le polygone a suivi le décor.
    np.testing.assert_allclose(result.polygons_px[6].mean(axis=0),
                               np.array([150.0, 70.0]), atol=6.0)


@pytest.mark.infer
def test_bytetrack_personne_qui_traverse_donne_une_piste() -> None:
    """Une personne qui traverse le champ = UNE piste (E-035).

    Marqueur « infer » : exige les paquets locaux supervision + trackers,
    désélectionné en CI comme « gpu » (désélection explicite, pas un skip).
    """
    dets = []
    for f in range(30):
        x = 10 + f * 6
        dets.append(Detection(f, "player", 0.9, x, 40, x + 40, 120))
    tracks = track_detections_bytetrack(dets, frame_rate=10.0)
    assert len(tracks) == 1
    assert len(tracks[0].frames) >= 25


@pytest.mark.infer
def test_bytetrack_survit_a_une_occultation_courte() -> None:
    """Masqué quelques images (passage derrière un poteau), le joueur
    conserve son numéro : c'est tout l'intérêt de ByteTrack (E-035).

    Limite mesurée et assumée : au-delà d'environ 4 images à 10 i/s sans
    chevauchement de boîte, une nouvelle piste est créée — ByteTrack n'a pas
    de ré-identification (l'identité, c'est C8, D-22)."""
    dets = []
    for f in range(40):
        if 15 <= f < 19:  # occultation de 4 images
            continue
        x = 10 + f * 6
        dets.append(Detection(f, "player", 0.9, x, 40, x + 40, 120))
    tracks = track_detections_bytetrack(dets, frame_rate=10.0)
    assert len(tracks) == 1
    assert tracks[0].frames[0] <= 1 and tracks[0].frames[-1] == 39


@pytest.mark.infer
def test_bytetrack_conserve_le_tampon_en_secondes_a_5_images_par_seconde() -> None:
    """Une occultation statique de 1,2 s reste dans le tampon de deux secondes."""
    detections = [Detection(frame, "player", 0.9, 10, 40, 50, 120)
                  for frame in range(24) if not 8 <= frame < 14]
    tracks = track_detections_bytetrack(detections, frame_rate=5.0)
    assert len(tracks) == 1
    assert tracks[0].frames[0] <= 1 and tracks[0].frames[-1] == 23
