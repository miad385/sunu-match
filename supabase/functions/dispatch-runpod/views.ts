/** Regroupe les vidéos de 2 ou 3 téléphones d'un même match. Fonctions pures, testées par Vitest. */

export interface CaptureRow {
  id: string
  device_label?: string | null
  raw_uri?: string | null
  status?: string | null
  started_at?: string | null
  created_at?: string | null
}

export interface CaptureSlot {
  mode: 'duo' | 'trio'
  slot: number
  phones: 2 | 3
  /** Vrai si l'heure de cette vidéo vient de l'horloge partagée entre les téléphones. */
  clock: boolean
}

/** « duo:1 », « trio:3 », « trio:2:sync » → place du téléphone ; null pour un téléphone seul. */
export function parseSlot(label?: string | null): CaptureSlot | null {
  const m = /^(duo|trio):([123])(:sync)?$/.exec(label ?? '')
  if (!m) return null
  const phones = m[1] === 'duo' ? 2 : 3
  const slot = Number(m[2])
  return slot > phones ? null : { mode: m[1] as 'duo' | 'trio', slot, phones, clock: Boolean(m[3]) }
}

const time = (r: CaptureRow) => Date.parse(r.started_at ?? r.created_at ?? '') || 0

/**
 * Vidéos de la même prise que `current`, de la place 1 à la dernière ; null = pas encore là.
 * Un match filmé en deux fois donne deux prises : on associe toujours la plus proche dans le temps.
 */
export function captureGroup<T extends CaptureRow>(rows: T[], current: T): (T | null)[] {
  const own = parseSlot(current.device_label)
  if (!own) return [current]
  return Array.from({ length: own.phones }, (_, i) => {
    if (i + 1 === own.slot) return current
    const others = rows.filter((r) => {
      const s = parseSlot(r.device_label)
      return s?.mode === own.mode && s.slot === i + 1
    })
    others.sort((a, b) => Math.abs(time(a) - time(current)) - Math.abs(time(b) - time(current)))
    return others[0] ?? null
  })
}

/** Phrase à afficher quand une vidéo manque ou n'est pas entièrement envoyée ; null si tout est là. */
export function missingViews(group: (CaptureRow | null)[]): string | null {
  const names = group.length === 3 ? ['de gauche', 'du centre', 'de droite'] : ['de gauche', 'de droite']
  const absent = group.flatMap((r, i) => (!r || !String(r.raw_uri ?? '').startsWith('r2://') ? [names[i]] : []))
  if (absent.length) {
    return `Il manque la vidéo du téléphone ${absent.join(' et du téléphone ')}. Garde l’application ouverte sur ce téléphone jusqu’à la fin de l’envoi.`
  }
  const sending = group.flatMap((r, i) => (r?.status === 'uploading' || r?.status === 'pending' ? [names[i]] : []))
  if (sending.length) return `L’envoi du téléphone ${sending.join(' et du téléphone ')} n’est pas terminé.`
  return null
}
