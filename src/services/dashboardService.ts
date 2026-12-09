/**
 * Données des tableaux de bord par espace (lots 6E à 6H) : derniers matchs, équipes gérées
 * (avec leur code d'adhésion), équipes suivies, compétitions organisées. Requêtes courtes,
 * RLS côté serveur : chaque utilisateur ne reçoit que ce qu'il a le droit de voir.
 */
import { supabase } from '../lib/supabase'

export interface MatchCard {
  id: string
  status: string
  kickoff_at: string | null
  created_at: string
  score_a: number
  score_b: number
  home: string
  away: string
}

export interface ManagedTeam {
  id: string
  name: string
  join_code: string
  roles: string[]
  members: number
}

export interface CompetitionCard {
  id: string
  name: string
  season: string | null
  role: string
}

/** Statut de match lisible et sa tonalité (tokens du thème). */
export const MATCH_STATUS: Record<string, { label: string; tone: string }> = {
  draft: { label: 'Brouillon', tone: 'bg-ink/10 text-ink/70' },
  recording: { label: 'Captation', tone: 'bg-warn/15 text-warn' },
  uploaded: { label: 'Vidéo prête', tone: 'bg-info/15 text-info' },
  processing: { label: 'Analyse en cours', tone: 'bg-warn/15 text-warn' },
  ready: { label: 'Analysé', tone: 'bg-ok/15 text-ok' },
  failed: { label: 'À relancer', tone: 'bg-bad/15 text-bad' },
  archived: { label: 'Archivé', tone: 'bg-ink/10 text-ink/60' },
}

/** Rattache les libellés d'équipes (côtés A/B) aux matchs. */
async function withTeams(rows: Omit<MatchCard, 'home' | 'away'>[]): Promise<MatchCard[]> {
  if (!rows.length) return []
  const { data } = await supabase.from('match_teams').select('match_id, side, label').in('match_id', rows.map((r) => r.id))
  const teams = (data ?? []) as { match_id: string; side: string; label: string }[]
  const label = (id: string, side: string) => teams.find((t) => t.match_id === id && t.side === side)?.label ?? (side === 'A' ? 'Équipe A' : 'Équipe B')
  return rows.map((r) => ({ ...r, home: label(r.id, 'A'), away: label(r.id, 'B') }))
}

/** Derniers matchs visibles par l'utilisateur (les siens, ceux de ses équipes). */
export async function recentMatches(limit = 5): Promise<MatchCard[]> {
  const { data } = await supabase
    .from('matches')
    .select('id, status, kickoff_at, created_at, score_a, score_b')
    .is('deleted_at', null)
    .neq('status', 'cancelled')
    .order('created_at', { ascending: false })
    .limit(limit)
  return withTeams((data ?? []) as Omit<MatchCard, 'home' | 'away'>[])
}

/** Équipes dont l'utilisateur est membre, avec ses rôles et le code d'adhésion. */
export async function myTeams(profileId: string): Promise<ManagedTeam[]> {
  const { data: rows } = await supabase
    .from('team_members')
    .select('team_id, roles')
    .eq('profile_id', profileId)
    .eq('status', 'active')
  const memberships = (rows ?? []) as { team_id: string; roles: string[] | null }[]
  if (!memberships.length) return []
  const ids = memberships.map((m) => m.team_id)
  const [{ data: teams }, { data: counts }] = await Promise.all([
    supabase.from('teams').select('id, name, join_code').in('id', ids).is('deleted_at', null).order('name'),
    supabase.from('team_members').select('team_id').in('team_id', ids).eq('status', 'active'),
  ])
  const n = (id: string) => ((counts ?? []) as { team_id: string }[]).filter((c) => c.team_id === id).length
  return ((teams ?? []) as { id: string; name: string; join_code: string }[]).map((t) => ({
    ...t,
    roles: memberships.find((m) => m.team_id === t.id)?.roles ?? [],
    members: n(t.id),
  }))
}

/** Vrai si l'utilisateur peut gérer l'équipe (manager ou capitaine) : il voit et partage le code. */
export function canManageTeam(t: ManagedTeam): boolean {
  return t.roles.includes('manager') || t.roles.includes('captain')
}

/** Équipes suivies (parents, supporters). */
export async function followedTeams(profileId: string): Promise<{ id: string; name: string }[]> {
  const { data } = await supabase.from('team_follows').select('team_id').eq('profile_id', profileId)
  const ids = ((data ?? []) as { team_id: string }[]).map((r) => r.team_id)
  if (!ids.length) return []
  const { data: teams } = await supabase.from('teams').select('id, name').in('id', ids).order('name')
  return (teams ?? []) as { id: string; name: string }[]
}

/** Compétitions où l'utilisateur a un rôle d'organisation. */
export async function myCompetitions(profileId: string): Promise<CompetitionCard[]> {
  const { data } = await supabase
    .from('competition_staff')
    .select('competition_id, role')
    .eq('profile_id', profileId)
    .in('role', ['organizer', 'admin'])
  const staff = (data ?? []) as { competition_id: string; role: string }[]
  if (!staff.length) return []
  const { data: comps } = await supabase
    .from('competitions')
    .select('id, name, season')
    .in('id', staff.map((s) => s.competition_id))
    .is('deleted_at', null)
  return ((comps ?? []) as { id: string; name: string; season: string | null }[]).map((c) => ({
    ...c,
    role: staff.find((s) => s.competition_id === c.id)?.role ?? 'organizer',
  }))
}

/** Message d'invitation à partager (WhatsApp) avec le code d'équipe. */
export function teamInviteText(teamName: string, code: string, origin: string): string {
  return `Rejoins ${teamName} sur SUNU MATCH : ouvre ${origin}/demandes?onglet=rejoindre et saisis le code ${code}.`
}
