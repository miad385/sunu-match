/**
 * Niveau à bulle (lot 7B) : convertit l'orientation du téléphone (DeviceOrientation beta/gamma,
 * angle d'écran) en deux mesures utiles au cadrage :
 *  - roll : inclinaison de l'horizon dans l'image (0° = horizon droit) ;
 *  - tilt : inclinaison de l'objectif vers le bas (0° = regard horizontal).
 * Hypothèse : objectif arrière, téléphone tenu face au terrain (cas de captation).
 */

export interface LevelReading {
  roll: number
  tilt: number
}

const clampAngle = (a: number) => Math.round(a * 10) / 10

/**
 * beta : rotation avant/arrière (-180..180), gamma : gauche/droite (-90..90),
 * screenAngle : 0 (portrait), 90 (paysage, bouton à droite), 270 / -90 (paysage, bouton à gauche).
 */
export function readLevel(beta: number, gamma: number, screenAngle: number): LevelReading {
  const a = ((screenAngle % 360) + 360) % 360
  if (a === 90) return { roll: clampAngle(-beta), tilt: clampAngle(90 - Math.abs(gamma)) }
  if (a === 270) return { roll: clampAngle(beta), tilt: clampAngle(90 - Math.abs(gamma)) }
  // Portrait : déconseillé pour filmer, mais on mesure quand même.
  return { roll: clampAngle(gamma), tilt: clampAngle(90 - beta) }
}

export type LevelState = 'ok' | 'adjust' | 'off'

/** Horizon droit à ±1,5° près, inclinaison à ±4° de la cible conseillée. */
export function levelState(r: LevelReading, targetTilt: number | null): { roll: LevelState; tilt: LevelState } {
  const roll: LevelState = Math.abs(r.roll) <= 1.5 ? 'ok' : Math.abs(r.roll) <= 5 ? 'adjust' : 'off'
  if (targetTilt === null) return { roll, tilt: 'ok' }
  const d = Math.abs(r.tilt - targetTilt)
  return { roll, tilt: d <= 4 ? 'ok' : d <= 10 ? 'adjust' : 'off' }
}
