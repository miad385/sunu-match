import { useEffect, useState } from 'react'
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
  const [isSuper, setIsSuper] = useState<boolean | null>(null)
  const [audit, setAudit] = useState<Dict[]>([])
  const [sessions, setSessions] = useState<Dict[]>([])

  useEffect(() => {
    if (!session) return
    void (async () => {
      const { data: roles } = await supabase.from('platform_roles').select('role')
      const found = (roles ?? []).some((r) => (r as Dict).role === 'super_admin')
      setIsSuper(found)
      if (!found) return
      const { data: s } = await supabase
        .from('admin_sessions')
        .select('id, kind, created_at, expires_at, revoked_at')
        .order('created_at', { ascending: false })
        .limit(10)
      setSessions((s ?? []) as Dict[])
      const { data: a } = await supabase
        .from('audit_log')
        .select('id, actor, action, entity, entity_id, created_at')
        .order('id', { ascending: false })
        .limit(30)
      setAudit((a ?? []) as Dict[])
    })()
  }, [session])

  if (!session) return <p className="text-white/50">Connecte-toi.</p>
  if (isSuper === null) return <p className="text-white/50">Chargement…</p>
  if (!isSuper) return <p className="text-white/50">Cette console est réservée au super administrateur.</p>

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Console d'administration</h1>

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
