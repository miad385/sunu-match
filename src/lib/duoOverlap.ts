/**
 * Zone commune entre les deux téléphones (lot 7B, appairage) : estimée dans le navigateur
 * sur deux miniatures, sans bibliothèque lourde. On compare les gradients de la bande droite
 * de l'image gauche avec la bande gauche de l'image droite, pour plusieurs largeurs de
 * recouvrement et petits décalages verticaux ; la meilleure corrélation donne l'estimation.
 * C'est un guide de cadrage (indicatif), l'assemblage réel est recalculé sur le serveur.
 */

export interface Gray {
  w: number
  h: number
  data: Float32Array
}

/** Niveaux de gris depuis des pixels RGBA (ImageData.data). */
export function toGray(rgba: ArrayLike<number>, w: number, h: number): Gray {
  const data = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) data[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]
  return { w, h, data }
}

/** Gradient horizontal + vertical (robuste aux différences d'exposition entre téléphones). */
export function gradient(g: Gray): Gray {
  const { w, h, data } = g
  const out = new Float32Array(w * h)
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      out[i] = Math.abs(data[i + 1] - data[i - 1]) + Math.abs(data[i + w] - data[i - w])
    }
  }
  return { w, h, data: out }
}

/** Corrélation normalisée entre deux bandes de même taille. */
function ncc(a: Gray, ax: number, b: Gray, bx: number, width: number, dy: number): number {
  const y0 = Math.max(1, dy, 1 - dy) + 1
  const y1 = Math.min(a.h, b.h) - Math.abs(dy) - 2
  let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, n = 0
  for (let y = y0; y < y1; y++) {
    const ra = y * a.w
    const rb = (y + dy) * b.w
    for (let x = 0; x < width; x++) {
      const va = a.data[ra + ax + x]
      const vb = b.data[rb + bx + x]
      sa += va; sb += vb; saa += va * va; sbb += vb * vb; sab += va * vb; n++
    }
  }
  if (n < 50) return 0
  const cov = sab - (sa * sb) / n
  const va = saa - (sa * sa) / n
  const vb = sbb - (sb * sb) / n
  return va > 1e-6 && vb > 1e-6 ? cov / Math.sqrt(va * vb) : 0
}

export interface OverlapEstimate {
  /** Part de l'image commune aux deux téléphones (0..1). */
  overlap: number
  /** Qualité de la correspondance (0..1) ; sous 0,35 l'estimation n'est pas fiable. */
  score: number
  /** Décalage vertical (pixels de la miniature) : téléphones pas à la même inclinaison. */
  dy: number
}

/** Meilleure largeur de recouvrement entre 4 % et `max` (45 %) de la largeur. */
export function estimateOverlap(left: Gray, right: Gray, max = 0.45): OverlapEstimate {
  const L = gradient(left)
  const R = gradient(right)
  const w = Math.min(L.w, R.w)
  let best: OverlapEstimate = { overlap: 0, score: 0, dy: 0 }
  const maxDy = Math.round(Math.min(L.h, R.h) * 0.12)
  for (let ov = Math.round(w * 0.04); ov <= Math.round(w * max); ov++) {
    for (let dy = -maxDy; dy <= maxDy; dy += 1) {
      const s = ncc(L, L.w - ov, R, 0, ov, dy)
      // Légère préférence pour les petits décalages verticaux (évite les faux pics).
      const adj = s - Math.abs(dy) * 0.002
      if (adj > best.score) best = { overlap: ov / w, score: adj, dy }
    }
  }
  return { ...best, score: Math.max(0, Math.min(1, best.score)) }
}

export type OverlapAdvice = 'ok' | 'more' | 'less' | 'unknown'

/** Conseil de cadrage : 10 à 30 % de zone commune à deux téléphones, jusqu'à 60 % à trois. */
export function overlapAdvice(e: OverlapEstimate | null, most = 0.35): OverlapAdvice {
  if (!e || e.score < 0.35) return 'unknown'
  if (e.overlap < 0.1) return 'more'
  if (e.overlap > most) return 'less'
  return 'ok'
}
