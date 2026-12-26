import { supabase } from '../lib/supabase'

export interface ClubPresetOrg {
  id: string
  name: string
  kind: string
  city: string | null
  home_venue_id: string | null
  home_pitch_id: string | null
  primary_color: string
  secondary_color: string
}

export interface ClubPresetTeam {
  id: string
  name: string
  kind?: 'adhoc' | 'fixed'
  org_id: string | null
  logo_url?: string | null
  join_code?: string | null
  can_manage?: boolean
  colors: { primary?: string; secondary?: string; gk?: string } | null
}

export interface ClubPresetOpponent {
  id: string
  owner_team_id: string
  name: string
  city: string | null
  primary_color: string
  logo_url: string | null
  linked_team_id: string | null
  invite_email: string | null
}

export interface ClubPresetCompetition {
  id: string
  name: string
  org_id: string | null
  format: string | null
}

export interface MatchPresetsBundle {
  orgs: ClubPresetOrg[]
  teams: ClubPresetTeam[]
  competitions: ClubPresetCompetition[]
  external_opponents: ClubPresetOpponent[]
}

export interface ScoutPlayerRow {
  profile_id: string
  display_name: string
  city: string | null
  position: string | null
  preferred_foot: string | null
  preferred_shirt_number: number | null
  bio: string | null
  matches_played: number
  total_minutes: number
  total_goals: number
  total_assists: number
  total_passes: number
  avg_confidence: number
}

export interface VenueOption {
  id: string
  name: string
  city: string | null
}

export interface ClubMatchRow {
  id: string
  kickoff_at: string | null
  status: string
  score_a: number
  score_b: number
  venue_id: string | null
  home_label: string
  away_label: string
}

function callRpc(fn: string, args: Record<string, unknown> = {}) {
  return (supabase.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>).call(
    supabase,
    fn,
    args,
  )
}

/** Traduit le pied fort du joueur pour l'affichage recruteur. */
export function scoutFootLabel(foot: string | null | undefined): string {
  if (foot === 'left') return 'Gaucher'
  if (foot === 'right') return 'Droitier'
  if (foot === 'both') return 'Ambidextre'
  return 'Non précisé'
}

/** Formate un badge couleur lisible pour un club ou une équipe. */
export function normalizeHexColor(color: string | null | undefined, fallback = '#16a34a'): string {
  return color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : fallback
}

/** Charge les clubs, équipes et compétitions de l'utilisateur connecté. */
export async function loadMatchPresets(): Promise<MatchPresetsBundle> {
  const { data, error } = await callRpc('my_club_match_presets', {})
  if (error || !data || typeof data !== 'object') {
    return { orgs: [], teams: [], competitions: [], external_opponents: [] }
  }
  const raw = data as Partial<MatchPresetsBundle>
  return {
    orgs: Array.isArray(raw.orgs) ? raw.orgs : [],
    teams: Array.isArray(raw.teams) ? raw.teams : [],
    competitions: Array.isArray(raw.competitions) ? raw.competitions : [],
    external_opponents: Array.isArray(raw.external_opponents) ? raw.external_opponents : [],
  }
}

/** Enregistre la ville, le stade domicile et les couleurs d'un club ou d'une académie. */
export async function updateOrgClubSettings(params: {
  orgId: string
  city: string
  homeVenueId: string | null
  homePitchId: string | null
  primaryColor: string
  secondaryColor: string
}): Promise<{ error: string | null }> {
  const { error } = await callRpc('update_org_club_settings', {
    p_org_id: params.orgId,
    p_city: params.city.trim() || null,
    p_home_venue_id: params.homeVenueId || null,
    p_home_pitch_id: params.homePitchId || null,
    p_primary_color: normalizeHexColor(params.primaryColor, '#16a34a'),
    p_secondary_color: normalizeHexColor(params.secondaryColor, '#ffffff'),
  })
  return { error: error ? error.message : null }
}

/** Charge la liste des complexes et les derniers matchs du club (domicile / extérieur). */
export async function loadClubContext(orgId: string, homeVenueId: string | null): Promise<{
  venues: VenueOption[]
  matches: ClubMatchRow[]
}> {
  const [{ data: venues }, { data: matches }] = await Promise.all([
    supabase.from('venues').select('id, name, city').order('name').limit(80),
    supabase
      .from('matches')
      .select('id, kickoff_at, status, score_a, score_b, venue_id, match_teams(side, label)')
      .eq('owner_org_id', orgId)
      .is('deleted_at', null)
      .order('kickoff_at', { ascending: false })
      .limit(20),
  ])

  const formattedMatches: ClubMatchRow[] = (matches ?? []).map((row) => {
    const raw = row as unknown as {
      id: string
      kickoff_at: string | null
      status: string
      score_a: number
      score_b: number
      venue_id: string | null
      match_teams?: Array<{ side: string; label: string }>
    }
    const home = raw.match_teams?.find((t) => t.side === 'A')?.label ?? 'Équipe A'
    const away = raw.match_teams?.find((t) => t.side === 'B')?.label ?? 'Équipe B'
    const isHomeVenue = homeVenueId && raw.venue_id === homeVenueId
    return {
      id: raw.id,
      kickoff_at: raw.kickoff_at,
      status: raw.status,
      score_a: raw.score_a ?? 0,
      score_b: raw.score_b ?? 0,
      venue_id: isHomeVenue ? raw.venue_id : raw.venue_id,
      home_label: home,
      away_label: away,
    }
  })

  return {
    venues: (venues ?? []).map((v) => ({ id: String(v.id), name: v.name, city: v.city ?? null })),
    matches: formattedMatches,
  }
}

/** Recherche sécurisée de joueurs adultes ayant activé le partage recruteur opt-in. */
export async function searchScoutPlayers(filters: {
  position?: string
  foot?: string
  city?: string
  search?: string
}): Promise<{ players: ScoutPlayerRow[]; error: string | null }> {
  const { data, error } = await callRpc('scout_players', {
    p_position: filters.position?.trim() || null,
    p_foot: filters.foot || null,
    p_city: filters.city?.trim() || null,
    p_search: filters.search?.trim() || null,
  })
  if (error) return { players: [], error: error.message }
  const rows = Array.isArray(data) ? data : []
  return {
    players: rows.map((r) => {
      const x = r as Record<string, unknown>
      return {
        profile_id: String(x.profile_id),
        display_name: String(x.display_name ?? 'Joueur'),
        city: typeof x.city === 'string' ? x.city : null,
        position: typeof x.position === 'string' ? x.position : null,
        preferred_foot: typeof x.preferred_foot === 'string' ? x.preferred_foot : null,
        preferred_shirt_number: typeof x.preferred_shirt_number === 'number' ? x.preferred_shirt_number : null,
        bio: typeof x.bio === 'string' ? x.bio : null,
        matches_played: Number(x.matches_played ?? 0),
        total_minutes: Number(x.total_minutes ?? 0),
        total_goals: Number(x.total_goals ?? 0),
        total_assists: Number(x.total_assists ?? 0),
        total_passes: Number(x.total_passes ?? 0),
        avg_confidence: Number(x.avg_confidence ?? 0),
      }
    }),
    error: null,
  }
}
