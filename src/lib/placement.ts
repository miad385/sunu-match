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
