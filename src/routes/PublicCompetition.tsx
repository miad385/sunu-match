/**
 * Page publique d'une compétition (/c/<slug>) : classement, résultats, prochains matchs.
 * Lisible sans compte, légère pour les petites connexions, partageable sur WhatsApp.
 */
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CalendarDays, Share2, Trophy } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { usePageTitle } from '../hooks/usePageTitle'

interface Row { team: string; played: number; won: number; drawn: number; lost: number; gf: number; ga: number; gd: number; points: number }
interface Game { id: string; kickoff_at: string | null; home: string | null; away: string | null; score_a?: number; score_b?: number; round?: number | null }
interface Data { name: string; season: string | null; format: string | null; slug: string | null; organizer: string | null; standings: Row[]; results: Game[]; upcoming: Game[] }

function day(iso: string | null) {
  return iso ? new Date(iso).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }) : 'Date à fixer'
}
function hour(iso: string | null) {
  return iso ? new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : ''
}

export default function PublicCompetition() {
  const { slug = '' } = useParams()
  const [data, setData] = useState<Data | null | undefined>(undefined)
  const [tab, setTab] = useState<'classement' | 'resultats' | 'calendrier'>('classement')
  usePageTitle(data?.name ?? 'Compétition')

  useEffect(() => {
    void supabase.rpc('public_competition', { p_slug: slug }).then(({ data: d }) => setData((d as Data | null) ?? null))
  }, [slug])

  if (data === undefined) return <div className="mx-auto h-64 max-w-3xl animate-pulse rounded-2xl bg-ink/5" aria-hidden />
  if (data === null) {
    return (
      <div className="card mx-auto max-w-md space-y-2 py-10 text-center">
        <p className="font-semibold text-ink">Compétition introuvable</p>
        <p className="text-sm text-ink/65">Le lien est peut-être erroné, ou la compétition n’est plus publique.</p>
        <Link to="/" className="btn-ghost mt-2 min-h-[44px] px-4 text-sm">Découvrir SUNU MATCH</Link>
      </div>
    )
  }

  const share = `https://wa.me/?text=${encodeURIComponent(`${data.name} : classement et résultats ${window.location.href}`)}`

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="sm-enter relative overflow-hidden rounded-3xl border border-line bg-card p-5 sm:p-7">
        <div aria-hidden className="pointer-events-none absolute -right-14 -top-14 h-44 w-44 rounded-full bg-teranga/15 blur-3xl" />
        <div className="flex items-start gap-4">
          <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-teranga/15 text-teranga"><Trophy className="h-6 w-6" aria-hidden /></span>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">{data.name}</h1>
            <p className="mt-1 text-sm text-ink/65">{[data.organizer, data.season, data.format].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        <a href={share} target="_blank" rel="noreferrer" className="btn-ghost mt-4 min-h-[44px] px-4 text-sm"><Share2 className="h-4 w-4" aria-hidden /> Partager</a>
      </header>

      <div role="tablist" aria-label="Rubriques" className="flex gap-1 rounded-xl border border-line bg-card p-1">
        {([['classement', 'Classement'], ['resultats', 'Résultats'], ['calendrier', 'À venir']] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`min-h-[44px] flex-1 rounded-lg text-sm font-medium transition ${tab === id ? 'bg-pitch text-white' : 'text-ink/70 hover:bg-ink/5'}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'classement' && (
        data.standings.length === 0 ? <p className="card text-sm text-ink/65">Le classement apparaîtra après les premiers résultats.</p> : (
          <div className="overflow-x-auto rounded-2xl border border-line bg-card">
            <table className="w-full text-sm">
              <caption className="sr-only">Classement</caption>
              <thead>
                <tr className="border-b border-line text-xs text-ink/60">
                  <th scope="col" className="px-3 py-2 text-left">#</th>
                  <th scope="col" className="px-2 py-2 text-left">Équipe</th>
                  {['J', 'G', 'N', 'P', 'Diff', 'Pts'].map((h) => (
                    <th key={h} scope="col" className={`px-2 py-2 text-right ${['G', 'N', 'P'].includes(h) ? 'hidden sm:table-cell' : ''}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.standings.map((r, i) => (
                  <tr key={r.team + i}>
                    <td className="px-3 py-2.5 tabular-nums text-ink/60">{i + 1}</td>
                    <td className="px-2 py-2.5 font-medium text-ink">{r.team}</td>
                    {[r.played, r.won, r.drawn, r.lost, r.gd > 0 ? `+${r.gd}` : r.gd].map((v, k) => (
                      <td key={k} className={`px-2 py-2.5 text-right tabular-nums text-ink/80 ${k >= 1 && k <= 3 ? 'hidden sm:table-cell' : ''}`}>{v}</td>
                    ))}
                    <td className="px-2 py-2.5 text-right font-bold tabular-nums text-ink">{r.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      {tab === 'resultats' && (
        data.results.length === 0 ? <p className="card text-sm text-ink/65">Aucun résultat public pour l’instant.</p> : (
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
            {data.results.map((g) => (
              <li key={g.id} className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 py-3">
                <span className="truncate text-right font-medium text-ink">{g.home ?? 'Équipe A'}</span>
                <span className="rounded-lg bg-ink/5 px-3 py-1 font-bold tabular-nums text-ink">{g.score_a ?? 0} – {g.score_b ?? 0}</span>
                <span className="truncate font-medium text-ink">{g.away ?? 'Équipe B'}</span>
                <span className="col-span-3 text-center text-xs text-ink/50">{day(g.kickoff_at)}{g.round ? ` · journée ${g.round}` : ''}</span>
              </li>
            ))}
          </ul>
        )
      )}

      {tab === 'calendrier' && (
        data.upcoming.length === 0 ? <p className="card text-sm text-ink/65">Aucun match programmé.</p> : (
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
            {data.upcoming.map((g) => (
              <li key={g.id} className="flex items-center gap-3 px-4 py-3">
                <CalendarDays className="h-5 w-5 shrink-0 text-pitch" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-ink">{g.home ?? 'Équipe A'} – {g.away ?? 'Équipe B'}</span>
                  <span className="text-xs text-ink/55">{day(g.kickoff_at)} {hour(g.kickoff_at)}{g.round ? ` · journée ${g.round}` : ''}</span>
                </span>
              </li>
            ))}
          </ul>
        )
      )}

      <p className="text-center text-xs text-ink/50">Résultats publiés par l’organisateur avec <Link to="/" className="underline underline-offset-2">SUNU MATCH</Link>.</p>
    </div>
  )
}
