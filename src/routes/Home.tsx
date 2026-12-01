import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useApp } from '../store'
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
  const { session } = useApp()
  const [matches, setMatches] = useState<Match[]>([])
  const [credits, setCredits] = useState<number | null>(null)

  useEffect(() => {
    if (!session) return
    void (async () => {
      const { data } = await supabase
        .from('matches')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(20)
      setMatches((data ?? []) as Match[])
      const { data: bal } = await supabase.rpc('credits_balance', { p_owner: session.user.id })
      if (typeof bal === 'number') setCredits(bal)
    })()
  }, [session])

  if (!session) {
    return (
      <div className="space-y-6">
        <section className="space-y-3">
          <h1 className="text-3xl font-extrabold leading-tight">
            Filme ton match.
            <br />
            <span className="text-pitch">L'IA fait le reste.</span>
          </h1>
          <p className="text-white/70">
            Avec le téléphone que tu as déjà dans la poche : le score, les buts, tes clips à partager,
            tes statistiques et la vue tactique. Du 1 contre 1 au 11 contre 11, sur n'importe quel terrain.
          </p>
          <Link to="/login" className="btn-primary w-full">Commencer</Link>
          <Link to="/rejoindre" className="btn-ghost w-full">J'ai un code de match</Link>
        </section>
        <section className="card space-y-2 text-sm text-white/70">
          <p className="font-semibold text-white">Ce que tu obtiens même avec un téléphone posé par terre</p>
          <ul className="list-inside list-disc space-y-1">
            <li>Le score et les buts, avec un clip par but</li>
            <li>Ton temps de jeu et tes actions</li>
            <li>Un montage des temps forts prêt pour WhatsApp</li>
          </ul>
          <p className="text-white/50">
            Chaque statistique affiche sa fiabilité. Mieux la caméra est placée, plus elle monte.
          </p>
        </section>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Mes matchs</h1>
        {credits !== null && (
          <span className="rounded-full bg-card px-3 py-1 text-sm text-white/70">
            {Math.round(credits)} min d'analyse
          </span>
        )}
      </div>
      <Link to="/match/nouveau" className="btn-primary w-full">Nouveau match</Link>
      {matches.length === 0 ? (
        <p className="text-white/50">Aucun match pour l'instant. Crée le premier, ça prend moins d'une minute.</p>
      ) : (
        <ul className="space-y-2">
          {matches.map((m) => (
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
