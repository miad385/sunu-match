/**
 * Repères guidés en ligne (C12 J4, D-31, D-32, E-050).
 *
 * Repère du complexe (ADR-006, comme le worker) : x sur la LARGEUR du grand
 * terrain, y sur sa LONGUEUR, en mètres. Les noms et les coordonnées des
 * repères sont ceux du Studio local (setup.html) et de
 * calibration.landmark_points côté worker.
 *
 * En ligne, l'aperçu des lignes est calculé dans le navigateur par
 * homographie : il faut donc 4 repères par instant, jamais 3 alignés. Le cas
 * « 3 repères avec poste connu » (pose de caméra) reste au Studio local.
 */

export type Pt = [number, number]

export interface VenueGeometry {
  length_m: number
  width_m: number
  marking_template: string
  pitch_polygon_m: Pt[]
}

export interface Landmark { name: string; image: Pt; ground: Pt; t_ms: number }

const LABELS: Record<string, string> = {
  corner_nw: 'coin nord-ouest', corner_ne: 'coin nord-est', corner_se: 'coin sud-est', corner_sw: 'coin sud-ouest',
  center: 'point central', mid_west: 'milieu de la ligne ouest', mid_east: 'milieu de la ligne est',
  penalty_north: 'point de penalty nord', penalty_south: 'point de penalty sud',
  circle_north: 'rond central (nord)', circle_south: 'rond central (sud)',
  circle_west: 'rond central (ouest)', circle_east: 'rond central (est)',
}

/** Libellé lisible d'un repère. */
export function landmarkLabel(name: string): string {
  return LABELS[name] ?? name.replace('pitch_corner_', 'coin du terrain loué n° ')
}

/** Repères nommés du complexe (mètres), identiques au Studio local. */
export function landmarkPoints(v: VenueGeometry): Record<string, Pt> {
  const W = v.width_m
  const L = v.length_m
  const r = Math.min(9.15, L / 10, W / 4)
  const pen = Math.min(11, L / 9)
  const out: Record<string, Pt> = {
    corner_nw: [0, 0], corner_ne: [W, 0], corner_se: [W, L], corner_sw: [0, L], center: [W / 2, L / 2],
    mid_west: [0, L / 2], mid_east: [W, L / 2], penalty_north: [W / 2, pen], penalty_south: [W / 2, L - pen],
    circle_north: [W / 2, L / 2 - r], circle_south: [W / 2, L / 2 + r],
    circle_west: [W / 2 - r, L / 2], circle_east: [W / 2 + r, L / 2],
  }
  v.pitch_polygon_m.forEach((p, i) => { out[`pitch_corner_${i + 1}`] = p })
  return out
}

/** Segments des lignes peintes (mètres), bornés comme marking_segments. */
export function markingSegments(v: VenueGeometry): [number, number, number, number][] {
  const W = v.width_m
  const L = v.length_m
  const segs: [number, number, number, number][] = []
  if (v.marking_template === 'full_11' || v.marking_template === 'full_7') {
    const boxD = Math.min(16.5, L / 6)
    const boxW = Math.min(40.32, W * 0.65)
    const goalD = Math.min(5.5, L / 18)
    const goalW = Math.min(18.32, W * 0.35)
    const r = Math.min(9.15, L / 10, W / 4)
    segs.push([0, 0, W, 0], [W, 0, W, L], [W, L, 0, L], [0, L, 0, 0], [0, L / 2, W, L / 2])
    const n = 24
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n
      const b = (2 * Math.PI * (i + 1)) / n
      segs.push([W / 2 + r * Math.cos(a), L / 2 + r * Math.sin(a), W / 2 + r * Math.cos(b), L / 2 + r * Math.sin(b)])
    }
    for (const [y0, d] of [[0, 1], [L, -1]] as const) {
      const x1 = (W - boxW) / 2
      const x2 = (W + boxW) / 2
      const g1 = (W - goalW) / 2
      const g2 = (W + goalW) / 2
      segs.push([x1, y0, x1, y0 + d * boxD], [x1, y0 + d * boxD, x2, y0 + d * boxD], [x2, y0 + d * boxD, x2, y0],
        [g1, y0, g1, y0 + d * goalD], [g1, y0 + d * goalD, g2, y0 + d * goalD], [g2, y0 + d * goalD, g2, y0])
    }
  } else {
    segs.push([0, 0, W, 0], [W, 0, W, L], [W, L, 0, L], [0, L, 0, 0])
  }
  return segs
}

/** Vrai si trois des points sont alignés (même règle que la base, D-31). */
export function hasCollinearTriple(points: Pt[]): boolean {
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      for (let k = j + 1; k < points.length; k++) {
        const [a, b, c] = [points[i], points[j], points[k]]
        const cross = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if (Math.abs(cross) < 1e-8) return true
      }
    }
  }
  return false
}

function nonCollinearQuad(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const ok3 = (p1: Pt, p2: Pt, p3: Pt) =>
    Math.abs((p2[0] - p1[0]) * (p3[1] - p1[1]) - (p3[0] - p1[0]) * (p2[1] - p1[1])) >= 1e-8
  return ok3(a, b, c) && ok3(a, b, d) && ok3(a, c, d) && ok3(b, c, d)
}

/** Vrai s'il existe au moins 4 repères non alignés 3 à 3 sur le terrain et sur l'image. */
export function hasValidNonCollinearQuad(ground: Pt[], image: Pt[]): boolean {
  const n = Math.min(ground.length, image.length)
  if (n < 4) return false
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      for (let k = j + 1; k < n; k++) {
        for (let l = k + 1; l < n; l++) {
          if (
            nonCollinearQuad(ground[i], ground[j], ground[k], ground[l]) &&
            nonCollinearQuad(image[i], image[j], image[k], image[l])
          ) {
            return true
          }
        }
      }
    }
  }
  return false
}

/** Résout A x = b (Gauss avec pivot partiel) ; null si singulier. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-12) return null
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = M[r][c] / M[c][c]
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  return M.map((row, i) => row[n] / row[i])
}

export type Homography = number[] // 9 coefficients, h[8] = 1

/** Homographie terrain (m) → image (px) par moindres carrés, 4 couples ou plus. */
export function fitHomography(ground: Pt[], image: Pt[]): Homography | null {
  if (ground.length < 4 || ground.length !== image.length) return null
  // Normalisation des terrains pour la stabilité numérique.
  const norm = (pts: Pt[]) => {
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length
    const sc = Math.sqrt(2) / Math.max(1e-9, pts.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / pts.length)
    return { cx, cy, sc }
  }
  const g = norm(ground)
  const im = norm(image)
  const rows: number[][] = []
  const rhs: number[] = []
  ground.forEach((p, i) => {
    const x = (p[0] - g.cx) * g.sc
    const y = (p[1] - g.cy) * g.sc
    const u = (image[i][0] - im.cx) * im.sc
    const v = (image[i][1] - im.cy) * im.sc
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); rhs.push(u)
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y]); rhs.push(v)
  })
  // Équations normales (8 × 8).
  const AtA = Array.from({ length: 8 }, (_, i) => Array.from({ length: 8 }, (_, j) =>
    rows.reduce((s, r) => s + r[i] * r[j], 0)))
  const Atb = Array.from({ length: 8 }, (_, i) => rows.reduce((s, r, k) => s + r[i] * rhs[k], 0))
  const h = solve(AtA, Atb)
  if (!h) return null
  const Hn = [...h, 1]
  // Dénormalisation : H = Tim⁻¹ · Hn · Tg.
  const Tg = [g.sc, 0, -g.sc * g.cx, 0, g.sc, -g.sc * g.cy, 0, 0, 1]
  const TimInv = [1 / im.sc, 0, im.cx, 0, 1 / im.sc, im.cy, 0, 0, 1]
  const mul = (a: number[], b: number[]) => Array.from({ length: 9 }, (_, k) => {
    const i = Math.floor(k / 3)
    const j = k % 3
    return a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]
  })
  const H = mul(TimInv, mul(Hn, Tg))
  if (!Number.isFinite(H[8]) || Math.abs(H[8]) < 1e-12) return null
  return H.map((x) => x / H[8])
}

/** Projette un point du terrain dans l'image ; null derrière la caméra. */
export function project(H: Homography, [x, y]: Pt): Pt | null {
  const w = H[6] * x + H[7] * y + H[8]
  if (!(w > 1e-9)) return null
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]
}

/** Écart médian (px) entre les repères touchés et leur reprojection. */
export function medianError(H: Homography, ground: Pt[], image: Pt[]): number {
  const errs = ground.map((g, i) => {
    const p = project(H, g)
    return p ? Math.hypot(p[0] - image[i][0], p[1] - image[i][1]) : Infinity
  }).sort((a, b) => a - b)
  const m = errs.length >> 1
  return errs.length % 2 ? errs[m] : (errs[m - 1] + errs[m]) / 2
}

export type CameraLensMode = 'auto' | 'planar' | 'panoramic'

export interface CalibrationModel {
  kind: 'planar' | 'panoramic'
  H: Homography
  width: number
  height: number
  focalPx?: number
  cyPx?: number
  errorPx: number
}

/** Courbure d'une vue réunissant plusieurs téléphones, en fractions de sa taille. */
export interface PanoModel { focal_ratio: number; cy_ratio: number }

/** Lit la courbure transmise avec la vue du terrain ; null si absente ou incohérente. */
export function parsePanoModel(raw: unknown): PanoModel | null {
  const m = (typeof raw === 'object' && raw ? raw : {}) as Record<string, unknown>
  const [f, c] = [Number(m.focal_ratio), Number(m.cy_ratio)]
  return f > 0.1 && f < 5 && Math.abs(c) < 5 && m.cy_ratio != null ? { focal_ratio: f, cy_ratio: c } : null
}

/** Projette un point terrain (m) vers l'image (px), en mode plan ou panoramique courbe. */
export function projectCalibration(model: CalibrationModel, groundPt: Pt): Pt | null {
  if (model.kind === 'planar' || !model.focalPx) return project(model.H, groundPt)
  // Visée exacte sur le cylindre, y compris à 90° et au-delà (coins proches du mât).
  const [x, y] = groundPt
  const H = model.H
  const [cx, cy, f] = [model.width / 2, model.cyPx ?? model.height / 2, model.focalPx]
  const w = H[6] * x + H[7] * y + H[8]
  const rx = (H[0] * x + H[1] * y + H[2] - cx * w) / f
  const ry = (H[3] * x + H[4] * y + H[5] - cy * w) / f
  const reach = Math.hypot(rx, w)
  if (reach < 1e-12) return null
  const pt: Pt = [cx + f * Math.atan2(rx, w), cy + (f * ry) / reach]
  return Number.isFinite(pt[0]) && Number.isFinite(pt[1]) ? pt : null
}

/** Découpe un segment terrain en `steps` sous-segments pour tracer fidèlement les courbes panoramiques. */
export function subdivideSegment(a: Pt, b: Pt, steps = 16): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
  }
  return out
}

/**
 * Projection d'une vue courbe de focale et d'horizon donnés (même calcul que panoramic_known
 * dans worker/src/eav/calibration.py) : on aligne chaque visée avec son point au sol, en
 * minimisant l'erreur d'angle, donc l'écart en pixels.
 */
export function fitKnownPanorama(
  ground: Pt[], image: Pt[], width: number, height: number, focalPx: number, cyPx: number,
): CalibrationModel | null {
  if (ground.length < 4 || ground.length !== image.length || !(focalPx > 0)) return null
  const cx = width / 2
  const rays = image.map(([u, v]) => {
    const t = (u - cx) / focalPx
    const r = [Math.sin(t), (v - cyPx) / focalPx, Math.cos(t)]
    const n = Math.hypot(...r)
    return r.map((c) => c / n)
  })
  const mx = ground.reduce((s, p) => s + p[0], 0) / ground.length
  const my = ground.reduce((s, p) => s + p[1], 0) / ground.length
  const size = Math.max(...ground.map((p) => Math.max(Math.abs(p[0] - mx), Math.abs(p[1] - my)))) || 1
  const pts = ground.map((p) => [(p[0] - mx) / size, (p[1] - my) / size, 1])
  let g: number[] = []
  let weight = pts.map(() => 1)
  for (let round = 0; round < 8; round++) {
    const M = Array.from({ length: 9 }, () => new Array<number>(9).fill(0))
    rays.forEach(([a, b, c], i) => {
      const [p, w] = [pts[i], weight[i]]
      const rows = [
        [0, 0, 0, ...p.map((x) => -c * x), ...p.map((x) => b * x)],
        [...p.map((x) => c * x), 0, 0, 0, ...p.map((x) => -a * x)],
        [...p.map((x) => -b * x), ...p.map((x) => a * x), 0, 0, 0],
      ]
      for (const row of rows) for (let r = 0; r < 9; r++) for (let k = 0; k < 9; k++) M[r][k] += w * w * row[r] * row[k]
    })
    // Plus petit vecteur propre, par itérations inverses.
    const trace = M.reduce((s, r, k) => s + r[k], 0)
    for (let k = 0; k < 9; k++) M[k][k] += trace * 1e-11
    let v = [0.31, -0.22, 0.43, 0.17, 0.52, -0.36, 0.28, 0.19, 0.4]
    for (let it = 0; it < 30; it++) {
      const next = solve(M, v)
      if (!next) return null
      const n = Math.hypot(...next)
      v = next.map((x) => x / n)
    }
    g = v
    weight = pts.map((p) => 1 / Math.max(1e-9, Math.hypot(...[0, 3, 6].map((o) => g[o] * p[0] + g[o + 1] * p[1] + g[o + 2]))))
  }
  // Signe : les repères sont devant la visée, pas à l'opposé.
  const facing = rays.reduce((s, r, i) => s + Math.sign([0, 1, 2]
    .reduce((d, o) => d + r[o] * (g[o * 3] * pts[i][0] + g[o * 3 + 1] * pts[i][1] + g[o * 3 + 2]), 0)), 0)
  if (facing < 0) g = g.map((x) => -x)
  // Vers les pixels redressés : K · G · N.
  const flat = [
    ...[0, 1, 2].map((k) => focalPx * g[k] + cx * g[6 + k]),
    ...[0, 1, 2].map((k) => focalPx * g[3 + k] + cyPx * g[6 + k]),
    ...[0, 1, 2].map((k) => g[6 + k]),
  ]
  const H = [0, 3, 6].flatMap((o) => [flat[o] / size, flat[o + 1] / size, flat[o + 2] - (flat[o] * mx + flat[o + 1] * my) / size])
  const model: CalibrationModel = { kind: 'panoramic', H, width, height, focalPx, cyPx, errorPx: Infinity }
  const errs = ground.map((q, i) => {
    const p = projectCalibration(model, q)
    return p ? Math.hypot(p[0] - image[i][0], p[1] - image[i][1]) : Infinity
  }).sort((a, b) => a - b)
  if (!Number.isFinite(errs[errs.length - 1])) return null
  const mid = errs.length >> 1
  model.errorPx = errs.length % 2 ? errs[mid] : (errs[mid - 1] + errs[mid]) / 2
  return model
}

function fitPanoramicCandidate(
  ground: Pt[], image: Pt[], width: number, height: number, focalPx: number, cyPx: number,
): CalibrationModel | null {
  return fitKnownPanorama(ground, image, width, height, Math.max(0.25 * width, Math.min(2.4 * width, focalPx)), cyPx)
}

/**
 * Ajuste automatiquement le modèle géométrique le plus fidèle (homographie plane
 * ou projection cylindrique panoramique/180°) identique au worker Python (`calibration.py`).
 */
export function fitCalibrationModel(
  ground: Pt[],
  image: Pt[],
  width: number,
  height: number,
  mode: CameraLensMode = 'auto',
  known: PanoModel | null = null,
): CalibrationModel | null {
  if (ground.length < 4 || ground.length !== image.length) return null
  // Vue réunissant plusieurs téléphones : sa courbure est connue, rien à deviner.
  if (known) return fitKnownPanorama(ground, image, width, height, known.focal_ratio * width, known.cy_ratio * height)
  const planarH = fitHomography(ground, image)
  const planarModel: CalibrationModel | null = planarH
    ? { kind: 'planar', H: planarH, width, height, errorPx: medianError(planarH, ground, image) }
    : null

  if (mode === 'planar' || width <= 0 || height <= 0) return planarModel

  const isWideRatio = width >= 2.05 * height
  if (mode === 'auto' && !isWideRatio && ground.length < 6) return planarModel

  let bestPano: CalibrationModel | null = null
  if (ground.length === 4) {
    bestPano = fitPanoramicCandidate(ground, image, width, height, 0.58 * width, height / 2)
  } else {
    for (const alpha of [0.38, 0.46, 0.54, 0.65, 0.80, 1.0, 1.35]) {
      for (const cyR of [0.35, 0.5, 0.65]) {
        const cand = fitPanoramicCandidate(ground, image, width, height, alpha * width, cyR * height)
        if (cand && (!bestPano || cand.errorPx < bestPano.errorPx)) {
          bestPano = cand
        }
      }
    }
    if (bestPano && bestPano.focalPx && bestPano.cyPx !== undefined) {
      let stepF = 0.05 * width
      let stepY = 0.05 * height
      for (let round = 0; round < 3; round++) {
        for (const df of [-stepF, 0, stepF]) {
          for (const dy of [-stepY, 0, stepY]) {
            const cand = fitPanoramicCandidate(
              ground, image, width, height,
              (bestPano.focalPx ?? 0.58 * width) + df,
              (bestPano.cyPx ?? height / 2) + dy,
            )
            if (cand && cand.errorPx < bestPano.errorPx) bestPano = cand
          }
        }
        stepF *= 0.5
        stepY *= 0.5
      }
    }
  }

  if (mode === 'panoramic') return bestPano ?? planarModel
  if (!planarModel) return bestPano
  if (!bestPano) return planarModel
  if (isWideRatio && bestPano.errorPx <= planarModel.errorPx * 1.15) return bestPano
  if (bestPano.errorPx < planarModel.errorPx * 0.85) return bestPano
  return planarModel
}

/** Regroupe par instant ; ne garde que les instants valides (≥ 4, jamais 3 alignés). */
export function validInstants(lms: Landmark[]): { valid: Landmark[]; problems: string[] } {
  const by = new Map<number, Landmark[]>()
  for (const lm of lms) by.set(lm.t_ms, [...(by.get(lm.t_ms) ?? []), lm])
  const valid: Landmark[] = []
  const problems: string[] = []
  for (const [t, group] of [...by.entries()].sort((a, b) => a[0] - b[0])) {
    const s = Math.round(t / 1000)
    if (group.length < 4) { problems.push(`${s} s : ${group.length} repère(s), il en faut 4.`); continue }
    if (!hasValidNonCollinearQuad(group.map((g) => g.ground), group.map((g) => g.image))) {
      problems.push(`${s} s : trois repères sont alignés, change l’un d’eux.`)
      continue
    }
    valid.push(...group)
  }
  if (valid.length > 64) problems.push('64 repères au plus : retire quelques instants.')
  return { valid: valid.slice(0, 64), problems }
}

/** Détermine si l'enregistrement vient d'une caméra fixe ou panoramique 180° (1 seule délimitation suffit). */
export function isFixedWideCamera(params: {
  captureProfile?: string | null
  source?: string | null
  width?: number
  height?: number
}): boolean {
  if (params.captureProfile === 'fixed_wide' || params.captureProfile === 'multi_cam') return true
  if (params.source === 'panoramic' || params.source === 'veo') return true
  if (params.width && params.height && params.height > 0 && params.width >= 2.0 * params.height) return true
  return false
}

/**
 * Calcule automatiquement le polygone normalisé `[0, 1]` de l'aire de jeu à partir
 * du modèle calibré (4+ repères), pour éviter à l'utilisateur de tracer le terrain 2 fois.
 */
export function deriveNormalizedPitchPolygon(
  model: CalibrationModel,
  venue: VenueGeometry,
  width: number,
  height: number,
): Pt[] | null {
  if (width <= 0 || height <= 0) return null
  const basePoly: Pt[] = venue.pitch_polygon_m.length >= 3
    ? venue.pitch_polygon_m
    : [[0, 0], [venue.width_m, 0], [venue.width_m, venue.length_m], [0, venue.length_m]]
  const steps = model.kind === 'panoramic' ? 6 : 1
  const rawPts: Pt[] = []
  for (let i = 0; i < basePoly.length; i++) {
    const a = basePoly[i]
    const b = basePoly[(i + 1) % basePoly.length]
    const sub = subdivideSegment(a, b, steps)
    // On évite de dupliquer le dernier sommet sauf s'il manque un segment.
    for (let s = 0; s < sub.length - 1; s++) {
      const px = projectCalibration(model, sub[s])
      if (!px) continue
      rawPts.push([
        Math.round(Math.max(0, Math.min(1, px[0] / width)) * 1000) / 1000,
        Math.round(Math.max(0, Math.min(1, px[1] / height)) * 1000) / 1000,
      ])
    }
  }
  return rawPts.length >= 4 ? rawPts : null
}
