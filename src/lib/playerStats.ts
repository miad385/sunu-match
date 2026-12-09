/**
 * Mes statistiques (espace Joueur) : agrégation des lignes player_match_stats d'un joueur.
 * Chaque total garde sa confiance (moyenne pondérée par les minutes) : une statistique
 * produite automatiquement est « indicative » tant que la confiance reste basse.
 */

export interface StatRow {
  match_id: string
  minutes: number | null
  distance_m: number | null
  sprints: number | null
  top_speed_kmh: number | null
  passes: number | null
  passes_ok: number | null
  shots: number | null
  shots_on: number | null
  goals: number | null
  assists: number | null
  duels: number | null
  duels_won: number | null
  confidence: number | null
}

export interface Totals {
  matches: number
  minutes: number
  goals: number
  assists: number
  shots: number
  shotsOn: number
  passes: number
  passAccuracy: number | null
  duelsWon: number | null
  distanceKmPer90: number | null
  topSpeed: number | null
  confidence: number | null
}

const n = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/** Totaux et ratios ; null quand la donnée manque (jamais un 0 trompeur). */
export function aggregate(rows: StatRow[]): Totals {
  const minutes = rows.reduce((s, r) => s + n(r.minutes), 0)
  const passes = rows.reduce((s, r) => s + n(r.passes), 0)
  const passesOk = rows.reduce((s, r) => s + n(r.passes_ok), 0)
  const duels = rows.reduce((s, r) => s + n(r.duels), 0)
  const duelsWon = rows.reduce((s, r) => s + n(r.duels_won), 0)
  const withDist = rows.filter((r) => r.distance_m != null && n(r.minutes) > 0)
  const distMin = withDist.reduce((s, r) => s + n(r.minutes), 0)
  const dist = withDist.reduce((s, r) => s + n(r.distance_m), 0)
  const speeds = rows.map((r) => r.top_speed_kmh).filter((v): v is number => typeof v === 'number')
  const confRows = rows.filter((r) => r.confidence != null)
  const confW = confRows.reduce((s, r) => s + Math.max(1, n(r.minutes)), 0)
  return {
    matches: new Set(rows.map((r) => r.match_id)).size,
    minutes,
    goals: rows.reduce((s, r) => s + n(r.goals), 0),
    assists: rows.reduce((s, r) => s + n(r.assists), 0),
    shots: rows.reduce((s, r) => s + n(r.shots), 0),
    shotsOn: rows.reduce((s, r) => s + n(r.shots_on), 0),
    passes,
    passAccuracy: passes > 0 ? passesOk / passes : null,
    duelsWon: duels > 0 ? duelsWon / duels : null,
    distanceKmPer90: distMin >= 30 ? (dist / 1000) * (90 / distMin) : null,
    topSpeed: speeds.length ? Math.max(...speeds) : null,
    confidence: confW > 0 ? confRows.reduce((s, r) => s + n(r.confidence) * Math.max(1, n(r.minutes)), 0) / confW : null,
  }
}

/** Libellé de fiabilité affiché à côté des chiffres. */
export function reliability(conf: number | null): { label: string; tone: 'ok' | 'warn' | 'mute' } {
  if (conf == null) return { label: 'Fiabilité inconnue', tone: 'mute' }
  if (conf >= 0.75) return { label: `Fiable (${Math.round(conf * 100)} %)`, tone: 'ok' }
  return { label: `Indicatif (${Math.round(conf * 100)} %)`, tone: 'warn' }
}
