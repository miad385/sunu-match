import type { ReactNode } from 'react'

/** Tuile KPI moderne pour les tableaux de bord par rôle. */
export function KpiCard({
  label,
  value,
  hint,
  accent,
  icon,
}: {
  label: string
  value: string | number
  hint?: string
  accent?: string
  icon?: ReactNode
}) {
  return (
    <div className="card relative overflow-hidden p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-ink/60">{label}</p>
        {icon ? <span className="text-pitch/85">{icon}</span> : null}
      </div>
      <p className={`mt-1.5 text-2xl font-bold tabular-nums tracking-tight ${accent ?? 'text-ink'}`}>{value}</p>
      {hint ? <p className="mt-1 truncate text-[11px] text-ink/55">{hint}</p> : null}
    </div>
  )
}

/** Courbe SVG d'évolution des notes joueur (/10) sur les derniers matchs. */
export function RatingTrendChart({
  points,
  title = 'Évolution des notes (/10)',
}: {
  points: { label: string; score: number; manual?: boolean }[]
  title?: string
}) {
  if (!points.length) {
    return (
      <div className="card p-4">
        <p className="text-sm font-semibold text-ink">{title}</p>
        <p className="mt-2 text-xs text-ink/60">Joue et analyse ton premier match pour afficher la courbe de tes notes.</p>
      </div>
    )
  }

  const ordered = [...points].reverse().slice(-8)
  const W = 420
  const H = 165
  const padL = 30
  const padR = 16
  const padT = 18
  const padB = 26
  const plotW = W - padL - padR
  const plotH = H - padT - padB

  const xOf = (i: number) =>
    ordered.length === 1 ? padL + plotW / 2 : padL + (i / (ordered.length - 1)) * plotW
  const yOf = (score: number) => {
    const clamped = Math.max(4, Math.min(10, score))
    return padT + plotH - ((clamped - 4) / 6) * plotH
  }

  const coords = ordered.map((p, i) => ({ x: xOf(i), y: yOf(p.score), ...p }))
  const lineD = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ')
  const areaD = `${lineD} L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`

  return (
    <div className="card space-y-2 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink">{title}</p>
        <span className="text-[11px] text-ink/55">{ordered.length} dernier{ordered.length > 1 ? 's' : ''} match{ordered.length > 1 ? 's' : ''}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-44 w-full" role="img" aria-label={title}>
        <defs>
          <linearGradient id="smRatingGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[4, 6, 8, 10].map((tick) => {
          const y = yOf(tick)
          return (
            <g key={tick}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="currentColor" strokeOpacity="0.12" strokeDasharray={tick === 6 ? '3 3' : undefined} />
              <text x={padL - 6} y={y + 3} fontSize="10" textAnchor="end" fill="currentColor" fillOpacity="0.55">
                {tick}
              </text>
            </g>
          )
        })}
        {coords.length >= 2 && <path d={areaD} fill="url(#smRatingGrad)" />}
        {coords.length >= 2 && <path d={lineD} fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
        {coords.map((c, idx) => (
          <g key={idx}>
            <circle cx={c.x} cy={c.y} r="5" fill={c.manual ? '#f59e0b' : '#10b981'} stroke="#0b1f16" strokeWidth="2" />
            <text x={c.x} y={c.y - 9} fontSize="10" fontWeight="700" textAnchor="middle" fill="currentColor">
              {c.score.toFixed(1)}
            </text>
            <text x={c.x} y={H - 7} fontSize="9" textAnchor="middle" fill="currentColor" fillOpacity="0.6">
              {c.label.slice(0, 9)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  )
}

/** Histogramme SVG des buts (Équipe A vs Équipe B) sur les derniers matchs joués. */
export function MatchGoalsBarChart({
  matches,
  title = 'Activité & buts des derniers matchs',
}: {
  matches: { label: string; scoreA: number; scoreB: number; analyzed: boolean }[]
  title?: string
}) {
  if (!matches.length) {
    return (
      <div className="card p-4">
        <p className="text-sm font-semibold text-ink">{title}</p>
        <p className="mt-2 text-xs text-ink/60">Les graphiques d’activité apparaîtront dès que tes premiers matchs seront joués.</p>
      </div>
    )
  }

  const ordered = [...matches].reverse().slice(-7)
  const maxGoals = Math.max(3, ...ordered.flatMap((m) => [m.scoreA, m.scoreB]))
  const W = 420
  const H = 165
  const padL = 26
  const padR = 12
  const padT = 18
  const padB = 28
  const plotW = W - padL - padR
  const plotH = H - padT - padB
  const groupW = plotW / ordered.length
  const barW = Math.min(18, Math.max(8, groupW * 0.28))

  return (
    <div className="card space-y-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink">{title}</p>
        <div className="flex items-center gap-3 text-[11px] text-ink/65">
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-pitch" /> Éq. A</span>
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-sky-400" /> Éq. B</span>
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-44 w-full" role="img" aria-label={title}>
        {[0, Math.ceil(maxGoals / 2), maxGoals].map((tick) => {
          const y = padT + plotH - (tick / maxGoals) * plotH
          return (
            <g key={tick}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="currentColor" strokeOpacity="0.12" />
              <text x={padL - 5} y={y + 3} fontSize="10" textAnchor="end" fill="currentColor" fillOpacity="0.55">
                {tick}
              </text>
            </g>
          )
        })}
        {ordered.map((m, i) => {
          const cx = padL + i * groupW + groupW / 2
          const hA = (m.scoreA / maxGoals) * plotH
          const hB = (m.scoreB / maxGoals) * plotH
          const yBase = padT + plotH
          return (
            <g key={i}>
              <rect x={cx - barW - 2} y={yBase - hA} width={barW} height={Math.max(2, hA)} rx="3" fill="#10b981" fillOpacity={m.analyzed ? 0.95 : 0.65} />
              <rect x={cx + 2} y={yBase - hB} width={barW} height={Math.max(2, hB)} rx="3" fill="#38bdf8" fillOpacity={m.analyzed ? 0.95 : 0.65} />
              <text x={cx} y={Math.min(yBase - hA, yBase - hB) - 5} fontSize="10" fontWeight="700" textAnchor="middle" fill="currentColor">
                {m.scoreA}–{m.scoreB}
              </text>
              <text x={cx} y={H - 8} fontSize="9" textAnchor="middle" fill="currentColor" fillOpacity="0.6">
                {m.label.slice(0, 9)}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/** Radar SVG 5 axes normalisés (0..100) pour visualiser le profil d'un joueur. */
export function PerformanceRadar({
  axes,
  title = 'Profil de performance',
}: {
  axes: { label: string; value: number }[]
  title?: string
}) {
  const size = 220
  const cx = size / 2
  const cy = size / 2
  const radius = 72
  const count = Math.max(3, axes.length)

  const pointAt = (idx: number, frac: number) => {
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / count
    return {
      x: cx + Math.cos(angle) * radius * frac,
      y: cy + Math.sin(angle) * radius * frac,
    }
  }

  const dataPts = axes.map((a, i) => pointAt(i, Math.max(0.08, Math.min(1, a.value / 100))))

  return (
    <div className="card space-y-2 p-4">
      <p className="text-sm font-semibold text-ink">{title}</p>
      <div className="flex flex-col items-center sm:flex-row sm:gap-4">
        <svg viewBox={`0 0 ${size} ${size}`} className="h-44 w-44 shrink-0" role="img" aria-label={title}>
          {[0.33, 0.66, 1].map((ring) => (
            <polygon
              key={ring}
              points={axes.map((_, i) => {
                const p = pointAt(i, ring)
                return `${p.x.toFixed(1)},${p.y.toFixed(1)}`
              }).join(' ')}
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.15"
            />
          ))}
          {axes.map((a, i) => {
            const outer = pointAt(i, 1)
            const lbl = pointAt(i, 1.24)
            return (
              <g key={a.label}>
                <line x1={cx} y1={cy} x2={outer.x} y2={outer.y} stroke="currentColor" strokeOpacity="0.15" />
                <text x={lbl.x} y={lbl.y + 3} fontSize="10" fontWeight="600" textAnchor="middle" fill="currentColor" fillOpacity="0.75">
                  {a.label}
                </text>
              </g>
            )
          })}
          <polygon
            points={dataPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
            fill="#10b98138"
            stroke="#10b981"
            strokeWidth="2"
          />
          {dataPts.map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r="3.5" fill="#10b981" />
          ))}
        </svg>
        <ul className="w-full flex-1 space-y-1.5 text-xs">
          {axes.map((a) => (
            <li key={a.label} className="space-y-0.5">
              <div className="flex justify-between">
                <span className="text-ink/75">{a.label}</span>
                <span className="font-mono font-semibold text-ink">{a.value}/100</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-ink/10">
                <div className="h-full rounded-full bg-pitch" style={{ width: `${Math.max(4, a.value)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
