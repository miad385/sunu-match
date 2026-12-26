import { useCallback, useEffect, useMemo, useState } from 'react'
import { InviteForm } from '../components/ecosystem/InviteForm'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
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
import {
  TEAM_ROLE_OPTIONS,
  canManageTeamLocally,
  createExternalOpponent,
  deleteExternalOpponent,
  listExternalOpponents,
  loadOpponentHistory,
  teamKindLabel,
  updateTeamBranding,
  updateTeamMemberRoles,
  uploadTeamLogo,
  type ExternalOpponent,
  type OpponentHistoryRow,
  type TeamKind,
} from '../services/groupTeamService'
import {
  PLAYER_POSITIONS,
  decideMemberProfileChange,
  listTeamChangeRequests,
  requestMemberProfileChange,
  type TeamChangeRequestRow,
} from '../services/checkinService'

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

/** Tableau de bord par espace (joueur, groupe/équipe, organisation, compétition). */
export default function Spaces() {
  const { teamId } = useParams<{ teamId?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const { session, spaceKey, setSpaceKey } = useApp()
  const [spaces, setSpaces] = useState<SpaceOption[]>([])
  const [loading, setLoading] = useState(true)
  const [createOpen, setCreateOpen] = useState(() => searchParams.get('creer') === '1')
  const [createStep, setCreateStep] = useState<1 | 2 | 3>(1)
  const [createdResult, setCreatedResult] = useState<{ id: string; name: string; kind: 'group' | 'team' | 'org' | 'competition'; joinCode?: string } | null>(null)
  const [newKind, setNewKind] = useState<'group' | 'team' | 'org' | 'competition' | 'profile'>('group')
  const [newName, setNewName] = useState('')
  const [newSubkind, setNewSubkind] = useState('adhoc')
  const [newCity, setNewCity] = useState('')
  const [newFormat, setNewFormat] = useState('11v11')
  const [newOrgId, setNewOrgId] = useState('')
  const [newLogoFile, setNewLogoFile] = useState<File | null>(null)
  const [creating, setCreating] = useState(false)
  const [createMsg, setCreateMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const refreshSpaces = useCallback(async (selectKey?: string) => {
    setLoading(true)
    const s = await loadMySpaces()
    setSpaces(s)
    const wanted = selectKey ?? (teamId ? `team:${teamId}` : searchParams.get('espace'))
    if (wanted && s.some((x) => x.key === wanted)) {
      setSpaceKey(wanted)
    } else if (!teamId && !s.some((x) => x.key === spaceKey)) {
      setSpaceKey('personal')
    }
    setLoading(false)
  }, [spaceKey, setSpaceKey, teamId, searchParams])

  useEffect(() => {
    if (!session) return
    void refreshSpaces()
  }, [session, refreshSpaces])

  useEffect(() => {
    if (searchParams.get('creer') === '1') {
      setCreateOpen(true)
      setCreateStep(1)
      setCreatedResult(null)
    }
  }, [searchParams])

  const current = useMemo(
    () => (teamId ? spaces.find((s) => s.key === `team:${teamId}`) : spaces.find((s) => s.key === spaceKey)) ?? spaces[0],
    [spaces, spaceKey, teamId]
  )
  const myOrgs = useMemo(() => spaces.filter((s) => s.type === 'org' && s.id), [spaces])

  function openCreateWizard() {
    setCreateOpen(true)
    setCreateStep(1)
    setCreatedResult(null)
    setCreateMsg(null)
    setNewLogoFile(null)
  }

  function closeCreateWizard() {
    setCreateOpen(false)
    setCreateStep(1)
    setCreatedResult(null)
    if (searchParams.get('creer') === '1') {
      const next = new URLSearchParams(searchParams)
      next.delete('creer')
      setSearchParams(next, { replace: true })
    }
  }

  async function onCreateSpace(event: React.FormEvent) {
    event.preventDefault()
    if (creating || !newName.trim() || newKind === 'profile') return
    setCreating(true)
    setCreateMsg(null)
    try {
      const { data: createdId, error } = await supabase.rpc('create_space', {
        p_kind: newKind === 'group' ? 'group' : newKind,
        p_name: newName.trim(),
        p_subkind: newKind === 'group' ? 'adhoc' : newKind === 'team' ? 'fixed' : newSubkind,
        p_city: newKind === 'org' ? newCity.trim() || undefined : undefined,
        p_org_id: newKind !== 'org' && newOrgId ? newOrgId : undefined,
        p_format: newKind === 'competition' ? newFormat : undefined,
      })
      if (error || !createdId) {
        setCreateMsg({ ok: false, text: error?.message ?? 'Création impossible.' })
        return
      }
      const idStr = String(createdId)
      if ((newKind === 'group' || newKind === 'team') && newLogoFile && session) {
        const up = await uploadTeamLogo(session.user.id, idStr, newLogoFile)
        if (up.url) {
          await updateTeamBranding({ teamId: idStr, logoUrl: up.url })
        }
      }
      let joinCode: string | undefined
      if (newKind === 'group' || newKind === 'team') {
        const { data: row } = await supabase.from('teams').select('join_code').eq('id', idStr).maybeSingle()
        joinCode = (row as { join_code?: string } | null)?.join_code
      }
      const keyPrefix = newKind === 'group' ? 'team' : newKind
      const nextKey = `${keyPrefix}:${idStr}`
      setCreatedResult({ id: idStr, name: newName.trim(), kind: newKind, joinCode })
      setNewName('')
      setNewCity('')
      setNewLogoFile(null)
      setCreateStep(3)
      await refreshSpaces(nextKey)
    } finally {
      setCreating(false)
    }
  }

  if (!session) return <p className="text-ink/50">Connecte-toi pour voir tes espaces.</p>

  // Accès direct par URL /groupe/:teamId ou /equipe/:teamId (ex. SN Boys) : affichage immédiat.
  if (teamId) {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link to="/espaces" className="btn-ghost px-3 py-1.5 text-xs">
            ← Tous mes groupes & espaces
          </Link>
          <button type="button" onClick={() => navigate('/espaces?creer=1')} className="btn-ghost px-3 py-1.5 text-xs">
            + Nouveau groupe / équipe
          </button>
        </div>
        <TeamDashboard id={teamId} />
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">Mes groupes, équipes & espaces</h1>
          {/* Sélecteur d'espace : clic direct vers /groupe/:id pour les groupes et équipes. */}
          <div className="flex flex-wrap gap-2">
            {spaces.map((s) => (
              <button
                key={s.key}
                onClick={() => {
                  if (s.type === 'team' && s.id) {
                    navigate(`/groupe/${s.id}`)
                  } else {
                    setSpaceKey(s.key)
                  }
                }}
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
          <button
            type="button"
            onClick={() => { if (createOpen) closeCreateWizard(); else openCreateWizard() }}
            className="btn-primary min-h-[42px] px-4 text-sm"
          >
            {createOpen ? 'Fermer' : '+ Créer un groupe / espace'}
          </button>
        </div>
      </div>

      {createMsg && (
        <p role="status" className={`rounded-xl border px-3 py-2 text-sm ${createMsg.ok ? 'border-emerald-500/40 bg-emerald-500/10 text-ok' : 'border-red-500/40 bg-red-500/10 text-bad'}`}>
          {createMsg.text}
        </p>
      )}

      {createOpen && (
        <div className="card space-y-4 border-pitch/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Assistant de création (Étape {createStep} / 3)</h2>
            <ol className="flex gap-1.5 text-xs">
              {(['1. Type', '2. Identité', '3. Prêt'] as const).map((lbl, idx) => (
                <li
                  key={lbl}
                  className={`rounded-full border px-2.5 py-0.5 font-semibold ${
                    createStep === idx + 1
                      ? 'border-pitch bg-pitch/20 text-ink'
                      : createStep > idx + 1
                        ? 'border-ok/40 bg-ok/10 text-ok'
                        : 'border-line text-ink/50'
                  }`}
                >
                  {lbl}
                </li>
              ))}
            </ol>
          </div>

          {createStep === 1 && (
            <div className="space-y-3">
              <p className="text-xs text-ink/70">Choisis ce que tu veux créer :</p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {([
                  ['group', 'adhoc', 'Groupe (équipes variables)', 'Ex. SN Boys : les équipes changent chaque semaine (5v5 à 11v11), gérées par manager/capitaine.'],
                  ['team', 'fixed', 'Équipe fixe', 'Équipe régulière qui affronte d’autres équipes (inscrites ou adversaires externes).'],
                  ['org', 'club', 'Club / Académie', 'Structure regroupant plusieurs équipes et un terrain domicile.'],
                  ['competition', 'tournament', 'Championnat / Tournoi', 'Calendrier, poules, coupe et classements dédiés.'],
                ] as const).map(([kind, defaultSub, label, desc]) => {
                  const active = newKind === kind
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => { setNewKind(kind); setNewSubkind(defaultSub); setCreateStep(2) }}
                      className={`rounded-2xl border p-4 text-left transition ${
                        active ? 'border-pitch bg-pitch/15' : 'border-line bg-night/50 hover:border-pitch/50'
                      }`}
                    >
                      <p className="font-semibold text-ink">{label}</p>
                      <p className="mt-1 text-xs text-ink/65">{desc}</p>
                    </button>
                  )
                })}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2 text-xs">
                <Link to="/profil" className="text-pitch underline-offset-4 hover:underline">
                  Ou configurer mon profil Joueur / Arbitre →
                </Link>
                <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={closeCreateWizard}>
                  Annuler
                </button>
              </div>
            </div>
          )}

          {createStep === 2 && (
            <form onSubmit={(event) => void onCreateSpace(event)} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="label">Nom
                  <input
                    className="input mt-1"
                    required
                    minLength={2}
                    placeholder={newKind === 'group' ? 'Ex. SN Boys, Foot du Dimanche' : newKind === 'org' ? 'Ex. AS Pikine, Académie Dakar' : newKind === 'team' ? 'Ex. FC Sacré-Cœur, U19 A' : 'Ex. Tournoi Navétanes 2026'}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                  />
                </label>

                {(newKind === 'group' || newKind === 'team') && (
                  <label className="label">Logo (optionnel, PNG/JPG/WebP)
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      className="input mt-1 text-xs"
                      onChange={(e) => setNewLogoFile(e.target.files?.[0] ?? null)}
                    />
                  </label>
                )}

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
                  <label className="label">Rattacher à un club (optionnel)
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
                        <option value="10v10">10 contre 10</option>
                        <option value="9v9">9 contre 9</option>
                        <option value="8v8">8 contre 8</option>
                        <option value="7v7">7 contre 7</option>
                        <option value="6v6">6 contre 6</option>
                        <option value="5v5">5 contre 5</option>
                      </select>
                    </label>
                  </>
                )}
              </div>

              <div className="flex justify-between gap-2">
                <button type="button" className="btn-ghost px-4 text-sm" onClick={() => setCreateStep(1)}>← Retour</button>
                <button type="submit" className="btn-primary px-5 text-sm" disabled={creating}>
                  {creating ? 'Création…' : 'Créer maintenant →'}
                </button>
              </div>
            </form>
          )}

          {createStep === 3 && createdResult && (
            <div className="space-y-3 rounded-xl border border-ok/40 bg-ok/10 p-4 text-sm">
              <p className="font-bold text-ok">✓ « {createdResult.name} » est créé !</p>
              {createdResult.joinCode && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg border border-pitch/40 bg-card px-3 py-1 font-mono font-bold tracking-widest">
                    Code : {createdResult.joinCode}
                  </span>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(`Rejoins ${createdResult.name} sur SUNU MATCH avec le code ${createdResult.joinCode} : ${window.location.origin}/demandes?code=${createdResult.joinCode}`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-ghost px-3 py-1 text-xs"
                  >
                    Partager sur WhatsApp
                  </a>
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  className="btn-primary px-5 text-sm"
                  onClick={() => {
                    const target = createdResult
                    closeCreateWizard()
                    if (target.kind === 'group' || target.kind === 'team') {
                      navigate(`/groupe/${target.id}`)
                    }
                  }}
                >
                  Ouvrir {createdResult.name} →
                </button>
                <button type="button" className="btn-ghost px-4 text-sm" onClick={closeCreateWizard}>
                  Fermer
                </button>
              </div>
            </div>
          )}
        </div>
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

/* ---------- Espace groupe ou équipe fixe ---------- */
function TeamDashboard({ id }: { id: string }) {
  const { session } = useApp()
  const [team, setTeam] = useState<Dict | null>(null)
  const [members, setMembers] = useState<Dict[]>([])
  const [names, setNames] = useState<Map<string, string>>(new Map())
  const [matches, setMatches] = useState<Dict[]>([])
  const [opponents, setOpponents] = useState<ExternalOpponent[]>([])
  const [history, setHistory] = useState<OpponentHistoryRow[]>([])
  const [copied, setCopied] = useState(false)
  const [brandMsg, setBrandMsg] = useState<string | null>(null)
  const [uploadingLogo, setUploadingLogo] = useState(false)
  const [editingRolesFor, setEditingRolesFor] = useState<string | null>(null)
  const [oppName, setOppName] = useState('')
  const [oppCity, setOppCity] = useState('')
  const [oppColor, setOppColor] = useState('#3b82f6')
  const [oppEmail, setOppEmail] = useState('')
  const [oppMsg, setOppMsg] = useState<string | null>(null)
  const [changeReqs, setChangeReqs] = useState<TeamChangeRequestRow[]>([])
  const [reqPos, setReqPos] = useState('')
  const [reqNum, setReqNum] = useState('')
  const [reqNote, setReqNote] = useState('')
  const [reqMsg, setReqMsg] = useState<string | null>(null)

  const reload = useCallback(async () => {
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
    } else {
      setMatches([])
    }
    const [opps, hist, creqs] = await Promise.all([
      listExternalOpponents(id),
      loadOpponentHistory(id),
      listTeamChangeRequests(id),
    ])
    setOpponents(opps)
    setHistory(hist)
    setChangeReqs(creqs)
  }, [id])

  useEffect(() => {
    void reload()
  }, [reload])

  const myMember = members.find((m) => m.profile_id === session?.user.id)
  const myRoles = (myMember?.roles as string[] | undefined) ?? []
  const hasAnyManager = members.some((m) => ((m.roles as string[]) ?? []).includes('manager') && m.status === 'active')
  const canManage = canManageTeamLocally(myRoles, hasAnyManager, Boolean(team && team.created_by === session?.user.id))
  const isGroup = team?.kind === 'adhoc'
  const joinCode = (team?.join_code as string | undefined) ?? ''
  const logoUrl = (team?.logo_url as string | undefined) ?? ''
  const colors = (team?.colors as { primary?: string; secondary?: string; gk?: string } | undefined) ?? {}

  async function onLogoPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !session) return
    setUploadingLogo(true)
    setBrandMsg(null)
    const up = await uploadTeamLogo(session.user.id, id, file)
    if (up.error || !up.url) {
      setBrandMsg(up.error ?? 'Échec du téléversement du logo.')
      setUploadingLogo(false)
      return
    }
    const res = await updateTeamBranding({ teamId: id, logoUrl: up.url })
    setUploadingLogo(false)
    if (res.error) setBrandMsg(res.error)
    else {
      setBrandMsg('Logo enregistré.')
      await reload()
    }
  }

  async function onSwitchKind(nextKind: TeamKind) {
    setBrandMsg(null)
    const res = await updateTeamBranding({ teamId: id, kind: nextKind })
    if (res.error) setBrandMsg(res.error)
    else {
      setBrandMsg(`Type basculé vers : ${teamKindLabel(nextKind)}.`)
      await reload()
    }
  }

  async function onToggleRole(profileId: string, currentRoles: string[], roleId: string) {
    const next = currentRoles.includes(roleId)
      ? currentRoles.filter((r) => r !== roleId)
      : [...currentRoles, roleId]
    const res = await updateTeamMemberRoles(id, profileId, next)
    if (res.error) setBrandMsg(res.error)
    else await reload()
  }

  async function onAddOpponent(e: React.FormEvent) {
    e.preventDefault()
    if (!oppName.trim() || !session) return
    setOppMsg(null)
    const res = await createExternalOpponent({
      ownerTeamId: id,
      name: oppName,
      city: oppCity,
      primaryColor: oppColor,
      inviteEmail: oppEmail,
      createdBy: session.user.id,
    })
    if (res.error) setOppMsg(res.error)
    else {
      setOppName('')
      setOppCity('')
      setOppEmail('')
      setOppMsg('Adversaire ajouté au carnet.')
      await reload()
    }
  }

  const inviteLink = joinCode ? `${window.location.origin}/demandes?code=${joinCode}` : ''
  const shareWa = joinCode
    ? `https://wa.me/?text=${encodeURIComponent(`Rejoins ${team?.name ?? 'notre groupe'} sur SUNU MATCH avec le code ${joinCode} : ${inviteLink}`)}`
    : ''

  return (
    <>
      <Section
        title={team ? `${isGroup ? 'Groupe' : 'Équipe fixe'} — ${team.name as string}` : 'Espace'}
        action={
          <Link to="/match/nouveau" className="btn-primary px-3 py-1.5 text-xs">
            + Nouveau match
          </Link>
        }
      >
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-line bg-night">
            {logoUrl ? (
              <img src={logoUrl} alt={`Logo ${team?.name ?? ''}`} className="h-full w-full object-cover" />
            ) : (
              <span className="text-xl font-bold" style={{ color: normalizeHexColor(colors.primary, '#16a34a') }}>
                {String(team?.name ?? 'SM').slice(0, 2).toUpperCase()}
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1 text-sm">
            <p className="text-xs font-medium text-ok">{teamKindLabel(team?.kind as string | undefined)}</p>
            {joinCode && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg border border-pitch/40 bg-pitch/10 px-2.5 py-1 font-mono text-xs font-bold tracking-wider">
                  Code : {joinCode}
                </span>
                <button
                  type="button"
                  className="btn-ghost px-2.5 py-1 text-xs"
                  onClick={() => {
                    void navigator.clipboard?.writeText(inviteLink)
                    setCopied(true)
                    window.setTimeout(() => setCopied(false), 2000)
                  }}
                >
                  {copied ? 'Lien copié ✓' : 'Copier le lien d’invitation'}
                </button>
                <a href={shareWa} target="_blank" rel="noreferrer" className="btn-ghost px-2.5 py-1 text-xs">
                  Partager WhatsApp
                </a>
              </div>
            )}
          </div>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line/60 pt-3 text-xs">
            <label className="btn-ghost cursor-pointer px-3 py-1.5">
              {uploadingLogo ? 'Téléversement…' : logoUrl ? 'Changer le logo' : 'Ajouter un logo'}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" disabled={uploadingLogo} onChange={(e) => void onLogoPick(e)} />
            </label>
            <button
              type="button"
              className="btn-ghost px-3 py-1.5"
              onClick={() => void onSwitchKind(isGroup ? 'fixed' : 'adhoc')}
            >
              Passer en {isGroup ? 'Équipe fixe' : 'Groupe (équipes variables)'}
            </button>
            <span className="text-ink/55">
              Gouvernance : {hasAnyManager ? 'géré par le(s) manager(s)' : 'géré par le capitaine (aucun manager)'}.
            </span>
          </div>
        )}
        {brandMsg && <p role="status" className="text-xs text-ok">{brandMsg}</p>}
      </Section>

      <Section title={`Membres & rôles (${members.length})`}>
        {members.length === 0 ? <Empty>Effectif vide.</Empty> : (
          <ul className="space-y-2 text-sm">
            {members.map((m) => {
              const pid = m.profile_id as string
              const roles = (m.roles as string[]) ?? []
              const open = editingRolesFor === pid
              return (
                <li key={pid} className="space-y-2 rounded-xl border border-line/60 bg-night/40 px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {(m.shirt_number as number) ? <span className="mr-2 text-ink/60">#{(m.shirt_number as number)}</span> : null}
                      <span className="font-medium">{names.get(pid) ?? 'Joueur'}</span>
                      {(m.position as string) ? <span className="ml-2 text-xs text-ink/55">{m.position as string}</span> : null}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-ink/60">
                        {roles.length ? roles.map(roleLabel).join(' · ') : 'Joueur'}
                      </span>
                      {canManage && (
                        <button
                          type="button"
                          className="btn-ghost px-2 py-1 text-xs"
                          onClick={() => setEditingRolesFor(open ? null : pid)}
                        >
                          {open ? 'Fermer' : 'Rôles'}
                        </button>
                      )}
                    </div>
                  </div>
                  {open && canManage && (
                    <div className="flex flex-wrap gap-1.5 border-t border-line/50 pt-2">
                      {TEAM_ROLE_OPTIONS.map((opt) => {
                        const active = roles.includes(opt.id)
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => void onToggleRole(pid, roles, opt.id)}
                            className={`rounded-full border px-2.5 py-1 text-xs font-medium ${active ? 'border-pitch bg-pitch/20 text-ink' : 'border-line text-ink/65'}`}
                          >
                            {active ? '✓ ' : '+ '}{opt.label}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Section>

      <InviteForm kind="team" targetId={id} title={isGroup ? 'Inviter un joueur ou co-admin dans le groupe' : 'Inviter dans l’équipe'} />

      {myMember && (
        <Section title="Demander un changement de poste ou numéro">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const num = reqNum.trim() ? Number(reqNum) : null
              void requestMemberProfileChange({ teamId: id, position: reqPos, shirtNumber: num, note: reqNote }).then(async (res) => {
                if (res.error) setReqMsg(res.error)
                else {
                  setReqPos('')
                  setReqNum('')
                  setReqNote('')
                  setReqMsg('Demande envoyée au manager / capitaine.')
                  await reload()
                }
              })
            }}
            className="grid gap-2 sm:grid-cols-[1fr_6rem_1fr_auto]"
          >
            <select aria-label="Nouveau poste souhaité" className="input text-sm" value={reqPos} onChange={(e) => setReqPos(e.target.value)}>
              <option value="">Nouveau poste…</option>
              {PLAYER_POSITIONS.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <input aria-label="Nouveau numéro" className="input text-sm" type="number" min={1} max={99} placeholder="N°" value={reqNum} onChange={(e) => setReqNum(e.target.value)} />
            <input aria-label="Note" className="input text-sm" placeholder="Note (optionnel)" value={reqNote} onChange={(e) => setReqNote(e.target.value)} />
            <button type="submit" className="btn-ghost min-h-[44px] px-3 text-xs">Demander</button>
          </form>
          {reqMsg && <p role="status" className="text-xs text-ok">{reqMsg}</p>}
          {canManage && changeReqs.filter((r) => r.status === 'pending').length > 0 && (
            <ul className="space-y-1.5 border-t border-line/60 pt-2 text-xs">
              {changeReqs.filter((r) => r.status === 'pending').map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line/60 px-2.5 py-2">
                  <span>
                    <b>{names.get(r.profile_id) ?? 'Joueur'}</b> demande :{' '}
                    {r.requested_position || 'même poste'}
                    {r.requested_shirt_number ? ` · #${r.requested_shirt_number}` : ''}
                    {r.note ? ` (${r.note})` : ''}
                  </span>
                  <div className="flex gap-1.5">
                    <button type="button" className="btn-primary px-2.5 py-1 text-xs" onClick={() => void decideMemberProfileChange(r.id, true).then(() => reload())}>
                      Approuver
                    </button>
                    <button type="button" className="btn-ghost px-2.5 py-1 text-xs text-alert" onClick={() => void decideMemberProfileChange(r.id, false).then(() => reload())}>
                      Refuser
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {!isGroup && (
        <Section title="Adversaires externes & historique des confrontations">
          <p className="text-xs text-ink/65">
            Répertorie les équipes adverses même si elles ne sont pas encore inscrites sur SUNU MATCH pour conserver tout leur historique de statistiques. Tu peux aussi les inviter à tout moment.
          </p>
          {canManage && (
            <form onSubmit={(e) => void onAddOpponent(e)} className="grid gap-2 rounded-xl border border-line/70 bg-night/50 p-3 sm:grid-cols-2">
              <label className="label">Nom de l’adversaire
                <input className="input mt-1" required minLength={2} placeholder="Ex. FC Liberté 6" value={oppName} onChange={(e) => setOppName(e.target.value)} />
              </label>
              <label className="label">Ville / Quartier (optionnel)
                <input className="input mt-1" placeholder="Ex. Dakar" value={oppCity} onChange={(e) => setOppCity(e.target.value)} />
              </label>
              <label className="label">E-mail d’invitation (optionnel)
                <input className="input mt-1" type="email" placeholder="contact@adversaire.sn" value={oppEmail} onChange={(e) => setOppEmail(e.target.value)} />
              </label>
              <div className="flex items-end gap-2">
                <label className="label">Couleur
                  <input type="color" className="mt-1 h-11 w-14 rounded-lg bg-night" value={oppColor} onChange={(e) => setOppColor(e.target.value)} />
                </label>
                <button type="submit" className="btn-primary flex-1 min-h-[44px] text-xs">
                  + Répertorier
                </button>
              </div>
              {oppMsg && <p role="status" className="col-span-full text-xs text-ok">{oppMsg}</p>}
            </form>
          )}

          {opponents.length > 0 && (
            <ul className="space-y-1.5 text-sm">
              {opponents.map((op) => {
                const waInvite = `https://wa.me/?text=${encodeURIComponent(`Votre équipe "${op.name}" est déjà suivie sur SUNU MATCH ! Créez votre espace gratuit pour récupérer vos stats et vidéos : ${window.location.origin}/login`)}`
                return (
                  <li key={op.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/60 px-3 py-2">
                    <span className="flex items-center gap-2">
                      <span className="h-3 w-3 rounded-full" style={{ background: op.primary_color }} />
                      <span className="font-medium">{op.name}</span>
                      {op.city && <span className="text-xs text-ink/55">· {op.city}</span>}
                      <span className="rounded-full border border-line px-2 py-0.5 text-[11px] text-ink/60">
                        {op.linked_team_id ? 'Sur SUNU MATCH ✓' : 'Externe nommé'}
                      </span>
                    </span>
                    <div className="flex items-center gap-2">
                      {!op.linked_team_id && (
                        <a href={waInvite} target="_blank" rel="noreferrer" className="btn-ghost px-2.5 py-1 text-xs">
                          Inviter
                        </a>
                      )}
                      {canManage && (
                        <button type="button" className="btn-ghost px-2 py-1 text-xs text-alert" onClick={() => void deleteExternalOpponent(op.id).then(() => reload())}>
                          Retirer
                        </button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}

          {history.length > 0 && (
            <div className="space-y-1.5 pt-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink/55">Bilan par adversaire</p>
              <div className="overflow-auto">
                <table className="w-full text-xs sm:text-sm">
                  <thead>
                    <tr className="text-ink/55">
                      <th className="py-1 text-left">Adversaire</th>
                      <th className="py-1 text-right">MJ</th>
                      <th className="py-1 text-right">V-N-D</th>
                      <th className="py-1 text-right">Buts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((h) => (
                      <tr key={h.opp_key} className="border-t border-line/50">
                        <td className="py-1.5 font-medium">
                          <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full" style={{ background: h.color }} />
                          {h.name}
                        </td>
                        <td className="py-1.5 text-right tabular-nums">{h.played}</td>
                        <td className="py-1.5 text-right tabular-nums">{h.wins}-{h.draws}-{h.losses}</td>
                        <td className="py-1.5 text-right tabular-nums">{h.goals_for}:{h.goals_against}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Section>
      )}

      <Section title={isGroup ? 'Matchs du groupe' : 'Matchs de l’équipe'}>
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

