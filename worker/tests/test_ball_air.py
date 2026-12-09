"""Ballon en l'air et ballon roulant mal détecté : trace au sol de la vue 2D."""
import numpy as np

from eav.studio.analysis import fill_ball_ground_track, is_ball_aerial


def test_saut_au_sol_impossible_signale_un_ballon_leve():
    depart = (10.0, np.array([30.0, 20.0]))
    # 0,2 s plus tard, la projection est 25 m plus loin : 125 m/s → en l'air.
    assert is_ball_aerial(depart, (10.2, np.array([55.0, 20.0])), in_pitch=True)
    # 2 m en 0,2 s = 10 m/s : ballon au sol.
    assert not is_ball_aerial(depart, (10.2, np.array([32.0, 20.0])), in_pitch=True)


def test_sortie_du_terrain_juste_apres_le_sol_est_un_ballon_leve():
    depart = (5.0, np.array([95.0, 30.0]))
    assert is_ball_aerial(depart, (5.4, np.array([99.0, 30.0])), in_pitch=False)
    assert not is_ball_aerial(depart, (8.0, np.array([99.0, 30.0])), in_pitch=False)
    assert not is_ball_aerial(None, (8.0, np.array([99.0, 30.0])), in_pitch=False)


def test_trace_au_sol_reconstruite_entre_depart_et_retombee():
    ball = np.full((12, 2), np.nan)
    ball[0] = [20.0, 30.0]
    ball[10] = [50.0, 30.0]           # long ballon : 30 m en 2 s à 5 i/s
    assert fill_ball_ground_track(ball, dt=0.2) == 9
    assert np.allclose(ball[5], [35.0, 30.0])
    assert np.isnan(ball[11]).all()


def test_pas_de_trace_inventee_si_trop_long_ou_trop_rapide():
    lent = np.full((40, 2), np.nan)
    lent[0], lent[30] = [0.0, 0.0], [10.0, 0.0]   # 6 s de trou : au-delà de 4 s
    assert fill_ball_ground_track(lent, dt=0.2) == 0
    rapide = np.full((4, 2), np.nan)
    rapide[0], rapide[3] = [0.0, 0.0], [40.0, 0.0]  # 40 m en 0,6 s : impossible
    assert fill_ball_ground_track(rapide, dt=0.2) == 0
