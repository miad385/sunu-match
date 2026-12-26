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

export interface SquadLine {
  key: string
  name: string
  profileId: string | null
  position: string | null
  shirt: number | null
  totals: Totals
}

/**
 * Effectif (espace Coach) : regroupe les statistiques par joueur. Les membres sans match
 * apparaissent aussi (0 match), les invités (guest_name) sont regroupés par nom.
 */
export function squadLines(
  members: { profile_id: string; name: string | null; position: string | null; shirt: number | null }[],
  lineups: { id: string; profile_id: string | null; guest_name: string | null }[],
  stats: (StatRow & { lineup_id: string })[],
): SquadLine[] {
  const keyOf = (l: { profile_id: string | null; guest_name: string | null }) => l.profile_id ?? `invite:${(l.guest_name ?? '?').trim().toLowerCase()}`
  const byLineup = new Map(lineups.map((l) => [l.id, l]))
  const rows = new Map<string, StatRow[]>()
  for (const s of stats) {
    const l = byLineup.get(s.lineup_id)
    if (!l) continue
    const k = keyOf(l)
    rows.set(k, [...(rows.get(k) ?? []), s])
  }
  const out: SquadLine[] = members.map((m) => ({
    key: m.profile_id, name: m.name ?? 'Joueur', profileId: m.profile_id, position: m.position, shirt: m.shirt,
    totals: aggregate(rows.get(m.profile_id) ?? []),
  }))
  for (const l of lineups) {
    const k = keyOf(l)
    if (l.profile_id || out.some((o) => o.key === k)) continue
    out.push({ key: k, name: `${l.guest_name ?? 'Invité'} (invité)`, profileId: null, position: null, shirt: null, totals: aggregate(rows.get(k) ?? []) })
  }
  return out
}

export type SquadSort = 'name' | 'matches' | 'minutes' | 'goals' | 'assists' | 'passAccuracy' | 'distanceKmPer90'

/** Tri décroissant (sauf le nom) ; les valeurs absentes passent en dernier. */
export function sortSquad(lines: SquadLine[], by: SquadSort): SquadLine[] {
  return [...lines].sort((a, b) => {
    if (by === 'name') return a.name.localeCompare(b.name, 'fr')
    const va = a.totals[by] as number | null
    const vb = b.totals[by] as number | null
    if (va == null && vb == null) return a.name.localeCompare(b.name, 'fr')
    if (va == null) return 1
    if (vb == null) return -1
    return vb - va
  })
}

/** Export CSV de l'effectif (séparateur « ; » pour Excel en français). */
export function squadCsv(lines: SquadLine[]): string {
  const pct = (v: number | null) => (v == null ? '' : String(Math.round(v * 100)))
  const num = (v: number | null, d = 0) => (v == null ? '' : v.toFixed(d).replace('.', ','))
  const head = 'Joueur;Poste;Matchs;Minutes;Buts;Passes décisives;Passes réussies (%);Duels gagnés (%);Distance / 90 min (km);Vitesse max (km/h);Fiabilité (%)'
  const body = lines.map((l) => [
    `"${l.name.replace(/"/g, '""')}"`, l.position ?? '', l.totals.matches, l.totals.minutes, l.totals.goals, l.totals.assists,
    pct(l.totals.passAccuracy), pct(l.totals.duelsWon), num(l.totals.distanceKmPer90, 1), num(l.totals.topSpeed, 1), pct(l.totals.confidence),
  ].join(';'))
  return [head, ...body].join('\n')
}
