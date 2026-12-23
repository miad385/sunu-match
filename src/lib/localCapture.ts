import type { CaptureProfile } from './pitchPolygon'
import type { RecPosition, RecSource } from './types'

export interface LocalCapture {
  id: string
  ownerId: string
  matchId: string
  source: RecSource
  position: RecPosition
  camera: CaptureProfile
  createdAt: number
  nextIdx: number
  durationMs: number
  finished: boolean
  /** Place du téléphone : « duo:1 », « trio:3:sync »… (recordings.device_label). */
  deviceLabel?: string
  /** Écart avec l'heure du téléphone 1 (ms), quand l'heure est partagée (« :sync »). */
  clockOffset?: number
}

const key = (id: string) => 'sunu.capture.' + id
const currentKey = (match: string, owner: string) => 'sunu.capture.current.' + owner + '.' + match

/** Récupère les métadonnées d’une captation conservée sur l’appareil. */
export function readCapture(id: string, owner: string): LocalCapture | null {
  try {
    const value = JSON.parse(localStorage.getItem(key(id)) ?? 'null') as LocalCapture | null
    return value?.id === id && value.ownerId === owner ? value : null
  } catch { return null }
}

/** Récupère la dernière captation du match pour reprendre après fermeture. */
export function currentCapture(match: string, owner: string) {
  const id = localStorage.getItem(currentKey(match, owner))
  return id ? readCapture(id, owner) : null
}

/** Met à jour le point de reprise après l’écriture du média. */
export function saveCapture(capture: LocalCapture) {
  localStorage.setItem(key(capture.id), JSON.stringify(capture))
  localStorage.setItem(currentKey(capture.matchId, capture.ownerId), capture.id)
}
