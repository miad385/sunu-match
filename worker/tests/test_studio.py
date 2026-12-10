"""Studio local (C10, D-33) : repère du match, équipes, assemblage des stats."""

from __future__ import annotations

import json
from types import SimpleNamespace

import numpy as np
import pytest

from eav.detect import Detection
from eav.studio.actors import ActorGeometry, refine_actors
from eav.studio.analysis import (
    build_studio,
    classify_actor_roles,
    cluster_teams,
    fill_ball_ground_track,
    match_frame,
    orient_teams,
    torso_feature,
)
from eav.studio.ball import BallCandidate, stationary_ball_evidence
from eav.web_results import _compact_entry

LOUE_SNBOYS = [(33.75, 52.75), (67.5, 52.75), (67.5, 105.5), (33.75, 105.5)]


def test_repere_du_match_snboys() -> None:
    """Le quart sud-est : la longueur suit y (buts au nord et au sud)."""
    mf = match_frame(LOUE_SNBOYS)
    assert mf is not None
    assert mf.length_m == pytest.approx(52.75)
    assert mf.width_m == pytest.approx(33.75)
    local = mf.to_local(np.array([[33.75, 52.75], [67.5, 105.5], [50.0, 80.0]]))
    assert local[0] == pytest.approx([0.0, 0.0])
    assert local[1] == pytest.approx([52.75, 33.75])
    assert local[2] == pytest.approx([27.25, 16.25])


def test_repere_sans_polygone() -> None:
    assert match_frame([]) is None


def test_couleur_du_torse_ignore_le_vert_et_la_tete() -> None:
    """Une chasuble rouge sur fond de pelouse : la couleur mesurée est rouge,
    et le haut de la boîte (tête) n'entre pas dans la mesure."""
    import cv2

    img = np.zeros((200, 200, 3), dtype=np.uint8)
    img[:] = (40, 140, 40)                 # pelouse (BGR)
    img[40:80, 80:120] = (255, 255, 255)   # tête et haut de boîte : blanc
    img[84:150, 80:120] = (30, 30, 220)    # torse rouge
    f = torso_feature(img, (80, 40, 120, 200))
    assert f is not None
    red = cv2.cvtColor(np.uint8([[[30, 30, 220]]]), cv2.COLOR_BGR2LAB)[0, 0].astype(float)
    assert np.allclose(f, red, atol=8), (f, red)


def test_equipes_par_couleur() -> None:
    """6 chasubles jaunes, 6 vertes, 1 arbitre noir : deux équipes et
    « autres » ; l'équipe proche de x = 0 devient A."""
    import cv2

    def lab(bgr: tuple[int, int, int]) -> np.ndarray:
        return cv2.cvtColor(np.uint8([[bgr]]), cv2.COLOR_BGR2LAB)[0, 0].astype(float)

    rng = np.random.default_rng(3)
    feats: dict[int, np.ndarray] = {}
    for t in range(6):
        feats[t] = lab((30, 220, 230)) + rng.normal(0, 3, 3)       # jaune
    for t in range(6, 12):
        feats[t] = lab((60, 160, 30)) + rng.normal(0, 3, 3)        # vert
    feats[12] = lab((20, 20, 20))                                  # noir
    groups = cluster_teams(feats, {t: 100.0 for t in range(12)} | {12: 30.0})
    jaunes = {groups[t][0] for t in range(6)}
    verts = {groups[t][0] for t in range(6, 12)}
    assert len(jaunes) == 1 and len(verts) == 1 and jaunes != verts
    assert groups[12][0] == "autres"
    mean_x = {t: 10.0 for t in range(6)} | {t: 40.0 for t in range(6, 12)}
    oriented = orient_teams(groups, mean_x)
    assert {oriented[t][0] for t in range(6)} == {"A"}
    assert {oriented[t][0] for t in range(6, 12)} == {"B"}


def test_trop_peu_de_pistes_pour_les_equipes() -> None:
    groups = cluster_teams({1: np.zeros(3), 2: np.ones(3)})
    assert {g for g, _c in groups.values()} == {"inconnu"}


def _faux_resultat() -> SimpleNamespace:
    """Deux équipes de 3 pistes et un ballon qui passe d'un joueur à l'autre
    de la même équipe : une passe doit apparaître."""
    n = 60
    frames = list(range(0, n * 5, 5))           # analysé 1 image sur 5 (25 → 5 i/s)
    from eav.calibration import CalibrationResult, FrameCalibration, MembershipResult

    class Proj:
        """Projection identité image → repère du grand terrain (mètres)."""

        def image_to_ground(self, px: np.ndarray) -> np.ndarray:
            return np.asarray(px, dtype=np.float64).reshape(-1, 2)

        def ground_to_image(self, pts: np.ndarray) -> np.ndarray:
            return np.asarray(pts, dtype=np.float64).reshape(-1, 2)

    calib = CalibrationResult(
        frames={f: FrameCalibration(f, Proj(), 0.9, 1.0, True, "lignes") for f in frames},
        method="landmarks", calibrated_rate=1.0)
    membership = MembershipResult()
    tracks = []
    # Repère du grand terrain : le quart sud-est de SN Boys.
    starts = {1: (40.0, 60.0), 2: (45.0, 62.0), 3: (50.0, 64.0),
              4: (40.0, 95.0), 5: (45.0, 97.0), 6: (50.0, 99.0)}
    for tid, (x, y) in starts.items():
        pos = np.array([[x + 0.05 * k, y] for k in range(n)])
        tracks.append(SimpleNamespace(track_id=tid, frames=frames,
                                      boxes=[(0.0, 0.0, 10.0, 30.0)] * n))
        membership.in_match[tid] = [True] * n
        membership.positions_m[tid] = pos
    # Ballon : chez la piste 1 (40, 60) puis chez la piste 2 (45, 62).
    balls = []
    for k, f in enumerate(frames):
        bx, by = (40.0 + 0.05 * k, 60.0) if k < 30 else (45.0 + 0.05 * k, 62.0)
        balls.append(SimpleNamespace(frame=f, conf=0.9, x1=bx - 0.1, y1=by - 0.2,
                                     x2=bx + 0.1, y2=by))
    return SimpleNamespace(tracks=tracks, ball_detections=balls,
                           calibration=calib, membership=membership)


def test_studio_de_bout_en_bout_sur_un_faux_match() -> None:
    result = _faux_resultat()
    vm = SimpleNamespace(pitch_polygon_m=LOUE_SNBOYS, length_m=105.5, width_m=67.5,
                         marking_template="full_11", custom_lines=[], pitch_lines=[])
    feats = {t: np.array([60.0, 200.0, 180.0]) for t in (1, 2, 3)} | \
            {t: np.array([60.0, 90.0, 160.0]) for t in (4, 5, 6)}
    data = build_studio(result, proxy=None, venue_map=vm, fps=25.0, step_fps=5.0,
                        width=1280, height=720, team_features=feats,
                        audio_peaks_s=[3.0])
    json.dumps(data)  # sérialisable tel quel
    assert data["meta"]["length_m"] == pytest.approx(52.75)
    assert data["quality"]["calibrated_rate"] == 1.0
    teams = {int(k): v["team"] for k, v in data["teams"].items()}
    assert teams[1] == teams[2] == teams[3]
    assert teams[4] == teams[5] == teams[6] != teams[1]
    # Les pistes 1-3 sont près de y = 60 (x local ~ 7 m) : elles défendent x = 0.
    assert teams[1] == "A"
    passes = [e for e in data["events"] if e["type"] == "pass"]
    assert passes and passes[0]["side"] == "A" and passes[0]["track_id"] == 1
    assert data["team_stats"]["A"]["passes"] >= 1
    assert data["team_stats"]["A"]["possession"] is not None
    assert any(e["type"] == "pic_sonore" for e in data["events"])
    assert len(data["timeline"]) == 60 and data["timeline"][0]["xy"]
    assert data["players"], "pistes de plus de 10 s attendues dans le tableau"
    # Correction manuelle : priorité, confiance 1, source « validated ».
    fixed = build_studio(result, proxy=None, venue_map=vm, fps=25.0, step_fps=5.0,
                         width=1280, height=720, team_features=feats,
                         team_overrides={4: "autres"})
    assert fixed["teams"]["4"] == {"team": "autres", "role": "referee", "confidence": 1.0, "source": "validated"}


def test_studio_sans_terrain_loue_dit_non_mesurable() -> None:
    result = _faux_resultat()
    vm = SimpleNamespace(pitch_polygon_m=[], length_m=105.5, width_m=67.5,
                         marking_template="full_11", custom_lines=[], pitch_lines=[])
    data = build_studio(result, proxy=None, venue_map=vm, fps=25.0, step_fps=5.0,
                        width=1280, height=720,
                        team_features={t: np.array([60.0, 128.0 + t, 128.0]) for t in range(1, 7)})
    assert data["team_stats"]["A"]["distance_m"] is None
    assert any("non mesurables" in n for n in data["quality"]["notes"])


def test_studio_privilegie_ballon_dans_le_terrain_et_continu() -> None:
    """Entre un faux positif hors terrain à forte confiance et le vrai ballon
    dans le terrain en continuité, build_studio retient le ballon du match."""
    result = _faux_resultat()
    # Ajoute un faux positif hors terrain (x=5 < 33.75) sur la 2e image avec conf 0.99.
    f1 = result.tracks[0].frames[1]
    result.ball_detections.append(SimpleNamespace(frame=f1, conf=0.99, x1=4.8, y1=59.8, x2=5.2, y2=60.0))
    vm = SimpleNamespace(pitch_polygon_m=LOUE_SNBOYS, length_m=105.5, width_m=67.5,
                         marking_template="full_11", custom_lines=[], pitch_lines=[])
    feats = {t: np.array([60.0, 200.0, 180.0]) for t in (1, 2, 3)} | \
            {t: np.array([60.0, 90.0, 160.0]) for t in (4, 5, 6)}
    data = build_studio(result, proxy=None, venue_map=vm, fps=25.0, step_fps=5.0,
                        width=1280, height=720, team_features=feats)
    chosen = data["timeline"][1]["ball"]
    assert chosen is not None and chosen[0] > 30.0


def test_cluster_teams_separe_deux_equipes_et_arbitre() -> None:
    """Deux équipes dominantes + un arbitre isolé : l'arbitre reçoit « autres »."""
    feats = {
        **{i: np.array([60.0, 100.0, 145.0]) for i in range(1, 6)},   # équipe 1 (vert foncé)
        **{i: np.array([78.0, 118.0, 105.0]) for i in range(6, 11)},  # équipe 2 (bleu clair)
        99: np.array([86.0, 145.0, 195.0]),                           # arbitre jaune/noir
    }
    weights = {i: 40.0 for i in range(1, 11)} | {99: 25.0}
    grouped = cluster_teams(feats, weights=weights)
    assert grouped[99][0] == "autres"
    assert len({grouped[i][0] for i in range(1, 6)}) == 1
    assert len({grouped[i][0] for i in range(6, 11)}) == 1
    assert grouped[1][0] != grouped[6][0]


def test_build_studio_filtre_faux_positif_statique_et_interpole_trou_ballon() -> None:
    """Un faux positif immobile est ignoré ; un trou de 2 images du ballon est comblé."""
    result = _faux_resultat()
    frames = result.tracks[0].frames
    # Déplace le vrai ballon régulièrement dans la zone (proj identité) sauf trou sur 10 et 11.
    result.ball_detections = [
        SimpleNamespace(frame=f, conf=0.9, x1=36.0 + 0.5 * k - 0.1, y1=60.0,
                        x2=36.0 + 0.5 * k + 0.1, y2=60.2)
        for k, f in enumerate(frames) if k not in (10, 11)
    ]
    # Ajoute un faux positif immobile (conf 0.99, loin du ballon en mouvement) sur 20 images.
    for f in frames[:20]:
        result.ball_detections.append(SimpleNamespace(frame=f, conf=0.99, x1=52.0, y1=95.0, x2=52.4, y2=95.4))
    vm = SimpleNamespace(pitch_polygon_m=LOUE_SNBOYS, length_m=105.5, width_m=67.5,
                         marking_template="full_11", custom_lines=[], pitch_lines=[])
    feats = {t: np.array([60.0, 200.0, 180.0]) for t in (1, 2, 3)} | \
            {t: np.array([60.0, 90.0, 160.0]) for t in (4, 5, 6)}
    data = build_studio(result, proxy=None, venue_map=vm, fps=25.0, step_fps=5.0,
                        width=1280, height=720, team_features=feats)
    assert data["timeline"][10]["ball"] is not None
    assert data["timeline"][11]["ball"] is not None
    assert data["timeline"][10]["ball"][0] < 48.0


def test_cluster_teams_resistant_a_un_gardien_isole() -> None:
    """Un gardien isolé avec grand poids ne doit jamais capturer une équipe entière."""
    feats = {
        **{i: np.array([225.0, 127.0, 129.0]) for i in range(1, 6)},   # équipe blanc
        **{i: np.array([62.0, 120.0, 143.0]) for i in range(6, 11)},   # équipe noir
        50: np.array([190.0, 210.0, 60.0]),                            # gardien néon isolé
    }
    weights = {i: 40.0 for i in range(1, 11)} | {50: 120.0}
    grouped = cluster_teams(feats, weights=weights)
    assert grouped[50][0] == "autres"
    assert len({grouped[i][0] for i in range(1, 6)}) == 1
    assert len({grouped[i][0] for i in range(6, 11)}) == 1
    assert grouped[1][0] != grouped[6][0]


def test_un_seul_gardien_par_but_et_correction_arbitre_respectee():
    """Lot 5C : des défenseurs restés dans la surface ne deviennent pas gardiens ;
    un seul gardien par but ; une piste corrigée en « autres » n'est jamais gardien."""
    import numpy as np

    n = 100
    def track(x, y, present=n):
        arr = np.full((n, 2), np.nan)
        arr[:present] = [x, y]
        return arr

    teams = {1: ("A", 0.8), 2: ("A", 0.8), 3: ("A", 0.8), 4: ("B", 0.8), 5: ("autres", 0.9)}
    pos = {
        1: track(2.0, 34.0),          # vrai gardien A, tout le match sur sa ligne
        2: track(9.0, 30.0, 40),      # défenseur A dans la surface
        3: track(12.0, 38.0, 15),     # défenseur A, piste courte
        4: track(60.0, 34.0),         # milieu B
        5: track(3.0, 33.0),          # corrigé en « autres » par l'utilisateur
    }
    updated, roles = classify_actor_roles(teams, pos, 105.0, 68.0, overrides={5: "autres"})
    assert [t for t, r in roles.items() if r == "goalkeeper"] == [1]
    assert roles[5] == "referee" and updated[5][0] == "autres"
    assert roles[2] == roles[3] == "player"


def test_gardien_au_maillot_different_reconnu_comme_dernier_homme():
    """Lot 5D : le gardien B porte un maillot rangé en « autres » et sort à 25 m
    de son but ; il reste le dernier homme → gardien B. Une piste centrale
    reste ambiguë sans la preuve de rôle, et garde le rôle arbitre avec cette preuve."""
    import numpy as np

    n = 100
    rng = np.random.default_rng(3)
    teams = {i: ("A" if i < 5 else "B", 0.8) for i in range(1, 9)}
    pos = {i: np.column_stack([rng.uniform(30, 75, n), rng.uniform(10, 58, n)]) for i in range(1, 9)}
    teams[20] = ("autres", 0.9)   # gardien B, maillot différent
    pos[20] = np.column_stack([np.full(n, 80.0), np.full(n, 34.0)])
    teams[21] = ("autres", 0.9)   # arbitre central au milieu du jeu
    pos[21] = np.column_stack([np.linspace(35, 70, n), np.full(n, 30.0)])
    updated, roles = classify_actor_roles(teams, pos, 105.0, 68.0)
    assert roles[20] == "goalkeeper" and updated[20][0] == "B"
    assert roles[21] == "unknown" and updated[21][0] == "autres"
    updated, roles = classify_actor_roles(teams, pos, 105.0, 68.0, referees={21})
    assert roles[21] == "referee" and updated[21][0] == "autres"


def _ball(index: int, ground: tuple[float, float]) -> BallCandidate:
    # Le panoramique déplace l'objet dans l'image, même s'il ne bouge pas au sol.
    x = 80 + 7 * index
    return BallCandidate(Detection(5 * index, "ball", 0.65, x, 50, x + 5, 55), index, np.array(ground))


def test_stationary_object_is_rejected_but_rolling_ball_and_supported_restart_survive():
    static = [_ball(i, (65.0 + 0.1 * (i % 3), 42.0)) for i in range(24)]
    rolling = [_ball(i, (24.0 + i * 0.9, 13.0)) for i in range(24)]
    candidates = [candidate for pair in zip(static, rolling) for candidate in pair]
    far = np.repeat([[45.0, 17.0]], 24, axis=0)
    rejected, supported = stationary_ball_evidence(candidates, {7: far}, 0.2)
    assert rejected == {id(b.detection) for b in static}
    assert not supported

    restart = [_ball(i, (52.5, 34.0)) for i in range(24)]
    kicker = np.repeat([[52.3, 34.8]], 24, axis=0)
    assert stationary_ball_evidence(restart, {7: kicker}, 0.2) == (set(), {id(b.detection) for b in restart})

    recurring = [_ball(i, (70.0, 40.0)) for i in [*range(7), *range(19, 36)]]
    rejected, supported = stationary_ball_evidence(recurring, {}, 0.2)
    assert rejected == {id(b.detection) for b in recurring} and not supported


def test_free_kick_wait_is_preserved_when_the_kicker_approaches_and_the_ball_leaves():
    stationary = [_ball(i, (25.0, 15.0)) for i in range(26)]
    moving = [_ball(28, (27.0, 14.0)), _ball(29, (28.5, 13.2))]
    kicker = np.repeat([[21.3, 15.0]], 30, axis=0)
    kicker[25:27] = (23.0, 15.0)
    rejected, supported = stationary_ball_evidence(stationary + moving, {5: kicker}, 0.2)
    assert not rejected
    assert supported == {id(x.detection) for x in stationary}


def test_rejected_observations_do_not_get_interpolated_or_published_as_detections():
    ground = np.array([[1.0, 1.0], [np.nan, np.nan], [2.0, 2.0]])
    assert fill_ball_ground_track(ground, 0.2, blocked=np.array([False, True, False])) == 0
    example = _compact_entry({"t_ms": 200, "calibrated": True, "ball": [10, 10, 14, 14],
                              "ball_estimated": True, "ball_m": [1.5, 1.5]})
    assert "o" not in example and example["om"] == [1.5, 1.5]


def test_referee_kit_stands_apart_and_sideline_does_not_imply_assistant():
    teams = {1: ("A", 0.8), 2: ("A", 0.8), 3: ("A", 0.8), 4: ("B", 0.8), 5: ("B", 0.8), 6: ("B", 0.8),
             7: ("A", 0.55), 8: ("autres", 0.8), 9: ("A", 0.8), 10: ("autres", 0.8)}
    white = np.array([195, 120, 137, 142, 72, 84])
    dark = np.array([118, 114, 152, 48, 69, 90])
    contrasting = np.array([186, 118, 139, 42, 69, 90])
    kits = {1: white, 2: white, 3: white, 4: dark, 5: dark, 6: dark, 7: contrasting,
            8: dark + 2, 9: white, 10: dark}
    geometry = {t: ActorGeometry(np.arange(32), np.column_stack([np.linspace(35, 44, 32), np.full(32, y)]))
                for t, y in zip(range(1, 11), (20, 25, 36, 29, 38, 43, 30, 35, 1, 70))}
    assigned, refs = refine_actors(teams, kits, geometry, 105, 68, {}, 5)
    assigned, roles = classify_actor_roles(assigned, {t: g.points for t, g in geometry.items()},
                                            105, 68, referees=refs, kits=kits)
    assert refs == {7}
    assert assigned[7][0] == "autres" and roles[7] == "referee"
    assert assigned[8][0] == "B" and roles[8] == "player"
    assert assigned[9][0] == "A" and roles[9] == "player"
    assert assigned[10][0] == "hors" and roles[10] == "unknown"

    validated, refs = refine_actors(teams, kits, geometry, 105, 68, {7: "A"}, 5)
    assert validated[7] == teams[7] and 7 not in refs
