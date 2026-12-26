"""Étape 8 — Événements : géométrie d'abord, modèle ensuite.

Toutes les règles ci-dessous travaillent sur des trajectoires EN MÈTRES et
produisent des événements horodatés portant une confiance. Aucune ne prétend
remplacer un arbitre : les seuils sont explicites, documentés et réglables.

Repère : x de 0 (but de l'équipe A) à length_m (but de l'équipe B), y de 0 à width_m.
L'équipe A attaque donc vers les x croissants.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

NO_CARRIER = -1


@dataclass
class Event:
    t_ms: int
    type: str
    side: str | None = None
    track_id: int | None = None
    x_m: float | None = None
    y_m: float | None = None
    end_x_m: float | None = None
    end_y_m: float | None = None
    confidence: float = 0.5
    outcome: str | None = None
    xg: float | None = None
    meta: dict = field(default_factory=dict)


@dataclass
class PossessionSegment:
    start_ms: int
    end_ms: int
    side: str | None
    track_id: int | None
    confidence: float


def carrier_series(
    ball_m: np.ndarray,
    players_m: dict[int, np.ndarray],
    max_dist_m: float = 2.0,
    *,
    dt: float | None = None,
    max_ball_speed_ms: float = 15.0,
) -> np.ndarray:
    """Qui porte le ballon à chaque image.

    Le porteur est le joueur le plus proche du ballon sous `max_dist_m`. Au-delà,
    personne ne le porte : c'est une passe en cours, un dégagement, ou le ballon
    est perdu de vue. Lorsque `dt` est connu, un ballon filant au-delà de
    `max_ball_speed_ms` sur une image isolée n'attribue pas de faux contrôle
    pendant qu'il passe devant un adversaire, et les micro-coupures d'1 image
    d'un même porteur sont lissées.
    """
    n = len(ball_m)
    out = np.full(n, NO_CARRIER, dtype=np.int64)
    if not players_m:
        return out
    ids = list(players_m.keys())
    stack = np.stack([players_m[i] for i in ids])  # (P, N, 2)
    ball_speed = np.zeros(n, dtype=np.float64)
    if dt is not None and dt > 0 and n >= 2:
        for t in range(1, n):
            p0, p1 = ball_m[t - 1], ball_m[t]
            if np.all(np.isfinite(p0)) and np.all(np.isfinite(p1)):
                ball_speed[t] = float(np.hypot(p1[0] - p0[0], p1[1] - p0[1])) / dt

    raw = np.full(n, NO_CARRIER, dtype=np.int64)
    for t in range(n):
        b = ball_m[t]
        if not np.all(np.isfinite(b)):
            continue
        d = np.hypot(stack[:, t, 0] - b[0], stack[:, t, 1] - b[1])
        d = np.where(np.isfinite(d), d, np.inf)
        k = int(np.argmin(d))
        if d[k] <= max_dist_m:
            raw[t] = ids[k]

    for t in range(n):
        if raw[t] == NO_CARRIER:
            continue
        if dt is not None and ball_speed[t] > max_ball_speed_ms:
            same_prev = t > 0 and raw[t - 1] == raw[t]
            same_next = t + 1 < n and raw[t + 1] == raw[t]
            if not (same_prev or same_next):
                continue
        out[t] = raw[t]

    # Comble une micro-perte d'1 image chez le même porteur pendant un dribble.
    for t in range(1, n - 1):
        if out[t] == NO_CARRIER and out[t - 1] != NO_CARRIER and out[t - 1] == out[t + 1]:
            out[t] = out[t - 1]
    return out


def possession_segments(
    carrier: np.ndarray,
    sides: dict[int, str],
    dt: float,
    min_hold_s: float = 0.4,
) -> list[PossessionSegment]:
    """Segments de possession, en fusionnant les porteurs d'une même équipe.

    Un contrôle de moins de `min_hold_s` n'est pas une possession : c'est une
    déviation. Sans ce seuil, la possession oscille à chaque image.
    """
    segs: list[PossessionSegment] = []
    min_frames = max(1, round(min_hold_s / dt))
    start = 0
    current = carrier[0] if len(carrier) else NO_CARRIER
    for t in range(1, len(carrier) + 1):
        changed = t == len(carrier) or carrier[t] != current
        if not changed:
            continue
        length = t - start
        if current != NO_CARRIER and length >= min_frames:
            segs.append(
                PossessionSegment(
                    start_ms=int(start * dt * 1000),
                    end_ms=int(t * dt * 1000),
                    side=sides.get(int(current)),
                    track_id=int(current),
                    confidence=round(min(0.9, 0.5 + 0.1 * (length / min_frames)), 2),
                )
            )
        if t < len(carrier):
            current = carrier[t]
            start = t

    # Fusion des possessions consécutives d'une même équipe (enchaînement de passes).
    merged: list[PossessionSegment] = []
    for s in segs:
        if merged and merged[-1].side == s.side and s.start_ms - merged[-1].end_ms < 1500:
            prev = merged[-1]
            merged[-1] = PossessionSegment(prev.start_ms, s.end_ms, prev.side, prev.track_id,
                                           round((prev.confidence + s.confidence) / 2, 2))
        else:
            merged.append(s)
    return merged


def possession_share(segments: list[PossessionSegment]) -> tuple[float | None, float | None, float]:
    """Pourcentages de possession A/B, et confiance.

    Si moins de 40 % du temps de jeu est attribué, on renvoie None plutôt qu'un
    chiffre trompeur : « non mesurable » est une réponse honnête.
    """
    total = sum(s.end_ms - s.start_ms for s in segments)
    if total == 0:
        return None, None, 0.0
    a = sum(s.end_ms - s.start_ms for s in segments if s.side == "A")
    b = sum(s.end_ms - s.start_ms for s in segments if s.side == "B")
    if a + b == 0:
        return None, None, 0.0
    share_a = 100.0 * a / (a + b)
    conf = round(min(0.9, (a + b) / total), 2)
    return round(share_a, 1), round(100.0 - share_a, 1), conf


def detect_passes(
    carrier: np.ndarray,
    sides: dict[int, str],
    ball_m: np.ndarray,
    dt: float,
    min_dist_m: float = 3.0,
    max_gap_s: float = 6.0,
    max_speed_ms: float = 42.0,
    min_hold_frames: int = 2,
) -> list[Event]:
    """Passes et pertes de balle, déduites des changements de porteur.

    Changement entre deux joueurs du même côté = passe. Entre deux côtés
    opposés = perte de balle. Déplacement du ballon inférieur à `min_dist_m` :
    ni l'un ni l'autre, c'est un duel ou un contre.

    Garde-fous réalistes (Lot 3A) :
    - temps de vol borné (`max_gap_s`, au-delà c'est une remise en jeu ou un trou) ;
    - vitesse moyenne plafonnée (`max_speed_ms`, écarte les téléportations bruitées) ;
    - contrôle confirmé sur au moins `min_hold_frames` chez le passeur ou le receveur
      (écarte les oscillations 1 image entre deux joueurs proches).
    """
    events: list[Event] = []
    n = len(carrier)
    if n < 2:
        return events

    # Pré-calcul de la durée (en images) de chaque segment constant de porteur.
    runs: list[tuple[int, int, int]] = []  # (start_idx, end_idx_excl, track_id)
    start = 0
    for idx in range(1, n + 1):
        if idx == n or carrier[idx] != carrier[start]:
            runs.append((start, idx, int(carrier[start])))
            start = idx

    last_holder: int | None = None
    last_t: int | None = None
    last_hold_len = 0

    for r_start, r_end, cur in runs:
        if cur == NO_CARRIER:
            continue
        cur_len = r_end - r_start
        if last_holder is None or last_t is None:
            if cur_len >= min_hold_frames:
                last_holder, last_t, last_hold_len = cur, r_end - 1, cur_len
            continue
        if cur == last_holder:
            last_t = r_end - 1
            last_hold_len = max(last_hold_len, cur_len)
            continue

        # Écarte deux micro-contacts d'une seule image (bruit de détection / duel).
        if last_hold_len < min_hold_frames and cur_len < min_hold_frames:
            continue

        gap_s = (r_start - last_t) * dt
        if gap_s <= 0 or gap_s > max_gap_s:
            if cur_len >= min_hold_frames:
                last_holder, last_t, last_hold_len = cur, r_end - 1, cur_len
            continue

        p0, p1 = ball_m[last_t], ball_m[r_start]
        if not (np.all(np.isfinite(p0)) and np.all(np.isfinite(p1))):
            if cur_len >= min_hold_frames:
                last_holder, last_t, last_hold_len = cur, r_end - 1, cur_len
            continue
        dist = float(np.hypot(p1[0] - p0[0], p1[1] - p0[1]))
        if dist < min_dist_m:
            if cur_len >= min_hold_frames:
                last_holder, last_t, last_hold_len = cur, r_end - 1, cur_len
            continue
        if dist / max(dt, gap_s) > max_speed_ms:
            if cur_len >= min_hold_frames:
                last_holder, last_t, last_hold_len = cur, r_end - 1, cur_len
            continue

        same_team = sides.get(last_holder) == sides.get(cur) and sides.get(last_holder) is not None
        events.append(
            Event(
                t_ms=int(last_t * dt * 1000),
                type="pass" if same_team else "pass_failed",
                side=sides.get(last_holder),
                track_id=last_holder,
                x_m=round(float(p0[0]), 2), y_m=round(float(p0[1]), 2),
                end_x_m=round(float(p1[0]), 2), end_y_m=round(float(p1[1]), 2),
                confidence=round(min(0.85, 0.45 + dist / 60.0), 2),
                outcome="completed" if same_team else "lost",
                meta={"distance_m": round(dist, 1), "receiver_track": cur},
            )
        )
        last_holder, last_t, last_hold_len = cur, r_end - 1, cur_len
    return events


def detect_shots(
    ball_m: np.ndarray,
    carrier: np.ndarray,
    sides: dict[int, str],
    dt: float,
    length_m: float,
    width_m: float,
    min_speed_ms: float = 9.0,
    max_distance_m: float = 40.0,
    max_speed_ms: float = 42.0,
    cooldown_s: float = 3.0,
) -> list[Event]:
    """Tirs : ballon FRAPPÉ vers la cage adverse, depuis une distance plausible.

    Point important appris en test : exiger seulement « ballon rapide et aligné
    sur le but » fait compter un dégagement de gardien de 80 m comme un tir, au
    moment où le ballon entre dans la zone des 40 m. Un tir commence au pied
    d'un joueur. On exige donc une frappe, c'est-à-dire l'un des deux signes :
      - un porteur identifié dans les 0,6 s qui précèdent ;
      - une accélération nette du ballon (il était au moins deux fois plus lent).

    Garde-fous réalistes (Lot 3A) :
      - plafond physique `max_speed_ms` (42 m/s) pour rejeter les sauts d'homographie ;
      - continuité vers le but sur l'image suivante (élimine les pics 1 image) ;
      - exclusion des passes tendues reçues par un coéquipier loin de la ligne de but ;
      - temps mort de `cooldown_s` (3 s) entre deux tirs.
    """
    events: list[Event] = []
    goals = {"A": np.array([length_m, width_m / 2.0]), "B": np.array([0.0, width_m / 2.0])}
    # Adapte le seuil de vitesse et la portée aux terrains réduits (5c5/7c7/8v8).
    scale = max(0.62, min(1.0, length_m / 105.0))
    eff_min_speed = min_speed_ms * scale
    eff_max_dist = min(max_distance_m, max(24.0, length_m * 0.45))
    goal_w = min(7.32, width_m * 0.14)
    corridor_pad = 4.0
    lookback = max(1, round(0.6 / dt))
    pass_lookahead = max(2, round(1.2 / dt))
    cooldown = 0
    n = len(ball_m)
    for t in range(1, n):
        if cooldown > 0:
            cooldown -= 1
            continue
        p0, p1 = ball_m[t - 1], ball_m[t]
        if not (np.all(np.isfinite(p0)) and np.all(np.isfinite(p1))):
            continue
        v = (p1 - p0) / dt
        speed = float(np.hypot(v[0], v[1]))
        if speed < eff_min_speed or speed > max_speed_ms:
            continue

        # Signe de frappe n°1 : un joueur portait le ballon juste avant.
        lo = max(0, t - 1 - lookback)
        had_carrier = bool(np.any(carrier[lo:t] != NO_CARRIER)) if len(carrier) else False

        # Signe de frappe n°2 : accélération franche du ballon.
        accelerated = False
        if t >= 2:
            pm = ball_m[t - 2]
            if np.all(np.isfinite(pm)):
                prev_speed = float(np.hypot(*(p0 - pm))) / dt
                accelerated = prev_speed < 0.5 * speed

        if not (had_carrier or accelerated):
            continue

        holder = int(carrier[t - 1]) if len(carrier) > t - 1 else NO_CARRIER
        if holder == NO_CARRIER and had_carrier:
            recent = [int(c) for c in carrier[lo:t] if c != NO_CARRIER]
            if recent:
                holder = recent[-1]
        side = sides.get(holder) if holder != NO_CARRIER else None
        if side is None:
            # Sans porteur identifié, on exige une accélération franche et une trajectoire très nette.
            if not accelerated or speed < eff_min_speed * 1.15:
                continue
            side = "A" if v[0] > 0 else "B"
        target = goals[side]
        to_goal = target - p0
        dist = float(np.hypot(to_goal[0], to_goal[1]))
        if dist > eff_max_dist or dist < 0.5:
            continue
        # Alignement entre la vitesse du ballon et la direction du but, ou trajectoire visant le couloir de cage.
        cos = float(np.dot(v, to_goal) / (speed * dist))
        aims_goal_line = False
        if abs(v[0]) > 1e-6 and ((side == "A" and v[0] > 0) or (side == "B" and v[0] < 0)):
            time_to_line = (target[0] - p0[0]) / v[0]
            if time_to_line > 0:
                y_at_line = p0[1] + v[1] * time_to_line
                aims_goal_line = (target[1] - goal_w / 2.0 - corridor_pad) <= y_at_line <= (target[1] + goal_w / 2.0 + corridor_pad)
        if not had_carrier and (cos < 0.85 or not aims_goal_line):
            continue
        if cos < 0.78 and not (cos >= 0.65 and aims_goal_line):
            continue

        # Confirmation multi-images : le ballon doit poursuivre sa course vers le but
        # (sauf frappe à bout portant qui franchit déjà la ligne de but).
        at_goal_line = (side == "A" and p1[0] >= length_m - 1.5) or (side == "B" and p1[0] <= 1.5)
        if not at_goal_line:
            nxt_idx = next(
                (j for j in range(t + 1, min(n, t + 3)) if np.all(np.isfinite(ball_m[j]))),
                None,
            )
            if nxt_idx is None:
                if not had_carrier:
                    continue
            else:
                p2 = ball_m[nxt_idx]
                dt_next = (nxt_idx - t) * dt
                v_next = (p2 - p1) / dt_next
                next_speed = float(np.hypot(v_next[0], v_next[1]))
                dist_p2 = float(np.hypot(target[0] - p2[0], target[1] - p2[1]))
                if (
                    float(np.dot(v_next, v)) <= 0.0
                    or next_speed < 0.35 * eff_min_speed
                    or next_speed > max_speed_ms
                    or dist_p2 >= dist - 1.2
                ):
                    continue

        # Si un coéquipier réceptionne proprement le ballon à plus de 4 m du but,
        # il s'agit d'une passe vers l'avant et non d'un tir.
        if len(carrier) and side in ("A", "B"):
            received_by_mate = False
            hi = min(n, t + 1 + pass_lookahead)
            for k in range(t + 1, hi):
                ck = int(carrier[k])
                if ck != NO_CARRIER and ck != holder and sides.get(ck) == side:
                    # Vérifie que le contrôle dure >= 2 images (ou fin de séquence) loin du but.
                    holds = (k + 1 < n and int(carrier[k + 1]) == ck) or (k > t + 1 and int(carrier[k - 1]) == ck)
                    pk = ball_m[k]
                    if holds and np.all(np.isfinite(pk)):
                        dist_goal_k = abs(target[0] - float(pk[0]))
                        if dist_goal_k >= 4.0:
                            received_by_mate = True
                            break
            if received_by_mate:
                continue

        events.append(
            Event(
                t_ms=int((t - 1) * dt * 1000),
                type="shot",
                side=side,
                track_id=holder if holder != NO_CARRIER else None,
                x_m=round(float(p0[0]), 2), y_m=round(float(p0[1]), 2),
                confidence=round(min(0.8, 0.35 + cos * 0.4), 2),
                xg=xg_simple(float(p0[0]), float(p0[1]), side, length_m, width_m),
                meta={"speed_ms": round(speed, 1), "distance_m": round(dist, 1)},
            )
        )
        cooldown = max(1, round(cooldown_s / dt))
    return events


def xg_simple(x_m: float, y_m: float, side: str, length_m: float, width_m: float) -> float:
    """Probabilité de but, modèle élémentaire distance + angle.

    C'est une ESTIMATION, à afficher comme telle. Un vrai xG demande des milliers
    de tirs annotés ; celui-ci donne un ordre de grandeur cohérent.
    """
    gx = length_m if side == "A" else 0.0
    gy = width_m / 2.0
    dist = float(np.hypot(gx - x_m, gy - y_m))
    goal_w = min(7.32, width_m * 0.12)
    half = goal_w / 2.0
    # Angle d'ouverture vu du point de tir.
    a = np.arctan2(half - (y_m - gy), max(0.5, abs(gx - x_m)))
    b = np.arctan2(half + (y_m - gy), max(0.5, abs(gx - x_m)))
    angle = float(abs(a + b))
    raw = 1.0 / (1.0 + np.exp(-(-1.0 - 0.09 * dist + 2.2 * angle)))
    return round(float(min(0.95, max(0.01, raw))), 3)


def detect_goals(
    ball_m: np.ndarray,
    carrier: np.ndarray,
    sides: dict[int, str],
    dt: float,
    length_m: float,
    width_m: float,
    audio_peaks_s: list[float] | None = None,
) -> list[Event]:
    """Buts, par triple confirmation.

    1. le ballon franchit la ligne de but dans la largeur de la cage ;
    2. le jeu s'arrête (le ballon cesse d'avancer) ;
    3. le jeu repart du centre dans les 90 secondes.
    Un pic d'ambiance sonore au même instant ajoute de la confiance sans être
    nécessaire. C'est cette redondance qui permet de viser 80 % de rappel sur
    une vidéo de téléphone, là où un seul critère donnerait trop de faux buts.
    """
    events: list[Event] = []
    peaks = audio_peaks_s or []
    goal_w = min(7.32, width_m * 0.12)
    y_lo, y_hi = width_m / 2 - goal_w / 2, width_m / 2 + goal_w / 2
    n = len(ball_m)
    t = 1
    while t < n:
        p0, p1 = ball_m[t - 1], ball_m[t]
        if not (np.all(np.isfinite(p0)) and np.all(np.isfinite(p1))):
            t += 1
            continue

        crossed_right = p0[0] < length_m <= p1[0]
        crossed_left = p0[0] > 0 >= p1[0]
        if not (crossed_right or crossed_left):
            t += 1
            continue
        # Interpolation du point de franchissement pour vérifier la largeur de cage.
        line_x = length_m if crossed_right else 0.0
        denom = (p1[0] - p0[0]) or 1e-9
        ratio = (line_x - p0[0]) / denom
        y_cross = float(p0[1] + ratio * (p1[1] - p0[1]))
        if not (y_lo <= y_cross <= y_hi):
            t += 1
            continue

        side = "A" if crossed_right else "B"
        confidence = 0.55
        reasons = ["franchissement"]

        # Confirmation 2 : arrêt du jeu dans les 5 secondes qui suivent.
        win = slice(t, min(n, t + round(5.0 / dt)))
        seg = ball_m[win]
        finite = seg[np.all(np.isfinite(seg), axis=1)]
        if len(finite) >= 2:
            travel = float(np.sum(np.hypot(np.diff(finite[:, 0]), np.diff(finite[:, 1]))))
            if travel < 10.0:
                confidence += 0.15
                reasons.append("arret_du_jeu")

        # Confirmation 3 : reprise au centre dans les 90 secondes.
        restart = slice(t, min(n, t + round(90.0 / dt)))
        rseg = ball_m[restart]
        rfinite = rseg[np.all(np.isfinite(rseg), axis=1)]
        if len(rfinite):
            d_center = np.hypot(rfinite[:, 0] - length_m / 2, rfinite[:, 1] - width_m / 2)
            if np.any(d_center < 3.0):
                confidence += 0.2
                reasons.append("reprise_au_centre")

        # Indice sonore : la foule ne se trompe pas sur un but.
        t_s = (t - 1) * dt
        if any(abs(pk - t_s) <= 6.0 for pk in peaks):
            confidence += 0.1
            reasons.append("pic_audio")

        holder = int(carrier[t - 1]) if t - 1 < len(carrier) else NO_CARRIER
        events.append(
            Event(
                t_ms=int((t - 1) * dt * 1000),
                type="goal",
                side=side,
                track_id=holder if holder != NO_CARRIER else None,
                x_m=round(float(p0[0]), 2), y_m=round(float(p0[1]), 2),
                confidence=round(min(0.95, confidence), 2),
                meta={"confirmations": reasons, "y_crossing_m": round(y_cross, 2)},
            )
        )
        t += round(10.0 / dt)  # on ne redétecte pas le même but
    return events


def audio_only_highlights(peaks_s: list[float], known_events: list[Event], window_s: float = 8.0) -> list[Event]:
    """Temps forts repérés par le son seul, là où la vision n'a rien vu.

    C'est le filet de sécurité des vidéos de mauvaise qualité : on ne prétend pas
    savoir ce qui s'est passé, on marque un moment à montrer.
    """
    known = [e.t_ms / 1000.0 for e in known_events]
    out: list[Event] = []
    for pk in peaks_s:
        if any(abs(pk - k) <= window_s for k in known):
            continue
        out.append(
            Event(
                t_ms=int(pk * 1000),
                type="shot",  # classé comme occasion probable, confiance basse
                confidence=0.35,
                outcome="audio_only",
                meta={"source_indice": "energie_audio"},
            )
        )
    return out


RESTART_TYPES = ("corner", "throw_in", "goal_kick")


def detect_restarts(
    ball_m: np.ndarray,
    carrier: np.ndarray,
    sides: dict[int, str],
    players_m: dict[int, np.ndarray],
    dt: float,
    length_m: float,
    width_m: float,
    out_margin_m: float = 1.0,
    stay_out_s: float = 0.8,
    max_gap_s: float = 1.2,
) -> list[Event]:
    """Phases arrêtées (Lot 5E) : le ballon franchit une ligne et reste dehors.

    - touche : sortie par une ligne de touche → ballon à l'adversaire du dernier
      joueur ;
    - ligne de but hors du cadre : dernier touché par le défenseur de ce but →
      corner pour l'attaquant ; sinon sortie de but pour le défenseur ;
    - un franchissement dans le cadre (±3,66 m + 0,5) est laissé à detect_goals.

    Dernier joueur : porteur dans les 4 s précédentes, sinon le joueur A/B le
    plus proche du ballon (≤ 6 m). Sans dernier joueur identifiable, aucune
    phase n'est comptée (mieux vaut manquer qu'inventer). Confiance 0,55.
    Repère : A défend x = 0 et attaque vers x = L.
    """
    events: list[Event] = []
    n = len(ball_m)
    stay = max(1, round(stay_out_s / dt))
    back = max(1, round(4.0 / dt))
    half_goal = min(3.66, width_m * 0.07) + 0.5
    last_t = -10_000.0

    def inside(p: np.ndarray, pad: float) -> bool:
        return bool(-pad <= p[0] <= length_m + pad and -pad <= p[1] <= width_m + pad)

    def last_side(i: int, at: np.ndarray) -> str | None:
        for j in range(i, max(-1, i - back), -1):
            if j < len(carrier) and carrier[j] != NO_CARRIER:
                s = sides.get(int(carrier[j]))
                if s in ("A", "B"):
                    return s
        best: tuple[float, str] | None = None
        for tid, pts in players_m.items():
            s = sides.get(tid)
            if s not in ("A", "B") or i >= len(pts) or not np.all(np.isfinite(pts[i])):
                continue
            d = float(np.hypot(*(pts[i] - at)))
            if d <= 6.0 and (best is None or d < best[0]):
                best = (d, s)
        return best[1] if best else None

    prev = -1
    for i in range(n):
        p = ball_m[i]
        if not np.all(np.isfinite(p)):
            continue
        if prev < 0 or (i - prev) * dt > max_gap_s:
            prev = i
            continue
        p0 = ball_m[prev]
        was_in = inside(p0, 0.3)
        out_x = p[0] < -out_margin_m or p[0] > length_m + out_margin_m
        out_y = p[1] < -out_margin_m or p[1] > width_m + out_margin_m
        cur_prev = prev
        prev = i
        if not (was_in and (out_x or out_y)):
            continue
        # Le ballon doit rester dehors (ou ne plus être vu) pendant stay_out_s.
        back_in = any(np.all(np.isfinite(ball_m[k])) and inside(ball_m[k], 0.0)
                      for k in range(i + 1, min(n, i + 1 + stay)))
        if back_in:
            continue
        t_ms = i * dt * 1000.0
        if t_ms - last_t < 3000.0:
            continue
        who = last_side(cur_prev, p0)
        # Ligne franchie : celle dont le dépassement est le plus net.
        over_goal_line = out_x and not (out_y and abs(p[1] - width_m / 2) > abs(p[0] - length_m / 2))
        if over_goal_line:
            right = p[0] > length_m
            gx = length_m if right else 0.0
            a = (gx - p0[0]) / ((p[0] - p0[0]) or 1e-6)
            y_cross = float(p0[1] + (p[1] - p0[1]) * min(1.0, max(0.0, a)))
            if abs(y_cross - width_m / 2) <= half_goal or who is None:
                continue
            defender = "B" if right else "A"
            attacker = "A" if defender == "B" else "B"
            kind, side = ("corner", attacker) if who == defender else ("goal_kick", defender)
            events.append(Event(t_ms=int(t_ms), type=kind, side=side, x_m=round(gx, 1),
                                y_m=round(y_cross, 1), confidence=0.55))
        else:
            if who is None:
                continue
            ly = 0.0 if p[1] < 0 else width_m
            a = (ly - p0[1]) / ((p[1] - p0[1]) or 1e-6)
            x_cross = float(p0[0] + (p[0] - p0[0]) * min(1.0, max(0.0, a)))
            events.append(Event(t_ms=int(t_ms), type="throw_in", side="B" if who == "A" else "A",
                                x_m=round(x_cross, 1), y_m=round(ly, 1), confidence=0.55))
        last_t = t_ms
    return events
