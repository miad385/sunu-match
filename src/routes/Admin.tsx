import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { Activity, ArrowRight, Cpu, Film, ScrollText, ShieldCheck, UserCog, Users, Zap } from 'lucide-react'
import { adminNextAction, type PlatformMetrics } from '../components/admin/AdminPlatformPanels'
import { WORKSPACES, availableWorkspaces } from '../lib/workspaces'
import { personasOf } from '../lib/onboarding'
import { PersonaIcon } from '../components/ui/PersonaIcon'
import type { Persona } from '../lib/onboarding'
import RolePreview, { type PreviewCustomRole } from '../components/RolePreview'
import { AlphaAccessPanel, GpuQueuePanel, PlatformOverview, UsersCreditsPanel } from '../components/admin/AdminPlatformPanels'
import { AdminRatingsPanel } from '../components/admin/AdminRatingsPanel'
import { getEnginePreference, setEnginePreference } from '../lib/cloudDispatch'
import { deleteDraft } from '../lib/fieldDraft'
import { launchAndTrackRunpod, openLocalStudio } from '../lib/studioLauncher'
import { supabase } from '../lib/supabase'
import { r2UploadEnabled } from '../lib/upload-limit'
import { useApp } from '../store'

type Tab = 'overview' | 'queue' | 'matches' | 'ratings' | 'alpha' | 'users' | 'roles' | 'audit'

/** Sections de la console, une URL chacune (/admin/<section>), reprises dans le menu latéral. */
export const ADMIN_SECTIONS: Record<string, Tab> = {
  '': 'overview', 'file-gpu': 'queue', matchs: 'matches', notations: 'ratings', 'clients-alpha': 'alpha', utilisateurs: 'users', roles: 'roles', audit: 'audit',
}

const SECTION_TITLE: Record<Tab, string> = {
  overview: 'Vue d’ensemble', queue: 'File GPU et relances', matches: 'Matchs, moteur IA & notations', ratings: 'Système de notation joueur',
  alpha: 'Clients alpha', users: 'Utilisateurs et crédits', roles: 'Rôles et espaces', audit: 'Sessions et journal d’audit',
}
type RoleScope = 'platform' | 'org' | 'competition' | 'team' | 'match'

interface AdminSessionRow {
  id: string
  kind: string
  created_at: string
  expires_at: string
  revoked_at: string | null
}

interface AuditRow {
  id: number
  actor: string | null
  action: string
  entity: string
  entity_id: string | null
  created_at: string
}

interface CustomRoleRow extends PreviewCustomRole {
  is_system: boolean
  created_at: string
}

interface AssignmentRow {
  id: string
  scope: string
  scope_id: string | null
  profile_id: string
  role_slug: string
  created_at: string
}

interface AdminMatchRow {
  id: string
  format: string
  status: string
  score_a: number
  score_b: number
  kickoff_at: string | null
  created_at: string
  teamA: string
  teamB: string
  recordingId: string | null
  recordingStatus: string | null
  rawUri: string | null
  proxyUri: string | null
}

interface NamedItem {
  id: string
  name: string
}

const BASE_ROLES: Record<RoleScope, string[]> = {
  platform: ['super_admin', 'support', 'moderator'],
  org: ['owner', 'admin', 'manager', 'coach', 'analyst', 'media', 'member'],
  competition: ['organizer', 'commissioner', 'referee', 'scorer', 'camera_operator', 'analyst'],
  team: ['manager', 'coach', 'captain', 'staff', 'player', 'analyst'],
  match: ['recorder', 'camera_operator', 'referee', 'analyst', 'scorer'],
}

const SCOPE_LABELS: Record<RoleScope, string> = {
  platform: 'Plateforme',
  org: 'Club / Organisation',
  competition: 'Compétition',
  team: 'Équipe',
  match: 'Match',
}

const STATUS_BADGE: Record<string, string> = {
  draft: 'bg-ink/10 text-ink/75',
  recording: 'bg-amber-500/20 text-warn',
  uploaded: 'bg-sky-500/20 text-info',
  processing: 'bg-indigo-500/20 text-indigo-200',
  ready: 'bg-emerald-500/20 text-ok',
  failed: 'bg-red-500/20 text-bad',
  archived: 'bg-ink/10 text-ink/60',
  cancelled: 'bg-red-500/15 text-bad',
}

/**
 * Console Super Admin SUNU MATCH.
 * Centralise la gestion des matchs (suppression, dispatch RunPod direct, Studio RTX),
 * la création/attribution de rôles multi-portées, et l'audit des sessions.
 */
export default function Admin() {
  const { session } = useApp()
  const [params] = useSearchParams()
  const { section = '' } = useParams()
  const tab: Tab | undefined = ADMIN_SECTIONS[section]
  const [metrics, setMetrics] = useState<PlatformMetrics | null>(null)
  const [isSuper, setIsSuper] = useState<boolean | null>(null)
  const [roleFor, setRoleFor] = useState<string | null>(null)

  const [sessions, setSessions] = useState<AdminSessionRow[]>([])
  const [audit, setAudit] = useState<AuditRow[]>([])
  const [matches, setMatches] = useState<AdminMatchRow[]>([])
  const [orphanRecs, setOrphanRecs] = useState<{ id: string; match_id: string; status: string; created_at: string }[]>([])

  const [customRoles, setCustomRoles] = useState<CustomRoleRow[]>([])
  const [assignments, setAssignments] = useState<AssignmentRow[]>([])
  const [profiles, setProfiles] = useState<{ id: string; label: string }[]>([])
  const [orgs, setOrgs] = useState<NamedItem[]>([])
  const [comps, setComps] = useState<NamedItem[]>([])
  const [teams, setTeams] = useState<NamedItem[]>([])

  const [execMode, setExecModeState] = useState<'local' | 'runpod'>(() => getEnginePreference())
  const setExecMode = (mode: 'local' | 'runpod') => { setEnginePreference(mode); setExecModeState(mode) }
  const [manualRecId, setManualRecId] = useState('')
  const [dispatchMsg, setDispatchMsg] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [adminBusy, setAdminBusy] = useState(false)

  // Création de rôle personnalisé
  const [roleSlug, setRoleSlug] = useState('')
  const [roleLabel, setRoleLabel] = useState('')
  const [roleScope, setRoleScope] = useState<RoleScope>('org')
  const [roleBase, setRoleBase] = useState('member')
  const [rolePerms, setRolePerms] = useState('match.read, video.watch')
  const [roleDesc, setRoleDesc] = useState('')
  const [roleFeedback, setRoleFeedback] = useState<string | null>(null)

  // Attribution de rôle
  const [assignScope, setAssignScope] = useState<RoleScope>('org')
  const [assignTargetId, setAssignTargetId] = useState('')
  const [assignProfileId, setAssignProfileId] = useState('')
  const [assignRoleSlug, setAssignRoleSlug] = useState('admin')
  const [assignFeedback, setAssignFeedback] = useState<string | null>(null)

  // Création rapide d'espace
  const [spaceKind, setSpaceKind] = useState<'org' | 'team' | 'competition'>('org')
  const [spaceName, setSpaceName] = useState('')
  const [spaceCity, setSpaceCity] = useState('')
  const [spaceFeedback, setSpaceFeedback] = useState<string | null>(null)

  const desktop = window.matchMedia('(pointer: fine)').matches
  const r2Ready = r2UploadEnabled()
  const runpodEnvEnabled = import.meta.env.VITE_RUNPOD_QUEUE_ENABLED === 'true'

  const adminActive = useMemo(
    () => sessions.some((s) => s.kind === 'admin' && !s.revoked_at && Date.parse(s.expires_at) > Date.now()),
    [sessions],
  )

  const loadAll = useCallback(async (userId: string) => {
    const [sessRes, auditRes, matchRes, recRes, roleRes, assignRes, profRes, orgRes, compRes, teamRes] = await Promise.all([
      supabase.from('admin_sessions').select('id, kind, created_at, expires_at, revoked_at').eq('profile_id', userId).order('created_at', { ascending: false }).limit(10),
      supabase.from('audit_log').select('id, actor, action, entity, entity_id, created_at').order('id', { ascending: false }).limit(30),
      supabase.from('matches').select('id, format, status, score_a, score_b, kickoff_at, created_at').is('deleted_at', null).order('created_at', { ascending: false }).limit(40),
      supabase.from('recordings').select('id, match_id, status, raw_uri, proxy_uri, created_at').order('created_at', { ascending: false }).limit(40),
      supabase.from('custom_roles').select('slug, label, scope, base_role, permissions, description, is_system, created_at').order('scope').order('label'),
      supabase.from('role_assignments').select('id, scope, scope_id, profile_id, role_slug, created_at').order('created_at', { ascending: false }).limit(50),
      supabase.from('profiles_public').select('id, display_name').order('display_name').limit(100),
      supabase.from('organizations').select('id, name').order('name').limit(60),
      supabase.from('competitions').select('id, name').order('name').limit(60),
      supabase.from('teams').select('id, name').order('name').limit(60),
    ])

    setSessions((sessRes.data ?? []) as AdminSessionRow[])
    setAudit((auditRes.data ?? []) as AuditRow[])

    const matchRows = matchRes.data ?? []
    const matchIds = matchRows.map((m) => m.id)
    const { data: teamLinks } = matchIds.length
      ? await supabase.from('match_teams').select('match_id, side, label').in('match_id', matchIds)
      : { data: [] }

    const teamMap = new Map<string, { a?: string; b?: string }>()
    for (const tl of teamLinks ?? []) {
      const entry = teamMap.get(tl.match_id) ?? {}
      if (tl.side.toUpperCase() === 'A') entry.a = tl.label
      else entry.b = tl.label
      teamMap.set(tl.match_id, entry)
    }

    const recByMatch = new Map<string, { id: string; status: string; raw_uri: string | null; proxy_uri: string | null }>()
    for (const r of recRes.data ?? []) {
      if (!recByMatch.has(r.match_id)) recByMatch.set(r.match_id, r)
    }

    setMatches(
      matchRows.map((m) => {
        const names = teamMap.get(m.id)
        const rec = recByMatch.get(m.id)
        return {
          id: m.id,
          format: m.format,
          status: m.status,
          score_a: m.score_a,
          score_b: m.score_b,
          kickoff_at: m.kickoff_at,
          created_at: m.created_at,
          teamA: names?.a ?? 'Équipe A',
          teamB: names?.b ?? 'Équipe B',
          recordingId: rec?.id ?? null,
          recordingStatus: rec?.status ?? null,
          rawUri: rec?.raw_uri ?? null,
          proxyUri: rec?.proxy_uri ?? null,
        }
      }),
    )
    setOrphanRecs((recRes.data ?? []).map((r) => ({ id: r.id, match_id: r.match_id, status: r.status, created_at: r.created_at })))
    setCustomRoles((roleRes.data ?? []) as CustomRoleRow[])
    setAssignments((assignRes.data ?? []) as AssignmentRow[])
    setProfiles((profRes.data ?? []).map((p) => ({ id: p.id, label: p.display_name || p.id.slice(0, 8) })))
    setOrgs((orgRes.data ?? []) as NamedItem[])
    setComps((compRes.data ?? []) as NamedItem[])
    setTeams((teamRes.data ?? []) as NamedItem[])
  }, [])

  useEffect(() => {
    if (!session) return
    let active = true
    void (async () => {
      const { data: roles } = await supabase.from('platform_roles').select('role').eq('profile_id', session.user.id)
      const found = (roles ?? []).some((r) => r.role === 'super_admin')
      if (!active) return
      setRoleFor(session.user.id)
      setIsSuper(found)
      if (found) await loadAll(session.user.id)
    })()
    return () => { active = false }
  }, [session, loadAll])

  async function ensureAdminMode(): Promise<boolean> {
    if (adminActive) return true
    const { error } = await supabase.rpc('enable_admin_mode', { p_kind: 'admin' })
    if (error) {
      setDispatchMsg(error.message)
      return false
    }
    if (session) await loadAll(session.user.id)
    return true
  }

  async function toggleAdminMode() {
    if (!session || adminBusy) return
    setAdminBusy(true)
    try {
      if (adminActive) {
        await supabase.rpc('disable_admin_mode')
      } else {
        await supabase.rpc('enable_admin_mode', { p_kind: 'admin' })
      }
      await loadAll(session.user.id)
    } finally {
      setAdminBusy(false)
    }
  }

  async function launchRunpod(recId: string) {
    if (!recId.trim() || busyId) return
    setBusyId(recId)
    setDispatchMsg(null)
    try {
      const res = await launchAndTrackRunpod({
        recordingId: recId.trim(),
        sampleFps: 10,
        ensureAdmin: ensureAdminMode,
      })
      setDispatchMsg(res.message)
      if (session) await loadAll(session.user.id)
    } catch {
      setDispatchMsg('Impossible de joindre la file RunPod. Vérifie ta connexion.')
    } finally {
      setBusyId(null)
    }
  }

  async function deleteMatch(matchId: string) {
    if (busyId) return
    setBusyId(matchId)
    setDispatchMsg(null)
    try {
      const ok = await ensureAdminMode()
      if (!ok) return
      const { error } = await supabase.rpc('delete_my_match', { p_match_id: matchId })
      if (error) {
        setDispatchMsg(`Suppression impossible : ${error.message}`)
        return
      }
      deleteDraft(matchId)
      setConfirmDeleteId(null)
      setMatches((prev) => prev.filter((m) => m.id !== matchId))
      setDispatchMsg('Match supprimé proprement.')
    } finally {
      setBusyId(null)
    }
  }

  async function createCustomRole(event: React.FormEvent) {
    event.preventDefault()
    if (!session || busyId) return
    const slug = roleSlug.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_')
    if (!slug || !roleLabel.trim()) return
    setBusyId('create-role')
    setRoleFeedback(null)
    try {
      const ok = await ensureAdminMode()
      if (!ok) return
      const perms = rolePerms.split(',').map((s) => s.trim()).filter(Boolean)
      const { error } = await supabase.from('custom_roles').insert({
        slug,
        label: roleLabel.trim(),
        scope: roleScope,
        base_role: roleBase,
        permissions: perms,
        description: roleDesc.trim() || null,
        is_system: false,
        created_by: session.user.id,
      })
      if (error) {
        setRoleFeedback(`Erreur : ${error.message}`)
        return
      }
      setRoleSlug('')
      setRoleLabel('')
      setRoleDesc('')
      setRoleFeedback(`Rôle « ${slug} » créé et disponible pour attribution.`)
      await loadAll(session.user.id)
    } finally {
      setBusyId(null)
    }
  }

  async function assignRole(event: React.FormEvent) {
    event.preventDefault()
    if (!session || !assignProfileId || !assignRoleSlug || busyId) return
    if (assignScope !== 'platform' && !assignTargetId) {
      setAssignFeedback('Sélectionne d’abord une entité cible pour cette portée.')
      return
    }
    setBusyId('assign-role')
    setAssignFeedback(null)
    try {
      const ok = await ensureAdminMode()
      if (!ok) return
      const { error } = await supabase.rpc('admin_assign_role', {
        p_scope: assignScope,
        p_scope_id: assignScope === 'platform' ? (undefined as unknown as string) : assignTargetId,
        p_profile_id: assignProfileId,
        p_role: assignRoleSlug,
      })
      if (error) {
        setAssignFeedback(`Erreur : ${error.message}`)
        return
      }
      setAssignFeedback('Rôle attribué avec succès.')
      await loadAll(session.user.id)
    } finally {
      setBusyId(null)
    }
  }

  async function revokeAssignment(row: AssignmentRow) {
    if (!session || busyId) return
    setBusyId(row.id)
    try {
      const ok = await ensureAdminMode()
      if (!ok) return
      const { error } = await supabase.rpc('admin_revoke_role', {
        p_scope: row.scope,
        p_scope_id: (row.scope_id ?? undefined) as unknown as string,
        p_profile_id: row.profile_id,
        p_role: row.role_slug,
      })
      if (!error) await loadAll(session.user.id)
    } finally {
      setBusyId(null)
    }
  }

  async function createQuickSpace(event: React.FormEvent) {
    event.preventDefault()
    if (!session || !spaceName.trim() || busyId) return
    setBusyId('create-space')
    setSpaceFeedback(null)
    try {
      const { error } = await supabase.rpc('create_space', {
        p_kind: spaceKind,
        p_name: spaceName.trim(),
        p_city: spaceKind === 'org' ? spaceCity.trim() || undefined : undefined,
      })
      if (error) {
        setSpaceFeedback(`Erreur : ${error.message}`)
        return
      }
      setSpaceName('')
      setSpaceCity('')
      setSpaceFeedback('Espace créé et synchronisé.')
      await loadAll(session.user.id)
    } finally {
      setBusyId(null)
    }
  }

  const targetOptions = useMemo<NamedItem[]>(() => {
    if (assignScope === 'org') return orgs
    if (assignScope === 'competition') return comps
    if (assignScope === 'team') return teams
    if (assignScope === 'match') return matches.map((m) => ({ id: m.id, name: `${m.teamA} – ${m.teamB} (${m.format})` }))
    return []
  }, [assignScope, orgs, comps, teams, matches])

  const rolesForScope = useMemo(
    () => customRoles.filter((r) => r.scope === assignScope),
    [customRoles, assignScope],
  )

  const profileNameMap = useMemo(() => new Map(profiles.map((p) => [p.id, p.label])), [profiles])

  if (!session) return <p className="text-ink/50">Connecte-toi.</p>
  if (isSuper === null || roleFor !== session.user.id) return <p className="text-ink/50">Chargement…</p>
  if (!isSuper) return <p className="text-ink/50">Cette console est réservée au super administrateur.</p>

  if (!tab) return <Navigate to="/admin" replace />

  if (params.get('vue') === 'roles') {
    return (
      <div className="space-y-4">
        <Link className="btn-ghost" to="/admin/roles">Retour aux rôles</Link>
        <RolePreview customRoles={customRoles} />
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* En-tête de section : titre, état de la plateforme, mode administrateur */}
      <section className="sm-enter flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-pitch">Super admin</p>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">{SECTION_TITLE[tab]}</h1>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${adminActive ? 'bg-ok/15 text-ok' : 'bg-warn/15 text-warn'}`}>
              {adminActive ? 'Mode admin actif' : 'Lecture seule'}
            </span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${r2Ready ? 'bg-pitch/15 text-pitch' : 'bg-ink/10 text-ink/60'}`}>
              {r2Ready ? 'R2 actif' : 'R2 désactivé'}
            </span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${runpodEnvEnabled ? 'bg-info/15 text-info' : 'bg-ink/10 text-ink/60'}`}>
              {runpodEnvEnabled ? 'RunPod intégré' : 'RunPod prêt'}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={adminBusy} onClick={() => void toggleAdminMode()}
            className={`${adminActive ? 'btn-ghost' : 'btn-primary'} min-h-[44px] px-4 text-sm`}>
            <ShieldCheck className="h-4 w-4" aria-hidden />
            {adminBusy ? '…' : adminActive ? 'Quitter le mode admin' : 'Activer le mode admin (2 h)'}
          </button>
          {tab === 'roles' && <Link className="btn-ghost min-h-[44px] px-4 text-sm" to="/admin/roles?vue=roles">Aperçu des parcours</Link>}
        </div>
      </section>

      {dispatchMsg && (
        <p role="status" className="rounded-xl border border-ok/35 bg-ok/10 px-3 py-2 text-sm text-ok">{dispatchMsg}</p>
      )}

      {tab === 'overview' && <AdminOverview metrics={metrics} onMetrics={setMetrics} isSuper />}

      {tab === 'queue' && <GpuQueuePanel ensureAdminMode={ensureAdminMode} />}
      {tab === 'alpha' && <AlphaAccessPanel ensureAdminMode={ensureAdminMode} />}
      {tab === 'users' && <UsersCreditsPanel ensureAdminMode={ensureAdminMode} />}

      {/* ONGLET : Matchs, Suppression & Calcul IA */}
      {tab === 'matches' && (
        <div className="space-y-5">
          <section className="card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Moteur de traitement vidéo (ton choix pour tes lancements ; les autres comptes sont toujours sur RunPod)</h2>
              <div role="radiogroup" aria-label="Mode d'exécution" className="inline-flex rounded-xl border border-line bg-night p-1 text-xs">
                <button type="button" onClick={() => setExecMode('local')}
                  className={`rounded-lg px-3 py-1.5 font-semibold ${execMode === 'local' ? 'bg-pitch text-white' : 'text-ink/70'}`}>
                  Local · PC RTX
                </button>
                <button type="button" onClick={() => setExecMode('runpod')}
                  className={`rounded-lg px-3 py-1.5 font-semibold ${execMode === 'runpod' ? 'bg-pitch text-white' : 'text-ink/70'}`}>
                  En ligne · RunPod
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className={`space-y-2 rounded-xl border p-3.5 ${execMode === 'local' ? 'border-pitch bg-pitch/10' : 'border-line'}`}>
                <h3 className="font-semibold">Sur ce PC (Studio RTX · Pause / Reprise)</h3>
                <p className="text-xs text-ink/70">
                  {desktop
                    ? 'Analyse gratuite sur la carte graphique locale avec sauvegarde automatique toutes les 100 images (reprise après interruption).'
                    : 'Disponible sur Windows via le raccourci SUNU MATCH Studio (http://127.0.0.1:48763/).'}
                </p>
                <button
                  type="button"
                  className="btn-primary inline-flex text-xs"
                  onClick={() => {
                    void openLocalStudio().then((res) => setDispatchMsg(res.message))
                  }}
                >
                  Ouvrir le Studio local
                </button>
              </div>

              <div className={`space-y-2 rounded-xl border p-3.5 ${execMode === 'runpod' ? 'border-pitch bg-pitch/10' : 'border-line'}`}>
                <h3 className="font-semibold">En ligne · RunPod (1 clic, sans ouvrir RunPod)</h3>
                <p className="text-xs text-ink/70">
                  Déclenche directement la file cloud sur la vidéo du match (R2 ou proxy Supabase). Aucun lien externe requis.
                </p>
                <form
                  onSubmit={(e) => { e.preventDefault(); void launchRunpod(manualRecId) }}
                  className="flex flex-wrap items-center gap-2"
                >
                  <select className="input flex-1 text-xs" value={manualRecId} onChange={(e) => setManualRecId(e.target.value)}>
                    <option value="">Choisir un enregistrement…</option>
                    {orphanRecs.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.id.slice(0, 8)} · {r.status} · {new Date(r.created_at).toLocaleDateString('fr-FR')}
                      </option>
                    ))}
                  </select>
                  <button type="submit" className="btn-primary text-xs" disabled={!manualRecId || busyId !== null}>
                    {busyId === manualRecId ? 'Envoi…' : 'Lancer RunPod'}
                  </button>
                </form>
              </div>
            </div>
          </section>

          <section className="card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Matchs actifs sur la plateforme</h2>
              <span className="text-xs text-ink/50">{matches.length} match(s) non supprimé(s)</span>
            </div>

            {matches.length === 0 ? (
              <p className="text-sm text-ink/60">Aucun match actif pour le moment.</p>
            ) : (
              <div className="space-y-2.5">
                {matches.map((m) => (
                  <div key={m.id} className="flex flex-col gap-3 rounded-xl border border-line bg-night/70 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink">{m.teamA} — {m.teamB}</span>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[m.status] ?? 'bg-ink/10 text-ink/70'}`}>
                          {m.status}
                        </span>
                        <span className="rounded bg-ink/5 px-1.5 py-0.5 text-xs text-ink/65">{m.format}</span>
                        {m.rawUri?.startsWith('r2://') ? (
                          <span className="rounded bg-pitch/20 px-1.5 py-0.5 text-xs text-pitch">R2 direct</span>
                        ) : m.proxyUri ? (
                          <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-xs text-info">Proxy prêt</span>
                        ) : null}
                      </div>
                      <p className="text-xs text-ink/55">
                        Score {m.score_a}–{m.score_b} · {new Date(m.kickoff_at ?? m.created_at).toLocaleString('fr-FR')}
                        {m.recordingId ? ` · vidéo ${m.recordingId.slice(0, 8)} (${m.recordingStatus})` : ' · pas encore de vidéo'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Link to={`/match/${m.id}`} className="btn-ghost px-3 py-1.5 text-xs">Ouvrir</Link>
                      {m.recordingId && (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => void launchRunpod(m.recordingId!)}
                          className="btn-primary px-3 py-1.5 text-xs"
                        >
                          {busyId === m.recordingId ? 'Envoi…' : 'Lancer RunPod'}
                        </button>
                      )}
                      {confirmDeleteId === m.id ? (
                        <>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => void deleteMatch(m.id)}
                            className="rounded-xl border border-red-400/60 bg-red-500/20 px-3 py-1.5 text-xs font-semibold text-red-100"
                          >
                            {busyId === m.id ? 'Suppression…' : 'Confirmer'}
                          </button>
                          <button type="button" onClick={() => setConfirmDeleteId(null)} className="px-2 py-1 text-xs text-ink/60">
                            Annuler
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(m.id)}
                          className="rounded-xl border border-line px-3 py-1.5 text-xs text-ink/70 hover:border-red-400/40 hover:text-bad"
                        >
                          Supprimer
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <AdminRatingsPanel matches={matches} />
        </div>
      )}

      {tab === 'ratings' && (
        <AdminRatingsPanel matches={matches} />
      )}

      {/* ONGLET 2 : Rôles, Permissions & Création d'espaces */}
      {tab === 'roles' && (
        <div className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-2">
            {/* Création d'un rôle */}
            <form onSubmit={(e) => void createCustomRole(e)} className="card space-y-3">
              <h2 className="font-semibold">Créer un rôle personnalisé</h2>
              <p className="text-xs text-ink/60">Chaque rôle hérite d’un rôle de base RLS et ajoute ses libellés et permissions.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="label">Identifiant (slug)
                  <input className="input mt-1" required placeholder="ex: directeur_sportif" value={roleSlug} onChange={(e) => setRoleSlug(e.target.value)} />
                </label>
                <label className="label">Nom affiché
                  <input className="input mt-1" required placeholder="ex: Directeur sportif" value={roleLabel} onChange={(e) => setRoleLabel(e.target.value)} />
                </label>
                <label className="label">Portée
                  <select className="input mt-1" value={roleScope} onChange={(e) => {
                    const next = e.target.value as RoleScope
                    setRoleScope(next)
                    setRoleBase(BASE_ROLES[next][0])
                  }}>
                    {(Object.keys(SCOPE_LABELS) as RoleScope[]).map((s) => (
                      <option key={s} value={s}>{SCOPE_LABELS[s]}</option>
                    ))}
                  </select>
                </label>
                <label className="label">Droits RLS hérités
                  <select className="input mt-1" value={roleBase} onChange={(e) => setRoleBase(e.target.value)}>
                    {BASE_ROLES[roleScope].map((b) => <option key={b} value={b}>{b}</option>)}
                  </select>
                </label>
              </div>
              <label className="label">Permissions (séparées par des virgules)
                <input className="input mt-1" value={rolePerms} onChange={(e) => setRolePerms(e.target.value)} />
              </label>
              <label className="label">Description
                <input className="input mt-1" placeholder="Mission de ce rôle sur la plateforme" value={roleDesc} onChange={(e) => setRoleDesc(e.target.value)} />
              </label>
              <button type="submit" className="btn-primary text-xs" disabled={busyId !== null}>
                {busyId === 'create-role' ? 'Création…' : 'Enregistrer le rôle'}
              </button>
              {roleFeedback && <p role="status" className="text-xs text-ok">{roleFeedback}</p>}
            </form>

            {/* Attribution d'un rôle */}
            <form onSubmit={(e) => void assignRole(e)} className="card space-y-3">
              <h2 className="font-semibold">Attribuer un rôle à un utilisateur</h2>
              <p className="text-xs text-ink/60">Synchronise les droits en base de données (organisation, compétition, équipe, match ou plateforme).</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="label">Utilisateur
                  <select className="input mt-1" required value={assignProfileId} onChange={(e) => setAssignProfileId(e.target.value)}>
                    <option value="">Sélectionner…</option>
                    {profiles.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </select>
                </label>
                <label className="label">Portée
                  <select className="input mt-1" value={assignScope} onChange={(e) => {
                    const next = e.target.value as RoleScope
                    setAssignScope(next)
                    setAssignTargetId('')
                    const firstRole = customRoles.find((r) => r.scope === next)
                    if (firstRole) setAssignRoleSlug(firstRole.slug)
                  }}>
                    {(Object.keys(SCOPE_LABELS) as RoleScope[]).map((s) => (
                      <option key={s} value={s}>{SCOPE_LABELS[s]}</option>
                    ))}
                  </select>
                </label>
                {assignScope !== 'platform' && (
                  <label className="label">Cible ({SCOPE_LABELS[assignScope]})
                    <select className="input mt-1" required value={assignTargetId} onChange={(e) => setAssignTargetId(e.target.value)}>
                      <option value="">Choisir…</option>
                      {targetOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  </label>
                )}
                <label className="label">Rôle à attribuer
                  <select className="input mt-1" required value={assignRoleSlug} onChange={(e) => setAssignRoleSlug(e.target.value)}>
                    {rolesForScope.map((r) => (
                      <option key={r.slug} value={r.slug}>{r.label} ({r.slug})</option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="submit" className="btn-primary text-xs" disabled={busyId !== null}>
                  {busyId === 'assign-role' ? 'Attribution…' : 'Attribuer le rôle'}
                </button>
                <Link to="/inviter" className="btn-ghost text-xs">Créer un lien d’invitation</Link>
              </div>
              {assignFeedback && <p role="status" className="text-xs text-ok">{assignFeedback}</p>}
            </form>
          </div>

          {/* Création rapide Club / Équipe / Compétition */}
          <form onSubmit={(e) => void createQuickSpace(e)} className="card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Ajouter un club, une équipe ou une compétition</h2>
              <Link to="/espaces" className="text-xs text-pitch hover:underline">Voir Mes espaces →</Link>
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <select className="input text-sm" value={spaceKind} onChange={(e) => setSpaceKind(e.target.value as 'org' | 'team' | 'competition')}>
                <option value="org">Club / Organisation</option>
                <option value="team">Équipe</option>
                <option value="competition">Compétition</option>
              </select>
              <input className="input text-sm sm:col-span-2" required placeholder="Nom du club, équipe ou compétition" value={spaceName} onChange={(e) => setSpaceName(e.target.value)} />
              {spaceKind === 'org' ? (
                <input className="input text-sm" placeholder="Ville (ex: Dakar)" value={spaceCity} onChange={(e) => setSpaceCity(e.target.value)} />
              ) : (
                <button type="submit" className="btn-primary text-xs" disabled={busyId !== null}>Créer</button>
              )}
            </div>
            {spaceKind === 'org' && (
              <button type="submit" className="btn-primary text-xs" disabled={busyId !== null}>Créer l’organisation</button>
            )}
            {spaceFeedback && <p role="status" className="text-xs text-ok">{spaceFeedback}</p>}
          </form>

          {/* Attributions actives */}
          <section className="card space-y-3">
            <h2 className="font-semibold">Attributions récentes ({assignments.length})</h2>
            {assignments.length === 0 ? (
              <p className="text-xs text-ink/55">Aucune attribution enregistrée via le panneau pour l’instant.</p>
            ) : (
              <div className="space-y-1.5 text-xs">
                {assignments.map((a) => (
                  <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line/70 px-3 py-2">
                    <span>
                      <strong className="text-ink">{profileNameMap.get(a.profile_id) ?? a.profile_id.slice(0, 8)}</strong>{' '}
                      · <span className="text-pitch">{a.role_slug}</span>{' '}
                      · <span className="text-ink/60">{SCOPE_LABELS[a.scope as RoleScope] ?? a.scope}</span>
                      {a.scope_id && <span className="text-ink/60"> ({a.scope_id.slice(0, 8)})</span>}
                    </span>
                    <button type="button" onClick={() => void revokeAssignment(a)} disabled={busyId !== null}
                      className="rounded border border-line px-2 py-0.5 text-ink/70 hover:border-red-400/50 hover:text-bad">
                      Retirer
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Catalogue des rôles */}
          <section className="card space-y-3">
            <h2 className="font-semibold">Catalogue des rôles ({customRoles.length})</h2>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {customRoles.map((r) => (
                <div key={r.slug} className="rounded-xl border border-line bg-night/70 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">{r.label}</span>
                    <span className="rounded bg-ink/10 px-1.5 py-0.5 text-xs text-ink/70">
                      {SCOPE_LABELS[r.scope as RoleScope] ?? r.scope}
                    </span>
                  </div>
                  <p className="mt-1 text-ink/50">
                    slug: <code className="text-ink/75">{r.slug}</code> · base: {r.base_role ?? r.slug}
                  </p>
                  {r.description && <p className="mt-1 text-ink/65">{r.description}</p>}
                  <div className="mt-2 flex flex-wrap gap-1">
                    {r.permissions.slice(0, 4).map((p) => (
                      <span key={p} className="rounded bg-pitch/15 px-1.5 py-0.5 text-xs text-pitch">{p}</span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* ONGLET 3 : Sessions & Audit */}
      {tab === 'audit' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <section className="card space-y-2">
            <h2 className="font-semibold">Mes sessions de mode</h2>
            {sessions.length === 0 ? (
              <p className="text-sm text-ink/50">Aucune session pour l’instant.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {sessions.map((s) => (
                  <li key={s.id} className="flex items-center justify-between border-b border-line/50 py-1.5">
                    <span>{s.kind}</span>
                    <span className="text-xs text-ink/50">
                      {new Date(s.created_at).toLocaleString('fr-FR')} →{' '}
                      {s.revoked_at
                        ? 'révoquée'
                        : new Date(s.expires_at) > new Date()
                          ? `active jusqu’à ${new Date(s.expires_at).toLocaleTimeString('fr-FR')}`
                          : 'expirée'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card space-y-2">
            <h2 className="font-semibold">Journal d’audit (30 dernières entrées)</h2>
            {audit.length === 0 ? (
              <p className="text-sm text-ink/50">
                Active le mode Admin ou Support en haut de page pour consulter le journal d’audit.
              </p>
            ) : (
              <ul className="space-y-1 text-xs">
                {audit.map((a) => (
                  <li key={a.id} className="border-b border-line/50 py-1.5">
                    <span className="text-ink/60">{new Date(a.created_at).toLocaleString('fr-FR')}</span>{' '}
                    <span className="font-semibold">{a.action}</span>{' '}
                    <span className="text-ink/60">{a.entity} {a.entity_id?.slice(0, 8) ?? ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  )
}


const SHORTCUTS: { to: string; label: string; hint: string; icon: typeof Cpu }[] = [
  { to: '/admin/file-gpu', label: 'File GPU', hint: 'Relancer, basculer sur le PC', icon: Cpu },
  { to: '/admin/matchs', label: 'Matchs et moteur IA', hint: 'Supprimer, relancer, moteur', icon: Film },
  { to: '/admin/clients-alpha', label: 'Clients alpha', hint: 'Qui peut lancer des analyses', icon: Users },
  { to: '/admin/utilisateurs', label: 'Utilisateurs et crédits', hint: 'Comptes, crédits, rôles plateforme', icon: UserCog },
  { to: '/admin/roles', label: 'Rôles et espaces', hint: 'Rôles personnalisés, attributions', icon: Activity },
  { to: '/admin/audit', label: 'Journal d’audit', hint: 'Sessions admin et actions', icon: ScrollText },
]

/** Vue d'ensemble : priorité, santé de la plateforme, raccourcis, autres espaces du compte. */
function AdminOverview({ metrics, onMetrics }: { metrics: PlatformMetrics | null; onMetrics: (m: PlatformMetrics) => void; isSuper: boolean }) {
  const { session } = useApp()
  const todo = adminNextAction(metrics)
  const others = availableWorkspaces(personasOf(session), false)
  return (
    <div className="space-y-7">
      {todo && (
        <Link to={todo.to} className="sm-enter group flex min-h-[72px] items-center gap-4 rounded-2xl border border-alert/35 bg-alert/10 px-4 py-3 transition hover:bg-alert/15">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-alert text-white"><Zap className="h-5 w-5" aria-hidden /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-alert">À faire maintenant</span>
            <span className="block font-semibold text-ink">{todo.title}</span>
            <span className="block text-sm text-ink/65">{todo.detail}</span>
          </span>
          <ArrowRight className="h-5 w-5 shrink-0 text-ink/50" aria-hidden />
        </Link>
      )}
      <PlatformOverview onMetrics={onMetrics} />
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-ink">Piloter</h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SHORTCUTS.map(({ to, label, hint, icon: Icon }) => (
            <li key={to}>
              <Link to={to} className="card flex min-h-[72px] items-center gap-3 transition hover:border-ink/20">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-pitch/10 text-pitch"><Icon className="h-5 w-5" aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-ink">{label}</span>
                  <span className="block truncate text-xs text-ink/60">{hint}</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-ink/40" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-ink">Mes autres espaces</h2>
        <p className="text-sm text-ink/65">Tu gardes tes rôles métier : chaque espace s’ouvre sans le mode admin.</p>
        <ul className="flex flex-wrap gap-2">
          {others.map((id) => (
            <li key={id}>
              <Link to={`/e/${id}`} className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-line bg-card px-4 text-sm text-ink hover:border-ink/20">
                {id === 'general' ? null : <PersonaIcon persona={id as Persona} className="h-4 w-4 text-pitch" />}
                {WORKSPACES[id].label}
              </Link>
            </li>
          ))}
          <li>
            <Link to="/bienvenue" className="inline-flex min-h-[44px] items-center rounded-full border border-dashed border-line px-4 text-sm text-ink/70">Ajouter un rôle</Link>
          </li>
        </ul>
      </section>
    </div>
  )
}
