"""C9 : calibration et appartenance au match, éprouvées sur une vidéo de
SYNTHÈSE à vérité connue (rendu intégralement dessiné — aucune personne
réelle, aucune image du monde réel).

Le générateur rend un complexe (grand terrain 105,5 × 67,5, gabarit full_11,
terrain loué = quart sud-est) vu depuis le poste (69,5 ; 78 ; 1,6 m) avec un
panoramique sinusoïdal, un léger zoom, une fenêtre de trouble (flou + bruit)
et une coupure de plan. La pose vraie sert à rendre les images ET à évaluer
le calibrateur : reprojection contre les lignes peintes, écart pose/vérité,
précision et rappel de l'appartenance au match, tenue du gyroscope dans le
trouble, repères manuels, homographie libre (poste inconnu) et plafond de
confiance D-31 sur une orientation de ligne unique.
"""
from __future__ import annotations

import math
from types import SimpleNamespace

import cv2
import numpy as np
import pytest

from eav.calibration import (
    PERSON_HEIGHT_M,
    SINGLE_LINE_CONF_CAP,
    Calibrator,
    Pose,
    PoseProjection,
    VenueMap,
    homography_from_landmarks,
    marking_segments,
)
from eav.detect import Detection
from eav.detect_worker import run_detect

# ── Le monde synthétique ─────────────────────────────────────────────────────

W_M, L_M = 67.5, 105.5                     # grand terrain (mètres)
SPOT = (69.5, 78.0, 1.6)                   # poste caméra (à main levée)
LOUE = [(33.75, 52.75), (67.5, 52.75), (67.5, 105.5), (33.75, 105.5)]
IMG_W, IMG_H = 640, 360
FPS = 25.0
DURATION_S = 10.0
TROUBLE_T = (4.5, 6.0)                     # fenêtre flou + bruit (secondes)
CUT_T = 8.0                                # coupure de plan (saut de lacet)
FOCAL0 = 640.0

PITCH_LINES = [
    {"type": "segment", "start": [LOUE[0][0], LOUE[0][1]], "end": [LOUE[1][0], LOUE[1][1]]},
    {"type": "segment", "start": [LOUE[1][0], LOUE[1][1]], "end": [LOUE[2][0], LOUE[2][1]]},
    {"type": "segment", "start": [LOUE[2][0], LOUE[2][1]], "end": [LOUE[3][0], LOUE[3][1]]},
    {"type": "segment", "start": [LOUE[3][0], LOUE[3][1]], "end": [LOUE[0][0], LOUE[0][1]]},
]

VM = VenueMap(
    length_m=L_M, width_m=W_M, marking_template="full_11",
    pitch_polygon_m=list(LOUE), pitch_lines=PITCH_LINES, spot=SPOT,
)

# Zones de vie : les joueurs du match restent dans le loué à ≥ 13,5 m du
# poste (sous le seuil du premier plan D-23.4) ; les voisins à ≥ 3,75 m du
# loué (au-delà de la marge d'appartenance de 1,5 m). Vérité non ambiguë.
ZONE_MATCH = (34.5, 56.0, 53.5, 104.5)     # xmin, xmax, ymin, ymax
ZONE_VOISIN = (5.0, 30.0, 60.0, 100.0)
N_MATCH, N_VOISIN = 16, 8


def true_pose(t_s: float) -> Pose:
    """Orientation vraie de la caméra : panoramique, zoom léger, coupure."""
    yaw = -87.0 + 20.0 * math.sin(2.0 * math.pi * t_s / 14.0)
    if t_s >= CUT_T:
        yaw += 12.0                        # saut de lacet à la coupure
    tilt = 6.0 + 1.5 * math.sin(2.0 * math.pi * t_s / 7.0)
    focal = FOCAL0 * (1.0 + 0.03 * math.sin(2.0 * math.pi * t_s / 5.0))
    return Pose(yaw, tilt, 0.0, focal)


def _make_texture(rng: np.random.Generator) -> tuple[np.ndarray, tuple[float, float, float]]:
    """Vue de dessus du monde (16 px/m), gazon texturé, sans lignes : les
    lignes sont dessinées nettes dans l'image finale (4 px) pour rester
    visibles dans le masque blanc quelle que soit la distance."""
    scale = 16.0
    x0, y0 = -10.0, -10.0
    w = int((85.0 - x0) * scale)
    h = int((125.0 - y0) * scale)
    tex = np.full((h, w, 3), (55, 140, 55), np.uint8)      # gazon
    for _ in range(6000):                                  # grain (jamais blanc)
        x, y = int(rng.uniform(0, w)), int(rng.uniform(0, h))
        v = int(rng.uniform(90, 150))
        cv2.circle(tex, (x, y), int(rng.uniform(2, 6)), (v // 2, v, v // 2), -1)
    for _ in range(12):                                    # maisons, poteaux
        x, y = rng.uniform(0, w - 60), rng.uniform(0, h - 40)
        cv2.rectangle(tex, (int(x), int(y)), (int(x + 50), int(y + 30)),
                      (80, 60, 40), -1)
    return tex, (x0, y0, scale)


class _Players:
    """Marche aléatoire confinée dans la zone de chaque groupe."""

    def __init__(self, rng: np.random.Generator) -> None:
        self.rng = rng
        self.state: list[list[float]] = []   # x, y, cap, par joueur
        for zone, n in ((ZONE_MATCH, N_MATCH), (ZONE_VOISIN, N_VOISIN)):
            for _ in range(n):
                self.state.append([
                    rng.uniform(zone[0], zone[1]), rng.uniform(zone[2], zone[3]),
                    rng.uniform(0, 2 * math.pi), 1.0 if n == N_MATCH else 0.0,
                ])

    def step(self) -> None:
        for p in self.state:
            if self.rng.random() < 0.02:     # changement de cap (~toutes les 2 s)
                p[2] = self.rng.uniform(0, 2 * math.pi)
            v = 1.1 / FPS
            p[0] += v * math.cos(p[2])
            p[1] += v * math.sin(p[2])
            zone = ZONE_MATCH if p[3] > 0.5 else ZONE_VOISIN
            if not (zone[0] <= p[0] <= zone[1]):
                p[2] = math.pi - p[2]
                p[0] = min(max(p[0], zone[0]), zone[1])
            if not (zone[2] <= p[1] <= zone[3]):
                p[2] = -p[2]
                p[1] = min(max(p[1], zone[2]), zone[3])


def _player_box(proj: PoseProjection, x: float, y: float) -> tuple[float, float, float, float] | None:
    """Boîte d'un joueur de 1,75 m : pieds au sol, tête projetée en 3D."""
    pts = proj._project(np.array([[x, y, 0.0], [x, y, 1.75]]))  # moteur de vérité
    if not np.all(np.isfinite(pts)):
        return None
    (u_foot, v_foot), (_, v_head) = pts[0], pts[1]
    h_px = v_foot - v_head
    if h_px < 12.0 or not (0 <= v_foot < IMG_H) or not (-30 <= u_foot < IMG_W + 30):
        return None
    half = 0.225 * h_px
    return (u_foot - half, v_head, u_foot + half, v_foot)


def render_world(out_video, *, gentle: bool = False) -> SimpleNamespace:
    """Rend la vidéo et retourne la vérité : boîtes par image, appartenance,
    poses vraies et capteurs simulés (alpha = −lacet, beta = −inclinaison)."""
    rng = np.random.default_rng(20261202)
    tex, (tx0, ty0, tscale) = _make_texture(rng)
    players = _Players(rng)
    segments = marking_segments(VM)
    jerseys = [(0, 0, 200), (200, 60, 0), (0, 180, 220), (120, 0, 120)]
    duration = 6.0 if gentle else DURATION_S
    n_frames = int(duration * FPS)

    truth_boxes: dict[int, list[tuple[float, float, float, float, str]]] = {}
    truth_membership: dict[int, list[tuple[tuple[float, float], bool]]] = {}
    poses: dict[int, Pose] = {}
    writer = cv2.VideoWriter(str(out_video), cv2.VideoWriter_fourcc(*"mp4v"),
                             FPS, (IMG_W, IMG_H))
    assert writer.isOpened()
    try:
        for index in range(n_frames):
            t_s = index / FPS
            if gentle:                       # homographie libre : ni trouble ni coupure
                pose = Pose(-87.0 + 8.0 * math.sin(2 * math.pi * t_s / 14.0),
                            6.0, 0.0, FOCAL0)
            else:
                pose = true_pose(t_s)
            poses[index] = pose
            proj = PoseProjection(pose, SPOT, IMG_W, IMG_H)
            # Texture du sol warpée par l'homographie sol→image de la pose.
            corners_m = np.array([[tx0, ty0], [tx0 + tex.shape[1] / tscale, ty0],
                                  [tx0 + tex.shape[1] / tscale, ty0 + tex.shape[0] / tscale],
                                  [tx0, ty0 + tex.shape[0] / tscale]])
            corners_px = proj.ground_to_image(corners_m)
            h_mat = cv2.getPerspectiveTransform(
                (corners_m - [tx0, ty0]).astype(np.float32) * np.float32(tscale),
                corners_px.astype(np.float32))
            image = cv2.warpPerspective(tex, h_mat, (IMG_W, IMG_H),
                                        borderValue=(115, 90, 60))  # « ciel » saturé
            # Lignes peintes, nettes à toute distance (4 px ≥ ouverture 3×3).
            for x1, y1, x2, y2 in segments:
                pts = proj.ground_to_image(np.array([[x1, y1], [x2, y2]]))
                if np.all(np.isfinite(pts)):
                    cv2.polylines(image, [pts.astype(np.int32)], False,
                                  (255, 255, 255), 4, cv2.LINE_8)
            # Joueurs.
            players.step()
            boxes: list[tuple[float, float, float, float, str]] = []
            membership: list[tuple[tuple[float, float], bool]] = []
            for pid, p in enumerate(players.state):
                box = _player_box(proj, p[0], p[1])
                if box is None:
                    continue
                x1, y1, x2, y2 = box
                color = jerseys[pid % len(jerseys)]
                cv2.rectangle(image, (int(x1), int(y1)), (int(x2), int(y2)), color, -1)
                cv2.circle(image, (int((x1 + x2) / 2), int(y1 + 0.08 * (y2 - y1))),
                           max(1, int(0.09 * (y2 - y1))), (140, 160, 200), -1)
                boxes.append((x1, y1, x2, y2, "player"))
                membership.append((((x1 + x2) / 2.0, y2), bool(p[3] > 0.5),
                                   (float(p[0]), float(p[1]))))
            # Ballon : suit le joueur 0 (toujours dans le match).
            p0 = players.state[0]
            bp = proj.ground_to_image(np.array([[p0[0] + 0.4, p0[1]]]))[0]
            if np.all(np.isfinite(bp)) and 3 <= bp[0] < IMG_W - 3 and 3 <= bp[1] < IMG_H - 3:
                cv2.rectangle(image, (int(bp[0]) - 3, int(bp[1]) - 3),
                              (int(bp[0]) + 3, int(bp[1]) + 3), (255, 255, 255), -1)
                boxes.append((bp[0] - 3, bp[1] - 3, bp[0] + 3, bp[1] + 3, "ball"))
            if not gentle and TROUBLE_T[0] <= t_s < TROUBLE_T[1]:
                # Occultation (doigt sur l'objectif, ciel sans texture) :
                # aucune ligne, aucun point de décor — ni le chanfrein ni le
                # suivi inter-image ne peuvent prouver quoi que ce soit.
                image = np.full((IMG_H, IMG_W, 3), (60, 130, 60), np.uint8)
                noise = rng.normal(0, 3, image.shape).astype(np.int16)
                image = np.clip(image.astype(np.int16) + noise, 0, 255).astype(np.uint8)
            truth_boxes[index] = boxes
            truth_membership[index] = membership
            writer.write(image)
    finally:
        writer.release()

    # Gyroscope simulé : alpha = −lacet, beta = −inclinaison (D-28).
    orientation = []
    t_ms = 0.0
    while t_ms < duration * 1000.0:
        pose = poses.get(round(t_ms / 1000.0 * FPS)) or true_pose(t_ms / 1000.0)
        orientation.append({"t_ms": t_ms, "alpha": -pose.yaw, "beta": -pose.tilt,
                            "gamma": 0.0})
        t_ms += 40.0
    return SimpleNamespace(boxes=truth_boxes, membership=truth_membership,
                           poses=poses,
                           sensors={"orientation": orientation, "gps": None})


class TruthDetector:
    """Détecteur simulé : renvoie les boîtes de la vérité, sans GPU."""

    def __init__(self, boxes: dict[int, list[tuple[float, float, float, float, str]]]) -> None:
        self.boxes = boxes

    def infer_batch(self, frames: list[np.ndarray], indices: list[int]) -> list[Detection]:
        out: list[Detection] = []
        for idx in indices:
            for x1, y1, x2, y2, cls in self.boxes.get(idx, []):
                out.append(Detection(frame=idx, cls=cls, conf=0.9,
                                     x1=x1, y1=y1, x2=x2, y2=y2))
        return out


# ── Fixtures : une génération, trois analyses (partagées entre les tests) ────

@pytest.fixture(scope="module")
def world(tmp_path_factory):
    directory = tmp_path_factory.mktemp("c9-world")
    video = directory / "synth.mp4"
    truth = render_world(video)
    return SimpleNamespace(video=video, **truth.__dict__)


@pytest.fixture(scope="module")
def base_run(world, tmp_path_factory):
    out = tmp_path_factory.mktemp("c9-run-base")
    return run_detect(world.video, out, detector=TruthDetector(world.boxes),
                      venue_map=VM, match_format="8x8")


@pytest.fixture(scope="module")
def gyro_run(world, tmp_path_factory):
    out = tmp_path_factory.mktemp("c9-run-gyro")
    return run_detect(world.video, out, detector=TruthDetector(world.boxes),
                      venue_map=VM, sensors=world.sensors, match_format="8x8")


# ── Tests ────────────────────────────────────────────────────────────────────

def test_projection_roundtrip() -> None:
    """Sténopé contraint : sol → image → sol est l'identité ; un point vers
    l'est apparaît à gauche d'un point vers l'ouest pour une caméra qui
    regarde le sud."""
    proj = PoseProjection(Pose(0.0, 30.0, 0.0, 800.0), (10.0, 10.0, 5.0), 640, 360)
    ground = np.array([[10.0, 30.0], [5.0, 25.0], [15.0, 25.0]])
    px = proj.ground_to_image(ground)
    assert np.all(np.isfinite(px))
    assert px[1, 0] < px[0, 0] < px[2, 0]      # ouest ← centre → est
    back = proj.image_to_ground(px)
    assert np.allclose(back, ground, atol=1e-6)


def test_auto_calibration_reprojection(base_run) -> None:
    """Poste connu, sans repères : l'init automatique + le suivi recalent la
    quasi-totalité de la vidéo, avec une erreur de reprojection < 4 px."""
    summary = base_run.summary
    calib = base_run.calibration
    assert calib is not None
    assert summary["calibrated_frame_rate"] >= 0.85, summary["calibrated_frame_rate"]
    assert summary["reproj_error_px"]["median"] < 4.0, summary["reproj_error_px"]
    assert calib.method == "auto"
    assert calib.needs_landmarks is False


def _ground_gap_m(result, world) -> tuple[float, float, int]:
    """Écart au sol (mètres) entre les pieds estimés et la vérité, sur les
    joueurs du match visibles, images calibrées seulement."""
    gaps: list[float] = []
    for index, fc in result.calibration.frames.items():
        if not fc.calibrated or fc.projection is None:
            continue
        for (cx, y2), in_match, ground in world.membership.get(index, []):
            if not in_match:
                continue
            est = fc.projection.image_to_ground(np.array([[cx, y2]]))[0]
            if np.all(np.isfinite(est)):
                gaps.append(float(np.hypot(est[0] - ground[0], est[1] - ground[1])))
    if not gaps:
        return float("inf"), float("inf"), 0
    return float(np.median(gaps)), float(np.percentile(gaps, 90)), len(gaps)


def test_pose_close_to_ground_truth(base_run, gyro_run, world) -> None:
    """Garde-fou de régression sur l'erreur AU SOL des pieds (mètres), là où
    le produit la consomme (appartenance, marge 1,5 m ; futures stats).

    Mesure honnête : à 1,6 m de hauteur de caméra, l'ambiguïté
    inclinaison↔focale laisse une erreur médiane d'environ 2 m, AVEC ou sans
    gyroscope (le gyro prédit les mouvements, il ne lève pas l'ambiguïté
    absolue). Sans gyro, la récupération après l'occultation garde un résidu
    de 5-7 m pendant ~2 s (p90 5,5 m) ; avec gyro cette fenêtre est tenue
    (p90 3,9 m). Les positions au sol sont donc « indicatives » — la preuve
    d'appartenance, elle, est exigée à 0,97 dans le test dédié.
    Seuils de régression (mesures du 02/12, marge ~10 %) :
    médiane < 2,5 m sur les deux voies ; p90 < 4,3 m avec gyro, < 6,1 m sans.
    """
    med_g, p90_g, n_g = _ground_gap_m(gyro_run, world)
    med_b, p90_b, n_b = _ground_gap_m(base_run, world)
    assert n_g >= 200 and n_b >= 200, (n_g, n_b)
    assert med_g < 2.5, f"avec gyro : médiane {med_g:.2f} m, p90 {p90_g:.2f} m"
    assert p90_g < 4.3, f"avec gyro : p90 {p90_g:.2f} m (médiane {med_g:.2f} m)"
    assert med_b < 2.5, f"sans gyro : médiane {med_b:.2f} m, p90 {p90_b:.2f} m"
    assert p90_b < 6.1, f"sans gyro : p90 {p90_b:.2f} m (médiane {med_b:.2f} m)"


def test_membership_precision_recall(base_run, world) -> None:
    """Appartenance au match : précision ET rappel ≥ 0,97 contre la vérité
    (correspondance par boîte la plus proche dans le parquet des pistes)."""
    import polars as pl

    df = pl.read_parquet(base_run.tracks_path)
    assert {"in_match", "membership_source", "calib_conf"} <= set(df.columns)
    tp = fp = fn = 0
    for row in df.iter_rows(named=True):
        candidates = world.membership.get(row["frame"], [])
        if not candidates:
            continue
        dist, truth = min(
            (abs(m[0][0] - row["x_px"]) + abs(m[0][1] - row["y_px"]), m[1])
            for m in candidates
        )
        if dist > 12.0:
            continue                            # boîte non appariée : ignorée
        if row["in_match"] and truth:
            tp += 1
        elif row["in_match"] and not truth:
            fp += 1
        elif not row["in_match"] and truth:
            fn += 1
    precision = tp / max(1, tp + fp)
    recall = tp / max(1, tp + fn)
    assert precision >= 0.97, f"précision {precision:.4f} (tp={tp} fp={fp})"
    assert recall >= 0.97, f"rappel {recall:.4f} (tp={tp} fn={fn})"
    # Le résumé annonce l'effectif attendu pour le format 8x8 (16 à 18).
    assert base_run.summary["expected_from_format"] == [16, 18]
    assert base_run.summary["persons_in_match"]["median"] <= 18


def test_gyro_reduces_blur_losses(base_run, gyro_run) -> None:
    """Pendant l'occultation (aucune ligne, aucun point de décor), le
    gyroscope simulé tient la pose par la prédiction : beaucoup moins
    d'images perdues."""
    f0, f1 = (int(TROUBLE_T[0] * FPS), int(TROUBLE_T[1] * FPS))

    def lost(result) -> int:
        return sum(1 for i, fc in result.calibration.frames.items()
                   if f0 <= i < f1 and not fc.calibrated)

    def total(result) -> int:
        return sum(1 for i in result.calibration.frames if f0 <= i < f1)

    assert total(base_run) == total(gyro_run) > 5
    assert lost(gyro_run) <= 0.34 * total(gyro_run)
    assert lost(base_run) >= 0.7 * total(base_run)
    assert lost(gyro_run) < lost(base_run)


def test_landmarks_exact_init(world) -> None:
    """Repères manuels (poste connu) : la pose est exacte dès la première
    image, sans recherche automatique."""
    index = 0
    true_proj = PoseProjection(world.poses[index], SPOT, IMG_W, IMG_H)
    landmarks = []
    for gx, gy in ((40.0, 78.0), (45.0, 85.0), (45.0, 70.0), (38.0, 90.0)):
        u, v = true_proj.ground_to_image(np.array([[gx, gy]]))[0]
        landmarks.append({"image": [float(u), float(v)], "ground": [gx, gy]})
    cap = cv2.VideoCapture(str(world.video))
    ok, frame = cap.read()
    cap.release()
    assert ok
    calibrator = Calibrator(VM, width=IMG_W, height=IMG_H, fps=FPS,
                            landmarks=landmarks)
    calibrator.add_frame(index, frame, ())
    result = calibrator.finish()
    fc = result.frames[index]
    assert result.method == "landmarks"
    assert fc.calibrated
    # Métrique saine : la reprojection des repères EUX-MÊMES (dans l'image,
    # bien conditionnée) — pas les coins du loué, hors champ à cette image,
    # dont la projection est quasi asymptotique.
    image_pts = np.array([lm["image"] for lm in landmarks])
    est = fc.projection.ground_to_image(
        np.array([lm["ground"] for lm in landmarks]))
    assert np.all(np.isfinite(est))
    err = float(np.median(np.hypot(*(est - image_pts).T)))
    assert err < 2.0, err


def test_unknown_spot_homography(tmp_path_factory) -> None:
    """Poste inconnu (D-31) : 4 repères → homographie libre ; sur une
    séquence stable le suivi par homographies inter-image tient, et
    l'appartenance reste juste."""
    import polars as pl

    directory = tmp_path_factory.mktemp("c9-homography")
    video = directory / "synth-douce.mp4"
    truth = render_world(video, gentle=True)
    vm_free = VenueMap(length_m=L_M, width_m=W_M, marking_template="full_11",
                       pitch_polygon_m=list(LOUE), pitch_lines=PITCH_LINES,
                       spot=None)
    true_proj = PoseProjection(Pose(-87.0, 6.0, 0.0, FOCAL0), SPOT, IMG_W, IMG_H)
    landmarks = []
    for gx, gy in ((40.0, 78.0), (45.0, 85.0), (45.0, 70.0), (38.0, 90.0)):
        u, v = true_proj.ground_to_image(np.array([[gx, gy]]))[0]
        landmarks.append({"image": [float(u), float(v)], "ground": [gx, gy]})
    assert homography_from_landmarks(landmarks) is not None
    result = run_detect(video, directory / "out", detector=TruthDetector(truth.boxes),
                        venue_map=vm_free, landmarks=landmarks, match_format="8x8")
    calib = result.calibration
    assert calib is not None and calib.method == "landmarks"
    assert calib.calibrated_rate >= 0.7, calib.calibrated_rate
    df = pl.read_parquet(result.tracks_path)
    tp = fp = fn = 0
    for row in df.iter_rows(named=True):
        candidates = truth.membership.get(row["frame"], [])
        if not candidates:
            continue
        dist, in_truth = min(
            (abs(m[0][0] - row["x_px"]) + abs(m[0][1] - row["y_px"]), m[1])
            for m in candidates
        )
        if dist > 12.0:
            continue
        tp += bool(row["in_match"] and in_truth)
        fp += bool(row["in_match"] and not in_truth)
        fn += bool(not row["in_match"] and in_truth)
    assert tp / max(1, tp + fp) >= 0.95
    assert tp / max(1, tp + fn) >= 0.95


def test_single_line_confidence_capped() -> None:
    """D-31 : une seule orientation de ligne ne suffit pas — la confiance est
    plafonnée et l'image n'est PAS comptée comme calibrée ; la tâche des
    repères est alors demandée (needs_landmarks)."""
    vm_line = VenueMap(
        length_m=L_M, width_m=W_M, marking_template="custom",
        custom_lines=[{"type": "segment", "start": [0.0, 52.75],
                       "end": [W_M, 52.75]}],
        pitch_polygon_m=list(LOUE), spot=SPOT,
    )
    proj = PoseProjection(Pose(-87.0, 6.0, 0.0, FOCAL0), SPOT, IMG_W, IMG_H)
    frame = np.full((IMG_H, IMG_W, 3), (55, 140, 55), np.uint8)
    pts = proj.ground_to_image(np.array([[0.0, 52.75], [W_M, 52.75]]))
    assert np.all(np.isfinite(pts))
    cv2.polylines(frame, [pts.astype(np.int32)], False, (255, 255, 255), 4)
    calibrator = Calibrator(vm_line, width=IMG_W, height=IMG_H, fps=FPS)
    for i in range(0, 30, 3):
        calibrator.add_frame(i, frame.copy(), ())
    result = calibrator.finish()
    confs = [fc.confidence for fc in result.frames.values()]
    assert confs and max(confs) <= SINGLE_LINE_CONF_CAP + 1e-9
    assert all(not fc.calibrated for fc in result.frames.values())
    assert result.needs_landmarks is True


def test_feet_scale_refuse_la_pose_ciel() -> None:
    """J3, SN Boys réel : le chanfrein a verrouillé une pose qui projetait le
    gabarit DANS LE CIEL (bâtiments clairs) avec une erreur de 0,0 px. La
    taille des personnes la trahit : une pose qui remonte (ou descend)
    l'horizon place leurs pieds à des distances incompatibles avec leur
    hauteur en pixels. Le ratio médian vaut ~1 pour la pose vraie."""
    from eav.calibration import _feet_scale_ok, _feet_scale_ratio

    # Personnes dont la taille en pixels correspond à la pose vraie, avec un
    # mélange réaliste de tailles (enfants et adultes : facteur 0,8 à 1,1).
    pose_vraie = true_pose(0.0)
    proj_vrai = PoseProjection(pose_vraie, SPOT, IMG_W, IMG_H)
    boxes = []
    rng = np.random.default_rng(7)
    for _ in range(8):
        x_m = float(rng.uniform(40.0, 60.0))
        y_m = float(rng.uniform(60.0, 100.0))
        feet = proj_vrai.ground_to_image(np.array([[x_m, y_m]]))[0]
        if not np.all(np.isfinite(feet)) or not (0 <= feet[1] < IMG_H):
            continue
        d = math.hypot(x_m - SPOT[0], y_m - SPOT[1])
        h_px = pose_vraie.focal * PERSON_HEIGHT_M * float(rng.uniform(0.8, 1.1)) / d
        boxes.append((float(feet[0] - 10), float(feet[1] - h_px),
                      float(feet[0] + 10), float(feet[1])))
    assert len(boxes) >= 3
    assert _feet_scale_ok(proj_vrai, boxes, SPOT, IMG_H)

    # Poses fausses : gabarit remonté vers le ciel (+6°, +10°), focale ×8
    # avec horizon déplacé, gabarit descendu (−4°). Toutes rejetées.
    fausses = [
        Pose(pose_vraie.yaw, pose_vraie.tilt + 6.0, 0.0, pose_vraie.focal),
        Pose(pose_vraie.yaw, pose_vraie.tilt + 10.0, 0.0, pose_vraie.focal),
        Pose(pose_vraie.yaw, 1.5, 0.0, pose_vraie.focal * 8.0),
        Pose(pose_vraie.yaw, pose_vraie.tilt - 4.0, 0.0, pose_vraie.focal),
    ]
    for pose in fausses:
        proj = PoseProjection(pose, SPOT, IMG_W, IMG_H)
        ratio = _feet_scale_ratio(proj, boxes, SPOT, IMG_H)
        assert math.isfinite(ratio), pose
        assert not _feet_scale_ok(proj, boxes, SPOT, IMG_H), (pose, ratio)

    # Moins de 3 personnes utilisables : on ne juge pas (pas de faux refus).
    assert _feet_scale_ok(proj_vrai, boxes[:2], SPOT, IMG_H)



def test_ancres_de_reperes_a_plusieurs_instants(world) -> None:
    """C10 (D-32) : des repères posés à un instant APRÈS le début recalent la
    caméra à cet instant, même après la coupure de plan (saut de lacet).
    Mesuré par Claude le 02/12 : sans cette seconde ancre, l'image est dite
    « calibrée » avec 7,6 à 9,7 m d'erreur au sol (E-050) ; avec elle, 0,72 m
    à l'ancre puis ~2 m une seconde plus tard."""
    cut_index = int(CUT_T * FPS) + 5          # juste après la coupure

    def repere(index: int, gx: float, gy: float) -> dict:
        proj = PoseProjection(world.poses[index], SPOT, IMG_W, IMG_H)
        u, v = proj.ground_to_image(np.array([[gx, gy]]))[0]
        return {"frame": index, "image": [float(u), float(v)], "ground": [gx, gy]}

    sol = ((40.0, 78.0), (45.0, 85.0), (45.0, 70.0), (38.0, 90.0))
    ancres = [repere(0, gx, gy) for gx, gy in sol]
    visibles = []
    for gx, gy in sol + ((50.0, 80.0), (42.0, 95.0), (55.0, 75.0)):
        lm = repere(cut_index, gx, gy)
        if np.all(np.isfinite(lm["image"])) and 0 <= lm["image"][0] < IMG_W \
                and 0 <= lm["image"][1] < IMG_H:
            visibles.append(lm)
    assert len(visibles) >= 3, "pas assez de repères visibles après la coupure"
    ancres += visibles[:4]

    calibrator = Calibrator(VM, width=IMG_W, height=IMG_H, fps=FPS, landmarks=ancres)
    cap = cv2.VideoCapture(str(world.video))
    index = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        if index % 5 == 0 or index == cut_index:
            calibrator.add_frame(index, frame, ())
        index += 1
    cap.release()
    result = calibrator.finish()
    fc = result.frames[cut_index]
    assert fc.calibrated and fc.source in ("reperes", "lignes")

    def ecart_median(i: int) -> float:
        f = result.frames[i]
        g = []
        for (cx, y2), in_match, ground in world.membership.get(i, []):
            if in_match and f.projection is not None:
                est = f.projection.image_to_ground(np.array([[cx, y2]]))[0]
                if np.all(np.isfinite(est)):
                    g.append(float(np.hypot(est[0] - ground[0], est[1] - ground[1])))
        return float(np.median(g)) if g else float("inf")

    assert ecart_median(cut_index) < 1.0, ecart_median(cut_index)

    # La seconde qui suit : même seuil que le test de pose global (2,5 m).
    gaps = []
    for i in range(cut_index, min(cut_index + int(FPS), index)):
        f = result.frames.get(i)
        if f is None or not f.calibrated or f.projection is None:
            continue
        for (cx, y2), in_match, ground in world.membership.get(i, []):
            if not in_match:
                continue
            est = f.projection.image_to_ground(np.array([[cx, y2]]))[0]
            if np.all(np.isfinite(est)):
                gaps.append(float(np.hypot(est[0] - ground[0], est[1] - ground[1])))
    assert gaps, "aucune image calibrée après l'ancre"
    assert float(np.median(gaps)) < 2.5, np.median(gaps)


def test_homographie_reancrage_apres_coupure(tmp_path_factory) -> None:
    """Poste inconnu : une coupure (image verte sans repères pendant 3 s)
    est suivie d'un ré-ancrage ORB sur l'image-clé mémorisée."""
    directory = tmp_path_factory.mktemp("c13-orb-reinit")
    video = directory / "synth-douce.mp4"
    render_world(video, gentle=True)
    vm_free = VenueMap(length_m=L_M, width_m=W_M, marking_template="full_11",
                       pitch_polygon_m=list(LOUE), pitch_lines=PITCH_LINES,
                       spot=None)
    true_proj = PoseProjection(Pose(-87.0, 6.0, 0.0, FOCAL0), SPOT, IMG_W, IMG_H)
    landmarks = []
    for gx, gy in ((40.0, 78.0), (45.0, 85.0), (45.0, 70.0), (38.0, 90.0)):
        u, v = true_proj.ground_to_image(np.array([[gx, gy]]))[0]
        landmarks.append({"frame": 0, "image": [float(u), float(v)], "ground": [gx, gy]})
    calibrator = Calibrator(vm_free, width=IMG_W, height=IMG_H, fps=FPS, landmarks=landmarks)
    cap = cv2.VideoCapture(str(video))
    index = 0
    blank = np.full((IMG_H, IMG_W, 3), (55, 140, 55), dtype=np.uint8)
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        if index % 2 == 0:
            # Occultation de 2,5 s (images 26..88) puis retour sur la vraie vue.
            calibrator.add_frame(index, blank if 26 <= index <= 88 else frame, ())
        index += 1
    cap.release()
    result = calibrator.finish()
    after = [fc for f, fc in result.frames.items() if f >= 96]
    assert after and any(fc.calibrated for fc in after), "ré-ancrage ORB attendu après coupure"
    assert sum(fc.calibrated for fc in after) / len(after) >= 0.7


def test_projection_panoramique_redresse_courbure_et_reprojette() -> None:
    """PanoramicProjection retrouve une géométrie cylindrique (< 1 px d'erreur) et
    prefer_projection_for_landmarks l'active sur profil panoramic."""
    from eav.calibration import (
        PanoramicProjection,
        landmark_reproj_error_px,
        panoramic_from_landmarks,
        prefer_projection_for_landmarks,
    )

    w, h = 2560, 720
    # Homographie plane factice terrain 105x68 → vue sténopé centrée
    h_gi = np.array([
        [20.0, 0.0, 230.0],
        [0.0, 6.0, 160.0],
        [0.0, 0.002, 1.0],
    ], dtype=np.float64)
    truth = PanoramicProjection(np.linalg.inv(h_gi), w, h, focal_px=0.55 * w, cy_px=0.45 * h)
    ground_pts = [(5.0, 5.0), (52.5, 5.0), (100.0, 5.0), (100.0, 63.0), (52.5, 63.0), (5.0, 63.0)]
    px = truth.ground_to_image(np.array(ground_pts))
    lms = [{"image": [float(u), float(v)], "ground": [gx, gy]}
           for (gx, gy), (u, v) in zip(ground_pts, px)]
    fitted = panoramic_from_landmarks(lms, w, h)
    assert fitted is not None
    assert landmark_reproj_error_px(fitted, lms) < 1.0
    chosen, used_h = prefer_projection_for_landmarks(lms, spot=None, width=w, height=h, capture_profile="panoramic")
    assert isinstance(chosen, PanoramicProjection) and used_h is True
