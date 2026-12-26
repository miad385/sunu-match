/**
 * Parent / supporter (/suivi) : dernier résultat de chaque équipe suivie, et les enfants
 * rattachés au compte (accès à leur page). Résumé court, lisible sur une petite connexion.
 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Heart, Share2, UserRound } from 'lucide-react'
import { useApp } from '../store'
import { usePageTitle } from '../hooks/usePageTitle'
import { followedResults, myChildren, outcome, type FollowedResult } from '../services/spacesService'

const TONE = { victoire: 'bg-ok/15 text-ok', nul: 'bg-ink/10 text-ink/70', défaite: 'bg-bad/15 text-bad' }

/** Phrase courte à partager (WhatsApp) sur le résultat d'une équipe suivie. */
export function resultSentence(r: FollowedResult): string {
  const o = outcome(r)
  const verb = o === 'victoire' ? 'a gagné' : o === 'défaite' ? 'a perdu' : 'a fait match nul'
  const opp = r.side === 'A' ? r.away : r.home
  const mine = r.side === 'A' ? r.score_a : r.score_b
  const theirs = r.side === 'A' ? r.score_b : r.score_a
  return `${r.team} ${verb} ${mine}-${theirs} contre ${opp}.`
}

export default function FanHome() {
  usePageTitle('Mes équipes suivies')
  const { session } = useApp()
  const uid = session?.user.id
  const [results, setResults] = useState<FollowedResult[] | null>(null)
  const [kids, setKids] = useState<{ id: string; name: string | null }[]>([])

  useEffect(() => {
    if (!uid) return
    void followedResults(uid).then(setResults)
    void myChildren(uid).then(setKids)
  }, [uid])

  return (
    <div className="space-y-7">
      <header className="sm-enter">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-pitch">Parent ou supporter</p>
        <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">Derniers résultats</h1>
      </header>

      {kids.length > 0 && (
        <section className="sm-enter space-y-3">
          <h2 className="text-base font-semibold text-ink">Mes enfants</h2>
          <ul className="flex flex-wrap gap-2">
            {kids.map((k) => (
              <li key={k.id} className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-line bg-card px-4 text-sm text-ink">
                <UserRound className="h-4 w-4 text-pitch" aria-hidden />{k.name ?? 'Mon enfant'}
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink/55">Tu valides ses demandes pour rejoindre une équipe ; son profil reste privé.</p>
        </section>
      )}

      {results === null ? <div className="h-32 animate-pulse rounded-2xl bg-ink/5" aria-hidden /> : results.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 py-10 text-center">
          <Heart className="h-8 w-8 text-alert" aria-hidden />
          <p className="font-semibold text-ink">Aucun résultat pour l’instant</p>
          <p className="max-w-sm text-sm text-ink/65">Suis l’équipe de ton enfant ou de ton quartier : son dernier match s’affichera ici.</p>
          <Link to="/demandes?onglet=rejoindre" className="btn-primary min-h-[48px]">Suivre une équipe</Link>
        </div>
      ) : (
        <ul className="sm-enter grid gap-3 sm:grid-cols-2">
          {results.map((r) => {
            const o = outcome(r)
            return (
              <li key={r.team + r.match_id} className="card space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate font-semibold text-ink">{r.team}</p>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${TONE[o]}`}>{o}</span>
                </div>
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  <span className="truncate text-right text-sm text-ink/80">{r.home}</span>
                  <span className="rounded-lg bg-ink/5 px-3 py-1 text-lg font-bold tabular-nums text-ink">{r.score_a} – {r.score_b}</span>
                  <span className="truncate text-sm text-ink/80">{r.away}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-ink/55">{r.kickoff_at ? new Date(r.kickoff_at).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }) : ''}</span>
                  <span className="flex gap-2">
                    <a href={`https://wa.me/?text=${encodeURIComponent(`${resultSentence(r)} ${window.location.origin}/match/${r.match_id}`)}`} target="_blank" rel="noreferrer"
                      className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-line hover:bg-ink/5" aria-label={`Partager le résultat de ${r.team}`}>
                      <Share2 className="h-4 w-4 text-ink/60" aria-hidden />
                    </a>
                    <Link to={`/match/${r.match_id}`} className="btn-ghost min-h-[40px] px-3 py-1.5 text-sm">Voir le match</Link>
                  </span>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
