/**
 * Arbitre (/arbitrage) : matchs arbitrés, cartons et fautes relevés par match, et moyennes.
 * Sert de carnet de route (désignations futures, évaluation par la ligue).
 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Flag } from 'lucide-react'
import { useApp } from '../store'
import { usePageTitle } from '../hooks/usePageTitle'
import { refereeAverages, refereeHistory, type RefMatch } from '../services/spacesService'

function Card({ color, n }: { color: 'yellow' | 'red'; n: number }) {
  if (!n) return null
  return (
    <span className="inline-flex items-center gap-1 text-sm tabular-nums text-ink/80" aria-label={`${n} carton${n > 1 ? 's' : ''} ${color === 'yellow' ? 'jaune' : 'rouge'}${n > 1 ? 's' : ''}`}>
      <span className={`inline-block h-4 w-3 rounded-[3px] ${color === 'yellow' ? 'bg-[#facc15]' : 'bg-alert'}`} aria-hidden />{n}
    </span>
  )
}

export default function RefereeHistory() {
  usePageTitle('Mon arbitrage')
  const { session } = useApp()
  const uid = session?.user.id
  const [rows, setRows] = useState<RefMatch[] | null>(null)
  useEffect(() => { if (uid) void refereeHistory(uid).then(setRows) }, [uid])

  if (rows === null) return <div className="h-40 animate-pulse rounded-2xl bg-ink/5" aria-hidden />
  const avg = refereeAverages(rows)

  return (
    <div className="space-y-7">
      <header className="sm-enter">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-pitch">Arbitre</p>
        <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">Mon arbitrage</h1>
      </header>

      <dl className="sm-enter grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[['Matchs arbitrés', avg.matches], ['Jaunes / match', avg.yellow], ['Rouges / match', avg.red], ['Fautes / match', avg.fouls]].map(([k, v]) => (
          <div key={k} className="card">
            <dt className="text-xs text-ink/60">{k}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-ink">{typeof v === 'number' ? v.toLocaleString('fr-FR') : v}</dd>
          </div>
        ))}
      </dl>

      {rows.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 py-10 text-center">
          <Flag className="h-8 w-8 text-pitch" aria-hidden />
          <p className="font-semibold text-ink">Aucun match arbitré pour l’instant</p>
          <p className="max-w-sm text-sm text-ink/65">Accepte une désignation depuis ton accueil : le match apparaîtra ici une fois joué.</p>
          <Link to="/demandes?onglet=rejoindre" className="btn-ghost min-h-[44px] px-4 text-sm">Proposer d’arbitrer une compétition</Link>
        </div>
      ) : (
        <section className="sm-enter space-y-3">
          <h2 className="text-base font-semibold text-ink">Historique</h2>
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
            {rows.map((r) => (
              <li key={r.match_id}>
                <Link to={`/match/${r.match_id}`} className="flex min-h-[60px] flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 transition hover:bg-ink/5">
                  <span className="min-w-0 basis-full sm:basis-auto sm:flex-1">
                    <span className="block truncate font-medium text-ink">{r.home ?? 'Équipe A'} – {r.away ?? 'Équipe B'}</span>
                    <span className="text-xs text-ink/55">{r.kickoff_at ? new Date(r.kickoff_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}{r.competition ? ` · ${r.competition}` : ''}</span>
                  </span>
                  <span className="flex flex-1 items-center gap-3 sm:flex-none">
                    <Card color="yellow" n={r.yellow} />
                    <Card color="red" n={r.red} />
                    <span className="text-sm tabular-nums text-ink/60">{r.fouls} faute{r.fouls > 1 ? 's' : ''}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink/55">Cartons et fautes saisis dans la console arbitre ou validés après l’analyse.</p>
        </section>
      )}
    </div>
  )
}
