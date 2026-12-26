/**
 * Effectif (espace Coach / Responsable) : statistiques de saison par joueur, tri par colonne,
 * comparaison de deux joueurs et export CSV. Chaque ligne garde sa fiabilité.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownWideNarrow, Download, Users, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useApp } from '../store'
import { usePageTitle } from '../hooks/usePageTitle'
import { myTeams, type ManagedTeam } from '../services/dashboardService'
import { reliability, sortSquad, squadCsv, squadLines, type SquadLine, type SquadSort, type StatRow } from '../lib/playerStats'

const COLS: { key: SquadSort; label: string; short: string }[] = [
  { key: 'name', label: 'Joueur', short: 'Joueur' },
  { key: 'matches', label: 'Matchs', short: 'M' },
  { key: 'minutes', label: 'Minutes', short: 'Min' },
  { key: 'goals', label: 'Buts', short: 'B' },
  { key: 'assists', label: 'Passes décisives', short: 'PD' },
  { key: 'passAccuracy', label: 'Passes réussies', short: '% P' },
  { key: 'distanceKmPer90', label: 'Distance / 90 min', short: 'km/90' }, // gitleaks:allow (libellé de colonne, pas un secret)
]

const TONE = { ok: 'text-ok', warn: 'text-warn', mute: 'text-ink/50' }

function cell(l: SquadLine, k: SquadSort): string {
  const t = l.totals
  if (k === 'passAccuracy') return t.passAccuracy == null ? '—' : `${Math.round(t.passAccuracy * 100)} %`
  if (k === 'distanceKmPer90') return t.distanceKmPer90 == null ? '—' : t.distanceKmPer90.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
  if (k === 'name') return l.name
  return String(t[k])
}

/** Comparaison côte à côte : barres proportionnelles au meilleur des deux. */
function Compare({ a, b, onClose }: { a: SquadLine; b: SquadLine; onClose: () => void }) {
  const metrics: { label: string; get: (l: SquadLine) => number | null; fmt: (v: number) => string }[] = [
    { label: 'Buts', get: (l) => l.totals.goals, fmt: String },
    { label: 'Passes décisives', get: (l) => l.totals.assists, fmt: String },
    { label: 'Tirs cadrés', get: (l) => l.totals.shotsOn, fmt: String },
    { label: 'Passes réussies', get: (l) => l.totals.passAccuracy, fmt: (v) => `${Math.round(v * 100)} %` },
    { label: 'Duels gagnés', get: (l) => l.totals.duelsWon, fmt: (v) => `${Math.round(v * 100)} %` },
    { label: 'Distance / 90 min', get: (l) => l.totals.distanceKmPer90, fmt: (v) => `${v.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} km` },
    { label: 'Vitesse max', get: (l) => l.totals.topSpeed, fmt: (v) => `${v.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} km/h` },
  ]
  return (
    <section className="card sm-enter space-y-4" aria-label="Comparaison">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-ink"><span className="text-info">{a.name}</span> <span className="text-ink/50">face à</span> <span className="text-teranga">{b.name}</span></h2>
        <button type="button" onClick={onClose} className="inline-flex h-10 w-10 items-center justify-center rounded-full hover:bg-ink/5" aria-label="Fermer la comparaison"><X className="h-5 w-5" aria-hidden /></button>
      </div>
      <ul className="space-y-3">
        {metrics.map((m) => {
          const va = m.get(a), vb = m.get(b)
          const max = Math.max(va ?? 0, vb ?? 0) || 1
          return (
            <li key={m.label} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-3">
              <div className="flex items-center gap-2">
                <span className="w-14 shrink-0 whitespace-nowrap text-right text-sm tabular-nums text-ink sm:w-20">{va == null ? '—' : m.fmt(va)}</span>
                <span className="flex h-2.5 flex-1 justify-end overflow-hidden rounded-full bg-ink/5">
                  <span className="h-full rounded-full bg-info transition-[width] duration-300" style={{ width: `${((va ?? 0) / max) * 100}%` }} />
                </span>
              </div>
              <span className="w-20 text-center text-[11px] leading-tight text-ink/60 sm:w-28 sm:text-xs">{m.label}</span>
              <div className="flex items-center gap-2">
                <span className="flex h-2.5 flex-1 overflow-hidden rounded-full bg-ink/5">
                  <span className="h-full rounded-full bg-teranga transition-[width] duration-300" style={{ width: `${((vb ?? 0) / max) * 100}%` }} />
                </span>
                <span className="w-14 shrink-0 whitespace-nowrap text-sm tabular-nums text-ink sm:w-20">{vb == null ? '—' : m.fmt(vb)}</span>
              </div>
            </li>
          )
        })}
      </ul>
      <p className="text-xs text-ink/55">Fiabilité : {a.name} {reliability(a.totals.confidence).label.toLowerCase()}, {b.name} {reliability(b.totals.confidence).label.toLowerCase()}.</p>
    </section>
  )
}

export default function Squad() {
  usePageTitle('Effectif')
  const { session } = useApp()
  const uid = session?.user.id
  const [teams, setTeams] = useState<ManagedTeam[] | null>(null)
  const [teamId, setTeamId] = useState<string | null>(null)
  const [lines, setLines] = useState<SquadLine[] | null>(null)
  const [sort, setSort] = useState<SquadSort>('minutes')
  const [picked, setPicked] = useState<string[]>([])

  useEffect(() => {
    if (!uid) return
    void myTeams(uid).then((t) => { setTeams(t); setTeamId((cur) => cur ?? t[0]?.id ?? null) })
  }, [uid])

  useEffect(() => {
    if (!teamId) return
    setLines(null)
    setPicked([])
    void (async () => {
      const [{ data: tm }, { data: mt }] = await Promise.all([
        supabase.from('team_members').select('profile_id, position, shirt_number').eq('team_id', teamId).eq('status', 'active'),
        supabase.from('match_teams').select('id').eq('team_id', teamId),
      ])
      const members = (tm ?? []) as { profile_id: string; position: string | null; shirt_number: number | null }[]
      const mtIds = ((mt ?? []) as { id: string }[]).map((m) => m.id)
      const [{ data: profs }, { data: lu }] = await Promise.all([
        members.length ? supabase.from('profiles').select('id, display_name, position').in('id', members.map((m) => m.profile_id)) : Promise.resolve({ data: [] }),
        mtIds.length ? supabase.from('match_lineups').select('id, profile_id, guest_name').in('match_team_id', mtIds) : Promise.resolve({ data: [] }),
      ])
      const lineups = (lu ?? []) as { id: string; profile_id: string | null; guest_name: string | null }[]
      const { data: st } = lineups.length
        ? await supabase.from('player_match_stats')
          .select('lineup_id, match_id, minutes, distance_m, sprints, top_speed_kmh, passes, passes_ok, shots, shots_on, goals, assists, duels, duels_won, confidence')
          .in('lineup_id', lineups.map((l) => l.id))
        : { data: [] }
      const p = (profs ?? []) as { id: string; display_name: string | null; position: string | null }[]
      setLines(squadLines(
        members.map((m) => {
          const pr = p.find((x) => x.id === m.profile_id)
          return { profile_id: m.profile_id, name: pr?.display_name ?? null, position: m.position ?? pr?.position ?? null, shirt: m.shirt_number }
        }),
        lineups,
        (st ?? []) as (StatRow & { lineup_id: string })[],
      ))
    })()
  }, [teamId])

  const sorted = useMemo(() => (lines ? sortSquad(lines, sort) : []), [lines, sort])
  const team = teams?.find((t) => t.id === teamId)
  const pair = picked.length === 2 ? [lines?.find((l) => l.key === picked[0]), lines?.find((l) => l.key === picked[1])] : null

  function togglePick(key: string) {
    setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key].slice(-2)))
  }

  function exportCsv() {
    if (!lines) return
    const blob = new Blob(['﻿' + squadCsv(sortSquad(lines, sort))], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `effectif-${(team?.name ?? 'equipe').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  if (teams && !teams.length) {
    return (
      <div className="card flex flex-col items-center gap-3 py-10 text-center">
        <Users className="h-8 w-8 text-pitch" aria-hidden />
        <p className="font-semibold text-ink">Aucune équipe pour l’instant</p>
        <Link to="/espaces" className="btn-primary min-h-[48px]">Créer ou rejoindre une équipe</Link>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <header className="sm-enter flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-pitch">Coach</p>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">Effectif</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {teams && teams.length > 1 && (
            <>
              <label htmlFor="team" className="sr-only">Équipe</label>
              <select id="team" value={teamId ?? ''} onChange={(e) => setTeamId(e.target.value)} className="input w-auto">
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </>
          )}
          <button type="button" onClick={exportCsv} disabled={!lines?.length} className="btn-ghost min-h-[44px] px-4 text-sm">
            <Download className="h-4 w-4" aria-hidden /> Export CSV
          </button>
        </div>
      </header>

      {pair && pair[0] && pair[1] && <Compare a={pair[0]} b={pair[1]} onClose={() => setPicked([])} />}

      {lines === null ? <div className="h-48 animate-pulse rounded-2xl bg-ink/5" aria-hidden /> : (
        <>
          <p className="text-sm text-ink/65">
            {picked.length < 2 ? 'Coche deux joueurs pour les comparer.' : 'Comparaison affichée ci-dessus.'} Touche un en-tête pour trier.
          </p>
          <div className="overflow-x-auto rounded-2xl border border-line bg-card">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-ink/60">
                  <th scope="col" className="w-10 px-3 py-2"><span className="sr-only">Comparer</span></th>
                  {COLS.map((c) => (
                    <th key={c.key} scope="col" aria-sort={sort === c.key ? (c.key === 'name' ? 'ascending' : 'descending') : 'none'} className="px-2 py-2">
                      <button type="button" onClick={() => setSort(c.key)} title={c.label}
                        className={`inline-flex min-h-[36px] items-center gap-1 rounded-md px-1.5 font-semibold ${sort === c.key ? 'text-ink' : 'hover:text-ink'}`}>
                        {c.short}{sort === c.key && <ArrowDownWideNarrow className="h-3.5 w-3.5" aria-hidden />}
                      </button>
                    </th>
                  ))}
                  <th scope="col" className="px-3 py-2">Fiabilité</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {sorted.map((l) => {
                  const r = reliability(l.totals.confidence)
                  const on = picked.includes(l.key)
                  return (
                    <tr key={l.key} className={on ? 'bg-pitch/10' : undefined}>
                      <td className="px-3 py-2">
                        <input type="checkbox" checked={on} onChange={() => togglePick(l.key)} aria-label={`Comparer ${l.name}`} className="h-5 w-5 accent-[rgb(11,122,59)]" />
                      </td>
                      {COLS.map((c) => (
                        <td key={c.key} className={`px-3 py-2 ${c.key === 'name' ? 'font-medium text-ink' : 'tabular-nums text-ink/80'}`}>
                          {c.key === 'name' ? (
                            <span className="flex items-center gap-2">
                              {l.shirt != null && <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-md bg-ink/10 px-1 text-xs tabular-nums">{l.shirt}</span>}
                              {l.name}
                              {l.position && <span className="text-xs text-ink/50">{l.position}</span>}
                            </span>
                          ) : cell(l, c.key)}
                        </td>
                      ))}
                      <td className={`px-3 py-2 text-xs ${TONE[r.tone]}`}>{l.totals.matches ? r.label : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
