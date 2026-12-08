import { Link, useNavigate } from 'react-router-dom'

export interface Crumb {
  label: string
  to?: string
}

interface PageHeaderProps {
  /** Destination explicite du bouton Retour (sinon historique -1 puis accueil). */
  backTo?: string
  backLabel?: string
  title?: string
  subtitle?: string
  crumbs?: Crumb[]
  actions?: React.ReactNode
}

/**
 * Barre de navigation contextuelle en haut de chaque écran interne :
 * retour rapide en 1 clic, fil d'Ariane et action suivante directe.
 */
export function PageHeader({
  backTo,
  backLabel = 'Retour',
  title,
  subtitle,
  crumbs,
  actions,
}: PageHeaderProps) {
  const navigate = useNavigate()

  return (
    <div className="space-y-2 border-b border-line/60 pb-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {backTo ? (
            <Link
              to={backTo}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-white/80 transition hover:border-white/30 hover:text-white"
            >
              <span aria-hidden>←</span>
              <span>{backLabel}</span>
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-white/80 transition hover:border-white/30 hover:text-white"
            >
              <span aria-hidden>←</span>
              <span>{backLabel}</span>
            </button>
          )}
          {crumbs && crumbs.length > 0 && (
            <nav aria-label="Fil d'Ariane" className="hidden min-w-0 items-center gap-1.5 text-xs text-white/50 sm:flex">
              {crumbs.map((c, idx) => (
                <span key={`${c.label}-${idx}`} className="flex items-center gap-1.5 truncate">
                  {idx > 0 && <span aria-hidden>›</span>}
                  {c.to ? (
                    <Link to={c.to} className="truncate hover:text-white">{c.label}</Link>
                  ) : (
                    <span className="truncate text-white/75">{c.label}</span>
                  )}
                </span>
              ))}
            </nav>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {(title || subtitle) && (
        <div>
          {title && <h1 className="text-2xl font-bold tracking-tight text-white">{title}</h1>}
          {subtitle && <p className="mt-0.5 text-sm text-white/65">{subtitle}</p>}
        </div>
      )}
    </div>
  )
}
