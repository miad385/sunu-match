import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import RolePreview from '../components/RolePreview'
import { supabase } from '../lib/supabase'
import { useApp } from '../store'

type Dict = Record<string, unknown>

/**
 * Console d'administration plateforme (docs/09 §3, portée plateforme).
 * Réservée au super_admin. Le journal d'audit n'est lisible QUE pendant une
 * session de mode admin ou support active (politique audit_log_admin_select) :
 * si la liste est vide alors qu'une session est active, c'est qu'il n'y a
 * encore rien à voir.
 */
export default function Admin() {
  const { session } = useApp()
  const [params] = useSearchParams()
  const [isSuper, setIsSuper] = useState<boolean | null>(null)
  const [roleFor, setRoleFor] = useState<string | null>(null)
  const [audit, setAudit] = useState<Dict[]>([])
  const [sessions, setSessions] = useState<Dict[]>([])
  const [recordings, setRecordings] = useState<Dict[]>([])
  const [recordingId, setRecordingId] = useState('')
  const [execMode, setExecMode] = useState<'local' | 'runpod'>('local')
  const [dispatchMessage, setDispatchMessage] = useState('')
  const [sending, setSending] = useState(false)
  const desktop = window.matchMedia('(pointer: fine)').matches
  const onlineConfigured = import.meta.env.VITE_RUNPOD_QUEUE_ENABLED === 'true'

  useEffect(() => {
    if (!session) return
    let current = true
    void (async () => {
      const { data: roles } = await supabase.from('platform_roles').select('role').eq('profile_id', session.user.id)
      const found = (roles ?? []).some((r) => (r as Dict).role === 'super_admin')
      if (!current) return
      setSessions([])
      setAudit([])
      setRecordingId('')
      setDispatchMessage('')
      setRoleFor(session.user.id)
      setIsSuper(found)
      if (!found) return
      const { data: s } = await supabase
        .from('admin_sessions')
        .select('id, kind, created_at, expires_at, revoked_at')
        .eq('profile_id', session.user.id)
        .order('created_at', { ascending: false })
        .limit(10)
      if (current) setSessions((s ?? []) as Dict[])
      const { data: a } = await supabase
        .from('audit_log')
        .select('id, actor, action, entity, entity_id, created_at')
        .order('id', { ascending: false })
        .limit(30)
      if (current) setAudit((a ?? []) as Dict[])
      const { data: recs } = await supabase
        .from('recordings')
        .select('id, match_id, status, created_at')
        .order('created_at', { ascending: false })
        .limit(10)
      if (current) setRecordings((recs ?? []) as Dict[])
    })()
    return () => { current = false }
  }, [session])

  if (!session) return <p className="text-white/50">Connecte-toi.</p>
  if (isSuper === null || roleFor !== session.user.id) return <p className="text-white/50">Chargement…</p>
  if (!isSuper) return <p className="text-white/50">Cette console est réservée au super administrateur.</p>

  if (params.get('vue') === 'roles') return <div className="space-y-4">
    <Link className="btn-ghost" to="/admin">Retour à l’administration</Link>
    <RolePreview />
  </div>

  const adminActive = sessions.some((s) => s.kind === 'admin' && !s.revoked_at && Date.parse(s.expires_at as string) > Date.now())

  async function queueOnline(event: React.FormEvent) {
    event.preventDefault()
    if (!onlineConfigured || !adminActive || sending) return
    setSending(true)
    try {
      const { data, error } = await supabase.rpc('queue_runpod_analysis', { p_recording_id: recordingId.trim() })
      setDispatchMessage(error?.message ?? `Analyse en ligne en attente · tâche ${data}`)
    } catch {
      setDispatchMessage('Impossible de contacter la file. Réessaie lorsque la connexion revient.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Console d'administration</h1>
      <Link className="btn-ghost" to="/admin?vue=roles">Tester les rôles</Link>

      <section className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Traitement vidéo · choix Super Admin</h2>
          <div role="radiogroup" aria-label="Mode d'exécution" className="inline-flex rounded-xl border border-line bg-night p-1 text-xs">
            <button type="button" onClick={() => setExecMode('local')}
              className={`rounded-lg px-3 py-1 font-semibold ${execMode === 'local' ? 'bg-pitch text-white' : 'text-white/70'}`}>
              Local · PC RTX
            </button>
            <button type="button" onClick={() => setExecMode('runpod')}
              className={`rounded-lg px-3 py-1 font-semibold ${execMode === 'runpod' ? 'bg-pitch text-white' : 'text-white/70'}`}>
              En ligne · RunPod
            </button>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className={`space-y-2 rounded-xl border p-3 ${execMode === 'local' ? 'border-pitch bg-pitch/10' : 'border-line'}`}>
            <h3 className="font-semibold">Sur ce PC (GPU local)</h3>
            <p className="text-sm text-white/70">
              {desktop
                ? 'Ouvre le Studio depuis le raccourci du Bureau, puis sélectionne la vidéo originale. Le calcul utilise la carte graphique de ce PC.'
                : 'Disponible depuis un PC Windows équipé du Studio local (http://127.0.0.1:48763/).'}
            </p>
            <a className="btn-primary inline-flex" href="http://127.0.0.1:48763/" target="_blank" rel="noreferrer">Ouvrir le Studio local</a>
          </div>
          <div className={`space-y-2 rounded-xl border p-3 ${execMode === 'runpod' ? 'border-pitch bg-pitch/10' : 'border-line'}`}>
            <h3 className="font-semibold">En ligne · RunPod (facturable)</h3>
            <p className="text-sm text-white/70">Analyse l’aperçu d’un enregistrement déjà envoyé. L’exécution GPU est facturable.</p>
            {!onlineConfigured ? <p className="text-sm text-white/60">En attente de configuration.</p>
              : !adminActive ? <p className="text-sm text-white/60">Active le mode administrateur, puis rouvre cette console.</p>
                : <form onSubmit={(event) => void queueOnline(event)} className="space-y-2">
                  {recordings.length > 0 && (
                    <label className="label">Enregistrements récents
                      <select className="input mt-1" value={recordingId} onChange={(event) => setRecordingId(event.target.value)}>
                        <option value="">Sélectionner un enregistrement…</option>
                        {recordings.map((r) => (
                          <option key={r.id as string} value={r.id as string}>
                            {(r.id as string).slice(0, 8)} · {r.status as string} · {new Date(r.created_at as string).toLocaleDateString('fr-FR')}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="label">Identifiant de l’enregistrement
                    <input className="input mt-1" value={recordingId} required
                      pattern="[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}"
                      onChange={(event) => setRecordingId(event.target.value)} />
                  </label>
                  <button className="btn-primary" disabled={sending}>{sending ? 'Mise en file…' : 'Mettre en file sur RunPod'}</button>
                </form>}
            {dispatchMessage && <p role="status" className="text-sm text-white/80">{dispatchMessage}</p>}
          </div>
        </div>
      </section>

      <section className="card space-y-2">
        <h2 className="font-semibold">Mes sessions de mode</h2>
        {sessions.length === 0 ? (
          <p className="text-sm text-white/50">Aucune session pour l'instant.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {sessions.map((s) => (
              <li key={s.id as string} className="flex items-center justify-between border-b border-line/50 py-1.5">
                <span>{s.kind as string}</span>
                <span className="text-xs text-white/50">
                  {new Date(s.created_at as string).toLocaleString('fr-FR')} →{' '}
                  {(s.revoked_at as string)
                    ? 'révoquée'
                    : new Date(s.expires_at as string) > new Date()
                      ? `active jusqu'à ${new Date(s.expires_at as string).toLocaleTimeString('fr-FR')}`
                      : 'expirée'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card space-y-2">
        <h2 className="font-semibold">Journal d'audit (30 dernières entrées)</h2>
        {audit.length === 0 ? (
          <p className="text-sm text-white/50">
            Rien à afficher. Le journal n'est lisible que pendant une session de mode admin
            ou support active (bandeau en haut de page).
          </p>
        ) : (
          <ul className="space-y-1 text-xs">
            {audit.map((a) => (
              <li key={a.id as string} className="border-b border-line/50 py-1.5">
                <span className="text-white/40">{new Date(a.created_at as string).toLocaleString('fr-FR')}</span>{' '}
                <span className="font-semibold">{a.action as string}</span>{' '}
                <span className="text-white/60">
                  {(a.entity as string) ?? ''} {(a.entity_id as string)?.slice(0, 8) ?? ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
