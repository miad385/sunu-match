"""Tests Lot 3A — Réalisme du suivi ballon (sol + aérien) et événements (tirs / passes)."""

from __future__ import annotations

import numpy as np

from eav.events import NO_CARRIER, detect_passes, detect_shots
from eav.studio.analysis import (
    despike_ball_ground,
    detect_aerial_image_arcs,
    fill_ball_ground_track,
)

LENGTH, WIDTH, DT = 105.0, 68.0, 0.2
SIDES = {1: "A", 2: "A", 3: "B"}


def test_pics_homographie_et_jitter_ne_creent_aucun_tir_fantome() -> None:
    """Un pic d'homographie (> 42 m/s) ou un aller-retour 1 image ne doit jamais compter comme tir."""
    n = 30
    ball = np.tile(np.array([75.0, 34.0]), (n, 1))
    # 1) Téléportation supersonique : 20 m en 0,2 s = 100 m/s
    ball[6] = [95.0, 34.0]
    ball[7] = [95.2, 34.0]
    # 2) Jitter 1 image vers le but puis retour en arrière : 4 m en 0,2 s = 20 m/s puis retour
    ball[15] = [79.0, 34.0]
    ball[16] = [75.2, 34.0]
    carrier = np.full(n, NO_CARRIER)
    carrier[3:6] = 1
    carrier[12:15] = 1
    shots = detect_shots(ball, carrier, SIDES, DT, LENGTH, WIDTH)
    assert shots == []


def test_passe_tendue_vers_coequipier_nest_pas_un_tir() -> None:
    """Une passe rapide vers un attaquant devant la surface compte en passe, pas en tir."""
    n = 25
    ball = np.zeros((n, 2))
    ball[:, 1] = 34.0
    ball[0:4, 0] = 70.0
    ball[4:9, 0] = np.linspace(73.0, 88.0, 5)  # 15 m en 0,8 s (~18,7 m/s vers le but)
    ball[9:15, 0] = 88.0
    ball[15:, 0] = 88.0
    carrier = np.full(n, NO_CARRIER)
    carrier[0:4] = 1
    carrier[9:15] = 2

    shots = detect_shots(ball, carrier, SIDES, DT, LENGTH, WIDTH)
    passes = detect_passes(carrier, SIDES, ball, DT)
    assert shots == []
    assert len(passes) == 1 and passes[0].type == "pass"


def test_oscillations_porteur_et_trou_long_ne_creent_pas_de_passes_fantomes() -> None:
    """Les micro-oscillations 1 image et les arrêts de jeu > 6 s sont ignorés."""
    # Oscillation 1 image : 1 -> 2 -> 1 -> 2 toutes les 0,2 s
    n = 12
    ball = np.array([[40.0 + (4.0 if k % 2 else 0.0), 34.0] for k in range(n)])
    carrier = np.array([1 if k % 2 == 0 else 2 for k in range(n)])
    assert detect_passes(carrier, SIDES, ball, DT) == []

    # Arrêt de jeu de 8 secondes entre deux porteurs confirmés
    n2 = 60
    ball2 = np.tile(np.array([30.0, 34.0]), (n2, 1))
    ball2[48:] = [50.0, 34.0]
    carrier2 = np.full(n2, NO_CARRIER)
    carrier2[0:4] = 1
    carrier2[48:53] = 2
    assert detect_passes(carrier2, SIDES, ball2, DT) == []

    # Téléportation à 100 m/s entre deux porteurs confirmés
    n3 = 14
    ball3 = np.tile(np.array([20.0, 34.0]), (n3, 1))
    ball3[6:] = [80.0, 34.0]  # 60 m en 0,4 s = 150 m/s
    carrier3 = np.full(n3, NO_CARRIER)
    carrier3[0:5] = 1
    carrier3[6:11] = 2
    assert detect_passes(carrier3, SIDES, ball3, DT) == []


def test_despike_ball_ground_supprime_pic_en_v_et_conserve_course_reelle() -> None:
    """Un pic isolé en V de 12 m est retiré sans altérer une course rectiligne au sol."""
    ball = np.array([
        [30.0, 34.0],
        [32.0, 34.0],
        [45.0, 12.0],  # faux positif isolé (détour en V)
        [36.0, 34.0],
        [38.0, 34.0],
    ])
    dropped = despike_ball_ground(ball, dt=DT)
    assert dropped == 1
    assert np.isnan(ball[2]).all()
    assert fill_ball_ground_track(ball, dt=DT) == 1
    assert np.allclose(ball[2], [34.0, 34.0])


def test_arc_aerien_en_pixels_corrige_projection_au_sol() -> None:
    """Un lob parabolique (y image qui monte puis redescend) est marqué aérien et sa trace au sol redressée."""
    frames = [0, 5, 10, 15, 20, 25, 30]
    # En pixels : le ballon monte de 65 px au sommet (y diminue) puis retombe.
    ball_px: dict[int, list[float]] = {}
    ball_m = np.zeros((len(frames), 2))
    for k, f in enumerate(frames):
        alpha = k / (len(frames) - 1)
        cx = 200.0 + 400.0 * alpha
        lift = 65.0 * 4.0 * alpha * (1.0 - alpha)
        cy = 400.0 - lift
        ball_px[f] = [cx - 6.0, cy - 6.0, cx + 6.0, cy + 6.0]
        # Homographie faussée : la hauteur projette le ballon 9 m trop loin sur y_m.
        ball_m[k] = [25.0 + 30.0 * alpha, 34.0 - 9.0 * 4.0 * alpha * (1.0 - alpha)]

    aerial = detect_aerial_image_arcs(frames, ball_px, ball_m, dt=DT)
    assert aerial == {5, 10, 15, 20, 25}
    for k, f in enumerate(frames):
        if f in aerial:
            ball_m[k] = np.nan
    filled = fill_ball_ground_track(ball_m, dt=DT)
    assert filled == 5
    # La trajectoire reconstruite au sol suit bien la droite y = 34.0 m.
    assert np.allclose(ball_m[:, 1], 34.0, atol=1e-6)
