"""Tests C8 (D-23 / D-25) — profils de captation et stratégies de terrain.

Tout est SYNTHÉTIQUE : les images et séquences sont générées par le test
(bruit texturé, ligne blanche dessinée, translations et rotations par
warpAffine). Aucune vidéo réelle, aucune personne réelle, aucun GPU.
"""
from __future__ import annotations

import subprocess
from pathlib import Path

import numpy as np
import pytest

from eav.capture import (
    CaptureMeasurer,
    CaptureMetrics,
    propose_profile,
    resolve_profile,
    strategy_for_profile,
)
from eav.detect import Detection
from eav.detect_worker import PitchSpec, run_detect
from eav.pitch import (
    FarLineEstimator,
    exclude_foreground,
    filter_by_far_line,
    is_valid_far_line,
    point_side_of_line,
    snap_line_to_white,
    to_pixels,
)

W, H = 320, 180
LINE_Y = 70


def _scene(seed: int = 7, *, with_line: bool = True, brightness: float = 1.0) -> np.ndarray:
    """Terrain synthétique texturé (herbe sombre + bruit), ligne blanche
    horizontale facultative — assez de texture pour le flux optique et ORB.
    `brightness` sert à simuler une coupure : un plan plus sombre a un
    histogramme nettement différent."""
    rng = np.random.default_rng(seed)
    frame = np.zeros((H, W, 3), dtype=np.uint8)
    frame[:, :] = (30, 90, 30)  # herbe sombre (BGR)
    noise = rng.integers(0, 40, (H, W, 1), dtype=np.uint8)
    frame = np.clip(frame.astype(int) + noise, 0, 255).astype(np.uint8)
    if brightness != 1.0:
        frame = np.clip(frame.astype(float) * brightness, 0, 255).astype(np.uint8)
    if with_line:
        import cv2

        cv2.line(frame, (5, LINE_Y), (W - 5, LINE_Y), (240, 240, 240), 3)
    return frame


def _shift(frame: np.ndarray, dx: float, dy: float) -> np.ndarray:
    """Translation sans bouclage (les bords sont répliqués)."""
    import cv2

    m = np.float32([[1, 0, dx], [0, 1, dy]])
    return cv2.warpAffine(frame, m, (W, H), borderMode=cv2.BORDER_REPLICATE)


def _autre_decor() -> np.ndarray:
    """Un plan VRAIMENT différent (vraie coupure) : la texture fine est
    floutée, le flux optique n'y trouve plus rien à suivre — la
    transformation entre les deux plans est impossible, comme sur la
    coupure réelle du clip E (mesure du 02/12 : transformation None)."""
    import cv2

    return cv2.GaussianBlur(_scene(seed=123, with_line=False), (31, 31), 0)


def _rotate(frame: np.ndarray, angle_deg: float) -> np.ndarray:
    import cv2

    m = cv2.getRotationMatrix2D((W / 2, H / 2), angle_deg, 1.0)
    return cv2.warpAffine(frame, m, (W, H), borderMode=cv2.BORDER_REPLICATE)


FAR_LINE = [(0.02, LINE_Y / H), (0.98, LINE_Y / H)]  # la ligne blanche, normalisée


# ────────────────────────────────────────────────────────────────────────────
# 1. Proposition de profil : les 4 cas + arbitrage de la réponse déclarée.
# ────────────────────────────────────────────────────────────────────────────

def test_proposition_profil_les_quatre_cas() -> None:
    """La règle lisible de D-25 : fixe, à la main avec/sans lignes, coupures."""
    fixed, _, _ = propose_profile(
        CaptureMetrics(frames=30, translation_median_px=1.0, translation_p90_px=2.0,
                       lines_ratio=0.9, motion_pairs=25), width=1920)
    assert fixed == "fixed_wide"

    hand_snap, snap, _ = propose_profile(
        CaptureMetrics(frames=30, translation_median_px=25.0, translation_p90_px=60.0,
                       lines_ratio=0.8, motion_pairs=25), width=1920)
    assert (hand_snap, snap) == ("handheld", True)

    hand_no_snap, snap2, _ = propose_profile(
        CaptureMetrics(frames=30, translation_median_px=25.0, translation_p90_px=60.0,
                       lines_ratio=0.05, motion_pairs=25), width=1920)
    assert (hand_no_snap, snap2) == ("handheld", False)

    multi, _, _ = propose_profile(
        CaptureMetrics(frames=30, translation_median_px=1.0, shot_cuts=[12, 40],
                       motion_pairs=25), width=1920)
    assert multi == "multi_cam"


def test_arbitrage_reponse_utilisateur() -> None:
    """La réponse est prise, sauf contradiction nette — alors c'est écrit."""
    metrics = CaptureMetrics(frames=30, translation_median_px=25.0,
                             translation_p90_px=60.0, lines_ratio=0.8, motion_pairs=25)
    # Déclaré « plan fixe » mais la caméra bouge beaucoup : la mesure gagne.
    profile, overridden, reason = resolve_profile("fixed_wide", "handheld", metrics)
    assert (profile, overridden) == ("handheld", True)
    assert reason
    # « Je ne sais pas » laisse la mesure proposer.
    profile2, overridden2, _ = resolve_profile("unknown", "handheld", metrics)
    assert (profile2, overridden2) == ("handheld", False)
    # Terrain fermé : le lieu ne se mesure pas à l'image, la réponse fait foi.
    profile3, overridden3, _ = resolve_profile("closed", "handheld", metrics)
    assert (profile3, overridden3) == ("closed", False)
    # Traduction profil → stratégie.
    assert strategy_for_profile("closed", snap=True)["strategy"] == "none"
    assert strategy_for_profile("handheld", snap=True)["strategy"] == "far_line"


def test_mesures_de_captation_sur_sequences_synthetiques() -> None:
    """Le mesureur reconnaît seul : caméra fixe, caméra qui suit, coupure."""
    # Caméra fixe : la même image répétée ne bouge pas.
    measurer = CaptureMeasurer(width=W, height=H)
    fixed_frame = _scene()
    for i in range(12):
        measurer.add_frame(i, fixed_frame)
    metrics = measurer.finish()
    assert metrics.translation_median_px < 0.005 * W
    assert propose_profile(metrics, width=W)[0] == "fixed_wide"

    # Caméra qui suit le jeu, avec ligne : translation nette à chaque image.
    measurer = CaptureMeasurer(width=W, height=H)
    for i in range(12):
        measurer.add_frame(i, _shift(_scene(), dx=4 * i, dy=0))
    metrics = measurer.finish()
    profile, snap, _ = propose_profile(metrics, width=W)
    assert (profile, snap) == ("handheld", True)
    assert metrics.lines_ratio > 0.5

    # Coupure de plan : un plan beaucoup plus sombre au milieu (histogramme
    # nettement différent, comme un changement d'angle ou de terrain).
    measurer = CaptureMeasurer(width=W, height=H)
    for i in range(12):
        measurer.add_frame(i, _scene(seed=7) if i < 6 else _scene(seed=99, brightness=0.3))
    metrics = measurer.finish()
    assert 6 in metrics.shot_cuts
    assert propose_profile(metrics, width=W)[0] == "multi_cam"


# ────────────────────────────────────────────────────────────────────────────
# 2. Raccrochage de la ligne de fond (D-23).
# ────────────────────────────────────────────────────────────────────────────

def test_raccrochage_apres_translation() -> None:
    """La ligne prédite se raccroche à la vraie ligne blanche après un
    déplacement de caméra, y compris vertical (la dérive est corrigée)."""
    estimator = FarLineEstimator(FAR_LINE, 0, width=W, height=H, snap=True)
    base = _scene()
    frames = [_shift(base, dx=3 * i, dy=1.5 * i) for i in range(12)]
    for i, frame in enumerate(frames):
        estimator.add_frame(i, frame)
    track = estimator.finish()
    assert track.frames == 12
    assert track.snap_rate >= 0.9, f"taux de raccrochage {track.snap_rate:.0%}"
    # Dernière image : la vraie ligne est à LINE_Y + 1.5*11 px ; la ligne
    # suivie doit y être à ±5 px près (au milieu de la portée).
    line = track.lines_px[11]
    y_mid = float(np.polyval(np.polyfit(line[:, 0], line[:, 1], 1), W / 2))
    assert abs(y_mid - (LINE_Y + 1.5 * 11)) <= 5.0
    assert not track.unreliable


def test_raccrochage_apres_rotation() -> None:
    """Après une rotation de la caméra, la ligne suit l'angle réel."""
    estimator = FarLineEstimator(FAR_LINE, 0, width=W, height=H, snap=True)
    base = _scene()
    for i in range(12):
        estimator.add_frame(i, _rotate(base, 0.4 * i))
    track = estimator.finish()
    line = track.lines_px[11]
    angle = float(np.degrees(np.arctan(np.polyfit(line[:, 0], line[:, 1], 1)[0])))
    # OpenCV tourne le contenu en sens trigonométrique ; en coordonnées
    # image (y vers le bas), une ligne horizontale prend une pente négative.
    assert abs(angle + 0.4 * 11) <= 2.0
    assert track.snap_rate >= 0.8


def test_ligne_absente_repli_honnete() -> None:
    """Terrain sans lignes (snap impossible) : la position est propagée,
    puis l'image devient non fiable passé le délai — jamais d'exclusion à
    tort (dégradation gracieuse)."""
    estimator = FarLineEstimator(FAR_LINE, 0, width=W, height=H, snap=True,
                                 max_unsnapped_frames=3)
    for i in range(10):
        estimator.add_frame(i, _shift(_scene(with_line=False), dx=2 * i, dy=0))
    track = estimator.finish()
    assert track.snapped == 0
    assert track.snap_rate == 0.0
    assert track.unreliable  # les dernières images sont marquées non fiables
    assert max(track.unreliable) >= 4  # dès le dépassement du délai


def test_propagation_sans_raccrochage_reste_fiable() -> None:
    """snap=False (terrain sans lignes) : la propagation par mouvement seule
    reste fiable — le délai max_unsnapped_frames ne s'applique qu'au
    raccrochage ; seule une coupure non re-prouvée casse la fiabilité."""
    estimator = FarLineEstimator(FAR_LINE, 0, width=W, height=H, snap=False,
                                 max_unsnapped_frames=3)
    for i in range(10):
        estimator.add_frame(i, _shift(_scene(with_line=False), dx=2 * i, dy=0))
    track = estimator.finish()
    assert track.snapped == 0
    assert not track.unreliable  # le mouvement est mesuré, rien à re-prouver


def test_limites_laterales_glissent_avec_la_ligne() -> None:
    """Les limites latérales (touches) sont propagées par la même
    transformation que la ligne de fond : jamais figées sur l'image de
    référence pendant que la caméra suit le jeu."""
    touche = [(0.2, 0.2), (0.2, 0.8)]
    estimator = FarLineEstimator(FAR_LINE, 0, width=W, height=H, snap=False,
                                 side_lines=[(touche, "left")])
    base = _scene(with_line=False)
    for i in range(12):
        estimator.add_frame(i, _shift(base, dx=3 * i, dy=0))
    track = estimator.finish()
    assert 11 in track.side_lines_px
    pts, side = track.side_lines_px[11][0]
    assert side == "left"
    # La touche tracée à x = 0,2·320 = 64 px a glissé de ~33 px (11 × 3 px).
    assert abs(float(np.mean(pts[:, 0])) - (0.2 * W + 33)) <= 5.0


def test_snap_direct_sur_segments() -> None:
    """Unitaire : un segment d'angle proche dans la bande ±40 px est retenu,
    un segment trop loin ou trop incliné est refusé."""
    predicted = to_pixels(FAR_LINE, W, H)
    good = (20.0, 78.0, 300.0, 76.0)      # 6-8 px sous la prédiction, même angle
    snapped = snap_line_to_white(predicted, [good])
    assert snapped is not None
    y_mid = float(np.polyval(np.polyfit(snapped[:, 0], snapped[:, 1], 1), W / 2))
    assert abs(y_mid - 77.0) < 2.0
    assert snap_line_to_white(predicted, [(20.0, 160.0, 300.0, 160.0)]) is None  # trop loin
    assert snap_line_to_white(predicted, [(150.0, 20.0, 155.0, 160.0)]) is None  # vertical


# ────────────────────────────────────────────────────────────────────────────
# 3. Côté du match, en dessous et au-dessus.
# ────────────────────────────────────────────────────────────────────────────

def test_cote_du_match_dessous_et_dessus() -> None:
    """Les pieds d'un joueur décident : 'below' garde sous la ligne, 'above'
    garde au-dessus — la convention tient dans les deux sens."""
    line = to_pixels(FAR_LINE, W, H)
    dessous = Detection(0, "player", 0.9, 100, 100, 130, 160)   # pieds y=160 > 70
    dessus = Detection(0, "player", 0.9, 100, 5, 130, 40)       # pieds y=40 < 70
    kept, excluded = filter_by_far_line([dessous, dessus], line, "below")
    assert kept == [dessous] and excluded == [dessus]
    kept2, excluded2 = filter_by_far_line([dessous, dessus], line, "above")
    assert kept2 == [dessus] and excluded2 == [dessous]
    assert point_side_of_line((160, 160), line, "below")
    assert not point_side_of_line((160, 20), line, "below")


def test_validation_de_la_ligne() -> None:
    """Même règle que la base (0019) : au moins 2 points normalisés."""
    assert is_valid_far_line([[0.1, 0.4], [0.9, 0.4]])
    assert not is_valid_far_line([[0.1, 0.4]])
    assert not is_valid_far_line([[0.1, 0.4], [1.4, 0.4]])
    assert not is_valid_far_line("pas une ligne")


# ────────────────────────────────────────────────────────────────────────────
# 4. Remise à zéro à une coupure de plan (multi_cam).
# ────────────────────────────────────────────────────────────────────────────

def test_remise_a_zero_a_une_coupure() -> None:
    """Le plan après une coupure ne reprend la ligne que s'il ressemble à la
    référence ; un décor entièrement nouveau est signalé et NON filtré."""
    estimator = FarLineEstimator(FAR_LINE, 0, width=W, height=H, snap=False)
    for i in range(6):
        estimator.add_frame(i, _scene(seed=7))
    for i in range(6, 12):
        estimator.add_frame(i, _autre_decor())  # décor entièrement nouveau
    estimator.shot_cuts = {6}  # comme run_detect : après les mesures
    track = estimator.finish()
    assert track.cuts_without_anchor == 1
    # Tout le second plan est non fiable (pas de filtre), le premier l'est.
    assert {6, 7, 8, 9, 10, 11} <= track.unreliable
    assert all(i not in track.unreliable for i in range(6))


# ────────────────────────────────────────────────────────────────────────────
# 5. Premier plan exclu (D-23.4) — la personne qui filme, les spectateurs.
# ────────────────────────────────────────────────────────────────────────────

def test_premier_plan_exclu() -> None:
    """Boîte coupée par le bord ET 2,5× plus haute que la médiane : exclue.
    Une grande boîte au milieu de l'image (gros plan cadré) reste comptée."""
    dets = [
        Detection(0, "player", 0.9, 0, 20, 40, 170),      # bord gauche, h=150 : exclu
        Detection(0, "player", 0.9, 100, 100, 140, 150),  # h=50 : gardé
        Detection(0, "player", 0.9, 160, 105, 200, 150),  # h=45 : gardé
        Detection(0, "player", 0.9, 220, 95, 260, 150),   # h=55 : gardé
        Detection(0, "player", 0.9, 60, 10, 110, 160),    # h=150 SANS bord : gardé
        Detection(0, "ball", 0.9, 2, 2, 30, 170),         # ballon : jamais exclu
    ]
    kept, excluded = exclude_foreground(dets, width=W, height=H)
    assert len(excluded) == 1 and excluded[0].x1 == 0
    assert all(d.cls != "ball" for d in excluded)
    assert len(kept) == 5  # 6 détections − 1 premier plan


# ────────────────────────────────────────────────────────────────────────────
# 6-8. Stratégies en bout de chaîne : 'none', contour fixe, ballon (E-039).
# ────────────────────────────────────────────────────────────────────────────

class TwoPlayersAndBalls:
    """Détecteur simulé : un joueur sous la ligne, un au-dessus ; un ballon
    qui reste dans le match et un ballon isolé au-dessus de la ligne."""

    def infer_batch(self, frames: list, indices: list[int]) -> list[Detection]:
        out: list[Detection] = []
        for index in indices:
            out.append(Detection(index, "player", 0.9, 100, 100, 140, 160))  # dessous
            out.append(Detection(index, "player", 0.8, 100, 5, 140, 40))     # dessus
            if index % 2 == 0:
                out.append(Detection(index, "ball", 0.7, 110, 120, 122, 130))  # match
                out.append(Detection(index, "ball", 0.6, 150, 2, 162, 12))     # isolé
        return out


@pytest.fixture
def synthetic_video(tmp_path: Path) -> Path:
    """2 s de terrain synthétique texturé AVEC ligne blanche, 25 i/s."""
    output = tmp_path / "synth.mp4"
    frames_dir = tmp_path / "frames"
    frames_dir.mkdir()
    import cv2

    base = _scene()
    for i in range(50):
        cv2.imwrite(str(frames_dir / f"f{i:04d}.png"), _shift(base, dx=0.5 * i, dy=0))
    subprocess.run([
        "ffmpeg", "-v", "error", "-y", "-framerate", "25",
        "-i", str(frames_dir / "f%04d.png"), "-c:v", "libx264", "-pix_fmt", "yuv420p",
        str(output),
    ], check=True, timeout=60)
    return output


def test_strategie_far_line_filtre_et_ballon_par_piste(synthetic_video: Path, tmp_path: Path) -> None:
    """E-038/E-039 : la ligne garde le joueur du match ; le ballon du match
    est gardé par sa trajectoire, le ballon isolé hors du match est écarté."""
    spec = PitchSpec(strategy="far_line", far_line=FAR_LINE, match_side="below",
                     snap=False, reference_ms=0)
    result = run_detect(synthetic_video, tmp_path / "out",
                        detector=TwoPlayersAndBalls(), step_fps=10.0, pitch=spec)
    summary = result.summary
    assert summary["strategy"] == "far_line"
    assert summary["pitch_calibrated"] is True
    assert summary["players_per_frame"]["median"] == 1.0     # un joueur sur deux
    assert summary["persons_excluded_offpitch"] == 0.5
    # Ballon : la piste du match (sous la ligne) est gardée, l'isolé au-
    # dessus est écarté → une détection de ballon gardée par image paire.
    assert {d.conf for d in result.ball_detections} == {0.7}
    # Terrain sans lignes (snap=False) : la confiance est plafonnée à 0,6.
    assert summary["confidence"] <= 0.6
    # Les 3 images de contrôle sont écrites, chacune sous 200 Ko (D-25.3).
    assert len(result.control_paths) == 3
    for path in result.control_paths:
        assert path.is_file() and path.stat().st_size <= 200_000


def test_strategie_none_ne_filtre_rien(synthetic_video: Path, tmp_path: Path) -> None:
    """Enceinte fermée (D) : aucun filtre de terrain, tout le monde compte,
    premier plan compris — la confiance reste plafonnée faute de délimitation."""
    spec = PitchSpec(strategy="none")
    result = run_detect(synthetic_video, tmp_path / "out",
                        detector=TwoPlayersAndBalls(), step_fps=10.0, pitch=spec)
    assert result.summary["strategy"] == "none"
    assert result.summary["pitch_calibrated"] is False
    assert result.summary["players_per_frame"]["median"] == 2.0  # tout est compté
    assert result.summary["persons_excluded_offpitch"] == 0.0
    assert result.summary["foreground_excluded"] == 0
    assert result.summary["confidence"] <= 0.5


def test_contour_fixe_sans_derive(synthetic_video: Path, tmp_path: Path) -> None:
    """Plan fixe (A) : le contour n'est PAS propagé — il ne peut pas dériver
    puisque la caméra ne bouge pas. Le même polygone sert à chaque image.

    L'estimateur de mouvement tourne quand même (filet de sécurité : si la
    mesure contredisait le plan fixe déclaré, le contour suivrait la caméra),
    mais le profil mesuré reste « fixed_wide » → le contour statique gagne.
    """
    polygon = [(0.0, 0.0), (1.0, 0.0), (1.0, 0.6), (0.0, 0.6)]
    spec = PitchSpec(strategy="polygon", polygon=polygon, reference_ms=0,
                     fixed_camera=True)
    result = run_detect(synthetic_video, tmp_path / "out",
                        detector=TwoPlayersAndBalls(), step_fps=10.0, pitch=spec)
    # L'estimateur a tourné (filet de sécurité), mais le profil mesuré
    # confirme le plan fixe : c'est bien le contour statique qui filtre.
    assert result.pitch is not None
    assert result.summary["capture_profile"] == "fixed_wide"
    assert result.summary["strategy"] == "polygon"
    # Le joueur « dessus » (pieds y=40 < 0,6·180=108… inclus) et le joueur
    # « dessous » (y=160, hors contour) : un seul compté.
    assert result.summary["players_per_frame"]["median"] == 1.0
    assert result.summary["pitch_frames_unfiltered"] == 0


@pytest.fixture
def panoramic_video(tmp_path: Path) -> Path:
    """2 s de terrain synthétique filmé par une caméra qui panne (5 px/image)."""
    output = tmp_path / "pan.mp4"
    frames_dir = tmp_path / "frames"
    frames_dir.mkdir()
    import cv2

    base = _scene()
    for i in range(50):
        cv2.imwrite(str(frames_dir / f"f{i:04d}.png"), _shift(base, dx=5 * i, dy=0))
    subprocess.run([
        "ffmpeg", "-v", "error", "-y", "-framerate", "25",
        "-i", str(frames_dir / "f%04d.png"), "-c:v", "libx264", "-pix_fmt", "yuv420p",
        str(output),
    ], check=True, timeout=60)
    return output


class JoueurDebout:
    """Un joueur à pixel fixe : dans le contour au départ, dehors dès que la
    caméra a panné (le contour propagé glisse avec le terrain)."""

    def infer_batch(self, frames: list, indices: list[int]) -> list[Detection]:
        return [Detection(i, "player", 0.9, 100, 50, 140, 90) for i in indices]  # pieds (120, 90)


def test_plan_fixe_contredit_le_contour_suit_la_camera(panoramic_video: Path, tmp_path: Path) -> None:
    """Déclaré « plan fixe » mais la caméra panne : la mesure gagne (D-25) —
    le contour suit le terrain au lieu de rester figé sur la référence, et
    le joueur immobile finit hors du contour propagé."""
    spec = PitchSpec(strategy="polygon",
                     polygon=[(0.3, 0.15), (0.7, 0.15), (0.7, 0.85), (0.3, 0.85)],
                     reference_ms=0, fixed_camera=True)
    result = run_detect(panoramic_video, tmp_path / "out",
                        detector=JoueurDebout(), step_fps=10.0, pitch=spec,
                        declared_profile="fixed_wide")
    summary = result.summary
    assert summary["profile_overridden"] is True
    assert summary["capture_profile"] == "handheld"
    assert result.pitch is not None  # l'estimateur a tourné malgré la déclaration
    # Impossible avec un contour figé : le joueur (pieds x=120) serait resté
    # dans le polygone initial (x de 96 à 224 px) à chaque image.
    assert summary["persons_excluded_offpitch"] > 0


# ────────────────────────────────────────────────────────────────────────────
# 9. Leçons SN Boys du 02/12 : fausses coupures et dérive (E-043).
# ────────────────────────────────────────────────────────────────────────────

def test_les_coupures_ne_contredisent_plus_la_reponse() -> None:
    """Le détecteur de coupures se trompe sur les panoramiques brutaux
    (44 fausses alertes sur une prise continue) : il ne peut PAS passer
    outre la réponse de l'utilisateur. Seul le mouvement le peut."""
    metrics = CaptureMetrics(frames=30, translation_median_px=25.0,
                             translation_p90_px=60.0, lines_ratio=0.9,
                             shot_cuts=[3, 11, 19], motion_pairs=25)
    profile, overridden, _ = resolve_profile("handheld", "multi_cam", metrics)
    assert (profile, overridden) == ("handheld", False)


def test_fausse_coupure_dementie_par_le_mouvement() -> None:
    """Une « coupure » signalée au milieu d'une prise continue (panoramique
    brutal) est DÉMENTIE par la transformation mesurée entre les deux
    images : la chaîne continue sans re-preuve, rien n'est non fiable."""
    estimator = FarLineEstimator(FAR_LINE, 0, width=W, height=H, snap=True,
                                 shot_cuts={6})
    base = _scene()
    for i in range(12):
        estimator.add_frame(i, _shift(base, dx=2 * i, dy=0.5 * i))
    track = estimator.finish()
    assert track.snap_rate >= 0.9
    assert track.cuts_ignored_motion == 1      # l'alerte est classée fausse
    assert not track.unreliable                # plus aucune image pénalisée
    assert track.cuts_without_anchor == 0


def test_vraie_coupure_sans_ligne_plan_non_fiable() -> None:
    """Un vrai changement de décor sans ligne blanche : les images qui
    suivent la coupure restent non fiables tant que rien ne se raccroche,
    et la coupure est comptée comme jamais re-prouvée."""
    estimator = FarLineEstimator(FAR_LINE, 0, width=W, height=H, snap=True,
                                 shot_cuts={6})
    for i in range(6):
        estimator.add_frame(i, _shift(_scene(seed=7), dx=2 * i, dy=0))
    for i in range(6, 12):
        estimator.add_frame(i, _autre_decor())
    track = estimator.finish()
    assert track.cuts_without_anchor == 1
    assert {6, 7, 8, 9, 10, 11} <= track.unreliable
    assert all(i not in track.unreliable for i in range(6))


def test_derive_ne_s_accumule_pas_entre_raccrochages() -> None:
    """Chaînage depuis la dernière position raccrochée : après 20 images
    dont quelques-unes illisibles (estimation gelée), la ligne suit
    toujours la ligne blanche réelle au lieu de dériver."""
    estimator = FarLineEstimator(FAR_LINE, 0, width=W, height=H, snap=True)
    base = _scene()
    for i in range(20):
        frame = _shift(base, dx=1.2 * i, dy=0.8 * i)
        if i in (7, 13):  # images illisibles : estimation impossible
            frame = np.zeros((H, W, 3), dtype=np.uint8)
        estimator.add_frame(i, frame)
    track = estimator.finish()
    assert track.snap_rate >= 0.85
    line = track.lines_px[19]
    y_mid = float(np.polyval(np.polyfit(line[:, 0], line[:, 1], 1), W / 2))
    assert abs(y_mid - (LINE_Y + 0.8 * 19)) <= 5.0
