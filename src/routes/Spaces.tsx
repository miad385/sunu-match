import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useApp } from '../store'
import { loadMySpaces, spaceLabel, type SpaceOption } from '../lib/roles'

/* Libellés français des rôles (docs/09). */
const ROLE_LABEL: Record<string, string> = {
  owner: 'Propriétaire', admin: 'Administrateur', manager: 'Manager', coach: 'Coach',
  analyst: 'Analyste', media: 'Média', member: 'Membre', organizer: 'Organisateur',
  commissioner: 'Commissaire', referee: 'Arbitre', scorer: 'Marqueur',
  camera_operator: 'Cadreur', captain: 'Capitaine', staff: 'Staff', player: 'Joueur',
  recorder: 'Filmeur', super_admin: 'Super admin', support: 'Support', moderator: 'Modérateur',
}
const roleLabel = (r: string) => ROLE_LABEL[r] ?? r

const STATUS_LABEL: Record<string, string> = {
  draft: 'Brouillon', recording: 'Captation', uploaded: 'Vidéo reçue', processing: 'Analyse',
  ready: 'Prêt', failed: 'Échec', archived: 'Archivé', cancelled: 'Annulé',
}

type Dict = Record<string, unknown>

/** Tableau de bord par espace (joueur, équipe, organisation, compétition). */
export default function Spaces() {
  const { session, spaceKey, setSpaceKey } = useApp()
  const [spaces, setSpaces] = useState<SpaceOption[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!session) return
    setLoading(true)
    void loadMySpaces().then((s) => {
      setSpaces(s)
      if (!s.some((x) => x.key === spaceKey)) setSpaceKey('personal')
      setLoading(false)
    })
  }, [session, spaceKey, setSpaceKey])

  const current = useMemo(
    () => spaces.find((s) => s.key === spaceKey) ?? spaces[0],
    [spaces, spaceKey]
  )

  if (!session) return <p className="text-white/50">Connecte-toi pour voir tes espaces.</p>

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold">Mes espaces</h1>
        {/* Sélecteur d'espace : une pastille par portée de rôles (docs/09). */}
        <div className="flex flex-wrap gap-2">
          {spaces.map((s) => (
            <button
              key={s.key}
              onClick={() => setSpaceKey(s.key)}
              className={`min-h-[44px] rounded-full border px-4 text-sm ${
                current?.key === s.key
                  ? 'border-pitch bg-pitch/20 text-white'
                  : 'border-line text-white/60 hover:text-white'
              }`}
            >
              {s.label}
              <span className="ml-1 text-xs opacity-60">{s.detail}</span>
            </button>
          ))}
        </div>
      </div>

      {loading || !current ? (
        <p className="text-white/50">Chargement…</p>
      ) : current.type === 'personal' ? (
        <PlayerDashboard />
      ) : current.type === 'team' ? (
        <TeamDashboard id={current.id!} />
      ) : current.type === 'org' ? (
        <OrgDashboard id={current.id!} />
      ) : (
        <CompetitionDashboard id={current.id!} />
      )}
    </div>
  )
}

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="card space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-white/50">{children}</p>
}

/* ---------- Espace joueur ---------- */
function PlayerDashboard() {
  const { session } = useApp()
  const [stats, setStats] = useState<Dict[]>([])

  useEffect(() => {
    if (!session) return
    void (async () => {
      // Règle produit n°3 : un joueur lit toujours SES statistiques.
      const { data: lineups } = await supabase
        .from('match_lineups')
        .select('id, match_id')
        .eq('profile_id', session.user.id)
        .limit(20)
      const lineupIds = (lineups ?? []).map((l) => (l as Dict).id as string)
      if (!lineupIds.length) { setStats([]); return }
      const { data } = await supabase
        .from('player_match_stats')
        .select('match_id, lineup_id, minutes, goals, assists, passes, distance_m, confidence')
        .in('lineup_id', lineupIds)
      setStats((data ?? []) as Dict[])
    })()
  }, [session])

  return (
    <Section
      title="Mes performances récentes"
      action={<Link to="/" className="text-sm text-pitch">Mes matchs →</Link>}
    >
      {stats.length === 0 ? (
        <Empty>Aucune statistique pour l'instant. Elles apparaîtront après ton premier match analysé.</Empty>
      ) : (
        <ul className="space-y-2 text-sm">
          {stats.map((s) => (
            <li key={`${s.match_id}-${s.lineup_id}`}>
              <Link to={`/match/${s.match_id}`} className="flex items-center justify-between rounded border border-line px-3 py-2">
                <span>
                  {(s.minutes as number) ?? '—'} min · {(s.goals as number) ?? 0} but(s) ·{' '}
                  {(s.passes as number) ?? 0} passes
                </span>
                <span className="text-xs text-white/50">
                  confiance {Math.round(((s.confidence as number) ?? 0) * 100)} %
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

/* ---------- Espace équipe ---------- */
function TeamDashboard({ id }: { id: string }) {
  const [team, setTeam] = useState<Dict | null>(null)
  const [members, setMembers] = useState<Dict[]>([])
  const [names, setNames] = useState<Map<string, string>>(new Map())
  const [matches, setMatches] = useState<Dict[]>([])

  useEffect(() => {
    void (async () => {
      const { data: t } = await supabase.from('teams').select('*').eq('id', id).single()
      setTeam(t as Dict)
      const { data: m } = await supabase
        .from('team_members')
        .select('profile_id, roles, shirt_number, position, status')
        .eq('team_id', id)
      setMembers((m ?? []) as Dict[])
      const ids = (m ?? []).map((x) => (x as Dict).profile_id as string)
      if (ids.length) {
        const { data: p } = await supabase.from('profiles_public').select('id, display_name').in('id', ids)
        setNames(new Map((p ?? []).map((x) => {
          const row = x as Dict
          return [row.id as string, row.display_name as string]
        })))
      }
      const { data: mt } = await supabase
        .from('match_teams')
        .select('match_id, side, score')
        .eq('team_id', id)
        .limit(20)
      const matchIds = (mt ?? []).map((x) => (x as Dict).match_id as string)
      if (matchIds.length) {
        const { data: mm } = await supabase.from('matches').select('id, kickoff_at, status, score_a, score_b').in('id', matchIds)
        setMatches((mm ?? []) as Dict[])
      }
    })()
  }, [id])

  return (
    <>
      <Section title={team ? `Équipe — ${team.name as string}` : 'Équipe'}>
        {members.length === 0 ? <Empty>Effectif vide.</Empty> : (
          <ul className="space-y-1 text-sm">
            {members.map((m) => {
              const roles = (m.roles as string[]) ?? []
              return (
                <li key={m.profile_id as string} className="flex items-center justify-between border-b border-line/50 py-1.5">
                  <span>
                    {(m.shirt_number as number) ? <span className="mr-2 text-white/40">#{(m.shirt_number as number)}</span> : null}
                    {names.get(m.profile_id as string) ?? 'Joueur'}
                  </span>
                  <span className="text-xs text-white/50">
                    {roles.length ? roles.map(roleLabel).join(' · ') : 'Joueur'}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </Section>
      <Section title="Matchs de l'équipe">
        {matches.length === 0 ? <Empty>Aucun match.</Empty> : (
          <ul className="space-y-1 text-sm">
            {matches.map((m) => (
              <li key={m.id as string}>
                <Link to={`/match/${m.id}`} className="flex items-center justify-between rounded border border-line px-3 py-2">
                  <span>
                    {(m.kickoff_at as string)
                      ? new Date(m.kickoff_at as string).toLocaleDateString('fr-FR')
                      : 'Date non renseignée'}{' '}
                    · {m.score_a as number} – {m.score_b as number}
                  </span>
                  <span className="text-xs text-white/50">{STATUS_LABEL[m.status as string] ?? (m.status as string)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  )
}

/* ---------- Espace organisation ---------- */
function OrgDashboard({ id }: { id: string }) {
  const [org, setOrg] = useState<Dict | null>(null)
  const [members, setMembers] = useState<{ profile_id: string; role: string; name: string }[]>([])
  const [teams, setTeams] = useState<Dict[]>([])
  const [credits, setCredits] = useState<number | null>(null)

  useEffect(() => {
    void (async () => {
      const { data: o } = await supabase.from('organizations').select('*').eq('id', id).single()
      setOrg(o as Dict)
      const { data: m } = await supabase.from('org_members').select('profile_id, role').eq('org_id', id)
      const memberships = m ?? []
      const { data: profiles } = memberships.length
        ? await supabase.from('profiles_public').select('id, display_name').in('id', memberships.map((member) => member.profile_id))
        : { data: [] }
      const names = new Map((profiles ?? []).map((profile) => [profile.id, profile.display_name]))
      setMembers(memberships.map((member) => ({ ...member, name: names.get(member.profile_id) ?? 'Membre' })))
      const { data: t } = await supabase.from('teams').select('id, name, kind').eq('org_id', id)
      setTeams((t ?? []) as Dict[])
      const { data: bal } = await supabase.rpc('credits_balance', { p_org: id })
      if (typeof bal === 'number') setCredits(bal)
    })()
  }, [id])

  return (
    <>
      <Section
        title={org ? `Organisation — ${org.name as string}` : 'Organisation'}
        action={credits !== null ? <span className="text-sm text-white/60">{Math.round(credits)} min d'analyse</span> : undefined}
      >
        <p className="text-sm text-white/60">{members.length} membre(s)</p>
        <ul className="space-y-1 text-sm">
          {members.map((m) => (
            <li key={m.profile_id} className="flex items-center justify-between border-b border-line/50 py-1.5">
              <span className="text-white/70">{m.name}</span>
              <span className="text-xs text-white/50">{roleLabel(m.role)}</span>
            </li>
          ))}
        </ul>
      </Section>
      <Section
        title="Équipes"
        action={<Link to="/inviter" className="min-h-[36px] rounded bg-pitch/20 px-3 py-1.5 text-sm text-pitch">Inviter</Link>}
      >
        {teams.length === 0 ? <Empty>Aucune équipe.</Empty> : (
          <ul className="space-y-1 text-sm">
            {teams.map((t) => (
              <li key={t.id as string} className="rounded border border-line px-3 py-2">{t.name as string}</li>
            ))}
          </ul>
        )}
      </Section>
    </>
  )
}

/* ---------- Espace compétition ---------- */
function CompetitionDashboard({ id }: { id: string }) {
  const [comp, setComp] = useState<Dict | null>(null)
  const [teams, setTeams] = useState<Dict[]>([])
  const [matches, setMatches] = useState<Dict[]>([])
  const [standings, setStandings] = useState<Dict[]>([])

  useEffect(() => {
    void (async () => {
      const { data: c } = await supabase.from('competitions').select('*').eq('id', id).single()
      setComp(c as Dict)
      const { data: ct } = await supabase
        .from('competition_teams')
        .select('team_id, status')
        .eq('competition_id', id)
      setTeams((ct ?? []) as Dict[])
      const { data: m } = await supabase
        .from('matches')
        .select('id, kickoff_at, status, score_a, score_b')
        .eq('competition_id', id)
        .order('kickoff_at', { ascending: true })
      setMatches((m ?? []) as Dict[])
      const { data: s } = await supabase.from('standings').select('*').eq('competition_id', id)
      const rows = ((s ?? []) as Dict[]).sort(
        (a, b) => (b.points as number) - (a.points as number) || (b.goal_diff as number) - (a.goal_diff as number)
      )
      setStandings(rows)
    })()
  }, [id])

  const teamName = useMemo(() => {
    const map = new Map<string, string>()
    for (const t of teams) map.set(t.team_id as string, (t.team_id as string).slice(0, 8) + '…')
    return map
  }, [teams])

  return (
    <>
      <Section title={comp ? `Compétition — ${comp.name as string}` : 'Compétition'}>
        <p className="text-sm text-white/60">
          {comp ? `${spaceLabel('competition')} · ${(comp.kind as string) ?? ''} · ${teams.length} équipe(s) inscrite(s)` : ''}
        </p>
      </Section>

      <Section title="Classement">
        {standings.length === 0 ? (
          <Empty>Pas encore de match comptabilisé. Les matchs annulés ne comptent pas.</Empty>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-white/40">
              <tr>
                <th className="py-1">Équipe</th><th>J</th><th>G</th><th>N</th><th>P</th>
                <th>BP</th><th>BC</th><th>Diff</th><th>Pts</th>
              </tr>
            </thead>
            <tbody>
              {standings.map((s) => (
                <tr key={s.team_id as string} className="border-t border-line/50">
                  <td className="py-1.5">{teamName.get(s.team_id as string) ?? (s.team_label as string)}</td>
                  <td>{s.played as number}</td><td>{s.won as number}</td><td>{s.drawn as number}</td>
                  <td>{s.lost as number}</td><td>{s.goals_for as number}</td><td>{s.goals_against as number}</td>
                  <td>{s.goal_diff as number}</td><td className="font-bold">{s.points as number}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title="Calendrier">
        {matches.length === 0 ? <Empty>Aucun match au calendrier.</Empty> : (
          <ul className="space-y-1 text-sm">
            {matches.map((m) => (
              <li key={m.id as string}>
                <Link to={`/match/${m.id}`} className="flex items-center justify-between rounded border border-line px-3 py-2">
                  <span>
                    {(m.kickoff_at as string)
                      ? new Date(m.kickoff_at as string).toLocaleString('fr-FR')
                      : 'À programmer'}{' '}
                    · {m.score_a as number} – {m.score_b as number}
                  </span>
                  <span className="text-xs text-white/50">{STATUS_LABEL[m.status as string] ?? (m.status as string)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  )
}
