"""Tests des règles d'événements, sur une séquence de jeu fabriquée à la main.

Scénario : A1 porte le ballon, passe à A2, A2 tire de 35 m, le ballon franchit
la ligne dans la cage, le jeu s'arrête, puis reprend au centre. C'est le
scénario minimal qui doit produire : une passe, un tir, un but très confiant.
"""
from __future__ import annotations

import numpy as np

from eav.events import (
    NO_CARRIER,
    audio_only_highlights,
    carrier_series,
    detect_goals,
    detect_passes,
    detect_shots,
    possession_segments,
    possession_share,
    xg_simple,
)

LENGTH, WIDTH, DT = 105.0, 68.0, 0.2
SIDES = {1: "A", 2: "A", 3: "B"}


def build_sequence() -> tuple[np.ndarray, dict[int, np.ndarray]]:
    n = 81
    ball = np.zeros((n, 2))
    ball[:, 1] = 34.0

    ball[0:5, 0] = 30.0                              # A1 contrôle
    ball[5:13, 0] = np.linspace(35, 70, 8)           # passe vers A2
    ball[13:18, 0] = 70.0                            # A2 contrôle
    ball[18:28, 0] = np.linspace(74, 110, 10)        # frappe, franchissement
    ball[28:61, 0] = 110.0                           # jeu arrêté derrière la ligne
    ball[61:, 0] = 52.5                              # reprise au centre

    players = {
        1: np.tile(np.array([30.0, 34.0]), (n, 1)),
        2: np.tile(np.array([70.0, 34.0]), (n, 1)),
        3: np.tile(np.array([90.0, 50.0]), (n, 1)),   # loin de l'axe : jamais porteur
    }
    return ball, players


def test_porteur_identifie_le_joueur_le_plus_proche():
    ball, players = build_sequence()
    carrier = carrier_series(ball, players, max_dist_m=2.0)
    assert carrier[0] == 1
    assert carrier[15] == 2
    assert carrier[8] == NO_CARRIER, "en pleine passe, personne ne porte le ballon"


def test_possession_ignore_les_contacts_trop_brefs():
    ball, players = build_sequence()
    carrier = carrier_series(ball, players)
    segs = possession_segments(carrier, SIDES, dt=DT, min_hold_s=0.4)
    assert segs, "aucune possession détectée"
    assert all(s.side == "A" for s in segs)
    a, b, conf = possession_share(segs)
    assert a == 100.0 and b == 0.0
    assert conf > 0


def test_possession_renvoie_none_quand_rien_nest_attribuable():
    """Ballon jamais localisé : on ne fabrique pas un 50/50 rassurant."""
    a, b, conf = possession_share([])
    assert a is None and b is None and conf == 0.0


def test_une_passe_detectee_entre_deux_joueurs_de_la_meme_equipe():
    ball, players = build_sequence()
    carrier = carrier_series(ball, players)
    passes = detect_passes(carrier, SIDES, ball, dt=DT, min_dist_m=3.0)
    completed = [p for p in passes if p.type == "pass"]
    assert len(completed) == 1
    p = completed[0]
    assert p.side == "A" and p.track_id == 1
    assert p.meta["receiver_track"] == 2
    assert p.meta["distance_m"] >= 30


def test_un_tir_detecte_avec_la_bonne_equipe():
    ball, players = build_sequence()
    carrier = carrier_series(ball, players)
    shots = detect_shots(carrier=carrier, ball_m=ball, sides=SIDES, dt=DT,
                         length_m=LENGTH, width_m=WIDTH)
    assert len(shots) >= 1
    s = shots[0]
    assert s.side == "A"
    assert s.xg is not None and 0 < s.xg < 1
    assert s.meta["speed_ms"] > 9


def test_tir_de_trop_loin_ignore():
    """Un dégagement du gardien n'est pas un tir : au-delà de 40 m, on ignore."""
    n = 20
    ball = np.zeros((n, 2))
    ball[:, 1] = 34.0
    ball[:, 0] = np.linspace(2, 80, n)  # départ à 103 m du but adverse
    carrier = np.full(n, NO_CARRIER)
    shots = detect_shots(carrier=carrier, ball_m=ball, sides={}, dt=DT,
                         length_m=LENGTH, width_m=WIDTH)
    assert shots == []


def test_but_detecte_avec_triple_confirmation():
    ball, players = build_sequence()
    carrier = carrier_series(ball, players)
    goals = detect_goals(ball_m=ball, carrier=carrier, sides=SIDES, dt=DT,
                         length_m=LENGTH, width_m=WIDTH)
    assert len(goals) == 1
    g = goals[0]
    assert g.side == "A"
    confirmations = g.meta["confirmations"]
    assert "franchissement" in confirmations
    assert "arret_du_jeu" in confirmations
    assert "reprise_au_centre" in confirmations
    assert g.confidence >= 0.9


def test_ballon_hors_cage_nest_pas_un_but():
    """Franchissement de la ligne de fond à 10 m du poteau : sortie, pas but."""
    n = 30
    ball = np.zeros((n, 2))
    ball[:, 1] = 5.0  # très près de la touche, hors largeur de cage
    ball[:, 0] = np.linspace(90, 115, n)
    carrier = np.full(n, NO_CARRIER)
    goals = detect_goals(ball_m=ball, carrier=carrier, sides={}, dt=DT,
                         length_m=LENGTH, width_m=WIDTH)
    assert goals == []


def test_pic_audio_renforce_la_confiance_du_but():
    ball, players = build_sequence()
    carrier = carrier_series(ball, players)
    sans = detect_goals(ball, carrier, SIDES, DT, LENGTH, WIDTH)[0]
    t_s = sans.t_ms / 1000.0
    avec = detect_goals(ball, carrier, SIDES, DT, LENGTH, WIDTH, audio_peaks_s=[t_s + 1.0])[0]
    assert avec.confidence >= sans.confidence
    assert "pic_audio" in avec.meta["confirmations"]


def test_temps_forts_audio_seuls_hors_des_evenements_connus():
    """Le son rattrape ce que la vision a manqué, sans doublonner."""
    ball, players = build_sequence()
    carrier = carrier_series(ball, players)
    known = detect_goals(ball, carrier, SIDES, DT, LENGTH, WIDTH)
    extra = audio_only_highlights([known[0].t_ms / 1000.0, 300.0], known)
    assert len(extra) == 1
    assert extra[0].t_ms == 300_000
    assert extra[0].confidence < 0.5, "un indice sonore seul ne doit pas être affirmatif"


def test_xg_decroit_avec_la_distance():
    proche = xg_simple(100.0, 34.0, "A", LENGTH, WIDTH)
    loin = xg_simple(70.0, 34.0, "A", LENGTH, WIDTH)
    tres_excentre = xg_simple(100.0, 5.0, "A", LENGTH, WIDTH)
    assert proche > loin
    assert proche > tres_excentre


def test_porteur_ignore_ballon_rapide_devant_defenseur_et_tirs_5v5():
    """Un ballon traversant vite devant un défenseur ne coupe pas la passe ; tir 5c5 calibré."""
    n = 15
    ball = np.zeros((n, 2))
    ball[:, 1] = 10.0
    ball[0:3, 0] = 5.0
    ball[3:9, 0] = np.linspace(8.0, 34.0, 6)  # ~26 m/s (balle très rapide)
    ball[9:, 0] = 34.0
    players = {
        1: np.tile(np.array([5.0, 10.0]), (n, 1)),
        2: np.tile(np.array([20.0, 10.5]), (n, 1)),  # sur la trajectoire à t=5 sur 1 image
        3: np.tile(np.array([34.0, 10.0]), (n, 1)),
    }
    carrier = carrier_series(ball, players, max_dist_m=2.5, dt=0.2)
    assert carrier[0] == 1
    assert carrier[5] == NO_CARRIER
    assert carrier[10] == 3

    # Tir à ~7 m/s sur petit terrain 40x20 (5c5).
    b5 = np.zeros((10, 2))
    b5[:, 1] = 10.0
    b5[0:3, 0] = 28.0
    b5[3:, 0] = np.linspace(29.4, 39.2, 7)  # 1.4 m / 0.2 s = 7.0 m/s
    c5 = np.full(10, NO_CARRIER)
    c5[0:3] = 1
    shots = detect_shots(b5, c5, {1: "A"}, dt=0.2, length_m=40.0, width_m=20.0)
    assert len(shots) >= 1



def test_phases_arretees_touche_corner_sortie_de_but():
    """Lot 5E : touche à l'adversaire, corner si le défenseur sort le ballon
    derrière sa ligne, sortie de but sinon ; un ballon qui revient aussitôt ne compte pas."""
    import numpy as np

    from eav.events import NO_CARRIER, detect_restarts

    dt = 0.2
    L, W = 105.0, 68.0

    def run(path, carrier_id, side):
        n = len(path) + 6
        ball = np.full((n, 2), np.nan)
        ball[:len(path)] = path
        carrier = np.full(n, NO_CARRIER)
        carrier[:2] = carrier_id
        return detect_restarts(ball, carrier, {carrier_id: side}, {}, dt, L, W)

    ev = run([[50, 60], [50, 64], [50, 67], [50, 70], [50, 72]], 5, "A")
    assert [(e.type, e.side) for e in ev] == [("throw_in", "B")]
    ev = run([[95, 10], [100, 9], [104, 9], [107, 8], [109, 8]], 6, "B")
    assert [(e.type, e.side) for e in ev] == [("corner", "A")]
    ev = run([[95, 10], [100, 9], [104, 9], [107, 8], [109, 8]], 5, "A")
    assert [(e.type, e.side) for e in ev] == [("goal_kick", "B")]
    # Dans le cadre : laissé à detect_goals.
    ev = run([[95, 34], [100, 34], [104, 34], [107, 34], [109, 34]], 5, "A")
    assert ev == []
    # Ballon qui revient aussitôt sur le terrain : pas de touche.
    ev = run([[50, 60], [50, 64], [50, 70], [50, 66], [50, 60]], 5, "A")
    assert ev == []
