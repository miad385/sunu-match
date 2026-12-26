/**
 * Lot 5D — Ballon fiable et caméra « réalisateur » pour la Diffusion TV.
 *
 * 1. cleanBallTrack : garde les détections du ballon cohérentes avec leurs
 *    voisines (vitesse plausible mesurée en hauteurs de joueur) et écarte les
 *    faux positifs isolés ou le ballon de réserve immobile au bord du terrain.
 * 2. ballPxAt : position du ballon dans l'image à un instant, interpolée sur
 *    les trous courts (≤ 2 s) quand le déplacement reste plausible.
 * 3. buildCameraPath / cameraAt : chemin de caméra calculé à l'avance sur
 *    toute la frise, lissé sans retard (filtre gaussien centré, σ = 0,5 s), puis borné
 *    en vitesse. Le ballon reste au centre et le panoramique est fluide ;
 *    sans ballon, la caméra suit le cœur de l'action (densité des joueurs).
 *
 * Tous les temps sont dans la base de l'analyse (t de la frise, en ms).
 */
import type { TimelineRow } from './analysis'

export interface BallTrack {
  t: number[]
  x: number[]
  y: number[]
  /** Détections brutes écartées (faux positifs) : utile pour les tests et le diagnostic. */
  rejected: number
}

export interface BallPx {
  x: number
  y: number
  /** true si la position est interpolée entre deux détections. */
  interp: boolean
}

/** Vitesse maximale plausible du ballon, en hauteurs de joueur par seconde (~40 m/s). */
export const BALL_MAX_HEIGHTS_PER_S = 24
export const BALL_NEIGHBOR_MS = 1200
export const BALL_GAP_INTERPOLATE_MS = 2000
export const BALL_HOLD_MS = 300
/** Ballon immobile au moins ce temps, loin de tout joueur : ballon de réserve. */
export const BALL_STATIC_MS = 6000

type Box = NonNullable<TimelineRow['b']>[number]

function median(values: number[]): number {
  if (values.length === 0) return NaN
  const s = [...values].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

function activeBoxes(row: TimelineRow): Box[] {
  return (row.b ?? []).filter((b) => b[5] !== 'hors')
}

/** Hauteur typique d'un joueur près de l'ordonnée y (échelle locale de la perspective). */
function localScale(row: TimelineRow, y: number, fallback: number): number {
  const boxes = activeBoxes(row)
  if (boxes.length === 0) return fallback
  const near = boxes.filter((b) => Math.abs(b[4] - y) <= 60)
  const pool = near.length >= 2 ? near : boxes
  const h = median(pool.map((b) => b[4] - b[2]))
  return Number.isFinite(h) && h > 2 ? h : fallback
}

/** Distance du ballon au joueur le plus proche, en hauteurs de joueur. */
function nearestPlayerHeights(row: TimelineRow, x: number, y: number): number {
  let best = Infinity
  for (const b of activeBoxes(row)) {
    const h = Math.max(2, b[4] - b[2])
    const cx = (b[1] + b[3]) / 2
    const cy = (b[2] + b[4]) / 2
    best = Math.min(best, Math.hypot(cx - x, cy - y) / h)
  }
  return best
}

interface Cand { t: number; x: number; y: number; h: number; near: number }

/** Nettoie la trajectoire du ballon (pixels de l'image source). */
export function cleanBallTrack(rows: TimelineRow[]): BallTrack {
  const sorted = [...rows].sort((a, b) => a.t - b.t)
  const allH = median(sorted.flatMap((r) => activeBoxes(r).map((b) => b[4] - b[2])))
  const fallbackH = Number.isFinite(allH) && allH > 2 ? allH : 20
  const cands: Cand[] = []
  for (const r of sorted) {
    if (!r.o || r.o.length < 4) continue
    const x = (r.o[0] + r.o[2]) / 2
    const y = (r.o[1] + r.o[3]) / 2
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    cands.push({ t: r.t, x, y, h: localScale(r, y, fallbackH), near: nearestPlayerHeights(r, x, y) })
  }
  const n = cands.length
  const keep = new Array<boolean>(n).fill(true)

  // 1. Ballon de réserve : immobile longtemps et jamais approché par un joueur.
  let i = 0
  while (i < n) {
    let j = i
    while (j + 1 < n && Math.hypot(cands[j + 1].x - cands[i].x, cands[j + 1].y - cands[i].y) <= 0.6 * cands[i].h
      && cands[j + 1].t - cands[j].t <= 3000) j++
    if (cands[j].t - cands[i].t >= BALL_STATIC_MS) {
      const touched = cands.slice(i, j + 1).some((c) => c.near <= 1.5)
      if (!touched) for (let k = i; k <= j; k++) keep[k] = false
    }
    i = j + 1
  }

  // 2. Cohérence avec les voisines (deux passes : les faux positifs ne se soutiennent pas entre eux).
  const compatible = (a: Cand, b: Cand) => {
    const dt = Math.abs(a.t - b.t) / 1000
    const h = (a.h + b.h) / 2
    return Math.hypot(a.x - b.x, a.y - b.y) / h <= BALL_MAX_HEIGHTS_PER_S * dt + 1.5
  }
  for (let pass = 0; pass < 2; pass++) {
    const next = [...keep]
    for (let a = 0; a < n; a++) {
      if (!keep[a]) continue
      let support = 0
      let neighbors = 0
      for (let b = a - 1; b >= 0 && cands[a].t - cands[b].t <= BALL_NEIGHBOR_MS; b--) {
        if (!keep[b]) continue
        neighbors++
        if (compatible(cands[a], cands[b])) support++
      }
      for (let b = a + 1; b < n && cands[b].t - cands[a].t <= BALL_NEIGHBOR_MS; b++) {
        if (!keep[b]) continue
        neighbors++
        if (compatible(cands[a], cands[b])) support++
      }
      // Isolée : gardée seulement au pied d'un joueur. Contredite par toutes ses voisines : écartée.
      if (neighbors === 0) next[a] = cands[a].near <= 2
      else if (support === 0) next[a] = false
    }
    for (let a = 0; a < n; a++) keep[a] = next[a]
  }

  const track: BallTrack = { t: [], x: [], y: [], rejected: 0 }
  for (let a = 0; a < n; a++) {
    if (!keep[a]) { track.rejected++; continue }
    track.t.push(cands[a].t); track.x.push(cands[a].x); track.y.push(cands[a].y)
  }
  return track
}

function bsearch(ts: number[], tMs: number): number {
  let lo = 0
  let hi = ts.length - 1
  if (hi < 0 || tMs < ts[0]) return -1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (ts[mid] <= tMs) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** Ballon (pixels) à l'instant tMs : détection, interpolation ≤ 2 s, ou rien. */
export function ballPxAt(track: BallTrack, tMs: number): BallPx | null {
  const i = bsearch(track.t, tMs)
  if (i < 0) {
    return track.t.length > 0 && track.t[0] - tMs <= 100 ? { x: track.x[0], y: track.y[0], interp: false } : null
  }
  const dt0 = tMs - track.t[i]
  if (dt0 <= 100) return { x: track.x[i], y: track.y[i], interp: false }
  if (i + 1 < track.t.length) {
    const gap = track.t[i + 1] - track.t[i]
    if (gap <= BALL_GAP_INTERPOLATE_MS) {
      const a = dt0 / gap
      return {
        x: track.x[i] + (track.x[i + 1] - track.x[i]) * a,
        y: track.y[i] + (track.y[i + 1] - track.y[i]) * a,
        interp: true,
      }
    }
  }
  return dt0 <= BALL_HOLD_MS ? { x: track.x[i], y: track.y[i], interp: true } : null
}

/* ------------------------------------------------------------------ */
/* Caméra « réalisateur »                                             */
/* ------------------------------------------------------------------ */

export interface CameraPath {
  t: number[]
  x: number[]
  y: number[]
}

/** Abscisse du cœur de l'action : pic de densité des joueurs (pas la moyenne). */
function actionCenter(row: TimelineRow, srcW: number, near?: { x: number; w: number }): { x: number; y: number } | null {
  const boxes = activeBoxes(row).filter((b) => b[5] === 'A' || b[5] === 'B' || b[5] === 'inconnu')
  if (boxes.length === 0) return null
  const pts = boxes.map((b) => ({ x: (b[1] + b[3]) / 2, y: (b[2] + b[4]) / 2 }))
  const bw = srcW * 0.07
  let bestX = pts[0].x
  let bestScore = -1
  for (const p of pts) {
    let s = 0
    for (const q of pts) s += Math.exp(-Math.pow((q.x - p.x) / bw, 2))
    // Attire vers la dernière position connue du ballon quand elle est récente.
    if (near) s *= 1 + near.w * Math.exp(-Math.pow((p.x - near.x) / (srcW * 0.15), 2))
    if (s > bestScore) { bestScore = s; bestX = p.x }
  }
  const around = pts.filter((p) => Math.abs(p.x - bestX) <= srcW * 0.12)
  const x = around.reduce((a, p) => a + p.x, 0) / Math.max(1, around.length)
  const y = median(around.map((p) => p.y))
  return { x, y: Number.isFinite(y) ? y : row.b?.[0]?.[2] ?? 0 }
}

/**
 * Chemin de caméra sur toute la frise (un point par ligne de frise).
 * - cible : ballon (poids 1), ballon interpolé (0,7), cœur de l'action (0,25) ;
 * - lissage gaussien centré (σ = 0,5 s) : pas de retard, le ballon reste centré ;
 * - vitesse de panoramique bornée (aller-retour, donc symétrique).
 */
export function buildCameraPath(rows: TimelineRow[], track: BallTrack, opts: {
  srcW: number
  srcH: number
  cropW: number
  cropH: number
  sigmaMs?: number
  maxSpeedFrac?: number
}): CameraPath {
  const sorted = [...rows].sort((a, b) => a.t - b.t)
  const n = sorted.length
  const tx: number[] = []
  const ty: number[] = []
  const tw: number[] = []
  let lastBall: { t: number; x: number } | null = null
  for (const r of sorted) {
    const ball = ballPxAt(track, r.t)
    if (ball) {
      lastBall = { t: r.t, x: ball.x }
      tx.push(ball.x); ty.push(ball.y); tw.push(ball.interp ? 0.7 : 1)
      continue
    }
    const recent = lastBall && r.t - lastBall.t <= 4000
      ? { x: lastBall.x, w: 2 * (1 - (r.t - lastBall.t) / 4000) }
      : undefined
    const c = actionCenter(r, opts.srcW, recent)
    if (c) { tx.push(c.x); ty.push(c.y); tw.push(0.25) }
    else { tx.push(NaN); ty.push(NaN); tw.push(0) }
  }

  const sigma = opts.sigmaMs ?? 500
  const xs: number[] = new Array(n)
  const ys: number[] = new Array(n)
  let lo = 0
  for (let i = 0; i < n; i++) {
    const t = sorted[i].t
    while (lo < n && sorted[lo].t < t - 3 * sigma) lo++
    let sw = 0
    let sx = 0
    let sy = 0
    for (let j = lo; j < n && sorted[j].t <= t + 3 * sigma; j++) {
      if (!(tw[j] > 0)) continue
      const k = tw[j] * Math.exp(-0.5 * Math.pow((sorted[j].t - t) / sigma, 2))
      sw += k; sx += k * tx[j]; sy += k * ty[j]
    }
    xs[i] = sw > 0 ? sx / sw : NaN
    ys[i] = sw > 0 ? sy / sw : NaN
  }
  // Trous sans aucune cible : on garde la dernière position (puis la suivante au début).
  let prev = NaN
  let prevY = NaN
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(xs[i])) { prev = xs[i]; prevY = ys[i] } else { xs[i] = prev; ys[i] = prevY }
  }
  let nextX = NaN
  let nextY = NaN
  for (let i = n - 1; i >= 0; i--) {
    if (Number.isFinite(xs[i])) { nextX = xs[i]; nextY = ys[i] } else { xs[i] = nextX; ys[i] = nextY }
  }
  const halfW = opts.cropW / 2
  const halfH = opts.cropH / 2
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(xs[i])) { xs[i] = opts.srcW / 2; ys[i] = opts.srcH / 2 }
    xs[i] = Math.max(halfW, Math.min(opts.srcW - halfW, xs[i]))
    ys[i] = Math.max(halfH, Math.min(opts.srcH - halfH, ys[i]))
  }

  // Vitesse bornée, appliquée dans les deux sens pour ne pas introduire de retard.
  const vmax = opts.srcW * (opts.maxSpeedFrac ?? 0.45)
  const clampPass = (arr: number[], forward: boolean) => {
    const range = forward ? [...Array(n).keys()] : [...Array(n).keys()].reverse()
    for (let k = 1; k < range.length; k++) {
      const i = range[k]
      const p = range[k - 1]
      const step = vmax * Math.abs(sorted[i].t - sorted[p].t) / 1000
      const d = arr[i] - arr[p]
      if (Math.abs(d) > step) arr[i] = arr[p] + Math.sign(d) * step
    }
  }
  const fwd = [...xs]
  const bwd = [...xs]
  clampPass(fwd, true)
  clampPass(bwd, false)
  const outX = xs.map((_, i) => (fwd[i] + bwd[i]) / 2)

  return { t: sorted.map((r) => r.t), x: outX, y: ys }
}

/** Centre de caméra à tMs (interpolation Catmull-Rom : vitesse continue entre les points). */
export function cameraAt(path: CameraPath, tMs: number): { x: number; y: number } | null {
  const n = path.t.length
  if (n === 0) return null
  if (tMs <= path.t[0]) return { x: path.x[0], y: path.y[0] }
  if (tMs >= path.t[n - 1]) return { x: path.x[n - 1], y: path.y[n - 1] }
  const i = bsearch(path.t, tMs)
  const i0 = Math.max(0, i - 1)
  const i2 = Math.min(n - 1, i + 1)
  const i3 = Math.min(n - 1, i + 2)
  const span = Math.max(1, path.t[i2] - path.t[i])
  const u = Math.max(0, Math.min(1, (tMs - path.t[i]) / span))
  const cr = (p0: number, p1: number, p2: number, p3: number) =>
    0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u)
  return {
    x: cr(path.x[i0], path.x[i], path.x[i2], path.x[i3]),
    y: cr(path.y[i0], path.y[i], path.y[i2], path.y[i3]),
  }
}

/** true si le chemin couvre tMs (frise chargée autour de cet instant). */
export function cameraCovers(path: CameraPath | null, tMs: number): boolean {
  if (!path || path.t.length < 2) return false
  if (tMs < path.t[0] - 500 || tMs > path.t[path.t.length - 1] + 500) return false
  const i = bsearch(path.t, tMs)
  if (i < 0) return true
  const next = path.t[Math.min(path.t.length - 1, i + 1)]
  return next - path.t[i] <= 3000
}
