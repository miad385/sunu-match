"""Placement de 1, 2 ou 3 téléphones quand un grillage interdit de reculer.

Modèle sténopé, roulis nul, mât à la ligne médiane, `d` mètres derrière la touche, hauteur `h`.
Au lieu d'exiger « tout le terrain ou rien », on mesure la PART du terrain où un joueur est vu
en entier (pieds et tête à 1,8 m dans la même image), l'angle commun entre voisins et la finesse
de l'image au coin opposé. Lancer : python3 docs/etudes/placement_3_telephones.py
"""
from __future__ import annotations

import itertools
import math

import numpy as np

LENSES = {"0,5x": 100.0, "1x": 65.0}  # angle horizontal en paysage, vidéo 16:9
LONG_PX = 1920


def rot(yaw, tilt):
    y, t = math.radians(yaw), math.radians(tilt)
    f = np.array([math.sin(y) * math.cos(t), math.cos(y) * math.cos(t), -math.sin(t)])
    r = np.array([math.cos(y), -math.sin(y), 0.0])
    return r, np.cross(f, r), f


def camera(hfov_long, portrait):
    f = LONG_PX / 2 / math.tan(math.radians(hfov_long) / 2)
    w, h = LONG_PX, LONG_PX * 9 / 16
    return (f, h, w) if portrait else (f, w, h)


def inside(P, C, yaw, tilt, cam, margin=0.01):
    f, w, h = cam
    r, dn, fw = rot(yaw, tilt)
    v = P - C
    z = v @ fw
    ok = z > 0.05
    z = np.where(ok, z, 1)
    x, y = f * (v @ r) / z, f * (v @ dn) / z
    return ok & (abs(x) < w * (0.5 - margin)) & (abs(y) < h * (0.5 - margin))


def grid(L, W, step=0.5):
    xs = np.arange(-L / 2 + step / 2, L / 2, step)
    ys = np.arange(step / 2, W, step)
    X, Y = np.meshgrid(xs, ys)
    return np.stack([X.ravel(), Y.ravel(), np.zeros(X.size)], 1)


def seen(G, C, yaw, tilt, cam):
    H = G + np.array([0, 0, 1.8])
    return inside(G, C, yaw, tilt, cam) & inside(H, C, yaw, tilt, cam)


def share(yaw_a, tilt_a, cam_a, yaw_b, tilt_b, cam_b):
    """Part de l'image A vue aussi par B (rayons, téléphones supposés au même point)."""
    f, w, h = cam_a
    u, v = np.meshgrid(np.linspace(-w / 2, w / 2, 41), np.linspace(-h / 2, h / 2, 41))
    r, dn, fw = rot(yaw_a, tilt_a)
    rays = (u.ravel()[:, None] * r + v.ravel()[:, None] * dn + f * fw)
    return float(inside(rays, np.zeros(3), yaw_b, tilt_b, cam_b, 0.0).mean())


def quality(L, W, C, yaw, tilt, cam):
    """Mètres par pixel (profondeur) et ballon en pixels au coin opposé."""
    f, _, _ = cam
    r, dn, fw = rot(yaw, tilt)
    P = np.array([-L / 2, W, 0.0])
    g = (P - C)[:2] / np.linalg.norm((P - C)[:2])

    def pj(Q):
        v = Q - C
        return np.array([v @ r, v @ dn]) * f / (v @ fw)
    m = 0.5 / np.linalg.norm(pj(P + np.array([*g * 0.5, 0])) - pj(P))
    return m, np.linalg.norm(pj(P + [0, 0, .33]) - pj(P + [0, 0, .11]))


def best(L, W, d, h, lens, phones, orient_side, orient_mid="P", min_share=0.12):
    G = grid(L, W, 0.5)
    C = np.array([0.0, -d, h])
    cs, cm = camera(LENSES[lens], orient_side == "P"), camera(LENSES[lens], orient_mid == "P")
    out = None
    if phones == 1:
        for t in range(0, 62, 2):
            c = seen(G, C, 0, t, cs).mean()
            if out is None or c > out[0]:
                out = (c, 0, t, None, 1.0)
        return (*out, *quality(L, W, C, 0, out[2], cs))
    sides = {}
    for y, t in itertools.product(range(12, 84, 2), range(0, 62, 2)):
        sides[y, t] = seen(G, C, -y, t, cs) | seen(G, C, y, t, cs)
    if phones == 2:
        for (y, t), m in sides.items():
            c = m.mean()
            if out is None or c > out[0] + 1e-9:
                s = share(-y, t, cs, y, t, cs)
                if s >= min_share:
                    out = (c, y, t, None, s)
    else:
        mids = {t: seen(G, C, 0, t, cm) for t in range(0, 72, 4)}
        cand = sorted(((float((m | mm).mean()), y, t, tm) for (y, t), m in sides.items()
                       for tm, mm in mids.items()), reverse=True)
        top = None
        for c, y, t, tm in cand:
            if top is not None and c < top - 0.004:
                break
            s = share(-y, t, cs, 0, tm, cm)
            if s < min_share:
                continue
            top = c if top is None else top
            if out is None or s > out[4]:
                out = (c, y, t, tm, s)
    if out is None:
        return None
    return (*out, *quality(L, W, C, -out[1], out[2], cs))


if __name__ == "__main__":
    pitches = {"30x15": (30, 15), "40x20": (40, 20), "50x30": (50, 30), "55x35": (55, 35)}
    for name, (L, W) in pitches.items():
        for lens in LENSES:
            print(f"\n== {name} · {lens}")
            for d in (0.5, 1.0, 2.0):
                for h in (2.1, 3.0, 4.0):
                    row = [f"recul {d} m haut {h} m"]
                    for ph, o in ((2, "L"), (2, "P"), (3, "L"), (3, "P")):
                        b = best(L, W, d, h, lens, ph, o)
                        if b is None:
                            row.append(f"{ph}{o}: —")
                            continue
                        c, y, t, tm, s, m, px = b
                        row.append(f"{ph}{o}: {c*100:3.0f}% ±{y}° i{t}" + (f"/{tm}" if tm is not None else "") +
                                   f" com{s*100:.0f}% {m:.2f}m/px b{px:.0f}")
                    print(" | ".join(row))
