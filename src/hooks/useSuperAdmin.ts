import { useCallback, useEffect, useState } from 'react'
import { ENABLE_LOCAL_ADMIN } from '../lib/features'
import { supabase } from '../lib/supabase'
import { useApp } from '../store'

export interface AdminSessionState {
  id: string
  kind: 'admin' | 'support'
  expires_at: string
}

/**
 * Hook unique d'état Super Admin / session d'élévation (remplace les 4 requêtes dupliquées).
 * Lorsque `ENABLE_LOCAL_ADMIN` est désactivé (build Netlify public), aucune requête
 * n'est exécutée et l'état reste strictement inactif.
 */
export function useSuperAdmin(pollMs = 0) {
  const userId = useApp((s) => s.session?.user.id ?? null)
  const [isSuperAdmin, setIsSuperAdmin] = useState(false)
  const [activeSession, setActiveSession] = useState<AdminSessionState | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    if (!ENABLE_LOCAL_ADMIN || !userId) {
      setIsSuperAdmin(false)
      setActiveSession(null)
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
  }, [userId])

  useEffect(() => {
    if (!ENABLE_LOCAL_ADMIN) return
    void refresh()
    if (!pollMs) return
    const timer = window.setInterval(() => {
      void refresh()
    }, pollMs)
    return () => window.clearInterval(timer)
  }, [pollMs, refresh])

  const enableMode = useCallback(
    async (kind: 'admin' | 'support' = 'admin') => {
      if (!ENABLE_LOCAL_ADMIN) return false
      setBusy(true)
      const { error } = await supabase.rpc('enable_admin_mode', { p_kind: kind })
      await refresh()
      setBusy(false)
      return !error
    },
    [refresh],
  )

  const disableMode = useCallback(async () => {
    if (!ENABLE_LOCAL_ADMIN) return
    setBusy(true)
    await supabase.rpc('disable_admin_mode')
    await refresh()
    setBusy(false)
  }, [refresh])

  return {
    isSuperAdmin: ENABLE_LOCAL_ADMIN && isSuperAdmin,
    adminActive: ENABLE_LOCAL_ADMIN && activeSession?.kind === 'admin',
    activeSession: ENABLE_LOCAL_ADMIN ? activeSession : null,
    busy,
    refresh,
    enableMode,
    disableMode,
  }
}
