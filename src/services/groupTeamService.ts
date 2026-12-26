import { supabase } from '../lib/supabase'
import { normalizeHexColor } from './clubScoutService'

export type TeamKind = 'adhoc' | 'fixed'

export interface ExternalOpponent {
  id: string
  owner_team_id: string
  name: string
  city: string | null
  primary_color: string
  logo_url: string | null
  linked_team_id: string | null
  invite_email: string | null
}

export interface OpponentHistoryRow {
  opp_key: string
  external_opponent_id: string | null
  opp_team_id: string | null
  name: string
  logo_url: string | null
  color: string
  on_platform: boolean
  played: number
  wins: number
  draws: number
  losses: number
  goals_for: number
  goals_against: number
  last_match_at: string | null
}

export const TEAM_ROLE_OPTIONS = [
  { id: 'manager', label: 'Manager / Co-admin' },
  { id: 'captain', label: 'Capitaine' },
  { id: 'coach', label: 'Coach' },
  { id: 'staff', label: 'Staff' },
  { id: 'camera', label: 'Filmeur' },
] as const

function callRpc(fn: string, args: Record<string, unknown> = {}) {
  return (supabase.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>).call(
    supabase,
    fn,
    args,
  )
}

/** Retourne le libellé produit d'un type d'équipe ('adhoc' = Groupe, 'fixed' = Équipe fixe). */
export function teamKindLabel(kind: string | null | undefined): string {
  return kind === 'adhoc' ? 'Groupe (équipes variables par match)' : 'Équipe fixe'
}

/**
 * Règle de gouvernance : un membre peut gérer le groupe/l'équipe s'il est créateur,
 * manager/coach, ou capitaine lorsqu'aucun manager actif n'est désigné.
 */
export function canManageTeamLocally(
  myRoles: string[],
  hasAnyManager: boolean,
  isCreator: boolean,
): boolean {
  if (isCreator) return true
  if (myRoles.includes('manager') || myRoles.includes('coach')) return true
  return myRoles.includes('captain') && !hasAnyManager
}

/**
 * Extrait des coordonnées GPS (lat, lon) depuis une URL Google Maps ou une saisie "lat, lon".
 * Retourne null si le lien est raccourci (maps.app.goo.gl) ou sans coordonnées explicites.
 */
export function parseGoogleMapsCoords(input: string): { lat: number; lon: number } | null {
  const raw = input.trim()
  if (!raw) return null
  // Format "!3d14.7133068!4d-17.462186" (coordonnée exacte du pin)
  const bang = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(raw)
  if (bang) {
    const lat = Number(bang[1])
    const lon = Number(bang[2])
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) return { lat, lon }
  }
  // Format "@14.713312,-17.4647663" ou "q=14.7133,-17.4621" ou "14.7133, -17.4621"
  const atOrQuery = /(?:@|[?&](?:q|ll)=|^)\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/.exec(raw)
  if (atOrQuery) {
    const lat = Number(atOrQuery[1])
    const lon = Number(atOrQuery[2])
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) return { lat, lon }
  }
  return null
}

/** Téléverse un logo (groupe/équipe) dans le bucket public `team-logos`. */
export async function uploadTeamLogo(userId: string, teamId: string, file: File): Promise<{ url: string | null; error: string | null }> {
  if (file.size > 2 * 1024 * 1024) {
    return { url: null, error: 'Le logo doit faire moins de 2 Mo.' }
  }
  const ext = file.name.split('.').pop()?.toLowerCase().match(/^(png|jpg|jpeg|webp|svg)$/)?.[0] ?? 'png'
  const path = `${userId}/${teamId}-${Date.now()}.${ext}`
  const { error } = await supabase.storage.from('team-logos').upload(path, file, { upsert: true, contentType: file.type || undefined })
  if (error) return { url: null, error: error.message }
  const { data } = supabase.storage.from('team-logos').getPublicUrl(path)
  return { url: data.publicUrl, error: null }
}

/** Téléverse une photo panoramique optionnelle de terrain dans le bucket `venue-photos`. */
export async function uploadVenuePhoto(userId: string, venueId: string, file: File): Promise<{ url: string | null; error: string | null }> {
  if (file.size > 5 * 1024 * 1024) {
    return { url: null, error: 'La photo panoramique doit faire moins de 5 Mo.' }
  }
  const ext = file.name.split('.').pop()?.toLowerCase().match(/^(png|jpg|jpeg|webp)$/)?.[0] ?? 'jpg'
  const path = `${userId}/${venueId}-${Date.now()}.${ext}`
  const { error } = await supabase.storage.from('venue-photos').upload(path, file, { upsert: true, contentType: file.type || undefined })
  if (error) return { url: null, error: error.message }
  const { data } = supabase.storage.from('venue-photos').getPublicUrl(path)
  return { url: data.publicUrl, error: null }
}

/** Met à jour le nom, type (Groupe vs Équipe fixe), logo et couleurs. */
export async function updateTeamBranding(params: {
  teamId: string
  name?: string
  kind?: TeamKind
  logoUrl?: string | null
  colors?: { primary: string; secondary: string; gk: string }
}): Promise<{ error: string | null }> {
  const { error } = await callRpc('update_team_branding', {
    p_team: params.teamId,
    p_name: params.name ?? null,
    p_kind: params.kind ?? null,
    p_logo_url: params.logoUrl === undefined ? null : (params.logoUrl ?? ''),
    p_colors: params.colors ?? null,
  })
  return { error: error ? error.message : null }
}

/** Modifie les rôles (multi-rôles) d'un membre d'un groupe ou d'une équipe. */
export async function updateTeamMemberRoles(teamId: string, profileId: string, roles: string[]): Promise<{ error: string | null }> {
  const { error } = await callRpc('update_team_member_roles', {
    p_team: teamId,
    p_profile: profileId,
    p_roles: roles,
  })
  return { error: error ? error.message : null }
}

/** Liste les adversaires externes répertoriés pour une équipe fixe. */
export async function listExternalOpponents(ownerTeamId: string): Promise<ExternalOpponent[]> {
  const sb = supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> }
  const { data } = await sb.from('external_opponents')
    .select('id, owner_team_id, name, city, primary_color, logo_url, linked_team_id, invite_email')
    .eq('owner_team_id', ownerTeamId)
    .order('name')
  return (data ?? []) as unknown as ExternalOpponent[]
}

/** Ajoute un adversaire externe (nommé sans invitation ou avec e-mail d'invitation ultérieure). */
export async function createExternalOpponent(params: {
  ownerTeamId: string
  name: string
  city?: string
  primaryColor?: string
  inviteEmail?: string
  createdBy: string
}): Promise<{ opponent: ExternalOpponent | null; error: string | null }> {
  const sb = supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> }
  const { data, error } = await sb.from('external_opponents')
    .insert({
      owner_team_id: params.ownerTeamId,
      name: params.name.trim(),
      city: params.city?.trim() || null,
      primary_color: normalizeHexColor(params.primaryColor, '#3b82f6'),
      invite_email: params.inviteEmail?.trim() || null,
      created_by: params.createdBy,
    } as never)
    .select('id, owner_team_id, name, city, primary_color, logo_url, linked_team_id, invite_email')
    .single()
  if (error) return { opponent: null, error: error.message }
  return { opponent: data as unknown as ExternalOpponent, error: null }
}

/** Supprime un adversaire externe du carnet. */
export async function deleteExternalOpponent(id: string): Promise<{ error: string | null }> {
  const sb = supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> }
  const { error } = await sb.from('external_opponents').delete().eq('id', id)
  return { error: error ? error.message : null }
}

/** Charge l'historique des confrontations contre chaque adversaire (externe ou inscrit). */
export async function loadOpponentHistory(teamId: string): Promise<OpponentHistoryRow[]> {
  const { data, error } = await callRpc('opponent_history', { p_team: teamId })
  if (error || !Array.isArray(data)) return []
  return data as OpponentHistoryRow[]
}
