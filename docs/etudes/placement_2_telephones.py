import json, itertools, numpy as np
from placement_2_telephones_base import rot, project, PITCHES

def targets(L, W, r):
    # moitié gauche entière + rond central entier + 1,5 m au-delà de la médiane sur toute la largeur
    pts = [(-L/2, 0, 0), (-L/2, W, 0), (-L/2, W, 2.0), (1.5, 0, 0), (r + 1.0, W/2, 0), (1.5, W, 0), (1.5, W, 2.0)]
    return [np.array(p, float) for p in pts]

def feasible(L, W, r, d, h, hfov, wpx, margin=0.02):
    hpx = wpx * 9 / 16; f = (wpx/2)/np.tan(np.radians(hfov/2)); C = np.array([0.0, -d, h])
    best = None
    for yaw in np.arange(-70, 1, 1.0):
        for tilt in np.arange(0, 61, 1.0):
            R = rot(yaw, tilt); slack = 1e9
            for P in targets(L, W, r):
                q = project(P, C, R, f, wpx, hpx)
                if q is None: slack = -1; break
                slack = min(slack, min(q[0], wpx-q[0])/wpx - margin, min(q[1], hpx-q[1])/hpx - margin)
                if slack < 0: break
            if slack >= 0 and (best is None or slack > best[0]): best = (slack, yaw, tilt, R)
    if not best: return None
    slack, yaw, tilt, R = best
    def metr(P):
        g = P[:2]-C[:2]; u = g/np.linalg.norm(g)
        a = project(P, C, R, f, wpx, hpx); b = project(P+np.array([u[0]*.5, u[1]*.5, 0]), C, R, f, wpx, hpx)
        ba = project(P+np.array([0,0,.11]), C, R, f, wpx, hpx); bb = project(P+np.array([0,0,.33]), C, R, f, wpx, hpx)
        return 0.5/np.linalg.norm(b-a), np.linalg.norm(bb-ba)
    dc, bc = metr(np.array([-L/2, W, 0.])); dm, bm = metr(np.array([0., W, 0.]))
    return dict(yaw=float(yaw), tilt=float(tilt), depth_far_corner=round(dc,2), depth_far_mid=round(dm,2), ball_far_corner=round(bc,1), ball_far_mid=round(bm,1))

rows = []
for (pn,(L,W,r)) in PITCHES.items():
    for hfov in (100.0, 108.0):
        for h in (2.6, 4.0, 6.0, 8.0):
            for d in np.arange(0, 30.5, 0.5):
                s = feasible(L, W, r, float(d), h, hfov, 3840)
                if s:
                    row = dict(terrain=pn, hfov=hfov, h=h, recul_min=float(d), **s); rows.append(row); print(json.dumps(row, ensure_ascii=False)); break
            else:
                rows.append(dict(terrain=pn, hfov=hfov, h=h, recul_min=None)); print(pn, hfov, h, 'impossible')
json.dump(rows, open('placement_2_telephones.json','w'), ensure_ascii=False, indent=1)
