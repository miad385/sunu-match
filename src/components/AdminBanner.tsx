import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useApp } from '../store'

interface ActiveSession {
  id: string
  kind: 'admin' | 'support'
  expires_at: string
}

/**
 * Bandeau du mode admin / support (docs/09 §1.5) : visible uniquement pour un
 * super_admin. Hors session, il propose l'activation ; pendant une session,
 * il rappelle en permanence que les pouvoirs étendus sont actifs, avec
 * l'heure d'expiration et la sortie en un geste. Chaque activation est
 * journalisée en base (audit_log) — le bandeau n'est qu'un affichage.
 */
export default function AdminBanner() {
  const { session } = useApp()
  const [isSuper, setIsSuper] = useState(false)
  const [active, setActive] = useState<ActiveSession | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    if (!session) { setIsSuper(false); setActive(null); return }
    const { data: roles } = await supabase
      .from('platform_roles')
      .select('role')
      .eq('role', 'super_admin')
    setIsSuper((roles ?? []).length > 0)
    const { data: sessions } = await supabase
      .from('admin_sessions')
      .select('id, kind, expires_at')
      .gt('expires_at', new Date().toISOString())
      .is('revoked_at', null)
      .order('expires_at', { ascending: false })
      .limit(1)
    setActive((sessions?.[0] as ActiveSession | undefined) ?? null)
  }, [session])

  useEffect(() => {
    void refresh()
    const t = setInterval(() => void refresh(), 30_000)
    return () => clearInterval(t)
  }, [refresh])

  if (!session || !isSuper) return null

  async function enable(kind: 'admin' | 'support') {
    setBusy(true)
    await supabase.rpc('enable_admin_mode', { p_kind: kind })
    await refresh()
    setBusy(false)
  }

  async function disable() {
    setBusy(true)
    await supabase.rpc('disable_admin_mode')
    await refresh()
    setBusy(false)
  }

  if (active) {
    const end = new Date(active.expires_at)
    return (
      <div
        role="status"
        className="flex min-h-[44px] items-center justify-between gap-2 bg-amber-400 px-4 py-2 text-sm font-semibold text-black"
      >
        <span>
          {active.kind === 'admin' ? '⚠️ Mode administrateur actif' : '👁 Mode support actif'} — expire à{' '}
          {end.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}. Toutes tes actions
          sont journalisées.
        </span>
        <span className="flex items-center gap-2">
          <Link to="/admin" className="underline">Console</Link>
          <button
            onClick={() => void disable()}
            disabled={busy}
            className="min-h-[36px] rounded bg-black px-3 text-white"
          >
            Quitter
          </button>
        </span>
      </div>
    )
  }

  return (
    <div className="flex min-h-[44px] items-center justify-between gap-2 border-b border-amber-400/30 bg-amber-400/10 px-4 py-2 text-xs text-amber-200">
      <span>Tu es super administrateur. Hors mode admin, tu es un utilisateur comme les autres.</span>
      <span className="flex items-center gap-2">
        <button onClick={() => void enable('support')} disabled={busy} className="min-h-[36px] rounded border border-amber-300/40 px-3">
          Mode support
        </button>
        <button onClick={() => void enable('admin')} disabled={busy} className="min-h-[36px] rounded bg-amber-400 px-3 font-semibold text-black">
          Activer le mode admin
        </button>
      </span>
    </div>
  )
}
