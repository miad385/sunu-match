import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useApp } from '../store'

export interface AdminSessionState {
  id: string
  kind: 'admin' | 'support'
  expires_at: string
}

/**
 * Hook unique d'état Super Admin / session d'élévation.
 * Lot 5A : détection à l'exécution, y compris sur le build public Netlify. Le rôle
 * vient de `platform_roles` (lisible par son seul titulaire, RLS) et chaque action
 * sensible reste vérifiée côté serveur (`is_super_admin` / `admin_mode_active`).
 * Un compte standard ne voit rien et n'obtient rien de plus.
 */
export function useSuperAdmin(pollMs = 0) {
  const userId = useApp((s) => s.session?.user.id ?? null)
  const [isSuperAdmin, setIsSuperAdmin] = useState(false)
  const [activeSession, setActiveSession] = useState<AdminSessionState | null>(null)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)

  const refresh = useCallback(async () => {
    if (!userId) {
      setIsSuperAdmin(false)
      setActiveSession(null)
      setReady(true)
      return
    }
    const { data: roles } = await supabase
      .from('platform_roles')
      .select('role')
      .eq('profile_id', userId)
    const found = (roles ?? []).some((r) => (r as { role?: string }).role === 'super_admin')
    setIsSuperAdmin(found)
    if (!found) {
      setActiveSession(null)
      setReady(true)
      return
    }
    const { data: sessions } = await supabase
      .from('admin_sessions')
      .select('id, kind, expires_at')
      .eq('profile_id', userId)
      .gt('expires_at', new Date().toISOString())
      .is('revoked_at', null)
      .order('expires_at', { ascending: false })
      .limit(1)
    setActiveSession((sessions?.[0] as AdminSessionState | undefined) ?? null)
    setReady(true)
  }, [userId])

  useEffect(() => {
    void refresh()
    if (!pollMs) return
    const timer = window.setInterval(() => {
      void refresh()
    }, pollMs)
    return () => window.clearInterval(timer)
  }, [pollMs, refresh])

  const enableMode = useCallback(
    async (kind: 'admin' | 'support' = 'admin') => {
      setBusy(true)
      const { error } = await supabase.rpc('enable_admin_mode', { p_kind: kind })
      await refresh()
      setBusy(false)
      return !error
    },
    [refresh],
  )

  const disableMode = useCallback(async () => {
    setBusy(true)
    await supabase.rpc('disable_admin_mode')
    await refresh()
    setBusy(false)
  }, [refresh])

  return {
    isSuperAdmin,
    adminActive: activeSession?.kind === 'admin',
    activeSession,
    busy,
    ready,
    refresh,
    enableMode,
    disableMode,
  }
}
