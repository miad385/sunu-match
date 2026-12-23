/** Places des téléphones autour d'un même mât : noms affichés et voisins. */
import { captureGroup, missingViews, parseSlot, type CaptureRow } from '../../supabase/functions/dispatch-runpod/views'

export type PhoneCount = 1 | 2 | 3

export { captureGroup, missingViews, parseSlot }

/** Libellé enregistré avec la vidéo ; « :sync » quand l'heure est partagée entre les téléphones. */
export function slotLabel(phones: PhoneCount, slot: number, synced = false): string | undefined {
  if (phones === 1) return undefined
  return `${phones === 2 ? 'duo' : 'trio'}:${slot}${synced ? ':sync' : ''}`
}

/** Nom court de la place : Gauche, Centre, Droite. */
export function slotName(phones: PhoneCount, slot: number): string {
  if (phones === 1) return 'Seul'
  return (phones === 2 ? ['Gauche', 'Droite'] : ['Gauche', 'Centre', 'Droite'])[slot - 1] ?? ''
}

/** Toutes les places, de gauche à droite. */
export function slotsOf(phones: PhoneCount): number[] {
  return Array.from({ length: phones }, (_, i) => i + 1)
}

/** Vrai tant que les vidéos de plusieurs téléphones n'ont pas été réunies en une vue du terrain. */
export function needsView(row: Pick<CaptureRow, 'device_label' | 'raw_uri'> | null): boolean {
  return Boolean(row && parseSlot(row.device_label) && !row.raw_uri?.endsWith('/panorama.mp4'))
}

/**
 * Vidéo qui représente le match : la plus récente ; à plusieurs téléphones, la vue du terrain
 * si elle existe, sinon toujours la même place (la plus à gauche) pour ne pas lancer deux fois.
 */
export function pickRecording<T extends CaptureRow>(newestFirst: T[]): T | null {
  const latest = newestFirst[0]
  if (!latest || !parseSlot(latest.device_label)) return latest ?? null
  const group = captureGroup(newestFirst, latest).filter((r): r is T => r !== null)
  return group.find((r) => !needsView(r)) ?? group[0] ?? latest
}
