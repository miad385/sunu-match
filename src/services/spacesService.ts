/**
 * Données des rubriques Dirigeant de club, Arbitre et Parent / supporter.
 * Requêtes courtes ; la RLS du serveur limite à ce que chacun a le droit de voir.
 */
import { supabase } from '../lib/supabase'
import type { PlanId } from '../landing/pricing'

// ---------- Dirigeant de club ----------

export interface ClubOrg { id: string; name: string; city: string | null; role: string }
export interface ClubTeam { id: string; name: string; kind: string | null; members: number; matches30: number; lastMatch: string | null }
export interface ClubSubscription { plan: string; status: string; seats: number; renews_at: string | null }

/** Clubs que l'utilisateur dirige (propriétaire ou admin). */
export async function myClubs(profileId: string): Promise<ClubOrg[]> {
  const { data } = await supabase.from('org_members').select('org_id, role').eq('profile_id', profileId).in('role', ['owner', 'admin', 'manager'])
  const rows = (data ?? []) as { org_id: string; role: string }[]
  if (!rows.length) return []
  const { data: orgs } = await supabase.from('organizations').select('id, name, city').in('id', rows.map((r) => r.org_id))
  return ((orgs ?? []) as { id: string; name: string; city: string | null }[]).map((o) => ({ ...o, role: rows.find((r) => r.org_id === o.id)?.role ?? 'admin' }))
}

/** Équipes du club avec effectif et activité des 30 derniers jours. */
export async function clubTeams(orgId: string): Promise<ClubTeam[]> {
  const { data: t } = await supabase.from('teams').select('id, name, kind').eq('org_id', orgId).is('deleted_at', null).order('name')
  const teams = (t ?? []) as { id: string; name: string; kind: string | null }[]
  if (!teams.length) return []
  const ids = teams.map((x) => x.id)
  const since = new Date(Date.now() - 30 * 86400_000).toISOString()
  const [{ data: members }, { data: mt }] = await Promise.all([
    supabase.from('team_members').select('team_id').in('team_id', ids).eq('status', 'active'),
    supabase.from('match_teams').select('team_id, match_id').in('team_id', ids),
  ])
  const links = (mt ?? []) as { team_id: string; match_id: string }[]
  const { data: ms } = links.length
    ? await supabase.from('matches').select('id, kickoff_at, created_at').in('id', links.map((l) => l.match_id)).is('deleted_at', null).neq('status', 'cancelled')
    : { data: [] }
  const matches = (ms ?? []) as { id: string; kickoff_at: string | null; created_at: string }[]
  const at = (id: string) => { const m = matches.find((x) => x.id === id); return m ? (m.kickoff_at ?? m.created_at) : null }
  return teams.map((team) => {
    const dates = links.filter((l) => l.team_id === team.id).map((l) => at(l.match_id)).filter((d): d is string => Boolean(d)).sort()
    const past = dates.filter((d) => d <= new Date().toISOString())
    return {
      ...team,
      members: ((members ?? []) as { team_id: string }[]).filter((m) => m.team_id === team.id).length,
      matches30: dates.filter((d) => d >= since).length,
      lastMatch: past.length ? past[past.length - 1] : null,
    }
  })
}

export async function clubSubscription(orgId: string): Promise<ClubSubscription | null> {
  const { data } = await supabase.from('subscriptions').select('plan, status, seats, renews_at').eq('owner_org_id', orgId).order('renews_at', { ascending: false, nullsFirst: false }).limit(1)
  return ((data ?? []) as ClubSubscription[])[0] ?? null
}

/** Offre de la base → offre affichée sur la page des tarifs. */
export function planOf(dbPlan: string | null | undefined): PlanId {
  switch (dbPlan) {
    case 'club': return 'club'
    case 'team': return 'equipe'
    case 'competition':
    case 'pro': return 'ligue'
    case 'player': return 'pass'
    default: return 'decouverte'
  }
}

// ---------- Arbitre ----------

export interface RefMatch { match_id: string; kickoff_at: string | null; home: string | null; away: string | null; competition: string | null; yellow: number; red: number; fouls: number }

/** Matchs arbitrés (désignation acceptée, déjà joués) avec cartons et fautes relevés. */
export async function refereeHistory(profileId: string): Promise<RefMatch[]> {
  const { data: staff } = await supabase.from('match_staff').select('match_id, status').eq('profile_id', profileId).eq('role', 'referee')
  const ids = ((staff ?? []) as { match_id: string; status: string }[]).filter((s) => s.status === 'accepted').map((s) => s.match_id)
  if (!ids.length) return []
  const [{ data: ms }, { data: teams }, { data: ev }] = await Promise.all([
    supabase.from('matches').select('id, kickoff_at, created_at, competition_id').in('id', ids).is('deleted_at', null).lte('kickoff_at', new Date().toISOString()),
    supabase.from('match_teams').select('match_id, side, label').in('match_id', ids),
    supabase.from('events').select('match_id, type').in('match_id', ids).in('type', ['card_yellow', 'card_red', 'foul']),
  ])
  const matches = (ms ?? []) as { id: string; kickoff_at: string | null; created_at: string; competition_id: string | null }[]
  const compIds = [...new Set(matches.map((m) => m.competition_id).filter((c): c is string => Boolean(c)))]
  const { data: comps } = compIds.length ? await supabase.from('competitions').select('id, name').in('id', compIds) : { data: [] }
  const t = (teams ?? []) as { match_id: string; side: string; label: string }[]
  const e = (ev ?? []) as { match_id: string; type: string }[]
  return matches.map((m) => ({
    match_id: m.id,
    kickoff_at: m.kickoff_at ?? m.created_at,
    home: t.find((x) => x.match_id === m.id && x.side === 'A')?.label ?? null,
    away: t.find((x) => x.match_id === m.id && x.side === 'B')?.label ?? null,
    competition: ((comps ?? []) as { id: string; name: string }[]).find((c) => c.id === m.competition_id)?.name ?? null,
    yellow: e.filter((x) => x.match_id === m.id && x.type === 'card_yellow').length,
    red: e.filter((x) => x.match_id === m.id && x.type === 'card_red').length,
    fouls: e.filter((x) => x.match_id === m.id && x.type === 'foul').length,
  })).sort((a, b) => (b.kickoff_at ?? '').localeCompare(a.kickoff_at ?? ''))
}

/** Moyennes par match (cartons, fautes) pour le profil d'arbitre. */
export function refereeAverages(rows: RefMatch[]): { matches: number; yellow: number; red: number; fouls: number } {
  const n = rows.length
  if (!n) return { matches: 0, yellow: 0, red: 0, fouls: 0 }
  const sum = (k: 'yellow' | 'red' | 'fouls') => rows.reduce((s, r) => s + r[k], 0)
  const r1 = (v: number) => Math.round(v * 10) / 10
  return { matches: n, yellow: r1(sum('yellow') / n), red: r1(sum('red') / n), fouls: r1(sum('fouls') / n) }
}

// ---------- Parent / supporter ----------

export interface FollowedResult { team: string; match_id: string; kickoff_at: string | null; home: string; away: string; score_a: number; score_b: number; status: string; side: 'A' | 'B' }

/** Dernier match de chaque équipe suivie. */
export async function followedResults(profileId: string): Promise<FollowedResult[]> {
  const { data: f } = await supabase.from('team_follows').select('team_id').eq('profile_id', profileId)
  const teamIds = ((f ?? []) as { team_id: string }[]).map((x) => x.team_id)
  if (!teamIds.length) return []
  const [{ data: teams }, { data: mt }] = await Promise.all([
    supabase.from('teams').select('id, name').in('id', teamIds),
    supabase.from('match_teams').select('team_id, match_id, side').in('team_id', teamIds),
  ])
  const links = (mt ?? []) as { team_id: string; match_id: string; side: 'A' | 'B' }[]
  if (!links.length) return []
  const [{ data: ms }, { data: labels }] = await Promise.all([
    supabase.from('matches').select('id, kickoff_at, created_at, score_a, score_b, status').in('id', links.map((l) => l.match_id)).is('deleted_at', null).neq('status', 'cancelled'),
    supabase.from('match_teams').select('match_id, side, label').in('match_id', links.map((l) => l.match_id)),
  ])
  const matches = (ms ?? []) as { id: string; kickoff_at: string | null; created_at: string; score_a: number; score_b: number; status: string }[]
  const lab = (labels ?? []) as { match_id: string; side: string; label: string }[]
  const now = new Date().toISOString()
  const out: FollowedResult[] = []
  for (const team of (teams ?? []) as { id: string; name: string }[]) {
    const played = links.filter((l) => l.team_id === team.id)
      .map((l) => ({ l, m: matches.find((m) => m.id === l.match_id) }))
      .filter((x): x is { l: typeof x.l; m: NonNullable<typeof x.m> } => Boolean(x.m) && (x.m!.kickoff_at ?? x.m!.created_at) <= now)
      .sort((a, b) => (b.m.kickoff_at ?? b.m.created_at).localeCompare(a.m.kickoff_at ?? a.m.created_at))
    const last = played[0]
    if (!last) continue
    out.push({
      team: team.name, match_id: last.m.id, kickoff_at: last.m.kickoff_at ?? last.m.created_at, status: last.m.status,
      home: lab.find((x) => x.match_id === last.m.id && x.side === 'A')?.label ?? 'Équipe A',
      away: lab.find((x) => x.match_id === last.m.id && x.side === 'B')?.label ?? 'Équipe B',
      score_a: last.m.score_a, score_b: last.m.score_b, side: last.l.side,
    })
  }
  return out
}

/** Résultat vu depuis l'équipe suivie. */
export function outcome(r: Pick<FollowedResult, 'score_a' | 'score_b' | 'side'>): 'victoire' | 'nul' | 'défaite' {
  const mine = r.side === 'A' ? r.score_a : r.score_b
  const theirs = r.side === 'A' ? r.score_b : r.score_a
  return mine > theirs ? 'victoire' : mine < theirs ? 'défaite' : 'nul'
}

/** Enfants rattachés (représentant légal). */
export async function myChildren(profileId: string): Promise<{ id: string; name: string | null }[]> {
  const { data } = await supabase.from('profile_guardians').select('profile_id').eq('guardian_id', profileId)
  const ids = ((data ?? []) as { profile_id: string }[]).map((r) => r.profile_id)
  if (!ids.length) return []
  const { data: p } = await supabase.from('profiles').select('id, display_name').in('id', ids)
  return ((p ?? []) as { id: string; display_name: string | null }[]).map((x) => ({ id: x.id, name: x.display_name }))
}
