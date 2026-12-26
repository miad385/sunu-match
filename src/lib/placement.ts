/**
 * Calculateur de placement (lot 7A), portage du modèle de docs/etudes/placement_2_telephones*.py.
 * Modèle sténopé : téléphone en paysage, roulis nul, posé au sommet du mât à la ligne médiane,
 * à `setback` mètres derrière la ligne de touche. En mode 2 téléphones, chacun couvre sa moitié
 * plus le rond central entier (+1 m) et 1,5 m de l'autre moitié ; en mode 1 téléphone, tout le terrain.
 * Le terrain n'est pas standard : longueur, largeur et rayon du rond sont des entrées.
 */

export type Vec3 = [number, number, number]

export interface Pitch {
  id: string
  label: string
  length: number
  width: number
  circle: number
}

export const PITCHES: Pitch[] = [
  { id: '11', label: '11 c. 11 (105 × 68 m)', length: 105, width: 68, circle: 9.15 },
  { id: '11s', label: '11 c. 11 amateur (95 × 60 m)', length: 95, width: 60, circle: 9.15 },
  { id: '8', label: '8 c. 8 (65 × 45 m)', length: 65, width: 45, circle: 6 },
  { id: '7', label: '7 c. 7 (55 × 35 m)', length: 55, width: 35, circle: 6 },
  { id: '5', label: '5 c. 5 / futsal (40 × 20 m)', length: 40, width: 20, circle: 3 },
  { id: 'mini', label: 'Mini-terrain (30 × 15 m)', length: 30, width: 15, circle: 2 },
]

export interface Lens {
  id: string
  label: string
  hfov: number
  widthPx: number
}

export const LENSES: Lens[] = [
  { id: 'uw4k', label: 'Ultra grand-angle 0,5× · 4K', hfov: 100, widthPx: 3840 },
  { id: 'uw1080', label: 'Ultra grand-angle 0,5× · 1080p', hfov: 100, widthPx: 1920 },
  { id: 'uw108', label: 'Ultra grand-angle 108° · 4K', hfov: 108, widthPx: 3840 },
  { id: 'w4k', label: 'Objectif principal 1× · 4K', hfov: 65, widthPx: 3840 },
  { id: 'w1080', label: 'Objectif principal 1× · 1080p', hfov: 65, widthPx: 1920 },
]

export interface Placement {
  /** Recul minimal derrière la ligne de touche (m). */
  setback: number
  /** Rotation de chaque téléphone vers sa moitié (degrés, 0 = face au terrain). */
  yaw: number
  /** Inclinaison vers le bas (degrés). */
  tilt: number
  /** Marge de cadrage restante (fraction de l'image). */
  slack: number
  /** Mètres par pixel en profondeur au coin opposé (plus petit = plus précis). */
  depthFarCorner: number
  depthFarMid: number
  /** Taille du ballon en pixels au coin opposé. */
  ballFarCorner: number
}

function rot(yawDeg: number, tiltDeg: number): [Vec3, Vec3, Vec3] {
  const y = (yawDeg * Math.PI) / 180
  const t = (tiltDeg * Math.PI) / 180
  const fwd: Vec3 = [Math.sin(y) * Math.cos(t), Math.cos(y) * Math.cos(t), -Math.sin(t)]
  const right: Vec3 = [Math.cos(y), -Math.sin(y), 0]
  const down: Vec3 = [
    fwd[1] * right[2] - fwd[2] * right[1],
    fwd[2] * right[0] - fwd[0] * right[2],
    fwd[0] * right[1] - fwd[1] * right[0],
  ]
  return [right, down, fwd]
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

function project(P: Vec3, C: Vec3, R: [Vec3, Vec3, Vec3], f: number, w: number, h: number): [number, number] | null {
  const d: Vec3 = [P[0] - C[0], P[1] - C[1], P[2] - C[2]]
  const z = dot(R[2], d)
  if (z <= 0.1) return null
  return [(f * dot(R[0], d)) / z + w / 2, (f * dot(R[1], d)) / z + h / 2]
}

/** Points qui doivent être dans l'image (hauteur 2 m = tête des joueurs au fond). */
function targets(p: Pitch, phones: 1 | 2): Vec3[] {
  const { length: L, width: W, circle: r } = p
  if (phones === 1) {
    return [[-L / 2, 0, 0], [-L / 2, W, 0], [L / 2, 0, 0], [L / 2, W, 0], [-L / 2, W, 2], [L / 2, W, 2]]
  }
  // Moitié entière + rond central entier (+1 m) + 1,5 m au-delà de la médiane sur toute la largeur.
  return [[-L / 2, 0, 0], [-L / 2, W, 0], [-L / 2, W, 2], [1.5, 0, 0], [r + 1, W / 2, 0], [1.5, W, 0], [1.5, W, 2]]
}

/** Meilleur cadrage (plus grande marge) pour un recul donné, ou null s'il n'existe pas. */
export function solve(p: Pitch, setback: number, height: number, lens: Lens, phones: 1 | 2 = 2, margin = 0.02): Placement | null {
  const w = lens.widthPx
  const h = (w * 9) / 16
  const f = w / 2 / Math.tan((lens.hfov * Math.PI) / 360)
  const C: Vec3 = [0, -setback, height]
  const pts = targets(p, phones)
  let best: { slack: number; yaw: number; tilt: number; R: [Vec3, Vec3, Vec3] } | null = null
  const yaws: number[] = []
  if (phones === 2) for (let y = -70; y <= 0; y++) yaws.push(y)
  else yaws.push(0)
  for (const yaw of yaws) {
    for (let tilt = 0; tilt <= 60; tilt++) {
      const R = rot(yaw, tilt)
      let slack = Infinity
      for (const P of pts) {
        const q = project(P, C, R, f, w, h)
        if (!q) { slack = -1; break }
        slack = Math.min(slack, Math.min(q[0], w - q[0]) / w - margin, Math.min(q[1], h - q[1]) / h - margin)
        if (slack < 0) break
      }
      if (slack >= 0 && (!best || slack > best.slack)) best = { slack, yaw, tilt, R }
    }
  }
  if (!best) return null
  const { R } = best
  const depth = (P: Vec3) => {
    const gx = P[0] - C[0]
    const gy = P[1] - C[1]
    const n = Math.hypot(gx, gy)
    const a = project(P, C, R, f, w, h)
    const b = project([P[0] + (gx / n) * 0.5, P[1] + (gy / n) * 0.5, 0], C, R, f, w, h)
    return a && b ? 0.5 / Math.hypot(b[0] - a[0], b[1] - a[1]) : Infinity
  }
  const ball = (P: Vec3) => {
    const a = project([P[0], P[1], 0.11], C, R, f, w, h)
    const b = project([P[0], P[1], 0.33], C, R, f, w, h)
    return a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0
  }
  const corner: Vec3 = [-p.length / 2, p.width, 0]
  const mid: Vec3 = [0, p.width, 0]
  const r2 = (x: number) => Math.round(x * 100) / 100
  return {
    setback,
    yaw: best.yaw,
    tilt: best.tilt,
    slack: r2(best.slack),
    depthFarCorner: r2(depth(corner)),
    depthFarMid: r2(depth(mid)),
    ballFarCorner: Math.round(ball(corner) * 10) / 10,
  }
}

/** Plus petit recul (pas de 0,5 m, jusqu'à 40 m) qui permet de tout cadrer. */
export function minSetback(p: Pitch, height: number, lens: Lens, phones: 1 | 2 = 2): Placement | null {
  for (let d = 0; d <= 40; d += 0.5) {
    const s = solve(p, d, height, lens, phones)
    if (s) return s
  }
  return null
}

export type Verdict = 'excellent' | 'bon' | 'limite' | 'insuffisant'

/**
 * Qualité attendue au coin opposé : la profondeur par pixel conditionne la précision des
 * positions (vue 2D, distances), la taille du ballon sa détection.
 */
export function verdict(pl: Placement | null): Verdict {
  if (!pl) return 'insuffisant'
  if (pl.depthFarCorner <= 0.5 && pl.ballFarCorner >= 5) return 'excellent'
  if (pl.depthFarCorner <= 0.9 && pl.ballFarCorner >= 4) return 'bon'
  if (pl.depthFarCorner <= 1.6 && pl.ballFarCorner >= 3) return 'limite'
  return 'insuffisant'
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  excellent: 'Excellent : positions précises au demi-mètre',
  bon: 'Bon : statistiques et vue 2D fiables',
  limite: 'Limite : stats indicatives au fond du terrain',
  insuffisant: 'Insuffisant : monte plus haut ou change d’objectif',
}

/** Hauteur conseillée : la plus basse qui donne « bon » ou mieux, parmi les hauteurs usuelles. */
export function recommendHeight(p: Pitch, lens: Lens, phones: 1 | 2 = 2, heights = [2.6, 3, 4, 5, 6, 7, 8]): { height: number; placement: Placement } | null {
  for (const h of heights) {
    const pl = minSetback(p, h, lens, phones)
    if (pl && (verdict(pl) === 'bon' || verdict(pl) === 'excellent')) return { height: h, placement: pl }
  }
  return null
}

/** Cadrage quand le recul est imposé (grillage, mur) : la part du terrain vue compte, pas le tout ou rien. */
export interface CoverPlan extends Placement {
  /** Part du terrain où un joueur est vu des pieds à la tête (0..1). */
  share: number
  /** Inclinaison du téléphone du centre (mode 3 téléphones), sinon null. */
  tiltCentre: number | null
  /** Part de l'image commune entre deux voisins (0..1). */
  common: number
}

/** Perte d'angle prudente : la stabilisation vidéo recadre l'image de quelques degrés. */
const STABILISATION_DEG = 4
/** Zone commune minimale entre voisins, en part d'image. */
const MIN_COMMON = 0.12

/**
 * Meilleure orientation de 1, 2 ou 3 téléphones pour un recul et une hauteur donnés
 * (portage de docs/etudes/placement_3_telephones.py). Null si les voisins n'ont pas
 * assez de zone commune, quelle que soit l'orientation.
 */
export function coverPlan(p: Pitch, setback: number, height: number, lens: Lens, phones: 1 | 2 | 3): CoverPlan | null {
  const w = lens.widthPx
  const h = (w * 9) / 16
  const f = w / 2 / Math.tan(((lens.hfov - STABILISATION_DEG) * Math.PI) / 360)
  const C: Vec3 = [0, -setback, height]
  const cols = 2 * Math.round(Math.min(44, p.length) / 2)
  const rows = Math.min(24, Math.max(12, Math.round(p.width)))
  const n = cols * rows
  const inside = (P: Vec3, R: [Vec3, Vec3, Vec3]) => {
    const q = project(P, C, R, f, w, h)
    return q !== null && q[0] > 0.01 * w && q[0] < 0.99 * w && q[1] > 0.01 * h && q[1] < 0.99 * h
  }
  const seenBy = (yaw: number, tilt: number) => {
    const R = rot(yaw, tilt)
    const out = new Uint8Array(n)
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = ((c + 0.5) / cols - 0.5) * p.length
        const y = ((r + 0.5) / rows) * p.width
        if (inside([x, y, 0], R) && inside([x, y, 1.8], R)) out[r * cols + c] = 1
      }
    }
    return out
  }
  /** Les deux téléphones latéraux sont symétriques : on complète par le miroir. */
  const mirrored = (m: Uint8Array) => {
    const out = new Uint8Array(m)
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (m[r * cols + (cols - 1 - c)]) out[r * cols + c] = 1
    return out
  }
  const count = (m: Uint8Array) => { let s = 0; for (let i = 0; i < n; i++) s += m[i]; return s / n }
  const common = (yawA: number, tiltA: number, yawB: number, tiltB: number) => {
    const A = rot(yawA, tiltA)
    const B = rot(yawB, tiltB)
    let hit = 0
    const steps = 21
    for (let i = 0; i < steps; i++) {
      for (let j = 0; j < steps; j++) {
        const u = (i / (steps - 1) - 0.5) * w
        const v = (j / (steps - 1) - 0.5) * h
        const ray = [0, 1, 2].map((k) => u * A[0][k] + v * A[1][k] + f * A[2][k]) as Vec3
        const z = dot(B[2], ray)
        if (z > 0 && Math.abs((f * dot(B[0], ray)) / z) < w / 2 && Math.abs((f * dot(B[1], ray)) / z) < h / 2) hit++
      }
    }
    return hit / (steps * steps)
  }

  let best: { share: number; yaw: number; tilt: number; tiltCentre: number | null; common: number } | null = null
  if (phones === 1) {
    for (let tilt = 0; tilt <= 60; tilt += 2) {
      const share = count(seenBy(0, tilt))
      if (!best || share > best.share) best = { share, yaw: 0, tilt, tiltCentre: null, common: 1 }
    }
  } else {
    const mids = phones === 3 ? Array.from({ length: 16 }, (_, i) => ({ tilt: i * 4, seen: seenBy(0, i * 4) })) : []
    const options: { share: number; yaw: number; tilt: number; tiltCentre: number | null }[] = []
    for (let yaw = 12; yaw <= 80; yaw += 2) {
      for (let tilt = 0; tilt <= 60; tilt += 2) {
        const pair = mirrored(seenBy(-yaw, tilt))
        if (phones === 2) options.push({ share: count(pair), yaw, tilt, tiltCentre: null })
        for (const mid of mids) {
          let s = 0
          for (let i = 0; i < n; i++) s += pair[i] | mid.seen[i]
          options.push({ share: s / n, yaw, tilt, tiltCentre: mid.tilt })
        }
      }
    }
    options.sort((a, b) => b.share - a.share)
    let top: number | null = null
    let tried = 0
    for (const o of options) {
      // À couverture égale (0,4 % près), la plus grande zone commune gagne : la réunion est plus sûre.
      if ((top !== null && o.share < top - 0.004) || tried > 4000) break
      tried++
      const shared = o.tiltCentre === null ? common(-o.yaw, o.tilt, o.yaw, o.tilt) : common(-o.yaw, o.tilt, 0, o.tiltCentre)
      if (shared < MIN_COMMON) continue
      top ??= o.share
      if (!best || shared > best.common) best = { ...o, common: shared }
    }
  }
  if (!best) return null
  const R = rot(-best.yaw, best.tilt)
  const corner: Vec3 = [-p.length / 2, p.width, 0]
  const reach = Math.hypot(corner[0] - C[0], corner[1] - C[1])
  const further: Vec3 = [corner[0] + ((corner[0] - C[0]) / reach) * 0.5, corner[1] + ((corner[1] - C[1]) / reach) * 0.5, 0]
  const at = (P: Vec3) => {
    const d: Vec3 = [P[0] - C[0], P[1] - C[1], P[2] - C[2]]
    const z = dot(R[2], d)
    return [(f * dot(R[0], d)) / z, (f * dot(R[1], d)) / z]
  }
  const gap = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1])
  const r2 = (x: number) => Math.round(x * 100) / 100
  return {
    setback, yaw: -best.yaw, tilt: best.tilt, tiltCentre: best.tiltCentre, slack: 0,
    share: r2(best.share), common: r2(best.common),
    depthFarCorner: r2(0.5 / gap(at(corner), at(further))),
    depthFarMid: r2(0.5 / gap(at([0, p.width, 0]), at([0, p.width + 0.5, 0]))),
    ballFarCorner: Math.round(gap(at([corner[0], corner[1], 0.11]), at([corner[0], corner[1], 0.33])) * 10) / 10,
  }
}

/** Qualité d'un cadrage à recul imposé : couverture d'abord, précision ensuite. */
export function coverVerdict(plan: CoverPlan | null): Verdict {
  if (!plan || plan.share < 0.85) return 'insuffisant'
  const precision = verdict(plan)
  if (plan.share < 0.95) return precision === 'insuffisant' ? 'insuffisant' : 'limite'
  return precision
}
