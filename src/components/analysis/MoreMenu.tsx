import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

function Switch({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
      className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg px-3 text-left text-sm hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pitch">
      <span>
        <span className="block text-white">{label}</span>
        {hint && <span className="block text-xs text-white/60">{hint}</span>}
      </span>
      <span aria-hidden="true" className={`relative h-5 w-9 shrink-0 rounded-full transition ${checked ? 'bg-pitch' : 'bg-white/20'}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
    </button>
  )
}

function Item({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className="flex min-h-[44px] w-full items-center rounded-lg px-3 text-left text-sm text-white hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pitch disabled:opacity-40">
      {children}
    </button>
  )
}

/**
 * Menu « Plus » du lecteur : réglages d'affichage, réglage fin de synchronisation,
 * téléchargements et exports. Feuille du bas sur téléphone, menu déroulant sur ordinateur.
 */
export function MoreMenu({
  showTracking,
  onShowTracking,
  showOut,
  onShowOut,
  syncOffsetMs,
  mediaOriginMs,
  onSyncOffset,
  videoHref,
  videoFilename,
  exportBusy,
  onExport,
  onJson,
  reportHref,
}: {
  showTracking: boolean
  onShowTracking: (v: boolean) => void
  showOut: boolean
  onShowOut: (v: boolean) => void
  syncOffsetMs: number
  mediaOriginMs: number
  onSyncOffset: (ms: number) => void
  videoHref: string | null
  videoFilename: string
  exportBusy: boolean
  onExport: (kind: 'broadcast' | 'tracked') => void
  onJson: () => void
  reportHref: string
}) {
  const [open, setOpen] = useState(false)
  const [syncOpen, setSyncOpen] = useState(syncOffsetMs !== 0)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    panel.current?.querySelector<HTMLElement>('button, a')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); trigger.current?.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const close = () => { setOpen(false); trigger.current?.focus() }
  const act = (fn: () => void) => () => { fn(); close() }

  return (
    <div className="relative">
      <button ref={trigger} type="button" aria-haspopup="dialog" aria-expanded={open} aria-label="Plus d’options"
        onClick={() => setOpen((v) => !v)}
        className="grid h-11 w-11 place-items-center rounded-lg text-xl text-white hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pitch">
        <span aria-hidden="true">⋯</span>
        {syncOffsetMs !== 0 && <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-teranga" />}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40 bg-black/50 lg:bg-transparent" onClick={close} aria-hidden="true" />
          <div ref={panel} role="dialog" aria-label="Options du lecteur"
            className="fixed inset-x-0 bottom-0 z-50 max-h-[80vh] space-y-1 overflow-y-auto rounded-t-2xl border border-line bg-card p-3 pb-6 shadow-2xl lg:absolute lg:inset-auto lg:right-0 lg:top-full lg:mt-2 lg:w-80 lg:rounded-2xl lg:pb-3">
            <div aria-hidden="true" className="mx-auto mb-2 h-1 w-10 rounded-full bg-white/20 lg:hidden" />
            <Switch label="Cadres des joueurs" checked={showTracking} onChange={onShowTracking} />
            <Switch label="Personnes hors terrain" hint="Remplaçants, public, staff" checked={showOut} onChange={onShowOut} />
            <button type="button" aria-expanded={syncOpen} onClick={() => setSyncOpen((v) => !v)}
              className="flex min-h-[44px] w-full items-center justify-between rounded-lg px-3 text-left text-sm text-white hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pitch">
              <span>Réglage fin de synchronisation</span>
              <span className={`tabular-nums ${syncOffsetMs !== 0 ? 'text-teranga' : 'text-white/60'}`}>
                {syncOffsetMs > 0 ? `+${syncOffsetMs}` : syncOffsetMs} ms {syncOpen ? '▾' : '›'}
              </span>
            </button>
            {syncOpen && (
              <div className="space-y-2 rounded-xl border border-line bg-night p-3">
                <p className="text-xs text-white/70">
                  Le décalage de la vidéo est corrigé automatiquement{mediaOriginMs > 0 ? ` (${mediaOriginMs} ms sur ce fichier)` : ''}.
                  Si les cadres restent en avance, glisse vers la gauche ; en retard, vers la droite.
                </p>
                <input type="range" aria-label="Réglage fin de synchronisation" min={-2500} max={2500} step={50}
                  value={syncOffsetMs} onChange={(e) => onSyncOffset(Number(e.target.value))}
                  className="h-11 w-full cursor-pointer accent-teranga" />
                <div className="flex gap-2">
                  {[-100, 100].map((d) => (
                    <button key={d} type="button" onClick={() => onSyncOffset(syncOffsetMs + d)}
                      className="btn-ghost min-h-[44px] flex-1 px-2 py-1 text-sm tabular-nums">
                      {d > 0 ? '+' : '−'}100 ms
                    </button>
                  ))}
                  <button type="button" onClick={() => onSyncOffset(0)} disabled={syncOffsetMs === 0}
                    className="btn-ghost min-h-[44px] flex-1 px-2 py-1 text-sm">
                    Revenir à 0
                  </button>
                </div>
              </div>
            )}
            <div className="my-2 border-t border-line" />
            {videoHref && (
              <a href={videoHref} download={videoFilename} target="_blank" rel="noreferrer" onClick={close}
                className="flex min-h-[44px] w-full items-center rounded-lg px-3 text-sm text-white hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pitch">
                Télécharger la vidéo d’origine
              </a>
            )}
            <Item onClick={act(() => onExport('broadcast'))} disabled={!videoHref || exportBusy}>Exporter en Diffusion TV (16:9)</Item>
            <Item onClick={act(() => onExport('tracked'))} disabled={!videoHref || exportBusy}>Exporter avec les cadres IA</Item>
            <Item onClick={act(onJson)}>Statistiques complètes (.json)</Item>
            <Link to={reportHref} onClick={close}
              className="flex min-h-[44px] w-full items-center rounded-lg px-3 text-sm text-white hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pitch">
              Rapport imprimable
            </Link>
          </div>
        </>
      )}
    </div>
  )
}
