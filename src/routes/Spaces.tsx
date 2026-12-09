import { useCallback, useEffect, useMemo, useState } from 'react'
import { InviteForm } from '../components/ecosystem/InviteForm'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useApp } from '../store'
import { CompetitionSpace } from '../components/CompetitionSpace'
import { loadMySpaces, type SpaceOption } from '../lib/roles'
import {
  fetchMyProfile,
  loadMyRefereeMatches,
  refereeLevelLabel,
  type MyProfile,
  type RefereeMatchSummary,
} from '../services/profileService'
import {
  loadClubContext,
  normalizeHexColor,
  updateOrgClubSettings,
  type ClubMatchRow,
  type VenueOption,
} from '../services/clubScoutService'

/* Libellés français des rôles (docs/09). */
const ROLE_LABEL: Record<string, string> = {
  owner: 'Propriétaire', admin: 'Administrateur', manager: 'Manager', coach: 'Coach',
  analyst: 'Analyste', media: 'Média', member: 'Membre', organizer: 'Organisateur',
  commissioner: 'Commissaire', referee: 'Arbitre', scorer: 'Marqueur',
  camera_operator: 'Cadreur', camera: 'Filmeur', captain: 'Capitaine', staff: 'Staff', player: 'Joueur',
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
  const [createOpen, setCreateOpen] = useState(false)
  const [newKind, setNewKind] = useState<'org' | 'team' | 'competition' | 'profile'>('org')
  const [newName, setNewName] = useState('')
  const [newSubkind, setNewSubkind] = useState('club')
  const [newCity, setNewCity] = useState('')
  const [newFormat, setNewFormat] = useState('11v11')
  const [newOrgId, setNewOrgId] = useState('')
  const [creating, setCreating] = useState(false)
  const [createMsg, setCreateMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const refreshSpaces = useCallback(async (selectKey?: string) => {
    setLoading(true)
    const s = await loadMySpaces()
    setSpaces(s)
    if (selectKey && s.some((x) => x.key === selectKey)) {
      setSpaceKey(selectKey)
    } else if (!s.some((x) => x.key === spaceKey)) {
      setSpaceKey('personal')
    }
    setLoading(false)
  }, [spaceKey, setSpaceKey])

  useEffect(() => {
    if (!session) return
    void refreshSpaces()
  }, [session, refreshSpaces])

  const current = useMemo(
    () => spaces.find((s) => s.key === spaceKey) ?? spaces[0],
    [spaces, spaceKey]
  )
  const myOrgs = useMemo(() => spaces.filter((s) => s.type === 'org' && s.id), [spaces])

  async function onCreateSpace(event: React.FormEvent) {
    event.preventDefault()
    if (creating || !newName.trim()) return
    setCreating(true)
    setCreateMsg(null)
    try {
      const { data: createdId, error } = await supabase.rpc('create_space', {
        p_kind: newKind,
        p_name: newName.trim(),
        p_subkind: newKind === 'org' ? newSubkind : newKind === 'competition' ? newSubkind : 'fixed',
        p_city: newKind === 'org' ? newCity.trim() || undefined : undefined,
        p_org_id: newKind !== 'org' && newOrgId ? newOrgId : undefined,
        p_format: newKind === 'competition' ? newFormat : undefined,
      })
      if (error) {
        setCreateMsg({ ok: false, text: error.message })
        return
      }
      const nextKey = `${newKind}:${createdId}`
      setNewName('')
      setNewCity('')
      setCreateOpen(false)
      setCreateMsg({ ok: true, text: 'Espace créé et activé.' })
      await refreshSpaces(nextKey)
    } finally {
      setCreating(false)
    }
  }

  if (!session) return <p className="text-ink/50">Connecte-toi pour voir tes espaces.</p>

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">Mes espaces</h1>
          {/* Sélecteur d'espace : une pastille par portée de rôles (docs/09). */}
          <div className="flex flex-wrap gap-2">
            {spaces.map((s) => (
              <button
                key={s.key}
                onClick={() => setSpaceKey(s.key)}
                className={`min-h-[42px] rounded-full border px-4 text-sm transition ${
                  current?.key === s.key
                    ? 'border-pitch bg-pitch/20 font-semibold text-ink'
                    : 'border-line text-ink/65 hover:border-ink/30 hover:text-ink'
                }`}
              >
                {s.label}
                <span className="ml-1.5 text-xs opacity-65">{s.detail}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/profil" className="btn-ghost min-h-[42px] px-4 text-sm">
            Mon profil
          </Link>
          <Link to="/recruteurs" className="btn-ghost min-h-[42px] px-4 text-sm">
            Recruteurs
          </Link>
          <button
            type="button"
            onClick={() => { setCreateOpen((v) => !v); setCreateMsg(null) }}
            className="btn-primary min-h-[42px] px-4 text-sm"
          >
            {createOpen ? 'Fermer' : '+ Créer un espace'}
          </button>
          <Link to="/inviter" className="btn-ghost min-h-[42px] px-4 text-sm">
            Inviter
          </Link>
        </div>
      </div>

      {createMsg && (
        <p role="status" className={`rounded-xl border px-3 py-2 text-sm ${createMsg.ok ? 'border-emerald-500/40 bg-emerald-500/10 text-ok' : 'border-red-500/40 bg-red-500/10 text-bad'}`}>
          {createMsg.text}
        </p>
      )}

      {createOpen && (
        <form onSubmit={(event) => void onCreateSpace(event)} className="card space-y-4 border-pitch/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Nouveau club, équipe ou compétition</h2>
            <div className="flex flex-wrap gap-1 rounded-xl border border-line bg-night p-1 text-xs">
              {([
                ['profile', 'Profil Joueur / Arbitre', 'player'],
                ['org', 'Club / Organisation', 'club'],
                ['team', 'Équipe', 'club'],
                ['competition', 'Compétition', 'tournament'],
              ] as const).map(([kind, label, defaultSub]) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => { setNewKind(kind); setNewSubkind(defaultSub) }}
                  className={`rounded-lg px-3 py-1.5 font-semibold ${newKind === kind ? 'bg-pitch text-white' : 'text-ink/65'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {newKind === 'profile' ? (
            <div className="space-y-3 rounded-xl border border-pitch/30 bg-night/70 p-4 text-sm">
              <p className="text-ink/80">
                Crée ta <b>fiche Joueur</b> (poste, pied fort, n° favori, visibilité recruteur opt-in) ou active ton <b>rôle d’Arbitre officiel</b> pour recevoir des désignations de match.
              </p>
              <Link to="/profil" className="btn-primary inline-flex px-5 text-sm">
                Configurer mon profil Joueur / Arbitre →
              </Link>
            </div>
          ) : (
            <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="label">Nom
              <input
                className="input mt-1"
                required
                minLength={2}
                placeholder={newKind === 'org' ? 'Ex. AS Pikine, Académie Dakar' : newKind === 'team' ? 'Ex. U19 A, Équipe Senior' : 'Ex. Tournoi Navétanes 2026'}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </label>

            {newKind === 'org' && (
              <>
                <label className="label">Type d’organisation
                  <select className="input mt-1" value={newSubkind} onChange={(e) => setNewSubkind(e.target.value)}>
                    <option value="club">Club</option>
                    <option value="academy">Académie</option>
                    <option value="school">École / Université</option>
                    <option value="league">Ligue / District</option>
                    <option value="federation">Fédération</option>
                  </select>
                </label>
                <label className="label">Ville
                  <input className="input mt-1" placeholder="Ex. Dakar, Thiès, Saint-Louis" value={newCity} onChange={(e) => setNewCity(e.target.value)} />
                </label>
              </>
            )}

            {newKind !== 'org' && myOrgs.length > 0 && (
              <label className="label">Rattacher à une organisation (optionnel)
                <select className="input mt-1" value={newOrgId} onChange={(e) => setNewOrgId(e.target.value)}>
                  <option value="">Indépendant</option>
                  {myOrgs.map((org) => (
                    <option key={org.id!} value={org.id!}>{org.label}</option>
                  ))}
                </select>
              </label>
            )}

            {newKind === 'competition' && (
              <>
                <label className="label">Formule
                  <select className="input mt-1" value={newSubkind} onChange={(e) => setNewSubkind(e.target.value)}>
                    <option value="tournament">Tournoi</option>
                    <option value="league">Championnat</option>
                    <option value="cup">Coupe</option>
                    <option value="friendly">Amical</option>
                  </select>
                </label>
                <label className="label">Format de jeu
                  <select className="input mt-1" value={newFormat} onChange={(e) => setNewFormat(e.target.value)}>
                    <option value="11v11">11 contre 11</option>
                    <option value="8v8">8 contre 8</option>
                    <option value="7v7">7 contre 7</option>
                    <option value="5v5">5 contre 5</option>
                  </select>
                </label>
              </>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost px-4 text-sm" onClick={() => setCreateOpen(false)}>Annuler</button>
            <button type="submit" className="btn-primary px-5 text-sm" disabled={creating}>
              {creating ? 'Création…' : 'Créer cet espace'}
            </button>
          </div>
            </>
          )}
        </form>
      )}

      {loading || !current ? (
        <p className="text-ink/50">Chargement…</p>
      ) : current.type === 'personal' ? (
        <PlayerDashboard />
      ) : current.type === 'team' ? (
        <TeamDashboard id={current.id!} />
      ) : current.type === 'org' ? (
        <OrgDashboard id={current.id!} />
      ) : (
        <CompetitionSpace id={current.id!} />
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
  return <p className="text-sm text-ink/50">{children}</p>
}

/* ---------- Espace joueur & arbitre ---------- */
function PlayerDashboard() {
  const { session } = useApp()
  const [stats, setStats] = useState<Dict[]>([])
  const [myProfile, setMyProfile] = useState<MyProfile | null>(null)
  const [refMatches, setRefMatches] = useState<RefereeMatchSummary[]>([])

  useEffect(() => {
    if (!session) return
    void fetchMyProfile(session.user.id).then(setMyProfile)
    void loadMyRefereeMatches(session.user.id).then(setRefMatches)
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
    <div className="space-y-4">
      <Section
        title="Ma carte Joueur & Arbitre"
        action={<Link to="/profil" className="btn-primary px-3 py-1 text-xs">Modifier mon profil</Link>}
      >
        {myProfile ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <div>
              <div className="font-semibold text-ink">
                {myProfile.display_name}
                {myProfile.preferred_shirt_number ? ` · #${myProfile.preferred_shirt_number}` : ''}
              </div>
              <div className="text-xs text-ink/60">
                {myProfile.position || 'Poste non renseigné'}
                {myProfile.city ? ` · ${myProfile.city}` : ''}
                {myProfile.is_referee ? ` · ${refereeLevelLabel(myProfile.referee_level)}` : ''}
              </div>
            </div>
            <span className="rounded-full border border-line bg-night px-2.5 py-0.5 text-xs text-ink/65">
              {myProfile.recruiter_opt_in ? 'Recruteurs : ouvert' : 'Recruteurs : fermé'}
            </span>
          </div>
        ) : (
          <Empty>Configure ton profil joueur (poste, numéro, pied fort) ou active le rôle arbitre.</Empty>
        )}
      </Section>

      {(myProfile?.is_referee || refMatches.length > 0) && (
        <Section
          title="Mes matchs à arbitrer"
          action={<span className="rounded-full bg-amber-400/15 px-2.5 py-0.5 text-xs text-warn">{refMatches.length}</span>}
        >
          {refMatches.length === 0 ? (
            <Empty>Aucun match assigné pour le moment. Accepte un lien d’invitation arbitre ou demande à l’organisateur.</Empty>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {refMatches.map((m) => (
                <li key={m.id}>
                  <Link to={`/match/${m.id}`} className="flex items-center justify-between rounded border border-amber-400/30 bg-night/50 px-3 py-2">
                    <span>
                      {m.kickoff_at ? new Date(m.kickoff_at).toLocaleDateString('fr-FR') : 'Date à venir'} · {m.format} · {m.score_a} – {m.score_b}
                    </span>
                    <span className="text-xs text-warn">
                      {m.score_source === 'validated' ? 'Validé ✓' : m.roleLabel}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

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
                  <span className="text-xs text-ink/50">
                    confiance {Math.round(((s.confidence as number) ?? 0) * 100)} %
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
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
        const { data: mm } = await supabase
          .from('matches')
          .select('id, kickoff_at, status, score_a, score_b')
          .in('id', matchIds)
          .is('deleted_at', null)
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
                    {(m.shirt_number as number) ? <span className="mr-2 text-ink/60">#{(m.shirt_number as number)}</span> : null}
                    {names.get(m.profile_id as string) ?? 'Joueur'}
                  </span>
                  <span className="text-xs text-ink/50">
                    {roles.length ? roles.map(roleLabel).join(' · ') : 'Joueur'}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </Section>
      <InviteForm kind="team" targetId={id} title="Inviter dans l’équipe" />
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
                  <span className="text-xs text-ink/50">{STATUS_LABEL[m.status as string] ?? (m.status as string)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  )
}

/* ---------- Espace organisation (Club, Stade domicile & Recrutement) ---------- */
function OrgDashboard({ id }: { id: string }) {
  const [org, setOrg] = useState<Dict | null>(null)
  const [members, setMembers] = useState<{ profile_id: string; role: string; name: string }[]>([])
  const [teams, setTeams] = useState<Dict[]>([])
  const [venues, setVenues] = useState<VenueOption[]>([])
  const [clubMatches, setClubMatches] = useState<ClubMatchRow[]>([])
  const [credits, setCredits] = useState<number | null>(null)
  const [cityDraft, setCityDraft] = useState('')
  const [homeVenueDraft, setHomeVenueDraft] = useState('')
  const [primaryDraft, setPrimaryDraft] = useState('#16a34a')
  const [secondaryDraft, setSecondaryDraft] = useState('#ffffff')
  const [savingClub, setSavingClub] = useState(false)
  const [clubMsg, setClubMsg] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      const { data: o } = await supabase.from('organizations').select('*').eq('id', id).single()
      const orgObj = o as Dict | null
      setOrg(orgObj)
      const hvId = typeof orgObj?.home_venue_id === 'string' ? orgObj.home_venue_id : null
      setCityDraft(typeof orgObj?.city === 'string' ? orgObj.city : '')
      setHomeVenueDraft(hvId ?? '')
      setPrimaryDraft(normalizeHexColor(typeof orgObj?.primary_color === 'string' ? orgObj.primary_color : null, '#16a34a'))
      setSecondaryDraft(normalizeHexColor(typeof orgObj?.secondary_color === 'string' ? orgObj.secondary_color : null, '#ffffff'))

      const [{ data: m }, { data: t }, { data: bal }, ctx] = await Promise.all([
        supabase.from('org_members').select('profile_id, role').eq('org_id', id),
        supabase.from('teams').select('id, name, kind').eq('org_id', id),
        supabase.rpc('credits_balance', { p_org: id }),
        loadClubContext(id, hvId),
      ])
      const memberships = m ?? []
      const { data: profiles } = memberships.length
        ? await supabase.from('profiles_public').select('id, display_name').in('id', memberships.map((member) => member.profile_id))
        : { data: [] }
      const names = new Map((profiles ?? []).map((profile) => [profile.id, profile.display_name]))
      setMembers(memberships.map((member) => ({ ...member, name: names.get(member.profile_id) ?? 'Membre' })))
      setTeams((t ?? []) as Dict[])
      if (typeof bal === 'number') setCredits(bal)
      setVenues(ctx.venues)
      setClubMatches(ctx.matches)
    })()
  }, [id])

  async function onSaveClub(e: React.FormEvent) {
    e.preventDefault()
    setSavingClub(true)
    setClubMsg(null)
    const res = await updateOrgClubSettings({
      orgId: id,
      city: cityDraft,
      homeVenueId: homeVenueDraft || null,
      homePitchId: null,
      primaryColor: primaryDraft,
      secondaryColor: secondaryDraft,
    })
    setSavingClub(false)
    setClubMsg(res.error ? res.error : 'Paramètres club et stade domicile enregistrés.')
  }

  return (
    <>
      <Section
        title={org ? `Organisation — ${org.name as string}` : 'Organisation'}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {credits !== null && <span className="text-sm text-ink/60">{Math.round(credits)} min d'analyse</span>}
            <Link to="/recruteurs" className="rounded bg-pitch/20 px-3 py-1.5 text-xs font-semibold text-pitch">
              Annuaire Recruteurs
            </Link>
            <Link to="/match/nouveau" className="rounded bg-ink/10 px-3 py-1.5 text-xs text-ink/85 hover:bg-ink/20">
              + Nouveau match
            </Link>
          </div>
        }
      >
        <p className="text-sm text-ink/60">{members.length} membre(s)</p>
        <ul className="space-y-1 text-sm">
          {members.map((m) => (
            <li key={m.profile_id} className="flex items-center justify-between border-b border-line/50 py-1.5">
              <span className="text-ink/70">{m.name}</span>
              <span className="text-xs text-ink/50">{roleLabel(m.role)}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Stade domicile & couleurs du club">
        <form onSubmit={(e) => void onSaveClub(e)} className="grid gap-3 sm:grid-cols-2">
          <label className="label">
            Ville du club
            <input className="input mt-1" placeholder="Ex. Dakar, Thiès" value={cityDraft} onChange={(e) => setCityDraft(e.target.value)} />
          </label>
          <label className="label">
            Stade / Complexe domicile par défaut
            <select className="input mt-1" value={homeVenueDraft} onChange={(e) => setHomeVenueDraft(e.target.value)}>
              <option value="">Aucun stade domicile fixé</option>
              {venues.map((v) => (
                <option key={v.id} value={v.id}>{v.name}{v.city ? ` (${v.city})` : ''}</option>
              ))}
            </select>
          </label>
          <label className="label">
            Couleur principale maillot
            <input type="color" className="mt-1 h-11 w-20 rounded-lg bg-night" value={primaryDraft} onChange={(e) => setPrimaryDraft(e.target.value)} />
          </label>
          <label className="label">
            Couleur secondaire maillot
            <input type="color" className="mt-1 h-11 w-20 rounded-lg bg-night" value={secondaryDraft} onChange={(e) => setSecondaryDraft(e.target.value)} />
          </label>
          <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
            <button type="submit" disabled={savingClub} className="btn-primary px-4 text-sm">
              {savingClub ? 'Enregistrement…' : 'Enregistrer stade & couleurs'}
            </button>
            {clubMsg && <span className="text-xs text-ok">{clubMsg}</span>}
          </div>
        </form>
      </Section>

      <Section title="Matchs du club (Domicile / Extérieur)">
        {clubMatches.length === 0 ? <Empty>Aucun match rattaché à ce club pour le moment.</Empty> : (
          <ul className="space-y-1 text-sm">
            {clubMatches.map((m) => (
              <li key={m.id}>
                <Link to={`/match/${m.id}`} className="flex items-center justify-between rounded border border-line px-3 py-2">
                  <span>
                    <span className="font-semibold">{m.home_label}</span> – {m.away_label}{' '}
                    <span className="text-ink/60">({m.score_a} – {m.score_b})</span>
                    {homeVenueDraft && m.venue_id === homeVenueDraft && (
                      <span className="ml-2 rounded-full bg-pitch/20 px-2 py-0.5 text-xs text-pitch">Domicile</span>
                    )}
                  </span>
                  <span className="text-xs text-ink/50">{STATUS_LABEL[m.status] ?? m.status}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <InviteForm kind="org" targetId={id} title="Inviter dans le club" />
      <Section
        title="Équipes"
        action={<Link to="/inviter" className="min-h-[44px] rounded bg-pitch/20 px-3 py-1.5 text-sm text-pitch">Inviter</Link>}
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

