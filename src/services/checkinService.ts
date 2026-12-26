import { supabase } from '../lib/supabase'

export type LineupStatus = 'starter' | 'sub' | 'invited' | 'confirmed' | 'declined'
export type CheckinKind = 'player_kit' | 'ball'

export interface TeamChangeRequestRow {
  id: string
  team_id: string
  profile_id: string
  requested_position: string | null
  requested_shirt_number: number | null
  note: string | null
  status: 'pending' | 'approved' | 'declined'
  created_at: string
}

export interface ConvokedLineupRow {
  id: string
  match_id: string
  match_team_id: string
  side: 'A' | 'B'
  profile_id: string | null
  guest_name: string | null
  shirt_number: number | null
  role: string | null
  lineup_status: LineupStatus
}

export interface MatchCheckinRow {
  id: string
  match_id: string
  kind: CheckinKind
  lineup_id: string | null
  profile_id: string | null
  side: 'A' | 'B' | null
  label: string
  shirt_number: number | null
  jersey_color: string | null
  photo_path: string | null
  photo_url: string | null
  captured_by: string | null
  created_at: string
}

export const PLAYER_POSITIONS = [
  'Gardien',
  'Défenseur central',
  'Latéral gauche',
  'Latéral droit',
  'Milieu défensif',
  'Milieu central',
  'Milieu offensif',
  'Ailier gauche',
  'Ailier droit',
  'Attaquant',
] as const

function callRpc(fn: string, args: Record<string, unknown> = {}) {
  return (supabase.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>).call(
    supabase,
    fn,
    args,
  )
}

/** Libellé français du statut de convocation d'un joueur. */
export function lineupStatusLabel(status: string | null | undefined): string {
  if (status === 'sub') return 'Remplaçant'
  if (status === 'invited') return 'Invité'
  if (status === 'confirmed') return 'Confirmé'
  if (status === 'declined') return 'Absent'
  return 'Titulaire'
}

/** Synthèse rapide de l'avancement du check-in pré-match (tenues + ballons). */
export function checkinSummary(rows: Pick<MatchCheckinRow, 'kind' | 'side'>[]): {
  playersA: number
  playersB: number
  balls: number
} {
  let playersA = 0
  let playersB = 0
  let balls = 0
  for (const r of rows) {
    if (r.kind === 'ball') balls += 1
    else if (r.side === 'B') playersB += 1
    else playersA += 1
  }
  return { playersA, playersB, balls }
}

/** Envoie une demande de changement de poste / numéro de maillot au manager ou capitaine. */
export async function requestMemberProfileChange(params: {
  teamId: string
  position?: string
  shirtNumber?: number | null
  note?: string
}): Promise<{ error: string | null }> {
  const { error } = await callRpc('request_member_profile_change', {
    p_team: params.teamId,
    p_position: params.position?.trim() || null,
    p_shirt_number: params.shirtNumber ?? null,
    p_note: params.note?.trim() || null,
  })
  return { error: error ? error.message : null }
}

/** Liste les demandes de changement de poste / numéro en attente ou récentes. */
export async function listTeamChangeRequests(teamId: string): Promise<TeamChangeRequestRow[]> {
  const sb = supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> }
  const { data } = await sb.from('team_member_change_requests')
    .select('id, team_id, profile_id, requested_position, requested_shirt_number, note, status, created_at')
    .eq('team_id', teamId)
    .order('created_at', { ascending: false })
    .limit(30)
  return (data ?? []) as unknown as TeamChangeRequestRow[]
}

/** Approuve ou refuse une demande de changement de poste / numéro. */
export async function decideMemberProfileChange(id: string, approve: boolean): Promise<{ error: string | null }> {
  const { error } = await callRpc('decide_member_profile_change', { p_id: id, p_approve: approve })
  return { error: error ? error.message : null }
}

/** Charge les joueurs convoqués et les check-ins visuels (avec URLs signées privées) d'un match. */
export async function loadMatchPrep(matchId: string, teamAId?: string, teamBId?: string): Promise<{
  lineups: ConvokedLineupRow[]
  checkins: MatchCheckinRow[]
}> {
  const sb = supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> }
  const [{ data: rawLineups }, { data: rawCheckins }] = await Promise.all([
    sb.from('match_lineups')
      .select('id, match_id, match_team_id, profile_id, guest_name, shirt_number, role, lineup_status')
      .eq('match_id', matchId),
    sb.from('match_checkins')
      .select('id, match_id, kind, lineup_id, profile_id, side, label, shirt_number, jersey_color, photo_path, captured_by, created_at')
      .eq('match_id', matchId)
      .order('created_at', { ascending: false }),
  ])

  const lineups: ConvokedLineupRow[] = ((rawLineups ?? []) as unknown as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    match_id: String(row.match_id),
    match_team_id: String(row.match_team_id),
    side: teamBId && row.match_team_id === teamBId ? 'B' : teamAId && row.match_team_id === teamAId ? 'A' : 'A',
    profile_id: (row.profile_id as string | null) ?? null,
    guest_name: (row.guest_name as string | null) ?? null,
    shirt_number: typeof row.shirt_number === 'number' ? row.shirt_number : null,
    role: (row.role as string | null) ?? null,
    lineup_status: ((row.lineup_status as LineupStatus | undefined) ?? 'starter'),
  }))

  const baseCheckins: MatchCheckinRow[] = ((rawCheckins ?? []) as unknown as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    match_id: String(row.match_id),
    kind: (row.kind === 'ball' ? 'ball' : 'player_kit') as CheckinKind,
    lineup_id: (row.lineup_id as string | null) ?? null,
    profile_id: (row.profile_id as string | null) ?? null,
    side: row.side === 'A' ? 'A' : row.side === 'B' ? 'B' : null,
    label: String(row.label ?? ''),
    shirt_number: typeof row.shirt_number === 'number' ? row.shirt_number : null,
    jersey_color: (row.jersey_color as string | null) ?? null,
    photo_path: (row.photo_path as string | null) ?? null,
    photo_url: null as string | null,
    captured_by: (row.captured_by as string | null) ?? null,
    created_at: String(row.created_at ?? ''),
  }))

  const checkins = await Promise.all(
    baseCheckins.map(async (item) => {
      if (!item.photo_path) return item
      const { data } = await supabase.storage.from('match-checkins').createSignedUrl(item.photo_path, 3600)
      return { ...item, photo_url: data?.signedUrl ?? null }
    }),
  )

  return { lineups, checkins }
}

/** Convoque un joueur (titulaire ou remplaçant) sur un camp du match. */
export async function convokeMatchPlayer(params: {
  matchId: string
  side: 'A' | 'B'
  name: string
  profileId?: string | null
  shirtNumber?: number | null
  status?: LineupStatus
  role?: string | null
}): Promise<{ error: string | null }> {
  const { error } = await callRpc('convoke_match_player', {
    p_match: params.matchId,
    p_side: params.side,
    p_name: params.name.trim(),
    p_profile: params.profileId ?? null,
    p_shirt_number: params.shirtNumber ?? null,
    p_status: params.status ?? 'starter',
    p_role: params.role?.trim() || null,
  })
  return { error: error ? error.message : null }
}

/** Met à jour le camp (A/B) ou le statut (titulaire/remplaçant) d'un joueur convoqué. */
export async function updateLineupSlot(
  lineupId: string,
  patch: { match_team_id?: string; lineup_status?: LineupStatus; shirt_number?: number | null },
): Promise<{ error: string | null }> {
  const sb = supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> }
  const { error } = await sb.from('match_lineups').update(patch as never).eq('id', lineupId)
  return { error: error ? error.message : null }
}

/** Retire un joueur convoqué de la feuille de match. */
export async function removeLineupPlayer(lineupId: string): Promise<{ error: string | null }> {
  const { error } = await supabase.from('match_lineups').delete().eq('id', lineupId)
  return { error: error ? error.message : null }
}

/**
 * Enregistre un check-in visuel pré-match (photo tenue/dossard joueur ou photo ballon)
 * dans le bucket privé `match-checkins` (zéro reconnaissance faciale).
 */
export async function saveMatchCheckin(params: {
  matchId: string
  kind: CheckinKind
  side?: 'A' | 'B' | null
  label: string
  shirtNumber?: number | null
  jerseyColor?: string | null
  lineupId?: string | null
  profileId?: string | null
  capturedBy: string
  file?: File | null
}): Promise<{ error: string | null }> {
  let photoPath: string | null = null
  if (params.file) {
    if (params.file.size > 5 * 1024 * 1024) {
      return { error: 'La photo doit faire moins de 5 Mo.' }
    }
    const ext = params.file.name.split('.').pop()?.toLowerCase().match(/^(png|jpg|jpeg|webp)$/)?.[0] ?? 'jpg'
    photoPath = `${params.matchId}/${params.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`
    const { error: upErr } = await supabase.storage
      .from('match-checkins')
      .upload(photoPath, params.file, { upsert: false, contentType: params.file.type || 'image/jpeg' })
    if (upErr) return { error: upErr.message }
  }

  const sb = supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> }
  const { error } = await sb.from('match_checkins').insert({
    match_id: params.matchId,
    kind: params.kind,
    lineup_id: params.lineupId ?? null,
    profile_id: params.profileId ?? null,
    side: params.kind === 'ball' ? null : (params.side ?? 'A'),
    label: params.label.trim(),
    shirt_number: params.kind === 'ball' ? null : (params.shirtNumber ?? null),
    jersey_color: params.jerseyColor ?? null,
    photo_path: photoPath,
    captured_by: params.capturedBy,
  } as never)
  return { error: error ? error.message : null }
}

/** Supprime un check-in visuel et sa photo privée associée. */
export async function deleteMatchCheckin(id: string, photoPath: string | null): Promise<{ error: string | null }> {
  const sb = supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> }
  const { error } = await sb.from('match_checkins').delete().eq('id', id)
  if (error) return { error: error.message }
  if (photoPath) {
    await supabase.storage.from('match-checkins').remove([photoPath]).catch(() => undefined)
  }
  return { error: null }
}
