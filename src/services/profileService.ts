import { supabase } from '../lib/supabase'

export type PreferredFoot = 'left' | 'right' | 'both'
export type RefereeLevel = 'amateur' | 'district' | 'regional' | 'national' | 'fifa'
export type RefereeEventType =
  | 'goal'
  | 'card_yellow'
  | 'card_red'
  | 'foul'
  | 'penalty'
  | 'kickoff'
  | 'half_start'
  | 'half_end'

export interface MyProfile {
  id: string
  display_name: string
  handle: string | null
  city: string | null
  country: string | null
  birth_year: number | null
  position: string | null
  preferred_foot: PreferredFoot | null
  preferred_shirt_number: number | null
  bio: string | null
  recruiter_opt_in: boolean
  is_referee: boolean
  referee_level: RefereeLevel | null
}

export interface RefereeMatchSummary {
  id: string
  kickoff_at: string | null
  format: string
  status: string
  score_a: number
  score_b: number
  score_source: string
  roleLabel: string
}

export const PLAYER_POSITIONS = [
  'Gardien (GB)',
  'Défenseur central (DC)',
  'Latéral droit (DD)',
  'Latéral gauche (DG)',
  'Milieu défensif (MDC)',
  'Milieu relayeur (MC)',
  'Milieu offensif (MOC)',
  'Ailier droit (AD)',
  'Ailier gauche (AG)',
  'Attaquant (BU)',
] as const

export const REFEREE_LEVEL_OPTIONS: Array<{ value: RefereeLevel; label: string }> = [
  { value: 'amateur', label: 'Arbitre associatif / Navétanes' },
  { value: 'district', label: 'Arbitre de District / Ligue locale' },
  { value: 'regional', label: 'Arbitre Régional' },
  { value: 'national', label: 'Arbitre Fédéral / National' },
  { value: 'fifa', label: 'Arbitre International (FIFA)' },
]

function callRpc(fn: string, args: Record<string, unknown>) {
  return (supabase.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>).call(
    supabase,
    fn,
    args,
  )
}

/** Détermine si l'année de naissance correspond à un joueur mineur (< 18 ans). */
export function isMinorBirthYear(birthYear: number | null | undefined, nowYear = new Date().getFullYear()): boolean {
  if (birthYear === null || birthYear === undefined || !Number.isFinite(birthYear)) return false
  return birthYear > nowYear - 18
}

/** Libellé français lisible pour un niveau d'arbitrage. */
export function refereeLevelLabel(level: string | null | undefined): string {
  return REFEREE_LEVEL_OPTIONS.find((x) => x.value === level)?.label ?? 'Arbitre officiel'
}

/** Construit l'URL WhatsApp d'invitation à arbitrer un match donné. */
export function buildRefereeInviteWhatsAppUrl(origin: string, token: string, matchTitle: string): string {
  const link = `${origin.replace(/\/+$/, '')}/inviter/${token}`
  const text = `Tu es invité comme arbitre officiel sur SUNU MATCH pour le match ${matchTitle} : ${link}`
  return `https://wa.me/?text=${encodeURIComponent(text)}`
}

/** Charge le profil complet de l'utilisateur connecté. */
export async function fetchMyProfile(userId: string): Promise<MyProfile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle()

  if (error || !data) return null
  const raw = data as unknown as Record<string, unknown>
  return {
    id: String(raw.id),
    display_name: String(raw.display_name ?? ''),
    handle: typeof raw.handle === 'string' ? raw.handle : null,
    city: typeof raw.city === 'string' ? raw.city : null,
    country: typeof raw.country === 'string' ? raw.country : 'SN',
    birth_year: typeof raw.birth_year === 'number' ? raw.birth_year : null,
    position: typeof raw.position === 'string' ? raw.position : null,
    preferred_foot:
      raw.preferred_foot === 'left' || raw.preferred_foot === 'right' || raw.preferred_foot === 'both'
        ? raw.preferred_foot
        : null,
    preferred_shirt_number: typeof raw.preferred_shirt_number === 'number' ? raw.preferred_shirt_number : null,
    bio: typeof raw.bio === 'string' ? raw.bio : null,
    recruiter_opt_in: Boolean(raw.recruiter_opt_in),
    is_referee: Boolean(raw.is_referee),
    referee_level:
      typeof raw.referee_level === 'string' && REFEREE_LEVEL_OPTIONS.some((x) => x.value === raw.referee_level)
        ? (raw.referee_level as RefereeLevel)
        : null,
  }
}

/** Met à jour le profil Joueur / Arbitre de l'utilisateur en respectant la protection des mineurs. */
export async function saveMyProfile(profile: MyProfile): Promise<{ error: string | null }> {
  const cleanName = profile.display_name.trim()
  if (cleanName.length < 2) return { error: 'Nom affiché requis (2 caractères min.).' }
  const minor = isMinorBirthYear(profile.birth_year)
  const payload: Record<string, unknown> = {
    display_name: cleanName,
    handle: profile.handle?.trim() || null,
    city: profile.city?.trim() || null,
    birth_year: profile.birth_year,
    position: profile.position?.trim() || null,
    preferred_foot: profile.preferred_foot,
    preferred_shirt_number: profile.preferred_shirt_number,
    bio: profile.bio?.trim() || null,
    recruiter_opt_in: minor ? false : profile.recruiter_opt_in,
    is_referee: profile.is_referee,
    referee_level: profile.is_referee ? (profile.referee_level ?? 'amateur') : null,
  }

  const { error } = await supabase
    .from('profiles')
    .update(payload as never)
    .eq('id', profile.id)

  return { error: error ? error.message : null }
}

/** Charge les matchs assignés à l'utilisateur en qualité d'arbitre (match ou compétition). */
export async function loadMyRefereeMatches(userId: string): Promise<RefereeMatchSummary[]> {
  const [{ data: ms }, { data: cs }] = await Promise.all([
    supabase.from('match_staff').select('match_id, role').eq('profile_id', userId).eq('role', 'referee'),
    supabase.from('competition_staff').select('competition_id, role').eq('profile_id', userId).eq('role', 'referee'),
  ])

  const matchIds = new Set<string>((ms ?? []).map((r) => String(r.match_id)))
  const compIds = [...new Set((cs ?? []).map((r) => String(r.competition_id)))]

  let compMatchIds: string[] = []
  if (compIds.length > 0) {
    const { data: cm } = await supabase
      .from('matches')
      .select('id')
      .in('competition_id', compIds)
      .is('deleted_at', null)
      .limit(30)
    compMatchIds = (cm ?? []).map((m) => String(m.id))
  }

  const allIds = [...new Set([...matchIds, ...compMatchIds])]
  if (!allIds.length) return []

  const { data: rows } = await supabase
    .from('matches')
    .select('id, kickoff_at, format, status, score_a, score_b, score_source')
    .in('id', allIds)
    .is('deleted_at', null)
    .order('kickoff_at', { ascending: false })

  return (rows ?? []).map((m) => ({
    id: String(m.id),
    kickoff_at: m.kickoff_at,
    format: m.format,
    status: m.status,
    score_a: m.score_a ?? 0,
    score_b: m.score_b ?? 0,
    score_source: m.score_source,
    roleLabel: matchIds.has(String(m.id)) ? 'Arbitre du match' : 'Arbitre compétition',
  }))
}

/** Vérifie si l'utilisateur connecté dispose des droits d'arbitre sur un match. */
export async function checkRefereeAccess(matchId: string, userId: string): Promise<boolean> {
  const { data } = await supabase
    .from('match_staff')
    .select('role')
    .eq('match_id', matchId)
    .eq('profile_id', userId)
    .eq('role', 'referee')
    .maybeSingle()
  if (data) return true

  const { data: m } = await supabase.from('matches').select('competition_id').eq('id', matchId).maybeSingle()
  if (!m?.competition_id) return false
  const { data: cs } = await supabase
    .from('competition_staff')
    .select('role')
    .eq('competition_id', m.competition_id)
    .eq('profile_id', userId)
    .in('role', ['referee', 'commissioner'])
    .limit(1)
  return Boolean(cs?.length)
}

/** Crée un lien d'invitation unique pour désigner un arbitre sur un match. */
export async function inviteMatchReferee(matchId: string): Promise<{ token: string | null; error: string | null }> {
  const { data, error } = await supabase.rpc('create_invitation', {
    p_scope_type: 'match',
    p_scope_id: matchId,
    p_role: 'referee',
    p_max_uses: 1,
    p_ttl_hours: 72,
  })
  if (error) return { token: null, error: error.message }
  const row = Array.isArray(data) ? data[0] : data
  const token = (row as { token?: string } | null)?.token ?? null
  return { token, error: token ? null : "Impossible de générer l'invitation." }
}

/** Enregistre un fait officiel d'arbitrage (carton, but, faute, temps) via la RPC sécurisée. */
export async function recordRefereeEvent(params: {
  matchId: string
  tMs: number
  type: RefereeEventType
  side?: 'A' | 'B' | null
  note?: string
}): Promise<{ eventId: number | null; error: string | null }> {
  const { data, error } = await callRpc('record_referee_event', {
    p_match_id: params.matchId,
    p_t_ms: Math.max(0, Math.round(params.tMs)),
    p_type: params.type,
    p_side: params.side ?? null,
    p_note: params.note?.trim() || null,
  })
  if (error) return { eventId: null, error: error.message }
  return { eventId: typeof data === 'number' ? data : null, error: null }
}

/** Valide officiellement le score final du match côté arbitrage. */
export async function validateMatchAsReferee(
  matchId: string,
  scoreA: number,
  scoreB: number,
): Promise<{ error: string | null }> {
  const { error } = await callRpc('referee_validate_match', {
    p_match_id: matchId,
    p_score_a: Math.max(0, Math.round(scoreA)),
    p_score_b: Math.max(0, Math.round(scoreB)),
  })
  return { error: error ? error.message : null }
}
