import { useState } from 'react'
import { teamTextColor, type Reliability } from './reliability'

const TONE: Record<Reliability['level'], { dot: string; text: string; panel: string }> = {
  good: { dot: 'bg-pitch', text: 'text-white', panel: 'border-pitch/40 bg-pitch/10' },
  medium: { dot: 'bg-teranga', text: 'text-teranga', panel: 'border-teranga/40 bg-teranga/10' },
  low: { dot: 'bg-alert', text: 'text-alert', panel: 'border-alert/40 bg-alert/10' },
}

/**
 * Tableau de score de la fiche : équipes (nom + couleur + lettre), score à
 * l'instant lu, minute et pastille de fiabilité dont le détail s'ouvre au toucher.
 */
export function Scoreboard({
  teamLabelA,
  teamLabelB,
  scoreA,
  scoreB,
  minute,
  reliability,
  onRequestLandmarks,
}: {
  teamLabelA: string
  teamLabelB: string
  scoreA: number | null
  scoreB: number | null
  /** Minute de jeu à l'instant lu. */
  minute: number
  reliability: Reliability
  /** Présent seulement pour les responsables du match. */
  onRequestLandmarks?: () => void
}) {
  const [open, setOpen] = useState(false)
  const tone = TONE[reliability.level]
  const team = (side: 'A' | 'B', label: string) => (
    <span className={`flex min-w-0 flex-1 items-center gap-2 ${side === 'B' ? 'flex-row-reverse text-right' : ''}`}>
      <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ background: teamTextColor(side) }} />
      <span className="truncate font-semibold text-white" title={label}>{label}</span>
      <span className="sr-only">(équipe {side})</span>
    </span>
  )
  return (
    <div className="card space-y-2 p-3 sm:p-4">
      <div className="flex items-center gap-3">
        {team('A', teamLabelA)}
        <span className="shrink-0 text-3xl font-extrabold tabular-nums" aria-label={
          scoreA === null || scoreB === null ? 'Score non mesuré' : `Score ${scoreA} à ${scoreB}`
        }>
          <span style={{ color: teamTextColor('A') }}>{scoreA ?? '–'}</span>
          <span className="mx-1.5 text-white/60" aria-hidden="true">–</span>
          <span style={{ color: teamTextColor('B') }}>{scoreB ?? '–'}</span>
        </span>
        {team('B', teamLabelB)}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="tabular-nums text-white/70" aria-label={`${minute}e minute`}>{minute}’</span>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="analysis-reliability"
          onClick={() => setOpen((v) => !v)}
          className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-2 font-medium underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pitch ${tone.text}`}
        >
          <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${tone.dot}`} />
          {reliability.label}
          <span aria-hidden="true" className="text-white/60">ⓘ</span>
        </button>
      </div>
      {open && (
        <div id="analysis-reliability" className={`space-y-2 rounded-xl border p-3 text-sm text-white/90 ${tone.panel}`}>
          <p>{reliability.detail}</p>
          {reliability.needsLandmarks && onRequestLandmarks && (
            <button type="button" onClick={onRequestLandmarks} className="btn-primary min-h-[44px] px-4 py-2 text-sm">
              Poser 4 repères
            </button>
          )}
          <p className="text-xs text-white/70">{reliability.tip}</p>
        </div>
      )}
    </div>
  )
}
