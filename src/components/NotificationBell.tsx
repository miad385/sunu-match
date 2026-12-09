import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell } from 'lucide-react'
import { supabase } from '../lib/supabase'

interface NotificationRow {
  id: string
  match_id: string | null
  kind: string
  title: string
  body: string | null
  read_at: string | null
  created_at: string
  /** Lien interne (0035) : /demandes, /match/<id>… */
  link?: string | null
}

/**
 * Cloche de notifications temps réel : affiche les alertes Supabase (fin d'analyse
 * serverless/locale, échecs) et déclenche les notifications natives du navigateur.
 */
export function NotificationBell({ userId }: { userId: string }) {
  const navigate = useNavigate()
  const [items, setItems] = useState<NotificationRow[]>([])
  const [open, setOpen] = useState(false)
  const [toast, setToast] = useState<NotificationRow | null>(null)
  const [perm, setPerm] = useState<NotificationPermission>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'denied',
  )

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('notifications')
      .select('id, match_id, kind, title, body, read_at, created_at, link')
      .eq('profile_id', userId)
      .order('created_at', { ascending: false })
      .limit(20)
    if (data) setItems(data as NotificationRow[])
  }, [userId])

  useEffect(() => {
    void load()
    const channel = supabase
      .channel(`notif:${userId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `profile_id=eq.${userId}` },
        (payload) => {
          const row = payload.new as NotificationRow
          setItems((prev) => (prev.some((x) => x.id === row.id) ? prev : [row, ...prev].slice(0, 20)))
          setToast(row)
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            try {
              new Notification(row.title, { body: row.body ?? undefined })
            } catch { /* ignore notification sandbox errors */ }
          }
        },
      )
      .subscribe()

    const onFocus = () => { void load() }
    window.addEventListener('focus', onFocus)
    const poll = window.setInterval(() => { void load() }, 30_000)
    return () => {
      void supabase.removeChannel(channel)
      window.removeEventListener('focus', onFocus)
      window.clearInterval(poll)
    }
  }, [userId, load])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 7000)
    return () => window.clearTimeout(t)
  }, [toast])

  const unread = items.filter((i) => !i.read_at).length

  async function markAllRead() {
    if (!unread) return
    const now = new Date().toISOString()
    setItems((prev) => prev.map((i) => ({ ...i, read_at: i.read_at ?? now })))
    await supabase.rpc('mark_notifications_read')
  }

  async function openNotification(n: NotificationRow) {
    if (!n.read_at) {
      const now = new Date().toISOString()
      setItems((prev) => prev.map((i) => (i.id === n.id ? { ...i, read_at: now } : i)))
      await supabase.rpc('mark_notifications_read', { p_ids: [n.id] })
    }
    setOpen(false)
    if (n.link?.startsWith('/')) navigate(n.link)
    else if (n.match_id) navigate(`/match/${n.match_id}`)
  }

  async function askPermission() {
    if (typeof Notification === 'undefined') return
    const res = await Notification.requestPermission()
    setPerm(res)
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Notifications${unread ? ` (${unread} non lues)` : ''}`}
        aria-expanded={open}
        className="relative inline-flex min-h-[44px] items-center gap-1 rounded-full border border-line px-2.5 py-1 text-xs text-ink/75 hover:border-ink/30 hover:text-ink"
      >
        <Bell className="h-[18px] w-[18px] text-ink/70" aria-hidden />
        {unread > 0 && (
          <span className="inline-flex min-w-[18px] items-center justify-center rounded-full bg-pitch px-1 text-xs font-bold text-white">
            {unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications récentes"
          className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-line bg-[#0d1914] p-3 shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-line/60 pb-2">
            <span className="text-xs font-semibold text-ink">Notifications</span>
            <div className="flex items-center gap-2">
              {unread > 0 && (
                <button type="button" onClick={() => void markAllRead()} className="text-xs text-pitch hover:underline">
                  Tout lire
                </button>
              )}
              <button type="button" onClick={() => setOpen(false)} className="text-xs text-ink/50 hover:text-ink">✕</button>
            </div>
          </div>

          {typeof Notification !== 'undefined' && perm === 'default' && (
            <button
              type="button"
              onClick={() => void askPermission()}
              className="mt-2 w-full rounded-xl border border-pitch/40 bg-pitch/10 px-2.5 py-1.5 text-left text-xs text-emerald-200 hover:bg-pitch/20"
            >
              Activer les alertes système quand l’analyse d’un match se termine →
            </button>
          )}

          {items.length === 0 ? (
            <p className="py-4 text-center text-xs text-ink/50">Aucune notification pour le moment.</p>
          ) : (
            <ul className="mt-2 max-h-72 space-y-1.5 overflow-y-auto">
              {items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => void openNotification(n)}
                    className={`w-full rounded-xl border p-2.5 text-left text-xs transition ${
                      n.read_at
                        ? 'border-line/40 bg-night/40 text-ink/65 hover:border-line'
                        : 'border-pitch/40 bg-pitch/10 text-white hover:bg-pitch/15'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold">
                      <span>{n.title}</span>
                      {!n.read_at && <span className="h-2 w-2 shrink-0 rounded-full bg-pitch" />}
                    </div>
                    {n.body && <p className="mt-0.5 text-xs text-ink/70">{n.body}</p>}
                    <p className="mt-1 text-xs text-ink/60">{new Date(n.created_at).toLocaleString('fr-FR')}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {toast && (
        <div
          role="status"
          className="fixed bottom-16 right-4 z-50 w-72 rounded-2xl border border-pitch/50 bg-[#0d1914] p-3 text-xs shadow-2xl sm:bottom-4"
        >
          <div className="flex items-start justify-between gap-2">
            <button type="button" onClick={() => void openNotification(toast)} className="text-left">
              <div className="font-bold text-ink">{toast.title}</div>
              {toast.body && <p className="mt-0.5 text-ink/75">{toast.body}</p>}
            </button>
            <button type="button" onClick={() => setToast(null)} className="text-ink/50 hover:text-ink">✕</button>
          </div>
        </div>
      )}
    </div>
  )
}
