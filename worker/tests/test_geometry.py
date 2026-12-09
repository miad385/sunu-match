"""Tests de la géométrie : c'est ici que se joue la justesse de toutes les mesures."""
from __future__ import annotations

import numpy as np
import pytest

from eav.geometry import (
    anthropometric_scale,
    homography_from_points,
    movement_stats,
    pitch_template,
    project_to_pitch,
    smooth_homographies,
    smooth_track,
)

LENGTH, WIDTH = 105.0, 68.0


def synthetic_camera(length_m: float, width_m: float) -> np.ndarray:
    """Homographie terrain -> image d'une caméra de bord de touche surélevée."""
    import cv2

    pitch = np.array([[0, 0], [length_m, 0], [length_m, width_m], [0, width_m]], dtype=np.float64)
    # Image 1280x720 avec une perspective marquée (le fond du terrain est plus resserré).
    image = np.array([[180, 300], [1100, 300], [1270, 700], [10, 700]], dtype=np.float64)
    H = cv2.getPerspectiveTransform(pitch.astype(np.float32), image.astype(np.float32))
    return H


def test_homography_roundtrip_sous_50_cm():
    """Projeter des points connus puis retrouver l'homographie doit boucler au décimètre."""
    tmpl = pitch_template(LENGTH, WIDTH)
    pitch_pts = np.array(list(tmpl.values()), dtype=np.float64)
    H_cam = synthetic_camera(LENGTH, WIDTH)
    image_pts = project_to_pitch(H_cam, pitch_pts)  # ici : terrain -> image

    found = homography_from_points(image_pts, pitch_pts)
    assert found is not None
    assert found.confidence >= 0.8
    back = project_to_pitch(found.matrix, image_pts)
    err = np.nanmax(np.hypot(back[:, 0] - pitch_pts[:, 0], back[:, 1] - pitch_pts[:, 1]))
    assert err < 0.5, f"erreur de reprojection trop élevée : {err:.2f} m"


def test_homographie_refusee_si_trop_peu_de_points():
    """Quatre points presque alignés donnent une matrice instable : on refuse."""
    pts = np.array([[0, 0], [10, 0], [20, 0], [30, 0]], dtype=np.float64)
    assert homography_from_points(pts, pts) is None


def test_projection_renvoie_nan_et_pas_une_valeur_absurde():
    """Un point à l'horizon n'est pas projetable : NaN, donc « non mesurable »."""
    H = np.array([[1, 0, 0], [0, 1, 0], [0, 0, 0]], dtype=np.float64)
    out = project_to_pitch(H, np.array([[5.0, 5.0]]))
    assert np.isnan(out).all()


def test_lissage_homographies_reduit_le_tremblement():
    base = synthetic_camera(LENGTH, WIDTH)
    rng = np.random.default_rng(42)
    noisy = [base * (1 + rng.normal(0, 0.02, (3, 3))) for _ in range(30)]
    smoothed = smooth_homographies(noisy, window=5)
    spread_before = float(np.std([m[0, 0] for m in noisy]))
    spread_after = float(np.std([m[0, 0] for m in smoothed]))
    assert spread_after < spread_before


def test_distance_et_vitesse_dun_joueur_qui_court_droit():
    """100 m en ligne droite en 20 s : 100 m parcourus, environ 18 km/h.

    À 5,05 m/s on est sous le seuil de sprint (5,5 m/s) : c'est une course
    soutenue, pas un sprint. Le compteur doit rester à zéro — un seuil qui
    classerait ça comme un sprint rendrait la statistique inutile.
    """
    dt = 0.2
    n = int(20 / dt)
    xs = np.linspace(0, 100, n)
    pts = np.stack([xs, np.full(n, 34.0)], axis=1)
    st = movement_stats(pts, dt=dt)
    assert 98 <= st.distance_m <= 102
    assert 17.0 <= st.top_speed_kmh <= 19.0
    assert st.sprints == 0


def test_sprint_compte_a_partir_dune_seconde_au_dessus_du_seuil():
    """7 m/s pendant 3 secondes : un sprint, pas trois."""
    dt = 0.2
    n = int(3 / dt) + 1
    xs = np.arange(n) * 7.0 * dt
    pts = np.stack([xs, np.full(n, 34.0)], axis=1)
    st = movement_stats(pts, dt=dt)
    assert st.sprints == 1
    assert 24.0 <= st.top_speed_kmh <= 26.0


def test_teleportation_rejetee_du_cumul():
    """Une erreur de suivi qui déplace un joueur de 60 m en 0,2 s ne doit pas compter."""
    dt = 0.2
    pts = np.array([[0, 34], [1, 34], [61, 34], [62, 34], [63, 34]], dtype=np.float64)
    st = movement_stats(pts, dt=dt)
    assert st.distance_m < 10, "le saut aberrant a été compté dans la distance"
    assert st.confidence < 0.9


def test_echelle_anthropometrique():
    """Des joueurs de 100 px de haut sur l'image donnent environ 1,7 cm par pixel."""
    boxes = np.array([[0, 0, 40, 100]] * 10, dtype=np.float64)
    scale = anthropometric_scale(boxes)
    assert scale is not None
    assert 0.016 < scale < 0.018


def test_echelle_anthropometrique_refuse_trop_peu_de_joueurs():
    assert anthropometric_scale(np.array([[0, 0, 40, 100]])) is None


def test_kalman_traverse_les_trous():
    """Un joueur masqué 1 seconde ne doit pas disparaître de sa trajectoire."""
    dt = 0.2
    n = 50
    pts = np.stack([np.linspace(0, 20, n), np.full(n, 20.0)], axis=1)
    pts[20:25] = np.nan
    out = smooth_track(pts, dt=dt)
    assert np.all(np.isfinite(out)), "le filtre a laissé des trous"
    assert abs(out[22, 0] - pts[19, 0]) < 6.0


@pytest.mark.parametrize("length,width", [(105, 68), (40, 20), (15, 10)])
def test_gabarit_terrain_reste_plausible_sur_petit_camp(length, width):
    """Sur un terrain réduit, les surfaces doivent rétrécir, pas déborder."""
    t = pitch_template(length, width)
    assert t["corner_tr"] == (length, 0.0)
    assert 0 < t["box_left_top"][0] < length / 2
    assert 0 <= t["box_left_top"][1] < width


def test_vitesse_lisse_les_pics_de_jitter_sur_une_image():
    """Un décalage ponctuel sur 1 image est lissé sur ~0,6 s au lieu de produire 35+ km/h."""
    dt = 0.2
    pts = np.array([[float(i), 34.0] for i in range(15)], dtype=np.float64)
    # Pic ponctuel de 1,8 m sur une seule image (sinon vitesse constante 5 m/s = 18 km/h).
    pts[7, 0] += 1.6
    st = movement_stats(pts, dt=dt)
    assert st.top_speed_kmh < 27.0
