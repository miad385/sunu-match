/**
 * Fiabilisation de l'analyse côté lecteur (Lot 5C) — calculée sur la frise
 * publiée par le worker, sans relancer le GPU.
 *
 * 1. Vue 2D continue : un joueur masqué quelques images (regroupement, mêlée,
 *    perte de détection) reste à sa place interpolée au lieu de disparaître.
 * 2. Arbitres sur la 2D : la frise ne donne les mètres que pour A/B. On apprend
 *    la correspondance image → terrain sur les milliers de couples (pied du
 *    joueur, position au sol) déjà calculés par le worker, puis on l'applique
 *    aux arbitres, aux joueurs sans position et au ballon sans position.
 * 3. Phases arrêtées et tirs dérivés de la trajectoire du ballon au sol :
 *    corners, touches, sorties de but, tirs, buts probables (à valider).
 *
 * Repère du match (worker) : x de 0 (but défendu par A) à la longueur L,
 * y de 0 à la largeur W ; A attaque vers +x.
 * Tout ce qui est dérivé ici est « indicatif » et porte source = 'derived'.
 */
import type { ActorRole, AnalysisEvent, AnalysisMeta, Side, TeamLabel, TimelineRow } from './analysis'
import { cleanBallTrack, type BallTrack } from './ballTrack'
import { insidePitch } from './pitchDraw'

export type Pt = [number, number]

/* ------------------------------------------------------------------ */
/* Correspondance image → terrain apprise sur la frise                 */
/* ------------------------------------------------------------------ */

const CELL = 32
const MAX_PER_CELL = 40

interface Sample { ix: number; iy: number; gx: number; gy: number }

export interface ImageGroundMap {
  cells: Map<string, Sample[]>
  count: number
}

/** Pied d'une boîte : milieu du bord bas (comme le worker). */
export function footOf(box: [number, number, number, number, number, TeamLabel] | number[]): Pt {
  return [(Number(box[1]) + Number(box[3])) / 2, Number(box[4])]
}

/** Construit la table de correspondance à partir des couples (pied, mètres). */
export function buildImageGroundMap(rows: TimelineRow[]): ImageGroundMap {
  const cells = new Map<string, Sample[]>()
  let count = 0
  for (const row of rows) {
    if (!row.c || !row.b || !row.p) continue
    for (const box of row.b) {
      const g = row.p[String(box[0])]
      if (!g) continue
      const [ix, iy] = footOf(box)
      const key = `${Math.floor(ix / CELL)}:${Math.floor(iy / CELL)}`
      const list = cells.get(key) ?? []
      if (list.length >= MAX_PER_CELL) continue
      list.push({ ix, iy, gx: g[0], gy: g[1] })
      cells.set(key, list)
      count += 1
    }
  }
  return { cells, count }
}

/** Résout un système 3×3 (Cramer). null si dégénéré. */
function solve3(m: number[][], v: number[]): number[] | null {
  const det = (a: number[][]) =>
    a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1])
    - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0])
    + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0])
  const d = det(m)
  if (!Number.isFinite(d) || Math.abs(d) < 1e-9) return null
  const out: number[] = []
  for (let c = 0; c < 3; c++) {
    const mc = m.map((row, r) => row.map((val, k) => (k === c ? v[r] : val)))
    out.push(det(mc) / d)
  }
  return out
}

/**
 * Projette un point image au sol par une régression affine locale pondérée
 * sur les voisins connus. null si trop peu de voisins (zone jamais vue).
 */
export function imageToGround(map: ImageGroundMap, [x, y]: Pt): Pt | null {
  if (map.count < 12) return null
  const cx = Math.floor(x / CELL)
  const cy = Math.floor(y / CELL)
  let near: Sample[] = []
  for (const radius of [1, 2, 3]) {
    near = []
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        const list = map.cells.get(`${cx + dx}:${cy + dy}`)
        if (list) near.push(...list)
      }
    }
    if (near.length >= 10) break
  }
  if (near.length < 6) return null
  // Moindres carrés pondérés : g = a·x + b·y + c (pour gx et gy).
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
  const bx = [0, 0, 0]
  const by = [0, 0, 0]
  for (const s of near) {
    const d = Math.hypot(s.ix - x, s.iy - y)
    const w = 1 / (d + 8)
    const f = [s.ix - x, s.iy - y, 1]
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) A[i][j] += w * f[i] * f[j]
      bx[i] += w * f[i] * s.gx
      by[i] += w * f[i] * s.gy
    }
  }
  const sx = solve3(A, bx)
  const sy = solve3(A, by)
  if (!sx || !sy) {
    // Repli : moyenne pondérée.
    let sw = 0; let gx = 0; let gy = 0
    for (const s of near) { const w = 1 / (Math.hypot(s.ix - x, s.iy - y) + 8); sw += w; gx += w * s.gx; gy += w * s.gy }
    return sw > 0 ? [gx / sw, gy / sw] : null
  }
  // Le terme constant (point centré en x, y) est la position recherchée.
  return [sx[2], sy[2]]
}

/* ------------------------------------------------------------------ */
/* Séries par piste et vue 2D continue                                 */
/* ------------------------------------------------------------------ */

export type Role = ActorRole

interface Series { t: number[]; x: number[]; y: number[]; team: TeamLabel; role: Role; estimated?: Set<number> }

export interface RefinedTimeline {
  map: ImageGroundMap
  tracks: Map<number, Series>
  ball: { t: number[]; x: number[]; y: number[]; observed: boolean[] }
  /** Ballon nettoyé dans l'image (Lot 5D) : faux positifs et ballon de réserve écartés. */
  ballPx: BallTrack
  /** Pistes reconnues comme gardiens ici (maillot différent, ou rôle manqué par le worker). */
  promotedKeepers: Array<{ id: number; team: Side }>
  carrier: { t: number[]; side: (Side | null)[] }
  events: AnalysisEvent[]
  L: number
  W: number
  firstMs: number
  lastMs: number
}

export interface Dot2D { id: number; x: number; y: number; team: TeamLabel; role: Role; ghost: boolean }
export interface Ball2D { point: Pt; estimated: boolean; airborne: boolean }

/** Distingue une détection projetée de la trace au sol d'un ballon reconstruit. */
export function publishedBall2D(row: TimelineRow): Ball2D | null {
  return row.c && row.om ? { point: row.om, estimated: !row.o || Boolean(row.oa), airborne: Boolean(row.oa) } : null
}

/** Seuils de continuité (ms). */
export const GAP_INTERPOLATE_MS = 4000
export const HOLD_AFTER_MS = 1500
const SAME_SPOT_M = 3

function bsearch(ts: number[], t: number): number {
  let lo = 0; let hi = ts.length - 1; let best = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (ts[mid] <= t) { best = mid; lo = mid + 1 } else { hi = mid - 1 }
  }
  return best
}

function inPitch(x: number, y: number, L: number, W: number, margin = 3): boolean {
  return x >= -margin && x <= L + margin && y >= -margin && y <= W + margin
}

/** Construit les séries continues (joueurs, arbitres, ballon) et les événements dérivés. */
export function buildRefinedTimeline(meta: AnalysisMeta, rows: TimelineRow[]): RefinedTimeline | null {
  const L = Number(meta.meta.length_m || 0)
  const W = Number(meta.meta.width_m || 0)
  if (!L || !W || rows.length < 2) return null
  const sorted = [...rows].sort((a, b) => a.t - b.t)
  const map = buildImageGroundMap(sorted)
  const tracks = new Map<number, Series>()
  const ball = { t: [] as number[], x: [] as number[], y: [] as number[], observed: [] as boolean[] }
  const carrier = { t: [] as number[], side: [] as (Side | null)[] }
  const ballPx = cleanBallTrack(sorted)
  const keptBall = new Set(ballPx.t)

  for (const row of sorted) {
    if (!row.c) continue
    for (const box of row.b ?? []) {
      const id = box[0]
      const label = box[5]
      if (label === 'hors') continue
      const info = meta.teams[String(id)]
      const team = (info?.team ?? label) as TeamLabel
      const role = (info?.role ?? (team === 'autres' ? 'referee' : 'player')) as Role
      const observed = row.p?.[String(id)]
      const g = observed ?? imageToGround(map, footOf(box))
      const isPlayer = role === 'player' || role === 'goalkeeper'
      if (!g || (isPlayer ? !insidePitch(g[0], g[1], L, W) : !inPitch(g[0], g[1], L, W, 3))) continue
      const s = tracks.get(id) ?? { t: [], x: [], y: [], team, role }
      if (!observed) (s.estimated ??= new Set()).add(row.t)
      s.t.push(row.t); s.x.push(g[0]); s.y.push(g[1])
      tracks.set(id, s)
    }
    // Détection écartée par le nettoyage (faux positif, ballon de réserve) : ignorée.
    const ballOk = !row.o || keptBall.has(row.t)
    let bm: Pt | null = ballOk ? row.om ?? null : null
    if (!bm && row.o && ballOk) bm = imageToGround(map, [(row.o[0] + row.o[2]) / 2, row.o[3]])
    if (bm && inPitch(bm[0], bm[1], L, W, 12)) {
      ball.t.push(row.t); ball.x.push(bm[0]); ball.y.push(bm[1]); ball.observed.push(Boolean(row.o && row.om && !row.oa))
    }
    const k = row.k
    const kSide = typeof k === 'number' && k >= 0 ? meta.teams[String(k)]?.team : null
    carrier.t.push(row.t)
    carrier.side.push(kSide === 'A' || kSide === 'B' ? kSide : null)
  }

  stitchTracks(tracks)
  const promotedKeepers = promoteKeepersFromOthers(tracks, L, W)
  keepOneGoalkeeperPerTeam(tracks, L)

  const refined: RefinedTimeline = {
    map, tracks, ball, ballPx,
    promotedKeepers: promotedKeepers.filter((k) => tracks.get(k.id)?.role === 'goalkeeper'),
    carrier, events: [], L, W,
    firstMs: sorted[0].t, lastMs: sorted[sorted.length - 1].t,
  }
  refined.events = deriveEvents(refined, meta.events, workerHasRestarts(meta))
  return refined
}

/**
 * Un seul gardien par équipe : les analyses publiées avant le Lot 5C marquaient
 * « gardien » tout défenseur resté dans la surface. On garde le candidat le plus
 * présent et le plus proche de sa ligne ; les autres redeviennent joueurs.
 */
export function keepOneGoalkeeperPerTeam(tracks: Map<number, Series>, L: number): void {
  // Un seul gardien par équipe À LA FOIS : la piste du gardien est souvent coupée
  // en plusieurs morceaux successifs, qu'il faut tous garder.
  const cands: Array<{ id: number; team: string; start: number; end: number; score: number }> = []
  for (const [id, s] of tracks) {
    if (s.role !== 'goalkeeper' || s.t.length === 0) continue
    const xs = [...s.x].sort((a, b) => a - b)
    const med = xs[Math.floor(xs.length / 2)] ?? L / 2
    const depth = Math.min(med, L - med)
    cands.push({ id, team: s.team, start: s.t[0], end: s.t[s.t.length - 1], score: s.t.length - 20 * depth })
  }
  cands.sort((a, b) => b.score - a.score)
  const kept: typeof cands = []
  for (const c of cands) {
    // Chevauchement ≤ 4 s toléré : doublon de piste au moment où le suivi se raccroche.
    const clash = kept.some((k) => k.team === c.team && Math.min(k.end, c.end) - Math.max(k.start, c.start) > 4000)
    if (clash) {
      const s = tracks.get(c.id)
      if (s) s.role = 'player'
    } else {
      kept.push(c)
    }
  }
}

/** Part minimale des instants où la piste est le dernier homme devant un but. */
export const KEEPER_DEEPEST_SHARE = 0.7

/**
 * Le gardien porte souvent un maillot de couleur différente : la classification
 * par couleur le range alors avec les arbitres (« ARB »/« ADT ») et il manque
 * sur la 2D. Une piste « autres » qui reste dans l'axe, dans le dernier tiers,
 * et qui est presque toujours derrière tous les joueurs (dernier homme) est un
 * gardien, même quand il sort à 20-25 m de son but : elle rejoint l'équipe qui
 * défend ce but. L'arbitre central suit le jeu et les assistants restent sur
 * leur ligne de touche : ils ne remplissent pas ces conditions.
 */
export function promoteKeepersFromOthers(tracks: Map<number, Series>, L: number, W: number): Array<{ id: number; team: Side }> {
  const xsOf = (team: TeamLabel) => [...tracks.values()].filter((s) => s.team === team).flatMap((s) => s.x).sort((a, b) => a - b)
  const xa = xsOf('A')
  const xb = xsOf('B')
  const medA = xa.length ? xa[Math.floor(xa.length / 2)] : L / 2
  const medB = xb.length ? xb[Math.floor(xb.length / 2)] : L / 2
  // Convention du worker : A défend x = 0 ; on la vérifie sur les positions réelles.
  const leftTeam: Side = medA <= medB ? 'A' : 'B'
  const rightTeam: Side = leftTeam === 'A' ? 'B' : 'A'
  const halfSpan = Math.min(22, 0.33 * W)
  // Abscisses des joueurs A/B à chaque instant de frise.
  const field = new Map<number, number[]>()
  for (const s of tracks.values()) {
    if (s.team !== 'A' && s.team !== 'B') continue
    for (let i = 0; i < s.t.length; i++) {
      const arr = field.get(s.t[i]) ?? []
      arr.push(s.x[i])
      field.set(s.t[i], arr)
    }
  }
  const out: Array<{ id: number; team: Side }> = []
  for (const [id, s] of tracks) {
    if (s.role === 'goalkeeper' || s.role === 'referee' || s.role === 'assistant_referee' || s.t.length < 25) continue
    if (s.team !== 'autres' && s.team !== 'A' && s.team !== 'B') continue
    const xs = [...s.x].sort((a, b) => a - b)
    const med = xs[Math.floor(xs.length / 2)]
    const side: 'left' | 'right' | null = med <= 0.33 * L ? 'left' : med >= 0.67 * L ? 'right' : null
    if (!side) continue
    // Un joueur A/B ne peut être gardien que devant le but de son équipe.
    if (s.team !== 'autres' && s.team !== (side === 'left' ? leftTeam : rightTeam)) continue
    let centered = 0
    let judged = 0
    let deepest = 0
    for (let i = 0; i < s.t.length; i++) {
      if (Math.abs(s.y[i] - W / 2) <= halfSpan) centered++
      const others = field.get(s.t[i])
      if (!others || others.length < 6) continue
      judged++
      const behind = side === 'right'
        ? others.filter((x) => x < s.x[i] + 1).length
        : others.filter((x) => x > s.x[i] - 1).length
      if (behind / others.length >= 0.9) deepest++
    }
    // Plus exigeant pour un joueur de champ (défenseur central très reculé).
    const need = s.team === 'autres' ? KEEPER_DEEPEST_SHARE : 0.85
    if (centered / s.t.length < 0.8 || judged < 15 || deepest / judged < need) continue
    out.push({ id, team: side === 'left' ? leftTeam : rightTeam })
  }
  for (const k of out) {
    const s = tracks.get(k.id)
    if (s) { s.team = k.team; s.role = 'goalkeeper' }
  }
  return out
}

/** Vitesse de course maximale retenue pour relier deux pistes (m/s). */
const MAX_RUN_MS = 7.5
/** Écart maximal entre la fin d'une piste et le début de sa suite (ms). */
export const STITCH_MAX_GAP_MS = 8000

/**
 * Raccorde les pistes coupées (occlusion, regroupement, changement de numéro) :
 * une piste qui finit est prolongée par une piste de la même équipe qui commence
 * peu après, à une distance qu'un joueur peut couvrir en courant. Glouton, du
 * raccord le plus court au plus long ; la piste absorbée disparaît.
 */
export function stitchTracks(tracks: Map<number, Series>): number {
  type Cand = { from: number; to: number; cost: number }
  const cands: Cand[] = []
  const list = [...tracks.entries()]
  // Tri par début de piste : chaque fin ne regarde que les débuts des 8 s suivantes.
  const byStart = [...list].sort((p, q) => p[1].t[0] - q[1].t[0])
  const starts = byStart.map(([, sr]) => sr.t[0])
  for (const [ida, a] of list) {
    const endT = a.t[a.t.length - 1]
    let k = bsearch(starts, endT) + 1
    for (; k < byStart.length && starts[k] - endT <= STITCH_MAX_GAP_MS; k++) {
      const [idb, b] = byStart[k]
      if (ida === idb || a.team !== b.team) continue
      const gap = b.t[0] - endT
      if (gap <= 0 || gap > STITCH_MAX_GAP_MS) continue
      const d = Math.hypot(b.x[0] - a.x[a.x.length - 1], b.y[0] - a.y[a.y.length - 1])
      if (d > 3 + MAX_RUN_MS * (gap / 1000)) continue
      cands.push({ from: ida, to: idb, cost: d + gap / 1000 })
    }
  }
  cands.sort((p, q) => p.cost - q.cost)
  const hasNext = new Set<number>()
  const hasPrev = new Set<number>()
  const parent = new Map<number, number>()
  const root = (id: number): number => {
    let r = id
    while (parent.has(r)) r = parent.get(r) as number
    return r
  }
  let merged = 0
  for (const c of cands) {
    if (hasNext.has(c.from) || hasPrev.has(c.to)) continue
    const head = root(c.from)
    if (head === c.to) continue
    const target = tracks.get(head)
    const tail = tracks.get(c.to)
    if (!target || !tail) continue
    // La suite doit commencer après la fin réelle de la chaîne déjà construite.
    if (tail.t[0] <= target.t[target.t.length - 1]) continue
    target.t.push(...tail.t); target.x.push(...tail.x); target.y.push(...tail.y)
    if (tail.estimated) for (const time of tail.estimated) (target.estimated ??= new Set()).add(time)
    if (target.role === 'player' && tail.role !== 'player') target.role = tail.role
    tracks.delete(c.to)
    parent.set(c.to, head)
    hasNext.add(c.from); hasPrev.add(c.to)
    merged += 1
  }
  return merged
}

/** Positions 2D à l'instant tMs : vraies, interpolées (trou ≤ 4 s) ou tenues 1,5 s. */
export function positionsAt(ref: RefinedTimeline, tMs: number): Dot2D[] {
  const out: Dot2D[] = []
  const held: Dot2D[] = []
  for (const [id, s] of ref.tracks) {
    if (!s.t.length || tMs < s.t[0] - 200 || tMs > s.t[s.t.length - 1] + HOLD_AFTER_MS) continue
    const i = bsearch(s.t, tMs)
    if (i < 0) continue
    const t0 = s.t[i]
    const next = i + 1 < s.t.length ? i + 1 : -1
    if (next >= 0) {
      const t1 = s.t[next]
      const gap = t1 - t0
      const jump = Math.hypot(s.x[next] - s.x[i], s.y[next] - s.y[i])
      if (gap <= GAP_INTERPOLATE_MS || (gap <= STITCH_MAX_GAP_MS && jump <= 3 + MAX_RUN_MS * (gap / 1000))) {
        const a = gap > 0 ? Math.max(0, Math.min(1, (tMs - t0) / gap)) : 0
        out.push({
          id, team: s.team, role: s.role,
          x: s.x[i] + (s.x[next] - s.x[i]) * a,
          y: s.y[i] + (s.y[next] - s.y[i]) * a,
          ghost: Boolean(s.estimated?.has(t0) || (a > 0 && s.estimated?.has(t1)) || (gap > 700 && tMs !== t0)),
        })
        continue
      }
    }
    if (tMs - t0 <= HOLD_AFTER_MS) {
      held.push({ id, team: s.team, role: s.role, x: s.x[i], y: s.y[i], ghost: Boolean(s.estimated?.has(t0) || tMs - t0 > 250) })
    }
  }
  // Une piste « tenue » n'est gardée que si aucun joueur visible de la même
  // équipe n'occupe déjà sa place (changement de numéro de piste = doublon).
  for (const h of held) {
    if (!h.ghost) { out.push(h); continue }
    const dup = out.some((o) => !o.ghost && o.team === h.team && Math.hypot(o.x - h.x, o.y - h.y) < SAME_SPOT_M)
    if (!dup) out.push(h)
  }
  return out
}

/** Position du ballon au sol (interpolée sur ≤ 1,5 s si la vitesse reste plausible). */
export function ballAt(ref: RefinedTimeline, tMs: number): Pt | null {
  return ball2DAt(ref, tMs)?.point ?? null
}

/** Indique si le point du ballon correspond à une observation ou à une estimation. */
export function ball2DAt(ref: RefinedTimeline, tMs: number): Ball2D | null {
  const b = ref.ball
  const i = bsearch(b.t, tMs)
  if (i < 0) return null
  const sample = (estimated: boolean): Ball2D => ({ point: [b.x[i], b.y[i]], estimated, airborne: false })
  if (tMs - b.t[i] <= 120) return sample(!b.observed[i])
  if (i + 1 < b.t.length) {
    const gap = b.t[i + 1] - b.t[i]
    const dist = Math.hypot(b.x[i + 1] - b.x[i], b.y[i + 1] - b.y[i])
    if (gap <= 1500 && dist / Math.max(0.05, gap / 1000) <= 40) {
      const a = (tMs - b.t[i]) / gap
      return {
        point: [b.x[i] + (b.x[i + 1] - b.x[i]) * a, b.y[i] + (b.y[i + 1] - b.y[i]) * a],
        estimated: gap > 250 || !b.observed[i] || !b.observed[i + 1], airborne: false,
      }
    }
  }
  return tMs - b.t[i] <= 400 ? sample(true) : null
}

/* ------------------------------------------------------------------ */
/* Événements dérivés de la trajectoire du ballon                      */
/* ------------------------------------------------------------------ */

export const GOAL_HALF_WIDTH_M = 3.66
const SHOT_SPEED_MS = 13
const DEDUPE_MS = 3000

/** Équipe en possession au plus près avant tMs (≤ 4 s). */
function lastCarrierSide(ref: RefinedTimeline, tMs: number): Side | null {
  const c = ref.carrier
  let i = bsearch(c.t, tMs)
  while (i >= 0 && tMs - c.t[i] <= 4000) {
    if (c.side[i]) return c.side[i]
    i -= 1
  }
  return null
}

/** Équipe la plus proche du ballon juste avant tMs (repli quand le porteur est inconnu). */
function nearestSide(ref: RefinedTimeline, tMs: number, at: Pt): Side | null {
  let best: { d: number; side: Side } | null = null
  for (const dot of positionsAt(ref, tMs)) {
    if (dot.team !== 'A' && dot.team !== 'B') continue
    const d = Math.hypot(dot.x - at[0], dot.y - at[1])
    if (d <= 6 && (!best || d < best.d)) best = { d, side: dot.team }
  }
  return best?.side ?? null
}

const other = (s: Side): Side => (s === 'A' ? 'B' : 'A')
/** But défendu : A défend x = 0, B défend x = L (repère du worker). */
const defenderOfGoal = (atRight: boolean): Side => (atRight ? 'B' : 'A')

function derived(t: number, type: string, side: Side | null, confidence: number, x: number, y: number): AnalysisEvent {
  return { t_ms: Math.round(t), type, side, track_id: null, confidence, source: 'derived',
    ...({ x_m: Math.round(x * 10) / 10, y_m: Math.round(y * 10) / 10 } as object) } as AnalysisEvent
}

/**
 * Phases arrêtées (ballon qui sort) et tirs (frappe rapide vers un but).
 * `workerEvents` évite de compter deux fois un tir déjà détecté par le worker ;
 * `workerRestarts` : le worker publie déjà corners, touches et sorties de but.
 */
export function deriveEvents(ref: RefinedTimeline, workerEvents: AnalysisEvent[] = [], workerRestarts = false): AnalysisEvent[] {
  const { L, W } = ref
  const b = ref.ball
  const out: AnalysisEvent[] = []
  const last: Record<string, number> = {}
  const push = (e: AnalysisEvent) => {
    const key = e.type === 'shot' || e.type === 'goal_probable' ? 'shot' : 'out'
    if (last[key] !== undefined && e.t_ms - last[key] < DEDUPE_MS) return
    last[key] = e.t_ms
    out.push(e)
  }
  const workerShots = workerEvents.filter((e) => e.type === 'shot' || e.type === 'goal').map((e) => e.t_ms)

  for (let i = 1; i < b.t.length; i++) {
    const dt = (b.t[i] - b.t[i - 1]) / 1000
    if (dt <= 0 || dt > 1.2) continue
    const x0 = b.x[i - 1]; const y0 = b.y[i - 1]; const x1 = b.x[i]; const y1 = b.y[i]
    const inside0 = x0 >= -0.3 && x0 <= L + 0.3 && y0 >= -0.3 && y0 <= W + 0.3

    // --- Sortie du ballon ---
    const outX = x1 < -1 || x1 > L + 1
    const outY = y1 < -1 || y1 > W + 1
    if (inside0 && (outX || outY)) {
      // Analyse récente : le worker publie déjà les phases arrêtées (on ne compte pas deux fois).
      if (workerRestarts) continue
      // Le ballon doit rester dehors ou disparaître au moins 0,8 s.
      const back = b.t.findIndex((t, j) => j > i && t - b.t[i] < 800
        && b.x[j] >= 0 && b.x[j] <= L && b.y[j] >= 0 && b.y[j] <= W)
      if (back !== -1) continue
      const touchSide = lastCarrierSide(ref, b.t[i - 1]) ?? nearestSide(ref, b.t[i - 1], [x0, y0])
      if (outX && !(outY && Math.abs(y1 - W / 2) > Math.abs(x1 - L / 2))) {
        const atRight = x1 > L
        const gx = atRight ? L : 0
        const a = (gx - x0) / ((x1 - x0) || 1e-6)
        const yc = y0 + (y1 - y0) * Math.max(0, Math.min(1, a))
        const defender = defenderOfGoal(atRight)
        if (Math.abs(yc - W / 2) <= GOAL_HALF_WIDTH_M + 0.5) {
          push(derived(b.t[i], 'goal_probable', other(defender), 0.4, gx, yc))
          continue
        }
        if (!touchSide) continue
        if (touchSide === defender) push(derived(b.t[i], 'corner', other(defender), 0.55, gx, yc))
        else push(derived(b.t[i], 'goal_kick', defender, 0.55, gx, yc))
      } else if (touchSide) {
        const a = ((y1 < 0 ? 0 : W) - y0) / ((y1 - y0) || 1e-6)
        push(derived(b.t[i], 'throw_in', other(touchSide), 0.55, x0 + (x1 - x0) * Math.max(0, Math.min(1, a)), y1 < 0 ? 0 : W))
      }
      continue
    }

    // --- Tir : frappe rapide vers un but, depuis ≤ 32 m ---
    if (!inside0 || i + 1 >= b.t.length) continue
    const v = Math.hypot(x1 - x0, y1 - y0) / dt
    const dt2 = (b.t[i + 1] - b.t[i]) / 1000
    const v2 = dt2 > 0 && dt2 <= 1.2 ? Math.hypot(b.x[i + 1] - x1, b.y[i + 1] - y1) / dt2 : 0
    if (v < SHOT_SPEED_MS || v2 < SHOT_SPEED_MS * 0.7) continue
    const vx = x1 - x0
    if (Math.abs(vx) < 1e-3) continue
    const atRight = vx > 0
    const gx = atRight ? L : 0
    const distGoal = Math.abs(gx - x0)
    if (distGoal > 32) continue
    const a = (gx - x0) / vx
    const yAtGoal = y0 + (y1 - y0) * a
    if (Math.abs(yAtGoal - W / 2) > 12) continue
    const shooter = lastCarrierSide(ref, b.t[i - 1]) ?? nearestSide(ref, b.t[i - 1], [x0, y0])
    const attacker = other(defenderOfGoal(atRight))
    if (shooter && shooter !== attacker) continue
    if (workerShots.some((t) => Math.abs(t - b.t[i]) < 2500)) continue
    const onTarget = Math.abs(yAtGoal - W / 2) <= GOAL_HALF_WIDTH_M
    const e = derived(b.t[i - 1], 'shot', attacker, onTarget ? 0.55 : 0.45, x0, y0)
    ;(e as AnalysisEvent & { outcome?: string }).outcome = onTarget ? 'on_target' : 'off_target'
    // xG simple et honnête : distance et angle au but.
    const angle = Math.atan2(7.32 * distGoal, distGoal ** 2 + (y0 - W / 2) ** 2 - 3.66 ** 2)
    e.xg = Math.round(Math.max(0.01, Math.min(0.6, 0.35 * Math.abs(angle) * Math.exp(-distGoal / 22))) * 100) / 100
    push(e)
  }
  return out.sort((p, q) => p.t_ms - q.t_ms)
}

/* ------------------------------------------------------------------ */
/* Statistiques complémentaires cumulées                              */
/* ------------------------------------------------------------------ */

export interface ExtraSide {
  shots: number; on_target: number; xg: number; corners: number; throw_ins: number
  goal_kicks: number; goals_probable: number; fouls: number; yellow: number; red: number
}

/** Types de phases arrêtées publiés par le worker depuis events_version 2 (Lot 5E). */
export const RESTART_TYPES = new Set(['corner', 'throw_in', 'goal_kick'])

/** true si l'analyse vient d'un worker qui détecte lui-même les phases arrêtées. */
export function workerHasRestarts(meta: AnalysisMeta): boolean {
  return Number(meta.meta.events_version ?? 0) >= 2
}

/**
 * Événements à compter dans le tableau : dérivés ici + phases arrêtées du worker
 * (les tirs et buts du worker sont déjà dans team_stats).
 */
export function countableEvents(meta: AnalysisMeta, refined: RefinedTimeline | null): AnalysisEvent[] {
  return [...(refined?.events ?? []), ...meta.events.filter((e) => RESTART_TYPES.has(e.type))]
}

export interface OfficialEvent { t_ms: number; type: string; side: string | null }

/**
 * Compteurs cumulés à tMs : événements dérivés (tirs, corners, touches,
 * sorties de but, buts probables) + décisions saisies par l'arbitre (fautes, cartons).
 */
export function extraStatsAt(derivedEvents: AnalysisEvent[], official: OfficialEvent[], tMs: number): Record<Side, ExtraSide> {
  const blank = (): ExtraSide => ({ shots: 0, on_target: 0, xg: 0, corners: 0, throw_ins: 0, goal_kicks: 0, goals_probable: 0, fouls: 0, yellow: 0, red: 0 })
  const out: Record<Side, ExtraSide> = { A: blank(), B: blank() }
  for (const e of derivedEvents) {
    if (e.t_ms > tMs || (e.side !== 'A' && e.side !== 'B')) continue
    const s = out[e.side]
    if (e.type === 'shot') {
      s.shots += 1
      s.xg += e.xg || 0
      if ((e as AnalysisEvent & { outcome?: string }).outcome === 'on_target') s.on_target += 1
    } else if (e.type === 'goal_probable') { s.goals_probable += 1; s.shots += 1; s.on_target += 1 }
    else if (e.type === 'corner') s.corners += 1
    else if (e.type === 'throw_in') s.throw_ins += 1
    else if (e.type === 'goal_kick') s.goal_kicks += 1
  }
  for (const e of official) {
    if (e.t_ms > tMs || (e.side !== 'A' && e.side !== 'B')) continue
    const s = out[e.side]
    if (e.type === 'foul' || e.type === 'penalty') s.fouls += 1
    else if (e.type === 'card_yellow') s.yellow += 1
    else if (e.type === 'card_red') s.red += 1
  }
  out.A.xg = Math.round(out.A.xg * 100) / 100
  out.B.xg = Math.round(out.B.xg * 100) / 100
  return out
}

export const DERIVED_EVENT_NAMES: Record<string, string> = {
  corner: 'Corner', throw_in: 'Touche', goal_kick: 'Sortie de but', goal_probable: 'But probable (à valider)',
  shot: 'Tir',
}
