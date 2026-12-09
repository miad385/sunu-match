"""Étude de placement du mode 2 téléphones : couverture, hauteur, recul, résolution.
Modèle sténopé (pinhole), téléphones en paysage, roulis nul, deux téléphones au même point
(sommet du pied), chacun couvre une moitié + le rond central entier (+1 m) de l'autre moitié.
"""
import numpy as np, json, itertools

PITCHES = {
    "11v11 (105x68)": (105, 68, 9.15),
    "11v11 sable/amateur (95x60)": (95, 60, 9.15),
    "8v8 (65x45)": (65, 45, 6.0),
    "7v7 (55x35)": (55, 35, 6.0),
    "5v5 futsal (40x20)": (40, 20, 3.0),
}
LENSES = {
    "ultra grand-angle 0.5x 4K": (100.0, 3840),
    "ultra grand-angle 0.5x 1080p": (100.0, 1920),
    "grand-angle 1x 4K": (65.0, 3840),
}
BALL = 0.22

def rot(yaw, pitch):
    # caméra : x droite, y bas, z avant. Monde : X le long du terrain, Y vers le côté opposé, Z haut.
    cy, sy = np.cos(np.radians(yaw)), np.sin(np.radians(yaw))
    cp, sp = np.cos(np.radians(pitch)), np.sin(np.radians(pitch))
    fwd = np.array([sy * cp, cy * cp, -sp])          # direction de visée
    right = np.array([cy, -sy, 0.0])
    down = np.cross(fwd, right)                        # z avant x droite -> y bas
    return np.stack([right, down, fwd])                # lignes = axes caméra

def project(P, C, R, f, w, h):
    v = R @ (P - C)
    if v[2] <= 0.1:
        return None
    return np.array([f * v[0] / v[2] + w / 2, f * v[1] / v[2] + h / 2])

def targets(L, W, r):
    xo = r + 1.0  # rond central entier + 1 m dans l'autre moitié
    pts = [(-L/2, 0, 0), (-L/2, W, 0), (xo, 0, 0), (xo, W, 0), (-L/2, W, 2.0), (xo, W, 2.0)]
    return [np.array(p, float) for p in pts]

def solve(L, W, r, d, hcam, hfov, wpx, margin=0.02):
    hpx = wpx * 9 / 16
    f = (wpx / 2) / np.tan(np.radians(hfov / 2))
    C = np.array([0.0, -d, hcam])
    best = None
    for yaw in np.arange(-90, 1, 1.0):
        for pitch in np.arange(0, 61, 1.0):
            R = rot(yaw, pitch)
            slack = 1e9
            ok = True
            for P in targets(L, W, r):
                q = project(P, C, R, f, wpx, hpx)
                if q is None:
                    ok = False; break
                sx = min(q[0], wpx - q[0]) / wpx - margin
                sy = min(q[1], hpx - q[1]) / hpx - margin
                slack = min(slack, sx, sy)
                if slack < 0:
                    ok = False; break
            if ok and (best is None or slack > best[0]):
                best = (slack, yaw, pitch, R)
    if best is None:
        return None
    slack, yaw, pitch, R = best
    def mpp(P):  # mètres au sol par pixel, en s'éloignant de la caméra (profondeur)
        g = P[:2] - C[:2]; u = g / np.linalg.norm(g)
        a = project(P, C, R, f, wpx, hpx); b = project(P + np.array([u[0]*0.5, u[1]*0.5, 0]), C, R, f, wpx, hpx)
        return 0.5 / np.linalg.norm(b - a)
    def lat(P):  # latéral
        g = P[:2] - C[:2]; u = np.array([-g[1], g[0]]) / np.linalg.norm(g)
        a = project(P, C, R, f, wpx, hpx); b = project(P + np.array([u[0]*0.5, u[1]*0.5, 0]), C, R, f, wpx, hpx)
        return 0.5 / np.linalg.norm(b - a)
    far_corner = np.array([-L/2, W, 0.0]); far_mid = np.array([0.0, W, 0.0])
    def ball_px(P):
        a = project(P + np.array([0, 0, 0.11]), C, R, f, wpx, hpx)
        b = project(P + np.array([0, 0, 0.33]), C, R, f, wpx, hpx)
        return np.linalg.norm(b - a)
    def player_px(P):
        a = project(P, C, R, f, wpx, hpx); b = project(P + np.array([0, 0, 1.75]), C, R, f, wpx, hpx)
        return np.linalg.norm(b - a)
    return {
        "yaw": float(yaw), "tilt": float(pitch), "slack": round(float(slack), 3),
        "depth_m_px_far_corner": round(mpp(far_corner), 2), "depth_m_px_far_mid": round(mpp(far_mid), 2),
        "lat_m_px_far_corner": round(lat(far_corner), 3),
        "ball_px_far_corner": round(ball_px(far_corner), 1), "player_px_far_corner": round(player_px(far_corner), 1),
    }

def min_setback(L, W, r, hcam, hfov, wpx):
    for d in np.arange(0.0, 40.5, 0.5):
        s = solve(L, W, r, d, hcam, hfov, wpx)
        if s:
            return float(d), s
    return None, None

if __name__ == "__main__":
    out = []
    for (pn, (L, W, r)), (ln, (hfov, wpx)) in itertools.product(PITCHES.items(), LENSES.items()):
        for hcam in (2.6, 4.0, 6.0, 8.0):
            d, s = min_setback(L, W, r, hcam, hfov, wpx)
            row = {"terrain": pn, "objectif": ln, "hauteur_m": hcam, "recul_min_m": d}
            if s: row.update(s)
            out.append(row)
            print(json.dumps(row, ensure_ascii=False))
    json.dump(out, open("/home/claude/calc/placement.json", "w"), ensure_ascii=False, indent=1)
