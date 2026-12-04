import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useApp } from '../store'
import { listDrafts } from '../lib/fieldDraft'
import type { Match } from '../lib/types'

const STATUS_LABEL: Record<string, string> = {
  draft: 'Brouillon',
  recording: 'En cours de captation',
  uploaded: 'Vidéo reçue',
  processing: 'Analyse en cours',
  ready: 'Prêt',
  failed: 'Échec',
  archived: 'Archivé',
  cancelled: 'Annulé',
}

export default function Home() {
  const { session, offlineOwnerId } = useApp()
  const owner = session?.user.id ?? offlineOwnerId
  const [matches, setMatches] = useState<Match[]>([])
  const [credits, setCredits] = useState<number | null>(null)
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [online, setOnline] = useState(navigator.onLine)

  useEffect(() => {
    const refresh = () => setOnline(navigator.onLine)
    window.addEventListener('online', refresh)
    window.addEventListener('offline', refresh)
    return () => {
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', refresh)
    }
  }, [])

  useEffect(() => {
    if (!session || !online) return
    let active = true
    void (async () => {
      const { data } = await supabase
        .from('matches')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(20)
      const { data: bal } = await supabase.rpc('credits_balance', { p_owner: session.user.id })
      if (!active) return
      setMatches((data ?? []) as Match[])
      setCredits(typeof bal === 'number' ? bal : null)
      setLoadedFor(session.user.id)
    })()
    return () => { active = false }
  }, [session, online])

  if (!owner) return null
  const onlineMatches = online && loadedFor === owner ? matches : []
  const ids = new Set(onlineMatches.map((m) => m.id))
  const drafts = listDrafts(owner).filter((d) => !ids.has(d.id))

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Mes matchs</h1>
        {credits !== null && online && loadedFor === owner && (
          <span className="rounded-full bg-card px-3 py-1 text-sm text-white/70">
            {Math.round(credits)} min d'analyse
          </span>
        )}
      </div>
      <Link to="/match/nouveau" className="btn-primary w-full">Nouveau match</Link>
      {drafts.length > 0 && <section className="card space-y-2">
        <h2 className="font-semibold">Sur cet appareil</h2>
        {drafts.map((d) => <Link key={d.id} className="btn-ghost w-full justify-between"
          to={d.saved ? `/match/${d.id}/filmer` : `/match/nouveau?brouillon=${d.id}`}>
          <span>{d.teams[0].label} – {d.teams[1].label}</span>
          <span className="text-xs text-white/65">{d.saved ? 'Captation' : 'Brouillon'}</span>
        </Link>)}
      </section>}
      {onlineMatches.length === 0 && drafts.length === 0 ? (
        <p className="text-white/50">Aucun match pour l'instant. Crée le premier, ça prend moins d'une minute.</p>
      ) : (
        <ul className="space-y-2">
          {onlineMatches.map((m) => (
            <li key={m.id}>
              <Link to={`/match/${m.id}`} className="card flex items-center justify-between">
                <div>
                  <div className="font-semibold">
                    {m.format} · {m.score_a} – {m.score_b}
                  </div>
                  <div className="text-xs text-white/50">
                    {m.kickoff_at ? new Date(m.kickoff_at).toLocaleString('fr-FR') : 'Date non renseignée'}
                  </div>
                </div>
                <span className="text-xs text-white/60">{STATUS_LABEL[m.status] ?? m.status}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
