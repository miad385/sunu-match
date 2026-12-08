import { useRef, type KeyboardEvent } from 'react'

export interface SegmentItem<T extends string> {
  id: T
  label: string
  /** Compteur affiché après le libellé (ex. nombre d'actions). */
  badge?: number
}

/**
 * Onglets / choix segmentés accessibles : role tablist, focus itinérant,
 * flèches gauche/droite, Début/Fin, cibles de 44 px de haut.
 * `panelPrefix` relie chaque onglet à son panneau (`${panelPrefix}-${id}`).
 */
export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  panelPrefix,
  stretch = false,
}: {
  items: SegmentItem<T>[]
  value: T
  onChange: (id: T) => void
  ariaLabel: string
  panelPrefix?: string
  stretch?: boolean
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const move = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = items.length - 1
    const next = e.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : e.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
        : e.key === 'Home' ? 0
          : e.key === 'End' ? last
            : -1
    if (next < 0) return
    e.preventDefault()
    onChange(items[next].id)
    refs.current[next]?.focus()
  }
  return (
    <div role="tablist" aria-label={ariaLabel}
      className={`${stretch ? 'flex w-full' : 'inline-flex'} gap-1 rounded-xl border border-line bg-night p-1`}>
      {items.map((it, i) => {
        const selected = it.id === value
        return (
          <button
            key={it.id}
            ref={(el) => { refs.current[i] = el }}
            type="button"
            role="tab"
            id={panelPrefix ? `${panelPrefix}-tab-${it.id}` : undefined}
            aria-selected={selected}
            aria-controls={panelPrefix ? `${panelPrefix}-${it.id}` : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(it.id)}
            onKeyDown={(e) => move(e, i)}
            className={`min-h-[44px] rounded-lg px-3 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pitch ${
              stretch ? 'flex-1' : ''
            } ${selected ? 'bg-pitch text-white' : 'text-white/70 hover:text-white'}`}
          >
            {it.label}
            {typeof it.badge === 'number' && (
              <span className={`ml-1.5 rounded-full px-1.5 text-xs tabular-nums ${selected ? 'bg-white/20' : 'bg-white/10'}`}>
                {it.badge}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
