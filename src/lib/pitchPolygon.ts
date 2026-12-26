/**
 * lib/pitchPolygon.ts — logique pure du tracé de délimitation (D-21).
 *
 * Le polygone est toujours en coordonnées NORMALISÉES (0 à 1, relatives à
 * l'image de référence) : jamais de pixels, jamais de dimensions de terrain
 * supposées (principe n° 2). Le composant PitchCalibration ne fait que
 * traduire les événements tactiles/souris en appels à ces fonctions.
 */

/** Point normalisé [x, y], chaque coordonnée entre 0 et 1. */
export type NormPoint = [number, number]

/** Minimum de points pour un contour fermé valide (côté base : même règle). */
export const MIN_POLYGON_POINTS = 4

/** Ramène une coordonnée dans [0, 1] (doigt qui déborde de l'image). */
export function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v))
}

/** Traduit un pointeur (clientX/Y) en point normalisé dans le cadre donné. */
export function toNormalized(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
): NormPoint {
  if (rect.width <= 0 || rect.height <= 0) return [0, 0]
  return [clamp01((clientX - rect.left) / rect.width), clamp01((clientY - rect.top) / rect.height)]
}

/** Ajoute un point au contour (immutabilité : renvoie un nouveau tableau). */
export function addPoint(points: NormPoint[], p: NormPoint): NormPoint[] {
  return [...points, p]
}

/** Retire le dernier point posé (« Annuler le dernier point »). */
export function removeLastPoint(points: NormPoint[]): NormPoint[] {
  return points.slice(0, -1)
}

/** Vide entièrement le contour (« Effacer »). */
export function clearPoints(): NormPoint[] {
  return []
}

/** Un contour n'est validable qu'à partir de 4 points (aire de jeu réelle). */
export function canValidatePolygon(points: NormPoint[]): boolean {
  return points.length >= MIN_POLYGON_POINTS
}

/** Vérifie qu'un contour chargé depuis la base est sain avant affichage. */
export function isValidPolygon(points: unknown): points is NormPoint[] {
  return (
    Array.isArray(points) &&
    points.length >= MIN_POLYGON_POINTS &&
    points.every(
      (p) =>
        Array.isArray(p) &&
        p.length === 2 &&
        typeof p[0] === 'number' && typeof p[1] === 'number' &&
        Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
        p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1,
    )
  )
}

/** Points SVG (viewBox 0..100) pour dessiner le contour sur l'image. */
export function toSvgPoints(points: NormPoint[]): string {
  return points.map(([x, y]) => `${(x * 100).toFixed(2)},${(y * 100).toFixed(2)}`).join(' ')
}

// ────────────────────────────────────────────────────────────────────────────
// C8 (D-23 / D-25) — stratégies : contour ordonné, ligne de fond, profils.
// ────────────────────────────────────────────────────────────────────────────

/** Stratégie d'appartenance au match (miroir de la contrainte SQL, 0019). */
export type CalibrationStrategy = 'polygon' | 'far_line' | 'none'

/** Réponse à « Comment as-tu filmé ? » (miroir de la contrainte SQL, 0019). */
export type CaptureProfile = 'fixed_wide' | 'handheld' | 'closed' | 'multi_cam' | 'unknown'

/** Minimum de points pour une ligne de fond valide (côté base : même règle). */
export const MIN_LINE_POINTS = 2

/**
 * E-042 : ordonne les points d'un contour autour de leur centre, dans le
 * sens trigonométrique de l'image. Touchés dans le désordre, ils ne peuvent
 * plus se croiser — le polygone dessiné est toujours simple.
 */
export function orderPolygonPoints(points: NormPoint[]): NormPoint[] {
  if (points.length < 3) return [...points]
  const cx = points.reduce((s, [x]) => s + x, 0) / points.length
  const cy = points.reduce((s, [, y]) => s + y, 0) / points.length
  return [...points].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx))
}

/** D-23 : les points d'une ligne sont ordonnés de gauche à droite. */
export function orderLinePoints(points: NormPoint[]): NormPoint[] {
  return [...points].sort((a, b) => a[0] - b[0])
}

/** Une ligne de fond n'est validable qu'à partir de 2 points. */
export function canValidateLine(points: NormPoint[]): boolean {
  return points.length >= MIN_LINE_POINTS
}

/** Vérifie qu'une ligne chargée depuis la base est saine (2 points ou plus). */
export function isValidFarLine(points: unknown): points is NormPoint[] {
  return (
    Array.isArray(points) &&
    points.length >= MIN_LINE_POINTS &&
    points.every(
      (p) =>
        Array.isArray(p) &&
        p.length === 2 &&
        typeof p[0] === 'number' && typeof p[1] === 'number' &&
        Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
        p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1,
    )
  )
}

/**
 * Côté du match par rapport à une limite latérale, déduit automatiquement :
 * c'est le côté où se trouve le milieu de la ligne de fond (le match est
 * entre ses limites). La ligne latérale est orientée de loin (près de la
 * ligne de fond) vers la caméra ; 'right' ⟺ produit vectoriel positif —
 * convention partagée avec le worker (pitch.py) et la base (0019).
 */
export function lateralMatchSide(lateral: NormPoint[], farLine: NormPoint[]): 'left' | 'right' {
  const mid: NormPoint = farLine.length
    ? [farLine.reduce((s, [x]) => s + x, 0) / farLine.length, farLine.reduce((s, [, y]) => s + y, 0) / farLine.length]
    : [0.5, 0.5]
  const [a, b] = [lateral[0] ?? [0, 0], lateral[lateral.length - 1] ?? [0, 0]]
  const cross = (b[0] - a[0]) * (mid[1] - a[1]) - (b[1] - a[1]) * (mid[0] - a[0])
  return cross >= 0 ? 'right' : 'left'
}

/** Libellés de la question « Comment as-tu filmé ? » (un geste, facultatif). */
export const CAPTURE_PROFILE_CHOICES: { value: CaptureProfile; label: string }[] = [
  { value: 'fixed_wide', label: 'Trépied ou plan large (1 téléphone · TV 100 %)' },
  { value: 'handheld', label: 'À la main, je suis le jeu' },
  { value: 'closed', label: 'Terrain fermé (city, futsal)' },
  { value: 'multi_cam', label: '2–3 téléphones SUNU Sync / panoramique (TV + 2D)' },
  { value: 'unknown', label: 'Je ne sais pas' },
]

/**
 * La question du profil ne bloque JAMAIS l'envoi (D-25) : tant qu'aucun
 * choix n'est fait, il n'y a rien à enregistrer (mise à jour nulle).
 */
export function profileUpdateOrNull(choice: CaptureProfile | null): { capture_profile: CaptureProfile } | null {
  return choice === null ? null : { capture_profile: choice }
}
