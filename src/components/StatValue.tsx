import clsx from 'clsx'

/**
 * Règle de produit non négociable : toute statistique affiche son niveau de
 * confiance. Sous 0,70 elle est grisée et marquée « indicatif », avec un lien
 * qui explique comment faire mieux la prochaine fois. Une donnée non mesurable
 * affiche « non mesurable », jamais zéro.
 */
export interface StatValueProps {
  label: string
  value: number | string | null | undefined
  unit?: string
  confidence?: number | null
  decimals?: number
  hint?: string
  onImprove?: () => void
}

export function StatValue({ label, value, unit, confidence, decimals = 0, hint, onImprove }: StatValueProps) {
  const unmeasured = value === null || value === undefined
  const low = !unmeasured && typeof confidence === 'number' && confidence < 0.7
  const display = unmeasured
    ? 'non mesurable'
    : typeof value === 'number'
      ? value.toFixed(decimals)
      : value

  return (
    <div className="card">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm text-white/60">{label}</span>
        {typeof confidence === 'number' && !unmeasured && (
          <span
            className={clsx('rounded-full px-2 py-0.5 text-[11px]', low ? 'bg-white/10 text-white/50' : 'bg-pitch/20 text-pitch')}
            title={`Confiance : ${Math.round(confidence * 100)} %`}
          >
            {Math.round(confidence * 100)} %
          </span>
        )}
      </div>
      <div className={clsx('mt-1 text-2xl font-bold tabular-nums', unmeasured || low ? 'text-white/40' : 'text-white')}>
        {display}
        {!unmeasured && unit && <span className="ml-1 text-base font-medium text-white/50">{unit}</span>}
      </div>
      {low && (
        <div className="mt-1 text-[11px] text-white/45">
          indicatif
          {onImprove && (
            <button onClick={onImprove} className="ml-2 underline underline-offset-2 hover:text-white/70">
              comment améliorer
            </button>
          )}
        </div>
      )}
      {unmeasured && hint && <div className="mt-1 text-[11px] text-white/45">{hint}</div>}
    </div>
  )
}
