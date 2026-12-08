import { useState } from 'react'
import { fmtTime, EVENT_NAMES } from '../../lib/analysis'
import { DERIVED_EVENT_NAMES } from '../../lib/analysisRefine'
import { teamTextColor } from './reliability'

/** Action affichée : événement du moteur, dérivé du ballon, ou décision de l'arbitre. */
export interface ActionItem {
  t_ms: number
  type: string
  side: string | null
  track_id: number | null
  /** null pour une décision de l'arbitre (pas de confiance à afficher). */
  confidence: number | null
  origin: 'auto' | 'derived' | 'referee'
}

export type ActionFilter = 'all' | 'shots' | 'restarts' | 'referee' | 'passes'

const SHOTS = new Set(['shot', 'goal', 'goal_probable'])
const RESTARTS = new Set(['corner', 'throw_in', 'goal_kick'])
const REFEREE = new Set(['foul', 'penalty', 'card_yellow', 'card_red'])
const PASSES = new Set(['pass', 'pass_failed'])

export const ACTION_FILTERS: { id: ActionFilter; label: string }[] = [
  { id: 'all', label: 'Toutes' },
  { id: 'shots', label: 'Tirs et buts' },
  { id: 'restarts', label: 'Phases arrêtées' },
  { id: 'referee', label: 'Arbitre' },
  { id: 'passes', label: 'Passes' },
]

const REFEREE_NAMES: Record<string, string> = {
  foul: 'Faute', penalty: 'Penalty', card_yellow: 'Carton jaune', card_red: 'Carton rouge',
}

/** Libellé lisible d'une action. */
export function actionName(type: string): string {
  return EVENT_NAMES[type] ?? DERIVED_EVENT_NAMES[type] ?? REFEREE_NAMES[type] ?? type
}

/** Filtre les actions ; « Toutes » masque les passes, trop nombreuses (elles ont leur filtre). */
export function filterActions(items: ActionItem[], filter: ActionFilter): ActionItem[] {
  return items.filter((e) => {
    switch (filter) {
      case 'all': return !PASSES.has(e.type) && e.type !== 'pic_sonore'
      case 'shots': return SHOTS.has(e.type)
      case 'restarts': return RESTARTS.has(e.type)
      case 'referee': return REFEREE.has(e.type)
      case 'passes': return PASSES.has(e.type)
    }
  })
}

/** Indice de la dernière action passée à nowMs (surlignée) ; -1 si aucune. */
export function currentActionIndex(items: ActionItem[], nowMs: number): number {
  let k = -1
  for (let i = 0; i < items.length; i++) if (items[i].t_ms <= nowMs) k = i
  return k
}

/** Liste des actions : filtres en puces, lignes de 48 px, un toucher amène la vidéo 2 s avant. */
export function ActionsList({
  items,
  nowMs,
  teamLabelA,
  teamLabelB,
  onSeek,
}: {
  items: ActionItem[]
  nowMs: number
  teamLabelA: string
  teamLabelB: string
  onSeek: (tMs: number) => void
}) {
  const [filter, setFilter] = useState<ActionFilter>('all')
  const shown = filterActions(items, filter)
  const current = currentActionIndex(shown, nowMs)
  const count = (f: ActionFilter) => filterActions(items, f).length
  const teamName = (side: string | null) => (side === 'A' ? teamLabelA : side === 'B' ? teamLabelB : null)

  if (items.length === 0) {
    return <p className="py-6 text-center text-sm text-white/70">Aucune action détectée pour l’instant. Elles apparaîtront quand le ballon sera suivi.</p>
  }
  return (
    <div className="space-y-3">
      <div role="group" aria-label="Filtrer les actions" className="flex flex-wrap gap-2">
        {ACTION_FILTERS.map((f) => (
          <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}
            className={`min-h-[44px] shrink-0 rounded-full border px-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pitch ${
              filter === f.id ? 'border-pitch bg-pitch/20 text-white' : 'border-line text-white/70 hover:border-pitch/60'
            }`}>
            {f.label} <span className="tabular-nums text-white/60">({count(f.id)})</span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <div className="space-y-2 py-4 text-center text-sm text-white/70">
          <p>Aucune action de ce type.</p>
          <button type="button" className="btn-ghost min-h-[44px] px-4 py-2 text-sm" onClick={() => setFilter('all')}>
            Voir toutes les actions
          </button>
        </div>
      ) : (
        <ol className="max-h-[28rem] space-y-1 overflow-y-auto pr-1">
          {shown.map((e, i) => {
            const name = teamName(e.side)
            return (
              <li key={`${e.t_ms}-${e.type}-${i}`}>
                <button type="button" onClick={() => onSeek(e.t_ms)}
                  aria-current={i === current ? 'true' : undefined}
                  className={`flex min-h-[48px] w-full items-center gap-3 rounded-lg border-l-4 px-3 py-1.5 text-left text-sm hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pitch ${
                    i === current ? 'border-pitch bg-pitch/10' : 'border-transparent'
                  }`}>
                  <span className="w-12 shrink-0 tabular-nums text-white/70">{fmtTime(e.t_ms)}</span>
                  <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: e.side === 'A' || e.side === 'B' ? teamTextColor(e.side) : '#9ca3af' }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-white">
                      {actionName(e.type)}{name ? ` · ${name}` : ''}{e.track_id !== null ? ` (#${e.track_id})` : ''}
                    </span>
                    {e.origin !== 'auto' && (
                      <span className="block text-xs text-white/60">
                        {e.origin === 'derived' ? 'déduit de la trajectoire du ballon' : 'saisi par l’arbitre'}
                      </span>
                    )}
                  </span>
                  {e.confidence !== null && (
                    <span className="shrink-0 rounded-full bg-white/10 px-2 text-xs tabular-nums text-white/70"
                      aria-label={`confiance ${Math.round(e.confidence * 100)} pour cent`}>
                      {Math.round(e.confidence * 100)} %
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
