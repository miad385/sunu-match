import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { requestCloudAnalysis } from '../../lib/cloudDispatch'
import { supabase } from '../../lib/supabase'

/**
 * Lot 5A — Panneaux de pilotage de la console Super Admin.
 * Toutes les données viennent de RPC `security definer` qui revérifient
 * `is_super_admin()` (lecture) et `admin_mode_active()` (écriture) côté serveur.
 */

export interface PlatformMetrics {
  users: number
  users_7d: number
  matches: number
  matches_7d: number
  jobs_queued: number
  jobs_running: number
  jobs_failed_24h: number
  jobs_done_7d: number
  runpod_done_7d: number
  local_waiting: number
}

interface AdminJobRow {
  id: number
  match_id: string | null
  recording_id: string | null
  type: string
  status: string
  provider: string | null
  attempts: number
  error: string | null
  queued_at: string
  started_at: string | null
  finished_at: string | null
  remote_id: string | null
  engine: 'runpod' | 'local'
}

interface AdminUserRow {
  id: string
  display_name: string
  email: string | null
  created_at: string
  credits: number
  platform_roles: string[]
  matches_count: number
}

const JOB_BADGE: Record<string, string> = {
  queued: 'bg-amber-500/20 text-warn',
  running: 'bg-sky-500/20 text-info',
  done: 'bg-emerald-500/20 text-ok',
  failed: 'bg-red-500/20 text-bad',
  cancelled: 'bg-ink/10 text-ink/55',
}

function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

/** Priorité du super admin (« À faire maintenant ») d'après la santé de la plateforme. */
export function adminNextAction(m: PlatformMetrics | null): { title: string; detail: string; to: string } | null {
  if (!m) return null
  if (m.jobs_failed_24h > 0) return { title: `${m.jobs_failed_24h} analyse${m.jobs_failed_24h > 1 ? 's' : ''} en échec (24 h)`, detail: 'Relance sur RunPod ou bascule sur le PC local.', to: '/admin/file-gpu' }
  if (m.local_waiting > 0) return { title: `${m.local_waiting} analyse${m.local_waiting > 1 ? 's' : ''} attend${m.local_waiting > 1 ? 'ent' : ''} ton PC`, detail: 'Allume le studio local ou renvoie sur RunPod.', to: '/admin/file-gpu' }
  if (m.jobs_queued >= 5) return { title: `File GPU chargée : ${m.jobs_queued} analyses`, detail: 'Vérifie que RunPod suit le rythme.', to: '/admin/file-gpu' }
  return null
}

/** Tuiles de santé de la plateforme (utilisateurs, matchs, file GPU). */
export function PlatformOverview({ onMetrics }: { onMetrics?: (m: PlatformMetrics) => void } = {}) {
  const [metrics, setMetrics] = useState<PlatformMetrics | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void supabase.rpc('admin_platform_metrics').then(({ data, error: err }) => {
      if (!active) return
      if (err) setError(err.message)
      else { setMetrics(data as PlatformMetrics); onMetrics?.(data as PlatformMetrics) }
    })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (error) return <p className="text-sm text-warn">Métriques indisponibles : {error}</p>
  if (!metrics) return <p className="text-sm text-ink/50">Chargement des métriques…</p>

  const tiles: [string, number, string?][] = [
    ['Utilisateurs', metrics.users, `+${metrics.users_7d} sur 7 j`],
    ['Matchs actifs', metrics.matches, `+${metrics.matches_7d} sur 7 j`],
    ['Analyses en file', metrics.jobs_queued, `${metrics.local_waiting} en attente du PC`],
    ['Analyses en cours', metrics.jobs_running],
    ['Terminées (7 j)', metrics.jobs_done_7d, `${metrics.runpod_done_7d} sur RunPod`],
    ['Échecs (24 h)', metrics.jobs_failed_24h],
  ]
  return (
    <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {tiles.map(([label, value, hint]) => (
        <div key={label} className="card space-y-0.5 p-3">
          <div className="text-xs uppercase tracking-wide text-ink/50">{label}</div>
          <div className="text-2xl font-bold tabular-nums">{value}</div>
          {hint && <div className="text-xs text-ink/60">{hint}</div>}
        </div>
      ))}
    </section>
  )
}

/** File GPU : toutes les tâches, relance RunPod, bascule PC local, annulation. */
export function GpuQueuePanel({ ensureAdminMode }: { ensureAdminMode: () => Promise<boolean> }) {
  const [rows, setRows] = useState<AdminJobRow[]>([])
  const [filter, setFilter] = useState<'active' | 'all' | 'failed'>('active')
  const [busy, setBusy] = useState<number | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_list_jobs', { p_limit: 120 })
    if (error) { setMsg(error.message); return }
    setRows((data ?? []) as AdminJobRow[])
  }, [])

  useEffect(() => {
    void load()
    const timer = window.setInterval(() => { void load() }, 20_000)
    return () => window.clearInterval(timer)
  }, [load])

  const visible = rows.filter((r) =>
    filter === 'all' ? true : filter === 'failed' ? r.status === 'failed' : r.status === 'queued' || r.status === 'running',
  )

  async function relaunchCloud(row: AdminJobRow) {
    if (!row.recording_id) return
    setBusy(row.id)
    setMsg(null)
    const res = await requestCloudAnalysis(row.recording_id, 10)
    setMsg(res.ok ? `#${res.jobId} envoyé sur RunPod (${res.remoteId ?? '—'}).` : res.message)
    setBusy(null)
    void load()
  }

  async function routeLocal(row: AdminJobRow) {
    if (!row.recording_id) return
    setBusy(row.id)
    setMsg(null)
    if (await ensureAdminMode()) {
      const { data, error } = await supabase.rpc('admin_route_to_local', { p_recording_id: row.recording_id })
      setMsg(error ? error.message : `Tâche #${data} en file pour le PC local.`)
    }
    setBusy(null)
    void load()
  }

  async function cancel(row: AdminJobRow) {
    setBusy(row.id)
    setMsg(null)
    if (await ensureAdminMode()) {
      const { error } = await supabase.rpc('admin_job_cancel', { p_job_id: row.id })
      setMsg(error ? error.message : `Tâche #${row.id} annulée.`)
    }
    setBusy(null)
    void load()
  }

  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">File GPU & relances</h2>
        <div className="inline-flex rounded-xl border border-line bg-night p-1 text-xs">
          {([['active', 'En file / en cours'], ['failed', 'Échecs'], ['all', 'Toutes']] as const).map(([key, label]) => (
            <button key={key} type="button" onClick={() => setFilter(key)}
              className={`rounded-lg px-3 py-1 font-semibold ${filter === key ? 'bg-pitch text-white' : 'text-ink/70'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="text-xs text-ink/55">
        RunPod est le moteur par défaut de la plateforme. Une tâche « local » attend le Studio PC : bascule-la sur RunPod en un clic.
      </p>
      {msg && <p role="status" className="text-xs text-info">{msg}</p>}
      {visible.length === 0 ? (
        <p className="text-sm text-ink/60">Aucune tâche dans cette vue.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="text-ink/50">
              <tr>
                <th className="py-1.5 pr-2">#</th>
                <th className="pr-2">Type</th>
                <th className="pr-2">Statut</th>
                <th className="pr-2">Moteur</th>
                <th className="pr-2">Mis en file</th>
                <th className="pr-2">Match</th>
                <th className="pr-2">Erreur</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id} className="border-t border-line align-top">
                  <td className="py-1.5 pr-2 font-mono">{row.id}</td>
                  <td className="pr-2">{row.type}</td>
                  <td className="pr-2">
                    <span className={`rounded-full px-2 py-0.5 font-semibold ${JOB_BADGE[row.status] ?? 'bg-ink/10'}`}>{row.status}</span>
                  </td>
                  <td className="pr-2">{row.engine === 'runpod' ? `RunPod${row.remote_id ? ' ✓' : ''}` : 'PC local'}</td>
                  <td className="pr-2">{fmtDate(row.queued_at)}</td>
                  <td className="pr-2">
                    {row.match_id ? <Link className="text-pitch underline" to={`/match/${row.match_id}`}>{row.match_id.slice(0, 8)}</Link> : '—'}
                  </td>
                  <td className="max-w-[220px] truncate pr-2 text-ink/55" title={row.error ?? ''}>{row.error ?? ''}</td>
                  <td className="whitespace-nowrap text-right">
                    {row.type === 'detect' && row.status !== 'running' && (
                      <button type="button" className="btn-primary px-2 py-0.5 text-xs" disabled={busy !== null}
                        onClick={() => void relaunchCloud(row)}>
                        {busy === row.id ? '…' : 'RunPod'}
                      </button>
                    )}
                    {row.type === 'detect' && row.engine === 'runpod' && row.status !== 'running' && (
                      <button type="button" className="btn-ghost ml-1 px-2 py-0.5 text-xs" disabled={busy !== null}
                        onClick={() => void routeLocal(row)}>
                        PC local
                      </button>
                    )}
                    {(row.status === 'queued' || row.status === 'running') && (
                      <button type="button" className="ml-1 rounded-lg border border-red-400/40 px-2 py-0.5 text-xs text-bad" disabled={busy !== null}
                        onClick={() => void cancel(row)}>
                        Annuler
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

/** Utilisateurs : recherche, rôles plateforme, matchs, solde et attribution de crédits. */
export function UsersCreditsPanel({ ensureAdminMode }: { ensureAdminMode: () => Promise<boolean> }) {
  const [rows, setRows] = useState<AdminUserRow[]>([])
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<AdminUserRow | null>(null)
  const [delta, setDelta] = useState('10')
  const [reason, setReason] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async (search: string) => {
    const { data, error } = await supabase.rpc('admin_list_users', { p_search: search || null, p_limit: 100 })
    if (error) { setMsg(error.message); return }
    setRows((data ?? []) as AdminUserRow[])
  }, [])

  useEffect(() => { void load('') }, [load])

  async function grant(event: React.FormEvent) {
    event.preventDefault()
    if (!selected) return
    const amount = Number(delta.replace(',', '.'))
    if (!Number.isFinite(amount) || amount === 0) { setMsg('Montant invalide.'); return }
    setBusy(true)
    setMsg(null)
    if (await ensureAdminMode()) {
      const { data, error } = await supabase.rpc('admin_credits_grant', {
        p_profile: selected.id, p_delta: amount, p_reason: reason,
      })
      if (error) setMsg(error.message)
      else {
        setMsg(`${selected.display_name} : nouveau solde ${Number(data).toLocaleString('fr-FR')} crédits.`)
        setReason('')
        void load(query)
      }
    }
    setBusy(false)
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
      <section className="card space-y-3">
        <form onSubmit={(e) => { e.preventDefault(); void load(query) }} className="flex gap-2">
          <input className="input flex-1 text-sm" placeholder="Nom ou e-mail…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <button type="submit" className="btn-ghost text-xs">Rechercher</button>
        </form>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="text-ink/50">
              <tr>
                <th className="py-1.5 pr-2">Utilisateur</th>
                <th className="pr-2">Inscrit</th>
                <th className="pr-2">Rôles</th>
                <th className="pr-2 text-right">Matchs</th>
                <th className="pr-2 text-right">Crédits</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id} className={`border-t border-line ${selected?.id === u.id ? 'bg-pitch/10' : ''}`}>
                  <td className="py-1.5 pr-2">
                    <div className="font-semibold text-ink/90">{u.display_name}</div>
                    <div className="text-ink/60">{u.email ?? '—'}</div>
                  </td>
                  <td className="pr-2">{new Date(u.created_at).toLocaleDateString('fr-FR')}</td>
                  <td className="pr-2">{u.platform_roles.length ? u.platform_roles.join(', ') : '—'}</td>
                  <td className="pr-2 text-right tabular-nums">{u.matches_count}</td>
                  <td className="pr-2 text-right tabular-nums">{Number(u.credits).toLocaleString('fr-FR')}</td>
                  <td className="text-right">
                    <button type="button" className="btn-ghost px-2 py-0.5 text-xs" onClick={() => setSelected(u)}>Crédits</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="card space-y-3">
        <h2 className="font-semibold">Attribuer ou retirer des crédits</h2>
        {selected ? (
          <form onSubmit={(e) => void grant(e)} className="space-y-2 text-sm">
            <p className="text-ink/70">{selected.display_name} · solde actuel {Number(selected.credits).toLocaleString('fr-FR')}</p>
            <label className="block text-xs text-ink/60">
              Montant (négatif pour retirer)
              <input className="input mt-1 w-full" inputMode="decimal" value={delta} onChange={(e) => setDelta(e.target.value)} />
            </label>
            <label className="block text-xs text-ink/60">
              Motif (journalisé)
              <input className="input mt-1 w-full" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Geste commercial, test, remboursement…" />
            </label>
            <button type="submit" className="btn-primary w-full text-xs" disabled={busy}>{busy ? '…' : 'Valider'}</button>
          </form>
        ) : (
          <p className="text-sm text-ink/55">Choisis un utilisateur dans la liste.</p>
        )}
        {msg && <p role="status" className="text-xs text-info">{msg}</p>}
      </section>
    </div>
  )
}

interface AlphaRow { email: string; note: string | null; created_at: string; has_account: boolean; display_name: string | null }

/**
 * Alpha privée : e-mails autorisés à lancer l'analyse IA (GPU). Liste vide = ouvert à tous.
 * Les super admins y sont ajoutés automatiquement et gardent toujours l'accès.
 */
export function AlphaAccessPanel({ ensureAdminMode }: { ensureAdminMode: () => Promise<boolean> }) {
  const [rows, setRows] = useState<AlphaRow[]>([])
  const [email, setEmail] = useState('')
  const [note, setNote] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_alpha_list')
    if (error) { setMsg(error.message); return }
    setRows((data ?? []) as AlphaRow[])
  }, [])

  useEffect(() => { void load() }, [load])

  async function add(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setMsg(null)
    if (await ensureAdminMode()) {
      const { error } = await supabase.rpc('admin_alpha_add', { p_email: email, p_note: note || null })
      if (error) setMsg(error.message)
      else { setMsg(`${email.trim().toLowerCase()} peut lancer l’analyse IA.`); setEmail(''); setNote(''); void load() }
    }
    setBusy(false)
  }

  async function remove(target: string) {
    setBusy(true)
    setMsg(null)
    if (await ensureAdminMode()) {
      const { error } = await supabase.rpc('admin_alpha_remove', { p_email: target })
      if (error) setMsg(error.message)
      else { setMsg(`${target} retiré de l’alpha.`); void load() }
    }
    setBusy(false)
  }

  return (
    <section className="card space-y-3">
      <div>
        <h2 className="font-semibold">Clients alpha · accès à l’analyse IA</h2>
        <p className="text-sm text-ink/70">
          {rows.length
            ? `${rows.length} compte${rows.length > 1 ? 's' : ''} autorisé${rows.length > 1 ? 's' : ''}. Les autres comptes peuvent filmer et importer, mais pas lancer de calcul GPU. Les super admins sont toujours autorisés.`
            : 'Liste vide : tout compte connecté peut lancer l’analyse IA.'}
        </p>
      </div>
      <form onSubmit={(e) => void add(e)} className="grid gap-2 sm:grid-cols-[2fr_2fr_auto]">
        <input className="input min-h-[44px] text-sm" type="email" required placeholder="email@client.com" aria-label="E-mail du client alpha"
          value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className="input min-h-[44px] text-sm" placeholder="Note (club, ville…)" aria-label="Note"
          value={note} onChange={(e) => setNote(e.target.value)} />
        <button type="submit" className="btn-primary min-h-[44px] text-sm" disabled={busy}>Ajouter</button>
      </form>
      <p className="text-xs text-ink/60">Le client peut être ajouté avant même de créer son compte : l’accès s’active dès qu’il se connecte avec cet e-mail.</p>
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.email} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <div className="min-w-0">
              <div className="font-medium text-ink/90">{r.display_name ?? r.email}</div>
              <div className="text-xs text-ink/60">
                {r.display_name ? `${r.email} · ` : ''}{r.has_account ? 'compte créé' : 'pas encore inscrit'}{r.note ? ` · ${r.note}` : ''}
              </div>
            </div>
            <button type="button" className="btn-ghost min-h-[44px] px-3 text-xs" disabled={busy} onClick={() => void remove(r.email)}>Retirer</button>
          </li>
        ))}
      </ul>
      {msg && <p role="status" className="text-sm text-info">{msg}</p>}
    </section>
  )
}
