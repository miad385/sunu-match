/**
 * Fiabilité d'une analyse, en mots simples (spécification UI « Fiche Analyse du match »).
 * Remplace le bandeau technique (« images recalées », « pistes médianes ») par un
 * niveau lisible et une explication qui dit quoi vérifier ou quoi faire.
 */

export type ReliabilityLevel = 'good' | 'medium' | 'low'

export interface Reliability {
  level: ReliabilityLevel
  /** Texte de la pastille : « Fiabilité : moyenne ». */
  label: string
  /** Explication affichée au toucher. */
  detail: string
  /** Conseil commun à tous les niveaux. */
  tip: string
  /** true : proposer « Poser 4 repères » aux responsables du match. */
  needsLandmarks: boolean
}

/** Seuils : terrain repéré ≥ 90 % et ballon vu ≥ 60 % → bonne ; terrain < 60 % → faible. */
export const GOOD_TERRAIN = 0.9
export const GOOD_BALL = 0.6
export const LOW_TERRAIN = 0.6

const pct = (v: number) => `${Math.round(v * 100)} %`

/** Niveau de fiabilité à partir de la couverture du terrain et du ballon. */
export function reliabilityOf(cov: { terrain: number; ball: number | null }, indicative = false): Reliability {
  const tip = 'Pour de meilleurs résultats, filme en pleine résolution (1920 pixels de large ou plus).'
  if (cov.terrain < LOW_TERRAIN) {
    return {
      level: 'low',
      label: 'Fiabilité : faible',
      detail: `Le terrain n’est repéré que sur ${pct(cov.terrain)} du match : la vue 2D et les distances ne sont pas disponibles.`,
      tip,
      needsLandmarks: true,
    }
  }
  const ball = cov.ball ?? 0
  if (cov.terrain >= GOOD_TERRAIN && ball >= GOOD_BALL && !indicative) {
    return {
      level: 'good',
      label: 'Fiabilité : bonne',
      detail: 'Le terrain et le ballon sont bien suivis. Les chiffres sont fiables.',
      tip,
      needsLandmarks: false,
    }
  }
  return {
    level: 'medium',
    label: 'Fiabilité : moyenne',
    detail: cov.ball === null
      ? 'Le ballon n’a pas pu être mesuré sur ce match : vérifie les chiffres clés dans la vidéo.'
      : `Le ballon n’est vu que ${pct(ball)} du temps. Les actions où il n’est pas visible ne sont pas comptées : vérifie les chiffres clés dans la vidéo.`,
    tip,
    needsLandmarks: false,
  }
}

/** Couleur de texte d'une équipe sur fond sombre (contraste ≥ 4,5:1 ; le bleu des marqueurs est éclairci). */
export function teamTextColor(side: 'A' | 'B'): string {
  return side === 'A' ? '#22c55e' : '#60a5fa'
}
