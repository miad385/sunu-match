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
