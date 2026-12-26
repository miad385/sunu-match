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
  checkin_at?: string | null
  created_at: string
  score_a: number
  score_b: number
  home: string
  away: string
}

export interface ManagedTeam {
  id: string
  name: string
  kind?: string
  logo_url?: string | null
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
    .select('id, status, kickoff_at, checkin_at, created_at, score_a, score_b')
    .is('deleted_at', null)
    .neq('status', 'cancelled')
    .order('created_at', { ascending: false })
    .limit(limit)
  return withTeams((data ?? []) as Omit<MatchCard, 'home' | 'away'>[])
}

/** Sépare proprement les matchs à venir (triés du plus proche au plus lointain) et les matchs joués. */
export function splitUpcomingAndPlayed(matches: MatchCard[], nowMs = Date.now()): {
  upcoming: MatchCard[]
  played: MatchCard[]
} {
  const upcoming: MatchCard[] = []
  const played: MatchCard[] = []
  for (const m of matches) {
    const kickMs = m.kickoff_at ? Date.parse(m.kickoff_at) : NaN
    const isFuture = m.status === 'draft' && Number.isFinite(kickMs) && kickMs > nowMs - 2 * 3600_000
    if (isFuture) upcoming.push(m)
    else played.push(m)
  }
  upcoming.sort((a, b) => (a.kickoff_at ?? '').localeCompare(b.kickoff_at ?? ''))
  played.sort((a, b) => (b.kickoff_at ?? b.created_at).localeCompare(a.kickoff_at ?? a.created_at))
  return { upcoming, played }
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
    supabase.from('teams').select('id, name, kind, logo_url, join_code').in('id', ids).is('deleted_at', null).order('name'),
    supabase.from('team_members').select('team_id').in('team_id', ids).eq('status', 'active'),
  ])
  const n = (id: string) => ((counts ?? []) as { team_id: string }[]).filter((c) => c.team_id === id).length
  return ((teams ?? []) as { id: string; name: string; kind?: string; logo_url?: string | null; join_code: string }[]).map((t) => ({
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

/** Nom affiché à côté de chaque espace dans le sélecteur (« Coach · ASC Jaraaf U17 »). */
export async function scopeLabels(profileId: string): Promise<Partial<Record<string, string>>> {
  const [{ data: tm }, { data: om }, { data: cs }] = await Promise.all([
    supabase.from('team_members').select('team_id, roles').eq('profile_id', profileId).eq('status', 'active'),
    supabase.from('org_members').select('org_id, role').eq('profile_id', profileId),
    supabase.from('competition_staff').select('competition_id, role').eq('profile_id', profileId),
  ])
  const teams = (tm ?? []) as { team_id: string; roles: string[] | null }[]
  const orgs = (om ?? []) as { org_id: string; role: string }[]
  const comps = (cs ?? []) as { competition_id: string; role: string }[]
  const [tn, on, cn] = await Promise.all([
    teams.length ? supabase.from('teams').select('id, name').in('id', teams.map((t) => t.team_id)) : Promise.resolve({ data: [] }),
    orgs.length ? supabase.from('organizations').select('id, name').in('id', orgs.map((o) => o.org_id)) : Promise.resolve({ data: [] }),
    comps.length ? supabase.from('competitions').select('id, name').in('id', comps.map((c) => c.competition_id)) : Promise.resolve({ data: [] }),
  ])
  const name = (rows: unknown, id?: string) => ((rows ?? []) as { id: string; name: string }[]).find((r) => r.id === id)?.name
  const teamWith = (roles: string[]) => teams.find((t) => (t.roles ?? []).some((r) => roles.includes(r)))?.team_id
  const more = (n: number) => (n > 1 ? ` +${n - 1}` : '')
  const out: Partial<Record<string, string>> = {}
  const coachTeam = teamWith(['coach']) ?? teams[0]?.team_id
  const managerTeam = teamWith(['manager', 'captain'])
  if (coachTeam) out.coach = name(tn.data, coachTeam)
  if (managerTeam) out.team_manager = name(tn.data, managerTeam)
  if (teams[0]) out.player = (name(tn.data, teams[0].team_id) ?? '') + more(teams.length)
  const adminOrg = orgs.find((o) => ['owner', 'admin'].includes(o.role)) ?? orgs[0]
  if (adminOrg) out.club = name(on.data, adminOrg.org_id)
  const orgComp = comps.find((c) => ['organizer', 'admin'].includes(c.role))
  if (orgComp) out.organizer = (name(cn.data, orgComp.competition_id) ?? '') + more(comps.filter((c) => ['organizer', 'admin'].includes(c.role)).length)
  const refComp = comps.find((c) => c.role === 'referee')
  if (refComp) out.referee = name(cn.data, refComp.competition_id)
  return out
}

export interface NextAction {
  kind: 'invitation' | 'review' | 'designation' | 'match' | 'no_referee'
  title: string
  detail?: string
  to: string
}

/** Prochain match programmé visible par l'utilisateur. */
export async function nextMatch(): Promise<MatchCard | null> {
  const { data } = await supabase
    .from('matches')
    .select('id, status, kickoff_at, checkin_at, created_at, score_a, score_b')
    .is('deleted_at', null)
    .gt('kickoff_at', new Date(Date.now() - 2 * 3600_000).toISOString())
    .order('kickoff_at', { ascending: true })
    .limit(1)
  const [m] = await withTeams((data ?? []) as Omit<MatchCard, 'home' | 'away'>[])
  return m ?? null
}

/** Matchs à venir de mes compétitions sans arbitre accepté ni proposé. */
export async function matchesWithoutReferee(compIds: string[]): Promise<MatchCard[]> {
  if (!compIds.length) return []
  const { data } = await supabase
    .from('matches')
    .select('id, status, kickoff_at, created_at, score_a, score_b')
    .in('competition_id', compIds)
    .is('deleted_at', null)
    .gt('kickoff_at', new Date().toISOString())
    .order('kickoff_at', { ascending: true })
    .limit(50)
  const rows = (data ?? []) as Omit<MatchCard, 'home' | 'away'>[]
  if (!rows.length) return []
  const { data: staff } = await supabase.from('match_staff').select('match_id, status').eq('role', 'referee').in('match_id', rows.map((r) => r.id))
  const covered = new Set(((staff ?? []) as { match_id: string; status: string }[]).filter((s) => s.status !== 'declined').map((s) => s.match_id))
  return withTeams(rows.filter((r) => !covered.has(r.id)))
}

/**
 * « À faire maintenant » : une seule action, la plus urgente pour cet espace.
 * Ordre : invitation reçue, désignation à accepter, demandes à valider, matchs sans arbitre,
 * prochain match (à filmer, à jouer, à suivre).
 */
export function pickNextAction(space: string, ctx: {
  invitations: { scope_name: string | null }[]
  toReview: number
  designations: { match_id: string; status: string; home: string | null; away: string | null; kickoff_at: string | null }[]
  next: MatchCard | null
  noReferee: MatchCard[]
}, fmtDate: (iso: string | null) => string): NextAction | null {
  const inv = ctx.invitations[0]
  if (inv) return { kind: 'invitation', title: `Invitation : ${inv.scope_name ?? 'nouvel espace'}`, detail: ctx.invitations.length > 1 ? `et ${ctx.invitations.length - 1} autre(s)` : 'Accepte ou refuse en un geste.', to: '/demandes?onglet=invitations' }
  if (space === 'referee') {
    const d = ctx.designations.find((x) => x.status === 'proposed')
    if (d) return { kind: 'designation', title: `Désignation : ${d.home ?? 'Équipe A'} – ${d.away ?? 'Équipe B'}`, detail: fmtDate(d.kickoff_at), to: `/e/referee` }
  }
  if (ctx.toReview > 0 && ['team_manager', 'club', 'organizer', 'coach', 'general'].includes(space)) {
    return { kind: 'review', title: `${ctx.toReview} demande${ctx.toReview > 1 ? 's' : ''} à valider`, detail: 'Des joueurs ou des équipes veulent vous rejoindre.', to: '/demandes?onglet=traiter' }
  }
  if (space === 'organizer' && ctx.noReferee.length) {
    const m = ctx.noReferee[0]
    return { kind: 'no_referee', title: `${ctx.noReferee.length} match${ctx.noReferee.length > 1 ? 's' : ''} sans arbitre`, detail: `Le premier : ${m.home} – ${m.away}, ${fmtDate(m.kickoff_at)}`, to: `/match/${m.id}` }
  }
  if (ctx.next && space !== 'recruiter') {
    const verb = space === 'camera' ? 'À filmer' : space === 'player' ? 'Ton prochain match' : space === 'fan' ? 'Prochain match' : 'Prochain match'
    return { kind: 'match', title: `${verb} : ${ctx.next.home} – ${ctx.next.away}`, detail: fmtDate(ctx.next.kickoff_at), to: space === 'camera' ? `/match/${ctx.next.id}/filmer` : `/match/${ctx.next.id}` }
  }
  return null
}

/** Message de convocation WhatsApp pour un match (responsable d'équipe). */
export function convocationText(m: { home: string; away: string; kickoff_at: string | null }, origin: string, matchId: string): string {
  const d = m.kickoff_at ? new Date(m.kickoff_at) : null
  const when = d
    ? `${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })} à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
    : 'date à confirmer'
  return `Convocation : ${m.home} – ${m.away}, ${when}. Rendez-vous 45 min avant. Confirme ta présence en répondant à ce message. Fiche du match : ${origin}/match/${matchId}`
}
