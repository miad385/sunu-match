"""Étape 4 — Suivi : donner un identifiant stable à chaque joueur.

Suivi par association gloutonne au plus proche voisin avec mémoire courte.
C'est volontairement simple : sur une vidéo de téléphone, un ByteTrack mal
réglé ne fait pas mieux qu'une association propre, et il est plus difficile à
déboguer. Le remplacement par ByteTrack ou BoT-SORT se fait derrière la même
interface, sans toucher au reste du pipeline.
"""
from __future__ import annotations

import itertools
from dataclasses import dataclass, field

import numpy as np

from .detect import Detection


@dataclass
class Track:
    track_id: int
    frames: list[int] = field(default_factory=list)
    boxes: list[tuple[float, float, float, float]] = field(default_factory=list)
    last_seen: int = -1

    def centroid(self) -> tuple[float, float]:
        x1, _y1, x2, y2 = self.boxes[-1]
        return ((x1 + x2) / 2.0, y2)


def track_detections(
    dets: list[Detection],
    max_dist_px: float = 80.0,
    max_gap_frames: int = 12,
) -> list[Track]:
    """Associe les détections image par image en pistes continues."""
    by_frame: dict[int, list[Detection]] = {}
    for d in dets:
        if d.cls == "ball":
            continue
        by_frame.setdefault(d.frame, []).append(d)

    tracks: list[Track] = []
    active: list[Track] = []
    next_id = 1

    for frame in sorted(by_frame):
        current = by_frame[frame]
        active = [t for t in active if frame - t.last_seen <= max_gap_frames]
        used: set[int] = set()

        for t in active:
            cx, cy = t.centroid()
            best, best_d = -1, max_dist_px
            for i, d in enumerate(current):
                if i in used:
                    continue
                dx, dy = ((d.x1 + d.x2) / 2.0) - cx, d.y2 - cy
                dist = float(np.hypot(dx, dy))
                if dist < best_d:
                    best, best_d = i, dist
            if best >= 0:
                d = current[best]
                used.add(best)
                t.frames.append(frame)
                t.boxes.append((d.x1, d.y1, d.x2, d.y2))
                t.last_seen = frame

        for i, d in enumerate(current):
            if i in used:
                continue
            t = Track(track_id=next_id, frames=[frame], boxes=[(d.x1, d.y1, d.x2, d.y2)], last_seen=frame)
            next_id += 1
            tracks.append(t)
            active.append(t)

    return tracks


def reject_offpitch_tracks(
    tracks: list[Track],
    positions_m: dict[int, np.ndarray],
    length_m: float,
    width_m: float,
    margin_m: float = 5.0,
    min_inside_ratio: float = 0.6,
) -> list[int]:
    """Écarte les pistes qui ne sont pas sur le terrain.

    Spectateurs sur la touche, remplaçants sur le banc, passants : un filtre
    géométrique élimine la grande majorité du bruit, pour un coût nul.
    Renvoie les identifiants des pistes à conserver.
    """
    keep: list[int] = []
    for t in tracks:
        pts = positions_m.get(t.track_id)
        if pts is None or len(pts) == 0:
            continue
        finite = pts[np.all(np.isfinite(pts), axis=1)]
        if len(finite) == 0:
            continue
        inside = (
            (finite[:, 0] >= -margin_m)
            & (finite[:, 0] <= length_m + margin_m)
            & (finite[:, 1] >= -margin_m)
            & (finite[:, 1] <= width_m + margin_m)
        )
        if float(np.mean(inside)) >= min_inside_ratio:
            keep.append(t.track_id)
    return keep


def tracks_to_table(
    tracks: list[Track],
    positions_m: dict[int, np.ndarray] | None = None,
    *,
    in_match: dict[int, list[bool]] | None = None,
    sources: dict[int, list[str]] | None = None,
    confs: dict[int, list[float]] | None = None,
) -> object:
    """Table Parquet des pistes. C9 : quand la calibration a tourné, chaque
    détection porte aussi son appartenance au match, sa source et la
    confiance du recalage (colonnes ajoutées seulement si fournies)."""
    import polars as pl

    rows: dict[str, list] = {"track_id": [], "frame": [], "x_px": [], "y_px": [], "x_m": [], "y_m": []}
    if in_match is not None:
        rows["in_match"] = []
    if sources is not None:
        rows["membership_source"] = []
    if confs is not None:
        rows["calib_conf"] = []
    for t in tracks:
        pts = positions_m.get(t.track_id) if positions_m else None
        flags = in_match.get(t.track_id) if in_match else None
        srcs = sources.get(t.track_id) if sources else None
        cfs = confs.get(t.track_id) if confs else None
        for i, frame in enumerate(t.frames):
            x1, _y1, x2, y2 = t.boxes[i]
            rows["track_id"].append(t.track_id)
            rows["frame"].append(frame)
            rows["x_px"].append((x1 + x2) / 2.0)
            rows["y_px"].append(y2)
            if pts is not None and i < len(pts):
                rows["x_m"].append(float(pts[i][0]))
                rows["y_m"].append(float(pts[i][1]))
            else:
                rows["x_m"].append(None)
                rows["y_m"].append(None)
            if in_match is not None:
                rows["in_match"].append(bool(flags[i]) if flags is not None and i < len(flags) else None)
            if sources is not None:
                rows["membership_source"].append(srcs[i] if srcs is not None and i < len(srcs) else None)
            if confs is not None:
                rows["calib_conf"].append(float(cfs[i]) if cfs is not None and i < len(cfs) else None)
    return pl.DataFrame(rows)


def track_ball(
    dets: list[Detection],
    max_dist_px: float = 240.0,
    max_gap_frames: int = 36,
) -> list[Track]:
    """Suit le ballon en trajectoires (E-039) : on juge la PISTE, pas l'image.

    Association gloutonne au plus proche voisin, comme les joueurs, mais avec
    une tolérance de distance et de trou bien plus large : le ballon file
    vite et disparaît souvent (pied, gardien, hors champ). Chaque détection
    aboutit dans une piste, même d'une seule image — c'est l'appelant qui
    juge si la piste est le ballon du match.
    """
    balls = [d for d in dets if d.cls == "ball"]
    by_frame: dict[int, list[Detection]] = {}
    for d in balls:
        by_frame.setdefault(d.frame, []).append(d)

    tracks: list[Track] = []
    active: list[Track] = []
    velocities: dict[int, tuple[float, float]] = {}
    next_id = 1
    for frame in sorted(by_frame):
        current = by_frame[frame]
        active = [t for t in active if frame - t.last_seen <= max_gap_frames]
        used: set[int] = set()
        for t in active:
            x1, y1, x2, y2 = t.boxes[-1]
            cx, cy = (x1 + x2) / 2.0, (y1 + y2) / 2.0
            df = max(1, frame - t.last_seen)
            vx, vy = velocities.get(t.track_id, (0.0, 0.0))
            pred_x = cx + vx * min(df, 6)
            pred_y = cy + vy * min(df, 6)
            limit = max_dist_px * (1.0 + 0.14 * min(max(0, df - 1), 6))
            best, best_d = -1, limit
            for i, d in enumerate(current):
                if i in used:
                    continue
                ncx, ncy = (d.x1 + d.x2) / 2.0, (d.y1 + d.y2) / 2.0
                dist_pred = float(np.hypot(ncx - pred_x, ncy - pred_y))
                dist_raw = float(np.hypot(ncx - cx, ncy - cy))
                dist = min(dist_pred, dist_raw)
                if dist < best_d:
                    best, best_d = i, dist
            if best >= 0:
                d = current[best]
                used.add(best)
                ncx, ncy = (d.x1 + d.x2) / 2.0, (d.y1 + d.y2) / 2.0
                velocities[t.track_id] = ((ncx - cx) / df, (ncy - cy) / df)
                t.frames.append(frame)
                t.boxes.append((d.x1, d.y1, d.x2, d.y2))
                t.last_seen = frame
        for i, d in enumerate(current):
            if i in used:
                continue
            t = Track(track_id=next_id, frames=[frame], boxes=[(d.x1, d.y1, d.x2, d.y2)], last_seen=frame)
            next_id += 1
            tracks.append(t)
            active.append(t)
    return tracks


def bytetrack_available() -> bool:
    """Vrai si le tracker ByteTrack (paquet « trackers », Apache 2.0) est installé.

    C7 (E-035) : ByteTrack est la voie normale du worker GPU. Il vit dans le
    paquet Roboflow « trackers » — supervision 0.32 n'embarque plus de
    tracker — qui dépend d'opencv-python : il reste dans le groupe « infer »,
    jamais installé par la CI (opencv-python exige libGL, absent des
    runners). Sans lui, run_detect retombe sur l'association gloutonne
    ci-dessus et le summary le dit (dégradation gracieuse, pas d'échec).
    """
    try:
        import supervision  # noqa: F401
        import trackers  # noqa: F401
    except ImportError:
        return False
    return True


def track_detections_bytetrack(
    dets: list[Detection],
    *,
    frame_rate: float = 10.0,
    activation_conf: float = 0.3,
    high_conf: float = 0.5,
    lost_seconds: float = 4.0,
    tracker: object | None = None,
) -> list[Track]:
    """Suit les joueurs avec ByteTrack (paquet « trackers », Apache 2.0).

    Les identifiants ByteTrack commencent à 0 ; on les décale de 1 pour
    rester cohérent avec l'association gloutonne (premier numéro = 1).
    `tracker` est injectable pour les tests.
    """
    import supervision as sv
    from trackers import ByteTrackTracker

    if tracker is None:
        tracker = ByteTrackTracker(
            # La bibliothèque exprime le tampon en images à 30 i/s, quelle que soit la cadence réelle.
            lost_track_buffer=max(0, round(lost_seconds * 30)),
            frame_rate=frame_rate,
            track_activation_threshold=activation_conf,
            high_conf_det_threshold=high_conf,
        )

    by_frame: dict[int, list[Detection]] = {}
    for d in dets:
        if d.cls == "ball":
            continue
        by_frame.setdefault(d.frame, []).append(d)

    tracks: dict[int, Track] = {}
    if not by_frame:
        return []
    # Pas d'échantillonnage : les indices de `dets` sont les vrais numéros
    # d'image (toutes les 2 ou 3 images à 10 i/s). Le tracker ne doit recevoir
    # QUE les images échantillonnées — intercaler les images non analysées
    # empêcherait la confirmation des pistes (2 images consécutives exigées).
    ordered = sorted(by_frame)
    stride = min((b - a for a, b in itertools.pairwise(ordered)), default=1)
    stride = max(1, stride)
    # Les images échantillonnées SANS aucune détection sont tout de même
    # données au tracker : le filtre de Kalman y prédit la position et la
    # piste survit à une occultation courte (poteau, groupe de joueurs) —
    # mesuré : 4 images à 10 i/s. Au-delà, sans ré-identification (C8), une
    # nouvelle piste est créée : c'est une limite connue de ByteTrack, pas un
    # défaut caché.
    first, last = ordered[0], ordered[-1]
    calls = 0
    for frame in range(first, last + 1, stride):
        current = by_frame.get(frame, [])
        if current:
            detections = sv.Detections(
                xyxy=np.array([[d.x1, d.y1, d.x2, d.y2] for d in current], dtype=np.float32),
                confidence=np.array([d.conf for d in current], dtype=np.float32),
                class_id=np.zeros(len(current), dtype=int),
            )
        else:
            detections = sv.Detections.empty()
        # Horloge interne cohérente avec lost_track_buffer : un appel par
        # image échantillonnée, cadencée à frame_rate.
        out = tracker.update(detections, timestamp=calls / frame_rate)
        calls += 1
        ids = out.tracker_id if out.tracker_id is not None else np.array([])
        for row, track_id in zip(out.xyxy, ids):
            # -1 = piste pas encore confirmée (moins de 2 images) : ignorée,
            # comme le fait ByteTrack en sortie publique.
            if int(track_id) < 0:
                continue
            tid = int(track_id) + 1
            track = tracks.setdefault(tid, Track(track_id=tid))
            x1, y1, x2, y2 = (float(v) for v in row)
            track.frames.append(frame)
            track.boxes.append((x1, y1, x2, y2))
            track.last_seen = frame
    return [tracks[tid] for tid in sorted(tracks)]


def stitch_tracks(
    tracks: list[Track],
    *,
    fps: float = 25.0,
    max_gap_s: float = 6.0,
    frame_height: float = 720.0,
    features: dict[int, np.ndarray] | None = None,
) -> list[Track]:
    """Raccorde les pistes fragmentées d'un même joueur (croisement ou bord de tuile).

    Compare la continuité spatio-temporelle (vitesse proportionnelle à la taille
    du joueur) et, lorsque disponibles, les signatures couleur Lab du torse afin
    de ne jamais fusionner deux adversaires qui se croisent, puis ré-indexe 1..N.
    """
    if not tracks:
        return []
    ordered = sorted(tracks, key=lambda t: (t.frames[0], -len(t.frames), t.track_id))
    feats = dict(features or {})
    merged: list[Track] = []
    merged_feats: list[np.ndarray | None] = []
    fps_safe = max(1e-3, float(fps))
    max_gap_frames = max(1, round(max_gap_s * fps_safe))

    for cand in ordered:
        f_start = cand.frames[0]
        c_box = cand.boxes[0]
        cx0 = (c_box[0] + c_box[2]) / 2.0
        cy0 = c_box[3]
        h0 = max(14.0, c_box[3] - c_box[1])
        c_feat = feats.get(cand.track_id)

        best_idx = -1
        best_score = float("inf")
        for idx, base in enumerate(merged):
            gap_f = f_start - base.last_seen
            if gap_f <= 0 or gap_f > max_gap_frames:
                continue
            gap_s = gap_f / fps_safe
            b_box = base.boxes[-1]
            bx1 = (b_box[0] + b_box[2]) / 2.0
            by1 = b_box[3]
            h1 = max(14.0, b_box[3] - b_box[1])
            avg_h = 0.5 * (h0 + h1)
            # Tolère un déplacement réaliste proportionnel à la hauteur à l'image (ou au moins 45 px).
            max_px = max(45.0, 2.3 * avg_h) * (1.0 + 0.9 * gap_s)
            if frame_height > 0:
                max_px = min(max_px, frame_height * 0.45)
            dist = float(np.hypot(cx0 - bx1, cy0 - by1))
            if dist > max_px:
                continue
            b_feat = merged_feats[idx]
            color_pen = 0.0
            if b_feat is not None and c_feat is not None:
                color_d = float(np.linalg.norm(b_feat - c_feat))
                if color_d > 24.0:
                    continue
                color_pen = color_d * 2.5
            score = dist + color_pen + gap_s * 12.0
            if score < best_score:
                best_score = score
                best_idx = idx

        if best_idx >= 0:
            base = merged[best_idx]
            base.frames.extend(cand.frames)
            base.boxes.extend(cand.boxes)
            base.last_seen = cand.last_seen
            if merged_feats[best_idx] is None:
                merged_feats[best_idx] = c_feat
            elif c_feat is not None:
                merged_feats[best_idx] = 0.5 * (merged_feats[best_idx] + c_feat)
        else:
            merged.append(
                Track(
                    track_id=len(merged) + 1,
                    frames=list(cand.frames),
                    boxes=list(cand.boxes),
                    last_seen=cand.last_seen,
                )
            )
            merged_feats.append(c_feat)

    return merged
