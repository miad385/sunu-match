import { teamTextColor } from './reliability'

/** Une ligne de comparaison A / B ; null = non mesurable. */
export interface StatLine {
  label: string
  a: number | null
  b: number | null
  /** Mise en forme de la valeur (unité, décimales). */
  format?: (v: number) => string
  /** Complément affiché entre parenthèses après la valeur (ex. tirs cadrés). */
  aExtra?: number | null
  bExtra?: number | null
}

export interface StatGroup {
  title: string
  lines: StatLine[]
  /** Aide sous le groupe (ex. « Saisis par l'arbitre. »). */
  note?: string
}

/** Données d'entrée du tableau, déjà cumulées à l'instant choisi. */
export interface StatInput {
  showBall: boolean
  possession: { A: number | null; B: number | null }
  possessionNote?: string
  disciplineRecorded?: boolean
  passes: { A: number; B: number }
  passesFailed: { A: number; B: number }
  shots: { A: number; B: number }
  onTarget: { A: number; B: number } | null
  xg: { A: number; B: number }
  goalsProbable: { A: number; B: number } | null
  corners: { A: number; B: number } | null
  throwIns: { A: number; B: number } | null
  goalKicks: { A: number; B: number } | null
  fouls: { A: number; B: number }
  yellow: { A: number; B: number }
  red: { A: number; B: number }
  distanceKm: { A: number | null; B: number | null }
  topSpeedKmh: { A: number | null; B: number | null }
}

const pick = <T,>(v: { A: T; B: T } | null, side: 'A' | 'B'): T | null => (v ? v[side] : null)

/** Regroupe les statistiques par thème : Ballon, Phases arrêtées, Discipline, Physique. */
export function buildStatGroups(s: StatInput): StatGroup[] {
  const ball = (v: { A: number; B: number } | null) => (s.showBall ? v : null)
  const groups: StatGroup[] = [
    {
      title: 'Ballon',
      note: s.possessionNote,
      lines: [
        { label: 'Possession', a: s.possession.A, b: s.possession.B, format: (v) => `${v.toLocaleString('fr-FR')} %` },
        { label: 'Passes réussies', a: pick(ball(s.passes), 'A'), b: pick(ball(s.passes), 'B') },
        { label: 'Passes perdues', a: pick(ball(s.passesFailed), 'A'), b: pick(ball(s.passesFailed), 'B') },
        {
          label: 'Tirs (cadrés)', a: pick(ball(s.shots), 'A'), b: pick(ball(s.shots), 'B'),
          aExtra: pick(ball(s.onTarget), 'A'), bExtra: pick(ball(s.onTarget), 'B'),
        },
        { label: 'xG', a: pick(ball(s.xg), 'A'), b: pick(ball(s.xg), 'B'), format: (v) => v.toFixed(2) },
        { label: 'Buts probables à valider', a: pick(ball(s.goalsProbable), 'A'), b: pick(ball(s.goalsProbable), 'B') },
      ],
    },
    {
      title: 'Phases arrêtées',
      lines: [
        { label: 'Corners', a: pick(ball(s.corners), 'A'), b: pick(ball(s.corners), 'B') },
        { label: 'Touches', a: pick(ball(s.throwIns), 'A'), b: pick(ball(s.throwIns), 'B') },
        { label: 'Sorties de but', a: pick(ball(s.goalKicks), 'A'), b: pick(ball(s.goalKicks), 'B') },
      ],
    },
    {
      title: 'Discipline',
      note: s.disciplineRecorded === false ? 'Arbitrage non renseigné.' : 'Décisions d’arbitrage enregistrées.',
      lines: [
        { label: 'Fautes relevées', a: s.disciplineRecorded === false ? null : s.fouls.A, b: s.disciplineRecorded === false ? null : s.fouls.B },
        { label: 'Cartons jaunes', a: s.disciplineRecorded === false ? null : s.yellow.A, b: s.disciplineRecorded === false ? null : s.yellow.B },
        { label: 'Cartons rouges', a: s.disciplineRecorded === false ? null : s.red.A, b: s.disciplineRecorded === false ? null : s.red.B },
      ],
    },
    {
      title: 'Physique',
      lines: [
        { label: 'Distance parcourue', a: s.distanceKm.A, b: s.distanceKm.B, format: (v) => `${v.toFixed(2)} km` },
        { label: 'Vitesse maximale', a: s.topSpeedKmh.A, b: s.topSpeedKmh.B, format: (v) => `${v.toFixed(1)} km/h` },
      ],
    },
  ]
  return groups
}

/** Part de A dans la barre comparée (0..1) ; null si rien à comparer. */
export function shareA(a: number | null, b: number | null): number | null {
  if (a === null || b === null) return null
  const sum = a + b
  return sum > 0 ? a / sum : null
}

function Value({ v, extra, format, side }: { v: number | null; extra?: number | null; format?: (v: number) => string; side: 'A' | 'B' }) {
  if (v === null) {
    return <span className="text-ink/60" title="Donnée indisponible">—<span className="sr-only">donnée indisponible</span></span>
  }
  return (
    <span className="font-semibold tabular-nums" style={{ color: teamTextColor(side) }}>
      {format ? format(v) : v}
      {typeof extra === 'number' && <span className="ml-1 font-normal text-ink/70">({extra})</span>}
    </span>
  )
}

/**
 * Statistiques groupées, valeurs A et B autour d'une barre comparée.
 * La couleur n'est jamais seule : la valeur est écrite et l'équipe nommée en tête.
 */
export function StatsPanel({
  groups,
  teamLabelA,
  teamLabelB,
  scope,
  onScopeChange,
  timeLabel,
  progress,
  onComputeDetails,
}: {
  groups: StatGroup[]
  teamLabelA: string
  teamLabelB: string
  scope: 'now' | 'full'
  onScopeChange: (s: 'now' | 'full') => void
  timeLabel: string
  /** « Calcul des corners et des tirs… 12/40 » quand le calcul détaillé tourne. */
  progress?: string | null
  /** Bouton de calcul à la demande (matchs longs). */
  onComputeDetails?: { label: string; run: () => void } | null
}) {
  return (
    <div className="space-y-4">
      <div role="group" aria-label="Période des statistiques" className="flex gap-1 rounded-xl border border-line bg-night p-1">
        {(['now', 'full'] as const).map((s) => (
          <button key={s} type="button" aria-pressed={scope === s} onClick={() => onScopeChange(s)}
            className={`min-h-[44px] flex-1 rounded-lg px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pitch ${
              scope === s ? 'bg-pitch text-white' : 'text-ink/70 hover:text-ink'
            }`}>
            {s === 'now' ? `Jusqu’à ${timeLabel}` : 'Match entier'}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="min-w-0 truncate font-semibold" style={{ color: teamTextColor('A') }} title={teamLabelA}>{teamLabelA}</span>
        <span className="min-w-0 truncate text-right font-semibold" style={{ color: teamTextColor('B') }} title={teamLabelB}>{teamLabelB}</span>
      </div>
      {progress && <p role="status" className="text-xs text-info">{progress}</p>}
      {groups.map((g) => (
        <section key={g.title} aria-labelledby={`stats-${g.title}`} className="space-y-1">
          <h3 id={`stats-${g.title}`} className="text-base font-semibold text-ink">{g.title}</h3>
          <ul className="divide-y divide-line/60">
            {g.lines.map((l) => {
              const share = shareA(l.a, l.b)
              return (
                <li key={l.label} className="grid min-h-[44px] grid-cols-[4.5rem_1fr_4.5rem] items-center gap-2 py-1.5 text-sm">
                  <span className="text-left"><Value v={l.a} extra={l.aExtra} format={l.format} side="A" /></span>
                  <span className="space-y-1">
                    <span className="block text-center text-ink/70">{l.label}</span>
                    <span aria-hidden="true" className="flex h-1.5 overflow-hidden rounded-full bg-ink/10">
                      {share !== null && (
                        <>
                          <span className="h-full" style={{ width: `${share * 100}%`, background: teamTextColor('A') }} />
                          <span className="h-full flex-1" style={{ background: teamTextColor('B') }} />
                        </>
                      )}
                    </span>
                  </span>
                  <span className="text-right"><Value v={l.b} extra={l.bExtra} format={l.format} side="B" /></span>
                </li>
              )
            })}
          </ul>
          {g.note && <p className="text-xs text-ink/60">{g.note}</p>}
        </section>
      ))}
      {onComputeDetails && (
        <button type="button" className="btn-ghost min-h-[44px] w-full text-sm" onClick={onComputeDetails.run}>
          {onComputeDetails.label}
        </button>
      )}
    </div>
  )
}
