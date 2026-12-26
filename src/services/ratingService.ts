import { supabase } from '../lib/supabase'
import {
  computePlayerRating,
  DEFAULT_RATING_CONFIG,
  type PlayerRatingInput,
  type PlayerRatingResult,
  type RatingConfig,
  type RatingSource,
} from '../lib/playerRating'

export interface RatedPlayerMatch extends PlayerRatingInput {
  match_id: string
  lineup_id: string
  kickoff_at: string | null
  created_at: string
  home: string
  away: string
  score_a: number
  score_b: number
  status: string
  computed: PlayerRatingResult
}

export interface AdminMatchRatingRow {
  lineup_id: string
  profile_id: string | null
  display_name: string
  side: string | null
  shirt_number: number | null
  player_position: string | null
  minutes: number | null
  goals: number | null
  assists: number | null
  passes: number | null
  passes_ok: number | null
  shots: number | null
  shots_on: number | null
  duels: number | null
  duels_won: number | null
  tackles: number | null
  interceptions: number | null
  fouls: number | null
  distance_m: number | null
  confidence: number | null
  auto_rating: number | null
  admin_rating: number | null
  rating: number | null
  rating_source: RatingSource
  rating_note: string | null
}

function callRpc(fn: string, args: Record<string, unknown> = {}) {
  return (
    supabase.rpc as unknown as (
      f: string,
      a: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>
  ).call(supabase, fn, args)
}

/** Charge le barème global de notation depuis `rating_config` (repli sur les poids par défaut). */
export async function loadRatingConfig(): Promise<RatingConfig> {
  const sb = supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> }
  const { data, error } = await sb.from('rating_config').select('*').eq('id', 'default').maybeSingle()
  if (error || !data) return DEFAULT_RATING_CONFIG
  const row = data as Partial<RatingConfig> & { base_score?: number | string; min_score?: number | string; max_score?: number | string }
  return {
    base_score: Number(row.base_score ?? DEFAULT_RATING_CONFIG.base_score),
    min_score: Number(row.min_score ?? DEFAULT_RATING_CONFIG.min_score),
    max_score: Number(row.max_score ?? DEFAULT_RATING_CONFIG.max_score),
    weights: { ...DEFAULT_RATING_CONFIG.weights, ...(row.weights ?? {}) },
    position_multipliers: { ...DEFAULT_RATING_CONFIG.position_multipliers, ...(row.position_multipliers ?? {}) },
    updated_at: row.updated_at ?? null,
  }
}

/** Met à jour le barème global de notation (réservé Super Admin). */
export async function saveRatingConfig(config: RatingConfig): Promise<{ error: string | null }> {
  const { error } = await callRpc('admin_update_rating_config', {
    p_base_score: config.base_score,
    p_weights: config.weights,
    p_position_multipliers: config.position_multipliers,
  })
  return { error: error ? error.message : null }
}

/** Liste les joueurs et notes d'un match pour l'interface Super Admin. */
export async function listAdminMatchRatings(matchId: string): Promise<AdminMatchRatingRow[]> {
  const { data, error } = await callRpc('admin_list_match_ratings', { p_match: matchId })
  if (error || !Array.isArray(data)) return []
  return data as AdminMatchRatingRow[]
}

/** Modifie ou réinitialise la note d'un joueur sur un match (Super Admin uniquement). */
export async function setAdminPlayerRating(
  matchId: string,
  lineupId: string,
  rating: number | null,
  note?: string | null,
): Promise<{ error: string | null }> {
  const { error } = await callRpc('admin_set_player_rating', {
    p_match: matchId,
    p_lineup: lineupId,
    p_rating: rating,
    p_note: note ?? null,
  })
  return { error: error ? error.message : null }
}

/**
 * Charge l'historique complet des matchs d'un joueur avec ses statistiques
 * et ses notes calculées / validées (/10).
 */
export async function loadMyPlayerMatchHistory(
  profileId: string,
  positionHint?: string | null,
): Promise<{ config: RatingConfig; history: RatedPlayerMatch[] }> {
  const [config, lineupsRes] = await Promise.all([
    loadRatingConfig(),
    supabase.from('match_lineups').select('id, match_id, role').eq('profile_id', profileId),
  ])
  const lineups = (lineupsRes.data ?? []) as { id: string; match_id: string; role: string | null }[]
  if (!lineups.length) return { config, history: [] }

  const matchIds = Array.from(new Set(lineups.map((l) => l.match_id)))
  const sb = supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> }
  const [statsRes, matchesRes, teamsRes] = await Promise.all([
    sb
      .from('player_match_stats')
      .select('match_id, lineup_id, minutes, distance_m, sprints, top_speed_kmh, passes, passes_ok, key_passes, shots, shots_on, goals, assists, duels, duels_won, tackles, interceptions, fouls, confidence, auto_rating, admin_rating, rating, rating_source, rating_note')
      .in('lineup_id', lineups.map((l) => l.id)),
    supabase
      .from('matches')
      .select('id, status, kickoff_at, created_at, score_a, score_b')
      .in('id', matchIds)
      .is('deleted_at', null),
    supabase.from('match_teams').select('match_id, side, label').in('match_id', matchIds),
  ])

  const teamRows = (teamsRes.data ?? []) as { match_id: string; side: string; label: string }[]
  const labelOf = (mid: string, side: string) =>
    teamRows.find((t) => t.match_id === mid && t.side.toUpperCase() === side)?.label ?? `Équipe ${side}`

  const matchMap = new Map(
    ((matchesRes.data ?? []) as { id: string; status: string; kickoff_at: string | null; created_at: string; score_a: number; score_b: number }[])
      .map((m) => [m.id, m]),
  )

  type RawStat = PlayerRatingInput & {
    match_id: string
    lineup_id: string
    sprints?: number | null
    top_speed_kmh?: number | null
    rating?: number | null
  }
  const statByLineup = new Map<string, RawStat>()
  for (const s of (statsRes.data ?? []) as RawStat[]) {
    statByLineup.set(s.lineup_id, s)
  }

  const history: RatedPlayerMatch[] = []
  for (const l of lineups) {
    const m = matchMap.get(l.match_id)
    if (!m) continue
    const st = statByLineup.get(l.id)
    const input: PlayerRatingInput = {
      position: positionHint ?? l.role,
      minutes: st?.minutes != null ? Number(st.minutes) : null,
      goals: st?.goals ?? null,
      assists: st?.assists ?? null,
      shots: st?.shots ?? null,
      shots_on: st?.shots_on ?? null,
      passes: st?.passes ?? null,
      passes_ok: st?.passes_ok ?? null,
      key_passes: st?.key_passes ?? null,
      duels: st?.duels ?? null,
      duels_won: st?.duels_won ?? null,
      tackles: st?.tackles ?? null,
      interceptions: st?.interceptions ?? null,
      fouls: st?.fouls ?? null,
      distance_m: st?.distance_m != null ? Number(st.distance_m) : null,
      confidence: st?.confidence != null ? Number(st.confidence) : null,
      admin_rating: st?.admin_rating != null ? Number(st.admin_rating) : null,
      rating_source: (st?.rating_source as RatingSource | undefined) ?? 'auto',
      rating_note: st?.rating_note ?? null,
    }
    const computed = computePlayerRating(input, config)
    history.push({
      ...input,
      match_id: m.id,
      lineup_id: l.id,
      kickoff_at: m.kickoff_at,
      created_at: m.created_at,
      home: labelOf(m.id, 'A'),
      away: labelOf(m.id, 'B'),
      score_a: m.score_a ?? 0,
      score_b: m.score_b ?? 0,
      status: m.status,
      computed,
    })
  }

  history.sort((a, b) => (b.kickoff_at ?? b.created_at).localeCompare(a.kickoff_at ?? a.created_at))
  return { config, history }
}
