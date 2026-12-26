/**
 * Écosystème (lot 6D, migration 0035) : demandes d'adhésion, invitations dans l'app,
 * annuaires, désignations d'arbitres et suivi d'équipes. Chaque fonction renvoie un
 * message d'erreur en français (ou null) plutôt que de lever : l'écran l'affiche.
 */
import { supabase } from '../lib/supabase'

export type JoinKind = 'team' | 'org' | 'competition_team' | 'competition_referee'
export type InviteKind = 'team' | 'org' | 'competition_referee'

export interface InboxInvitation {
  id: string
  kind: InviteKind
  target_id: string
  role: string
  scope_name: string | null
  message: string | null
  invited_by: string | null
  created_at: string
}

export interface MyRequest {
  id: string
  kind: JoinKind
  target_id: string
  status: 'pending' | 'accepted' | 'declined' | 'cancelled'
  scope_name: string | null
  reason: string | null
  created_at: string
}

export interface RequestToReview {
  id: string
  kind: JoinKind
  target_id: string
  scope_name: string | null
  message: string | null
  team_name: string | null
  requester: { id: string; name: string | null; city: string | null; position: string | null; referee_level: string | null; minor: boolean }
  created_at: string
}

export interface Inbox {
  invitations: InboxInvitation[]
  my_requests: MyRequest[]
  to_review: RequestToReview[]
}

export interface DirectoryTeam {
  id: string
  name: string
  kind: string
  club: string | null
  city: string | null
  members: number
  is_member: boolean
  follows: boolean
}

export interface DirectoryCompetition {
  id: string
  name: string
  season: string | null
  format: string | null
  organizer: string | null
  teams: number
}

export interface DirectoryReferee {
  id: string
  name: string | null
  city: string | null
  level: string | null
}

export interface Designation {
  match_id: string
  status: 'proposed' | 'accepted' | 'declined'
  kickoff_at: string | null
  home: string | null
  away: string | null
  competition: string | null
}

/** Libellé de ce que la demande vise, pour les listes. */
export const JOIN_KIND_LABEL: Record<JoinKind, string> = {
  team: 'Équipe',
  org: 'Club',
  competition_team: 'Inscription en compétition',
  competition_referee: 'Arbitrage',
}

/** Statut lisible d'une demande. */
export const REQUEST_STATUS_LABEL: Record<MyRequest['status'], string> = {
  pending: 'En attente',
  accepted: 'Acceptée',
  declined: 'Refusée',
  cancelled: 'Annulée',
}

const EMPTY_INBOX: Inbox = { invitations: [], my_requests: [], to_review: [] }

/** Message d'erreur lisible (les RPC renvoient déjà des messages en français). */
function message(error: { message?: string; code?: string } | null): string | null {
  if (!error) return null
  if (error.code === '23505') return 'Une demande est déjà en attente.'
  return error.message ?? 'Action impossible pour le moment.'
}

/** Normalise la réponse de my_inbox (champs absents = listes vides). */
export function normalizeInbox(raw: unknown): Inbox {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Inbox>
  return {
    invitations: Array.isArray(r.invitations) ? r.invitations : [],
    my_requests: Array.isArray(r.my_requests) ? r.my_requests : [],
    to_review: Array.isArray(r.to_review) ? r.to_review : [],
  }
}

/** Nombre d'éléments qui attendent une action de l'utilisateur (pastille du menu). */
export function inboxBadge(inbox: Inbox): number {
  return inbox.invitations.length + inbox.to_review.length
}

/** Boîte de réception de l'utilisateur connecté. */
export async function fetchInbox(): Promise<Inbox> {
  const { data, error } = await supabase.rpc('my_inbox')
  if (error) return EMPTY_INBOX
  return normalizeInbox(data)
}

export async function requestJoin(kind: JoinKind, targetId: string, msg?: string, teamId?: string): Promise<string | null> {
  const { error } = await supabase.rpc('request_join', {
    p_kind: kind, p_target: targetId, p_message: msg ?? null, p_team: teamId ?? null,
  })
  return message(error)
}

/** Rejoindre une équipe avec son code ; renvoie le nom de l'équipe ou une erreur. */
export async function requestJoinByCode(code: string, msg?: string): Promise<{ teamName?: string; error: string | null }> {
  const { data, error } = await supabase.rpc('request_join_by_code', { p_code: code.trim().toUpperCase(), p_message: msg ?? null })
  if (error) return { error: message(error) }
  return { teamName: (data as { team_name?: string } | null)?.team_name, error: null }
}

export async function decideJoinRequest(id: string, accept: boolean, reason?: string): Promise<string | null> {
  const { error } = await supabase.rpc('decide_join_request', { p_id: id, p_accept: accept, p_reason: reason ?? null })
  return message(error)
}

export async function cancelJoinRequest(id: string): Promise<string | null> {
  const { error } = await supabase.rpc('cancel_join_request', { p_id: id })
  return message(error)
}

/** Invite par @pseudo, e-mail ou numéro ; `found` = un compte existe déjà. */
export async function inviteToScope(
  kind: InviteKind,
  targetId: string,
  identifier: string,
  role = 'member',
  msg?: string,
  options?: { position?: string; shirtNumber?: number | null },
): Promise<{ found: boolean; error: string | null }> {
  const rpc = supabase.rpc as unknown as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message?: string; code?: string } | null }>
  const { data, error } = await rpc('invite_to_scope', {
    p_kind: kind,
    p_target: targetId,
    p_identifier: identifier,
    p_role: role,
    p_message: msg ?? null,
    p_position: options?.position?.trim() || null,
    p_shirt_number: options?.shirtNumber ?? null,
  })
  if (error) return { found: false, error: message(error) }
  return { found: Boolean((data as { found?: boolean } | null)?.found), error: null }
}

export async function respondInvitation(id: string, accept: boolean): Promise<string | null> {
  const { error } = await supabase.rpc('respond_invitation', { p_id: id, p_accept: accept })
  return message(error)
}

export async function searchTeams(query: string): Promise<DirectoryTeam[]> {
  const { data } = await supabase.rpc('directory_teams', { p_query: query || null, p_limit: 30 })
  return (data ?? []) as DirectoryTeam[]
}

export async function searchCompetitions(query: string): Promise<DirectoryCompetition[]> {
  const { data } = await supabase.rpc('directory_competitions', { p_query: query || null, p_limit: 30 })
  return (data ?? []) as DirectoryCompetition[]
}

export async function searchReferees(query: string): Promise<DirectoryReferee[]> {
  const { data } = await supabase.rpc('directory_referees', { p_query: query || null, p_limit: 30 })
  return (data ?? []) as DirectoryReferee[]
}

export async function followTeam(profileId: string, teamId: string, follow: boolean): Promise<string | null> {
  const { error } = follow
    ? await supabase.from('team_follows').insert({ profile_id: profileId, team_id: teamId })
    : await supabase.from('team_follows').delete().eq('profile_id', profileId).eq('team_id', teamId)
  return error && error.code !== '23505' ? error.message : null
}

export async function designateReferee(matchId: string, profileId: string): Promise<string | null> {
  const { error } = await supabase.rpc('designate_referee', { p_match: matchId, p_profile: profileId })
  return message(error)
}

export async function respondDesignation(matchId: string, accept: boolean): Promise<string | null> {
  const { error } = await supabase.rpc('respond_designation', { p_match: matchId, p_accept: accept })
  return message(error)
}

export async function fetchDesignations(): Promise<Designation[]> {
  const { data } = await supabase.rpc('my_designations')
  return (data ?? []) as Designation[]
}

// ---------- Lot 0037 : accord parental, recruteurs ----------

export interface GuardianReview {
  id: string
  kind: JoinKind
  scope_name: string | null
  child: string | null
  created_at: string
}

export interface ContactsBox {
  received: { id: string; status: 'pending' | 'accepted' | 'declined'; message: string; recruiter: string | null; recruiter_city: string | null; created_at: string }[]
  sent: { id: string; status: 'pending' | 'accepted' | 'declined'; player: string | null; phone: string | null; created_at: string }[]
}

/** Demandes d'un enfant à approuver comme représentant légal. */
export async function fetchGuardianReviews(): Promise<GuardianReview[]> {
  const { data } = await supabase.rpc('my_guardian_reviews')
  return Array.isArray(data) ? (data as GuardianReview[]) : []
}

export async function guardianDecide(id: string, accept: boolean): Promise<string | null> {
  const { error } = await supabase.rpc('guardian_decide', { p_id: id, p_accept: accept })
  return message(error)
}

export async function fetchContacts(): Promise<ContactsBox> {
  const { data } = await supabase.rpc('my_contacts')
  const r = (data ?? {}) as Partial<ContactsBox>
  return { received: Array.isArray(r.received) ? r.received : [], sent: Array.isArray(r.sent) ? r.sent : [] }
}

/** Demande de contact d'un recruteur (joueur majeur, profil ouvert ; tracée, 20 par jour). */
export async function requestContact(playerId: string, msg: string): Promise<string | null> {
  if (msg.trim().length < 10) return 'Présente-toi en quelques mots (10 caractères au moins).'
  const { error } = await supabase.rpc('request_contact', { p_player: playerId, p_message: msg.trim() })
  return message(error)
}

export async function respondContact(id: string, accept: boolean): Promise<string | null> {
  const { error } = await supabase.rpc('respond_contact', { p_id: id, p_accept: accept })
  return message(error)
}

export async function listFavorites(recruiterId: string): Promise<Set<string>> {
  const { data } = await supabase.from('recruiter_favorites').select('player_id').eq('recruiter_id', recruiterId)
  return new Set(((data ?? []) as { player_id: string }[]).map((r) => r.player_id))
}

export async function setFavorite(recruiterId: string, playerId: string, on: boolean): Promise<string | null> {
  const { error } = on
    ? await supabase.from('recruiter_favorites').insert({ recruiter_id: recruiterId, player_id: playerId })
    : await supabase.from('recruiter_favorites').delete().eq('recruiter_id', recruiterId).eq('player_id', playerId)
  return error && error.code !== '23505' ? error.message : null
}
