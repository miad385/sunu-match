/**
 * Mes stats (espace Joueur) : totaux de la saison et détail par match, avec la fiabilité
 * de chaque chiffre. Les données viennent des matchs où le joueur est dans la composition.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BarChart3, KeyRound } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useApp } from '../store'
import { usePageTitle } from '../hooks/usePageTitle'
import { aggregate, reliability, type StatRow } from '../lib/playerStats'

interface MatchInfo { id: string; kickoff_at: string | null; created_at: string; home: string; away: string }

const TONE = { ok: 'bg-ok/15 text-ok', warn: 'bg-warn/15 text-warn', mute: 'bg-ink/10 text-ink/60' }

function fmt(v: number | null, digits = 0, suffix = '') {
  return v == null ? '—' : `${v.toLocaleString('fr-FR', { maximumFractionDigits: digits })}${suffix}`
}

export default function MyStats() {
  usePageTitle('Mes stats')
  const { session } = useApp()
  const uid = session?.user.id
  const [rows, setRows] = useState<StatRow[] | null>(null)
  const [matches, setMatches] = useState<Map<string, MatchInfo>>(new Map())

  useEffect(() => {
    if (!uid) return
    void (async () => {
      const { data: lineups } = await supabase.from('match_lineups').select('id, match_id').eq('profile_id', uid)
      const ls = (lineups ?? []) as { id: string; match_id: string }[]
      if (!ls.length) { setRows([]); return }
      const [{ data: stats }, { data: ms }, { data: teams }] = await Promise.all([
        supabase.from('player_match_stats')
          .select('match_id, minutes, distance_m, sprints, top_speed_kmh, passes, passes_ok, shots, shots_on, goals, assists, duels, duels_won, confidence')
          .in('lineup_id', ls.map((l) => l.id)),
        supabase.from('matches').select('id, kickoff_at, created_at').in('id', ls.map((l) => l.match_id)).is('deleted_at', null),
        supabase.from('match_teams').select('match_id, side, label').in('match_id', ls.map((l) => l.match_id)),
      ])
      const t = (teams ?? []) as { match_id: string; side: string; label: string }[]
      const label = (id: string, side: string) => t.find((x) => x.match_id === id && x.side === side)?.label ?? `Équipe ${side}`
      setMatches(new Map(((ms ?? []) as { id: string; kickoff_at: string | null; created_at: string }[])
        .map((m) => [m.id, { ...m, home: label(m.id, 'A'), away: label(m.id, 'B') }])))
      setRows((stats ?? []) as StatRow[])
    })()
  }, [uid])

  const totals = useMemo(() => (rows ? aggregate(rows) : null), [rows])

  if (rows === null) return <div className="h-40 animate-pulse rounded-2xl bg-ink/5" aria-hidden />

  if (!rows.length) {
    return (
      <div className="sm-enter space-y-5">
        <h1 className="text-2xl font-bold tracking-tight text-ink">Mes stats</h1>
        <div className="card flex flex-col items-center gap-3 py-10 text-center">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-pitch/10 text-pitch"><BarChart3 className="h-6 w-6" aria-hidden /></span>
          <p className="font-semibold text-ink">Pas encore de statistiques</p>
          <p className="max-w-sm text-sm text-ink/65">Elles apparaissent quand ton équipe filme un match et que ton responsable t’ajoute à la composition.</p>
          <Link to="/demandes?onglet=rejoindre" className="btn-primary min-h-[48px]"><KeyRound className="h-4 w-4" aria-hidden /> Rejoindre mon équipe</Link>
        </div>
      </div>
    )
  }

  const rel = reliability(totals!.confidence)
  const tiles: [string, string][] = [
    ['Matchs', fmt(totals!.matches)],
    ['Minutes', fmt(totals!.minutes)],
    ['Buts', fmt(totals!.goals)],
    ['Passes décisives', fmt(totals!.assists)],
    ['Passes réussies', totals!.passAccuracy == null ? '—' : `${Math.round(totals!.passAccuracy * 100)} %`],
    ['Duels gagnés', totals!.duelsWon == null ? '—' : `${Math.round(totals!.duelsWon * 100)} %`],
    ['Distance / 90 min', fmt(totals!.distanceKmPer90, 1, ' km')],
    ['Vitesse max', fmt(totals!.topSpeed, 1, ' km/h')],
  ]

  const sorted = [...rows].sort((a, b) => {
    const ma = matches.get(a.match_id), mb = matches.get(b.match_id)
    return (mb?.kickoff_at ?? mb?.created_at ?? '').localeCompare(ma?.kickoff_at ?? ma?.created_at ?? '')
  })

  return (
    <div className="space-y-7">
      <header className="sm-enter flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-pitch">Joueur</p>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">Mes stats</h1>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${TONE[rel.tone]}`}>{rel.label}</span>
      </header>

      <dl className="sm-enter grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map(([k, v]) => (
          <div key={k} className="card">
            <dt className="text-xs text-ink/60">{k}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-ink/55">Statistiques produites automatiquement à partir des vidéos. « Indicatif » : à confirmer ; ton coach peut les valider.</p>

      <section className="sm-enter space-y-3">
        <h2 className="text-base font-semibold text-ink">Match par match</h2>
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
          {sorted.map((r, i) => {
            const m = matches.get(r.match_id)
            const rr = reliability(r.confidence)
            return (
              <li key={r.match_id + i}>
                <Link to={`/match/${r.match_id}`} className="flex min-h-[60px] flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 transition hover:bg-ink/5">
                  <span className="min-w-0 basis-full sm:basis-auto sm:flex-1">
                    <span className="block truncate font-medium text-ink">{m ? `${m.home} – ${m.away}` : 'Match'}</span>
                    <span className="text-xs text-ink/55">{m ? new Date(m.kickoff_at ?? m.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : ''} · {fmt(r.minutes)} min</span>
                  </span>
                  <span className="flex-1 text-sm tabular-nums text-ink/80 sm:flex-none">{fmt(r.goals)} but · {fmt(r.assists)} pd · {r.passes ? `${Math.round((r.passes_ok ?? 0) / r.passes * 100)} % passes` : '— passes'}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE[rr.tone]}`}>{rr.label}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
