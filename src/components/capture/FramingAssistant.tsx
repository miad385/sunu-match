/**
 * Assistant de cadrage (lot 7B) : grille et repères sur l'aperçu vidéo, niveau à bulle
 * (horizon et inclinaison) et cible d'inclinaison calculée pour le terrain et la hauteur.
 * Tout se passe sur le téléphone ; aucune donnée n'est envoyée.
 */
import { useEffect, useMemo, useState } from 'react'
import { Gauge } from 'lucide-react'
import { readLevel, levelState, type LevelReading, type LevelState } from '../../lib/level'
import { LENSES, PITCHES, minSetback } from '../../lib/placement'

type OrientationCtor = { requestPermission?: () => Promise<'granted' | 'denied'> }

/** Écoute l'orientation (après autorisation sur iPhone). */
function useLevel(enabled: boolean): LevelReading | null {
  const [r, setR] = useState<LevelReading | null>(null)
  useEffect(() => {
    if (!enabled) return
    const onOrient = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return
      const angle = screen.orientation?.angle ?? (window as Window & { orientation?: number }).orientation ?? 0
      setR(readLevel(e.beta, e.gamma, angle))
    }
    window.addEventListener('deviceorientation', onOrient)
    return () => window.removeEventListener('deviceorientation', onOrient)
  }, [enabled])
  return r
}

const TONE: Record<LevelState, string> = { ok: 'text-ok', adjust: 'text-warn', off: 'text-bad' }

/** Repères dessinés par-dessus l'aperçu : tiers, horizon, zone du rond central. */
export function FramingOverlay({ duo }: { duo: boolean }) {
  return (
    <svg viewBox="0 0 160 90" preserveAspectRatio="none" aria-hidden className="pointer-events-none absolute inset-0 h-full w-full">
      <g stroke="white" strokeOpacity={0.35} strokeWidth={0.3}>
        <line x1={53.3} y1={0} x2={53.3} y2={90} />
        <line x1={106.6} y1={0} x2={106.6} y2={90} />
        <line x1={0} y1={30} x2={160} y2={30} />
        <line x1={0} y1={60} x2={160} y2={60} />
      </g>
      {/* La touche opposée doit rester sous ce trait (marge pour les têtes des joueurs). */}
      <line x1={0} y1={9} x2={160} y2={9} stroke="#facc15" strokeOpacity={0.8} strokeWidth={0.5} strokeDasharray="2 1.5" />
      {/* Mode duo : le rond central doit apparaître côté médiane, au bord intérieur. */}
      {duo && <rect x={118} y={30} width={38} height={34} rx={3} fill="none" stroke="#38bdf8" strokeOpacity={0.8} strokeWidth={0.5} strokeDasharray="2 1.5" />}
    </svg>
  )
}

export function FramingAssistant({ duo }: { duo: boolean }) {
  const [enabled, setEnabled] = useState(false)
  const [denied, setDenied] = useState(false)
  const [pitchId, setPitchId] = useState('11s')
  const [height, setHeight] = useState(4)
  const reading = useLevel(enabled)

  const target = useMemo(() => {
    const p = PITCHES.find((x) => x.id === pitchId) ?? PITCHES[0]
    return minSetback(p, height, LENSES[0], duo ? 2 : 1)
  }, [pitchId, height, duo])

  async function enable() {
    const ctor = (window as Window & { DeviceOrientationEvent?: OrientationCtor }).DeviceOrientationEvent
    try {
      if (ctor?.requestPermission) {
        const res = await ctor.requestPermission()
        if (res !== 'granted') { setDenied(true); return }
      }
      setEnabled(true)
    } catch {
      setDenied(true)
    }
  }

  const st = reading ? levelState(reading, target?.tilt ?? null) : null

  return (
    <div className="space-y-3 rounded-xl border border-line bg-night/60 p-3">
      <div className="flex items-center gap-2">
        <Gauge className="h-4 w-4 text-pitch" aria-hidden />
        <p className="text-sm font-semibold text-ink">Assistant de cadrage</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-ink/65">Terrain
          <select value={pitchId} onChange={(e) => setPitchId(e.target.value)} className="input mt-1 py-2 text-sm">
            {PITCHES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="text-xs text-ink/65">Hauteur du téléphone
          <select value={height} onChange={(e) => setHeight(Number(e.target.value))} className="input mt-1 py-2 text-sm">
            {[2.6, 3, 4, 5, 6, 7, 8].map((h) => <option key={h} value={h}>{h.toLocaleString('fr-FR')} m</option>)}
          </select>
        </label>
      </div>
      {target ? (
        <p className="text-xs text-ink/75">
          Place le mât à <b className="text-ink">{target.setback.toLocaleString('fr-FR')} m</b> de la touche, à la ligne médiane
          {duo ? <>, chaque téléphone tourné de <b className="text-ink">{Math.abs(target.yaw)}°</b> vers sa moitié</> : null},
          objectif incliné de <b className="text-ink">{target.tilt}°</b> vers le bas. Objectif 0,5×, paysage.
        </p>
      ) : (
        <p className="text-xs text-warn">À cette hauteur, ce terrain ne tient pas dans l’image : monte plus haut{duo ? '' : ' ou passe à 2 téléphones'}.</p>
      )}
      {!enabled ? (
        <button type="button" onClick={() => void enable()} className="btn-ghost min-h-[44px] w-full text-sm">Activer le niveau à bulle</button>
      ) : !reading ? (
        <p className="text-xs text-ink/60">{denied ? 'Capteurs refusés : vérifie les réglages du navigateur.' : 'Bouge légèrement le téléphone pour lire le niveau…'}</p>
      ) : (
        <div className="grid grid-cols-2 gap-2" role="status" aria-live="polite">
          <div className="rounded-lg bg-card px-3 py-2">
            <p className="text-[11px] text-ink/60">Horizon</p>
            <p className={`text-lg font-bold tabular-nums ${TONE[st!.roll]}`}>{reading.roll > 0 ? '+' : ''}{reading.roll.toLocaleString('fr-FR')}°</p>
            <div className="relative mt-1 h-1.5 rounded-full bg-ink/10" aria-hidden>
              <span className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current transition-[left] duration-150"
                style={{ left: `${50 + Math.max(-45, Math.min(45, reading.roll * 4.5))}%` }} />
            </div>
          </div>
          <div className="rounded-lg bg-card px-3 py-2">
            <p className="text-[11px] text-ink/60">Inclinaison{target ? ` (cible ${target.tilt}°)` : ''}</p>
            <p className={`text-lg font-bold tabular-nums ${TONE[st!.tilt]}`}>{reading.tilt.toLocaleString('fr-FR')}°</p>
          </div>
        </div>
      )}
      {denied && !enabled && <p className="text-xs text-bad">Le niveau à bulle n’est pas disponible sur ce navigateur.</p>}
    </div>
  )
}
