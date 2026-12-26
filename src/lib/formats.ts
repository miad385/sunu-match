import type { MatchFormat, PitchMarking, Surface } from './types'

/**
 * Le terrain n'est pas standard : ces valeurs ne sont que des points de départ
 * raisonnables, toujours modifiables par l'utilisateur. Les dimensions servent
 * d'échelle réelle à l'analyse : une erreur ici fausse toutes les distances.
 */
export interface FormatPreset {
  format: MatchFormat
  label: string
  playersPerSide: number
  length_m: number
  width_m: number
  marking: PitchMarking
  halfMinutes: number
}

export const FORMAT_PRESETS: FormatPreset[] = [
  { format: '11v11', label: '11 contre 11', playersPerSide: 11, length_m: 105, width_m: 68, marking: 'full', halfMinutes: 45 },
  { format: '10v10', label: '10 contre 10', playersPerSide: 10, length_m: 92,  width_m: 62, marking: 'full', halfMinutes: 40 },
  { format: '9v9',   label: '9 contre 9',   playersPerSide: 9,  length_m: 75,  width_m: 55, marking: 'full', halfMinutes: 35 },
  { format: '8v8',   label: '8 contre 8',   playersPerSide: 8,  length_m: 68,  width_m: 50, marking: 'half', halfMinutes: 30 },
  { format: '7v7',   label: '7 contre 7',   playersPerSide: 7,  length_m: 60,  width_m: 40, marking: 'half', halfMinutes: 30 },
  { format: '6v6',   label: '6 contre 6',   playersPerSide: 6,  length_m: 50,  width_m: 30, marking: 'small', halfMinutes: 25 },
  { format: '5v5',   label: '5 contre 5',   playersPerSide: 5,  length_m: 40,  width_m: 20, marking: 'small', halfMinutes: 25 },
  { format: '4v4',   label: '4 contre 4',   playersPerSide: 4,  length_m: 30,  width_m: 18, marking: 'small', halfMinutes: 15 },
  { format: '3v3',   label: '3 contre 3',   playersPerSide: 3,  length_m: 25,  width_m: 15, marking: 'small', halfMinutes: 15 },
  { format: '2v2',   label: '2 contre 2',   playersPerSide: 2,  length_m: 20,  width_m: 12, marking: 'small', halfMinutes: 10 },
  { format: '1v1',   label: '1 contre 1',   playersPerSide: 1,  length_m: 15,  width_m: 10, marking: 'small', halfMinutes: 10 },
]

export const SURFACES: { value: Surface; label: string }[] = [
  { value: 'grass', label: 'Gazon naturel' },
  { value: 'artificial', label: 'Synthétique' },
  { value: 'sand', label: 'Sable' },
  { value: 'dirt', label: 'Terre / latérite' },
  { value: 'concrete', label: 'Béton / bitume' },
  { value: 'indoor', label: 'Salle' },
  { value: 'other', label: 'Autre' },
]

export const MARKINGS: { value: PitchMarking; label: string; hint: string }[] = [
  { value: 'full', label: 'Terrain complet', hint: 'Toutes les lignes sont visibles' },
  { value: 'half', label: 'Demi-terrain', hint: 'On joue sur une moitié' },
  { value: 'small', label: 'Petit camp', hint: 'Terrain réduit, lignes partielles' },
  { value: 'none', label: 'Aucun marquage', hint: 'Pas de lignes : analyse approximative' },
]

export function presetFor(format: MatchFormat): FormatPreset {
  return FORMAT_PRESETS.find((p) => p.format === format) ?? FORMAT_PRESETS[0]
}

/**
 * Qualité d'analyse attendue selon le marquage disponible. Sert à afficher une
 * attente honnête AVANT le match, pas une déception après.
 */
export function expectedConfidence(marking: PitchMarking, cameras: number, elevated: boolean): number {
  let base = marking === 'full' ? 0.8 : marking === 'half' ? 0.74 : marking === 'small' ? 0.68 : 0.52
  if (cameras >= 2) base += 0.06
  if (elevated) base += 0.06
  return Math.min(0.95, Number(base.toFixed(2)))
}
