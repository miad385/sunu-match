import { supabase } from '../lib/supabase'

/** Statuts d'inscription d'une équipe (table competition_teams). */
export type RegistrationStatus = 'registered' | 'confirmed' | 'withdrawn' | 'disqualified'

export const REGISTRATION_LABEL: Record<RegistrationStatus, string> = {
  registered: 'Inscrite (à confirmer)',
  confirmed: 'Confirmée',
  withdrawn: 'Retirée',
  disqualified: 'Disqualifiée',
}

export interface FixtureRow {
  id: string
  round: number | null
  kickoff_at: string | null
  status: string
  home: string
  away: string
  /** Équipes engagées (coupe : désigner le qualifié d'un nul). */
  home_id: string | null
  away_id: string | null
  score_a: number
  score_b: number
}

/** Nombre de matchs qu'un calendrier produira (affiché avant la génération). */
export function expectedFixtureCount(kind: string, teams: number, doubleRound: boolean): number {
  if (teams < 2) return 0
  if (kind === 'cup') return Math.floor(teams / 2)
  const single = (teams * (teams - 1)) / 2
  return doubleRound ? single * 2 : single
}

/** Regroupe les matchs par journée (null = à programmer) dans l'ordre. */
export function groupByRound(rows: FixtureRow[]): [number | null, FixtureRow[]][] {
  const map = new Map<number | null, FixtureRow[]>()
  for (const row of rows) {
    const key = row.round ?? null
    map.set(key, [...(map.get(key) ?? []), row])
  }
  return [...map.entries()].sort(([a], [b]) => (a ?? 9999) - (b ?? 9999))
}

/** Droit de piloter la compétition (organisateur, admin, super admin). */
export async function canManageCompetition(compId: string): Promise<boolean> {
  const { data } = await supabase.rpc('can_manage_competition', { p_comp: compId })
  return Boolean(data)
}

/** Équipes dont l'utilisateur fait partie (pour les inscrire). */
export async function listMyTeams(profileId: string): Promise<{ id: string; name: string }[]> {
  const { data: memberships } = await supabase.from('team_members').select('team_id').eq('profile_id', profileId)
  const ids = [...new Set((memberships ?? []).map((m) => (m as { team_id: string }).team_id))]
  if (!ids.length) return []
  const { data } = await supabase.from('teams').select('id, name').in('id', ids).is('deleted_at', null).order('name')
  return (data ?? []) as { id: string; name: string }[]
}

/** Crée une équipe (l'utilisateur en devient manager) puis l'inscrit. */
export async function createAndRegisterTeam(compId: string, name: string): Promise<string | null> {
  const { data: teamId, error } = await supabase.rpc('create_space', {
    p_kind: 'team', p_name: name.trim(), p_subkind: 'fixed',
  })
  if (error || !teamId) return error?.message ?? 'Création de l’équipe impossible.'
  return registerTeam(compId, String(teamId))
}

/** Inscrit une équipe existante (RLS : organisateur ou manager/capitaine de l'équipe). */
export async function registerTeam(compId: string, teamId: string): Promise<string | null> {
  const { error } = await supabase.from('competition_teams').insert({ competition_id: compId, team_id: teamId })
  if (!error) return null
  if (error.code === '23505') return 'Cette équipe est déjà inscrite.'
  return error.message
}

/** Change le statut d'inscription (organisateur, admin ou commissaire). */
export async function setRegistrationStatus(compId: string, teamId: string, status: RegistrationStatus) {
  const { error } = await supabase.from('competition_teams')
    .update({ status }).eq('competition_id', compId).eq('team_id', teamId)
  return error?.message ?? null
}

/** Génère le calendrier côté serveur ; renvoie le nombre de matchs créés. */
export async function generateFixtures(opts: {
  compId: string
  doubleRound: boolean
  firstKickoff: string | null
  daysBetween: number
}): Promise<{ count: number | null; error: string | null }> {
  const { data, error } = await supabase.rpc('competition_generate_fixtures', {
    p_comp: opts.compId,
    p_double_round: opts.doubleRound,
    p_first_kickoff: opts.firstKickoff,
    p_days_between: opts.daysBetween,
  })
  return { count: error ? null : Number(data), error: error?.message ?? null }
}

/** Efface un calendrier encore vierge (aucun match commencé). */
export async function resetFixtures(compId: string) {
  const { data, error } = await supabase.rpc('competition_reset_fixtures', { p_comp: compId })
  return { count: error ? null : Number(data), error: error?.message ?? null }
}

/** Calendrier de la compétition avec les noms d'équipes et la journée. */
export async function listFixtures(compId: string): Promise<FixtureRow[]> {
  const { data: matches } = await supabase
    .from('matches')
    .select('id, kickoff_at, status, score_a, score_b, competition_round')
    .eq('competition_id', compId)
    .is('deleted_at', null)
    .order('competition_round', { ascending: true, nullsFirst: false })
    .order('kickoff_at', { ascending: true })
  const rows = (matches ?? []) as {
    id: string; kickoff_at: string | null; status: string; score_a: number; score_b: number; competition_round: number | null
  }[]
  if (!rows.length) return []
  const { data: sides } = await supabase.from('match_teams').select('match_id, side, label, team_id').in('match_id', rows.map((r) => r.id))
  const label = new Map<string, string>()
  const team = new Map<string, string | null>()
  for (const s of (sides ?? []) as { match_id: string; side: string; label: string; team_id: string | null }[]) {
    label.set(`${s.match_id}:${s.side}`, s.label)
    team.set(`${s.match_id}:${s.side}`, s.team_id)
  }
  return rows.map((r) => ({
    id: r.id,
    round: r.competition_round,
    kickoff_at: r.kickoff_at,
    status: r.status,
    score_a: r.score_a,
    score_b: r.score_b,
    home: label.get(`${r.id}:A`) ?? 'Équipe A',
    away: label.get(`${r.id}:B`) ?? 'Équipe B',
    home_id: team.get(`${r.id}:A`) ?? null,
    away_id: team.get(`${r.id}:B`) ?? null,
  }))
}

/** État d'une coupe (Lot 5E, migration 0032) : tour courant, matchs à finir, nuls à départager. */
export interface CupState {
  round: number
  pending: number
  ties: string[]
  alive: string[]
  champion: string | null
}

/** Lit l'état de la coupe ; null si la fonction serveur n'est pas encore déployée. */
export async function cupState(compId: string): Promise<CupState | null> {
  const { data, error } = await supabase.rpc('competition_cup_state', { p_comp: compId })
  if (error || !data) return null
  const d = data as Partial<CupState>
  return {
    round: Number(d.round ?? 0),
    pending: Number(d.pending ?? 0),
    ties: Array.isArray(d.ties) ? d.ties.map(String) : [],
    alive: Array.isArray(d.alive) ? d.alive.map(String) : [],
    champion: d.champion ? String(d.champion) : null,
  }
}

/** Désigne le qualifié d'un match nul de coupe (tirs au but). */
export async function setCupQualifier(matchId: string, teamId: string): Promise<string | null> {
  const { error } = await supabase.rpc('competition_cup_set_qualifier', { p_match: matchId, p_team: teamId })
  return error?.message ?? null
}

/** Tire au sort le tour suivant de la coupe ; renvoie le nombre de matchs créés. */
export async function nextCupRound(compId: string, kickoff: string | null) {
  const { data, error } = await supabase.rpc('competition_cup_next_round', { p_comp: compId, p_kickoff: kickoff })
  return { count: error ? null : Number(data), error: error?.message ?? null }
}
