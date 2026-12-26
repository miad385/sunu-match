/**
 * Mes stats (espace Joueur) : totaux de la saison, note moyenne /10, graphiques
 * d'évolution et radar 5 axes, plus détail match par match avec fiabilité et source.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Award, BarChart3, KeyRound } from 'lucide-react'
import { useApp } from '../store'
import { usePageTitle } from '../hooks/usePageTitle'
import { aggregate, reliability, type StatRow } from '../lib/playerStats'
import { computePlayerRadarAxes, ratingBadgeTone } from '../lib/playerRating'
import { loadMyPlayerMatchHistory, type RatedPlayerMatch } from '../services/ratingService'
import { PerformanceRadar, RatingTrendChart } from '../components/charts/DashboardCharts'

const TONE = { ok: 'bg-ok/15 text-ok', warn: 'bg-warn/15 text-warn', mute: 'bg-ink/10 text-ink/60' }

function fmt(v: number | null | undefined, digits = 0, suffix = '') {
  return v == null ? '—' : `${v.toLocaleString('fr-FR', { maximumFractionDigits: digits })}${suffix}`
}

export default function MyStats() {
  usePageTitle('Mes stats')
  const { session } = useApp()
  const uid = session?.user.id
  const [history, setHistory] = useState<RatedPlayerMatch[] | null>(null)

  useEffect(() => {
    if (!uid) return
    void loadMyPlayerMatchHistory(uid).then((res) => setHistory(res.history))
  }, [uid])

  const totals = useMemo(() => {
    if (!history) return null
    const asStatRows: StatRow[] = history.map((h) => ({
      match_id: h.match_id,
      minutes: h.minutes ?? null,
      distance_m: h.distance_m ?? null,
      sprints: null,
      top_speed_kmh: null,
      passes: h.passes ?? null,
      passes_ok: h.passes_ok ?? null,
      shots: h.shots ?? null,
      shots_on: h.shots_on ?? null,
      goals: h.goals ?? null,
      assists: h.assists ?? null,
      duels: h.duels ?? null,
      duels_won: h.duels_won ?? null,
      confidence: h.confidence ?? null,
    }))
    return aggregate(asStatRows)
  }, [history])

  const avgRating = useMemo(() => {
    if (!history || !history.length) return null
    return Math.round((history.reduce((s, r) => s + r.computed.score, 0) / history.length) * 10) / 10
  }, [history])

  const radarAxes = useMemo(() => computePlayerRadarAxes(history ?? []), [history])

  if (history === null) return <div className="h-40 animate-pulse rounded-2xl bg-ink/5" aria-hidden />

  if (!history.length) {
    return (
      <div className="sm-enter space-y-5">
        <h1 className="text-2xl font-bold tracking-tight text-ink">Mes stats & notes</h1>
        <div className="card flex flex-col items-center gap-3 py-10 text-center">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-pitch/10 text-pitch"><BarChart3 className="h-6 w-6" aria-hidden /></span>
          <p className="font-semibold text-ink">Pas encore de statistiques ni de notes</p>
          <p className="max-w-sm text-sm text-ink/65">Tes notes /10 et statistiques apparaissent dès que tu participes à un match sur SUNU MATCH.</p>
          <Link to="/demandes?onglet=rejoindre" className="btn-primary min-h-[48px]"><KeyRound className="h-4 w-4" aria-hidden /> Rejoindre mon équipe</Link>
        </div>
      </div>
    )
  }

  const rel = reliability(totals!.confidence)
  const tiles: [string, string][] = [
    ['Note moyenne', avgRating != null ? `${avgRating.toFixed(1)}/10` : '—'],
    ['Matchs', fmt(totals!.matches)],
    ['Minutes', fmt(totals!.minutes)],
    ['Buts', fmt(totals!.goals)],
    ['Passes décisives', fmt(totals!.assists)],
    ['Passes réussies', totals!.passAccuracy == null ? '—' : `${Math.round(totals!.passAccuracy * 100)} %`],
    ['Duels gagnés', totals!.duelsWon == null ? '—' : `${Math.round(totals!.duelsWon * 100)} %`],
    ['Distance / 90 min', fmt(totals!.distanceKmPer90, 1, ' km')],
  ]

  return (
    <div className="space-y-6">
      <header className="sm-enter flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-pitch">Joueur</p>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">Mes stats & notes</h1>
        </div>
        <div className="flex items-center gap-2">
          {avgRating != null && (
            <span className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 font-mono text-xs font-bold ${ratingBadgeTone(avgRating)}`}>
              <Award className="h-3.5 w-3.5" aria-hidden /> {avgRating.toFixed(1)} / 10
            </span>
          )}
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${TONE[rel.tone]}`}>{rel.label}</span>
        </div>
      </header>

      <dl className="sm-enter grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map(([k, v]) => (
          <div key={k} className="card">
            <dt className="text-xs text-ink/60">{k}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-ink">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="sm-enter grid gap-4 lg:grid-cols-2">
        <RatingTrendChart
          title="Évolution de mes notes (/10)"
          points={history.map((h) => ({
            label: new Date(h.kickoff_at ?? h.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }),
            score: h.computed.score,
            manual: h.computed.source === 'manual',
          }))}
        />
        <PerformanceRadar axes={radarAxes} title="Mon profil (5 axes)" />
      </div>

      <p className="text-xs text-ink/55">
        Notes calculées automatiquement selon ton poste et les stats vidéo (barème configurable par le Super Admin). Les notes marquées « Validé admin » ont été ajustées manuellement.
      </p>

      <section className="sm-enter space-y-3">
        <h2 className="text-base font-semibold text-ink">Match par match</h2>
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
          {history.map((r) => {
            const rr = reliability(r.confidence ?? null)
            return (
              <li key={r.lineup_id}>
                <Link to={`/match/${r.match_id}`} className="flex min-h-[64px] flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 transition hover:bg-ink/5">
                  <span className={`inline-flex h-10 w-12 shrink-0 items-center justify-center rounded-xl border font-mono text-sm font-extrabold ${ratingBadgeTone(r.computed.score)}`}>
                    {r.computed.score.toFixed(1)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-ink">
                      {r.home} {r.score_a}–{r.score_b} {r.away}
                    </span>
                    <span className="block text-xs text-ink/55">
                      {new Date(r.kickoff_at ?? r.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}
                      {' · '}{fmt(r.minutes)} min
                      {r.computed.breakdown.length > 0
                        ? ` · ${r.computed.breakdown.slice(0, 3).map((b) => `${b.label} (${b.delta > 0 ? '+' : ''}${b.delta})`).join(', ')}`
                        : ''}
                    </span>
                    {r.computed.note && <span className="block text-[11px] italic text-pitch">Note admin : « {r.computed.note} »</span>}
                  </span>
                  <span className="text-xs tabular-nums text-ink/75">
                    {fmt(r.goals)} B · {fmt(r.assists)} PD
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${r.computed.source === 'manual' ? 'bg-amber-500/20 text-warn' : TONE[rr.tone]}`}>
                    {r.computed.source === 'manual' ? 'Validé admin' : rr.label}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
