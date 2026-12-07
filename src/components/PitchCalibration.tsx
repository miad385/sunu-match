/**
 * components/PitchCalibration.tsx — délimitation du terrain (D-21, D-23, D-25).
 *
 * Trois stratégies, choisies par le responsable sur une image de l'aperçu :
 * - « Contour complet » : 4 points ou plus, ordonnés automatiquement autour
 *   de leur centre (E-042 : le contour ne peut plus se croiser) ;
 * - « Ligne du fond » : 2 points ou plus, ordonnés de gauche à droite, avec
 *   le côté du match, le raccrochage à la ligne blanche (snap) et jusqu'à
 *   deux limites latérales facultatives (côté déduit automatiquement) ;
 * - « Rien à délimiter » : terrain fermé, toute personne à l'image compte.
 *
 * Toutes les coordonnées sont NORMALISÉES (0 à 1) : jamais de pixels,
 * jamais de dimensions supposées (principe n° 2).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { resolveRecordingVideoUrl } from '../lib/recordingMedia'
import { clampPan, clientToNormalizedWithView, findNearestHandle, zoomAroundAnchor, type ViewState } from '../lib/calibrationView'
import {
  addPoint, canValidateLine, canValidatePolygon, clearPoints, lateralMatchSide,
  orderLinePoints, orderPolygonPoints, removeLastPoint, toSvgPoints,
  MIN_LINE_POINTS, MIN_POLYGON_POINTS,
  type CalibrationStrategy, type NormPoint,
} from '../lib/pitchPolygon'
import { isFixedWideCamera } from '../lib/landmarks'

/** Instants proposés pour l'image de référence (fraction de la durée). */
const REF_FRACTIONS = [
  { label: 'Début', fraction: 0.1 },
  { label: 'Milieu', fraction: 0.5 },
  { label: 'Fin', fraction: 0.9 },
]

/** Limite latérale enregistrée : points + côté du match ('left' | 'right'). */
export interface SideLine {
  points: NormPoint[]
  side: 'left' | 'right'
}

/** Délimitation existante, chargée depuis la base (rétrocompatible C7). */
export interface CalibrationInitial {
  strategy: CalibrationStrategy
  polygon: NormPoint[] | null
  farLine: NormPoint[] | null
  matchSide: 'below' | 'above'
  sideLines: SideLine[]
  snap: boolean
}

/** Valeur renvoyée au parent après enregistrement. */
export interface CalibrationSaved extends CalibrationInitial {
  referenceMs: number
}

const STRATEGY_CHOICES: { value: CalibrationStrategy; label: string }[] = [
  { value: 'polygon', label: 'Contour complet' },
  { value: 'far_line', label: 'Ligne du fond' },
  { value: 'none', label: 'Rien à délimiter' },
]

export function PitchCalibration({ matchId, recordingId, proxyUri, rawUri, captureProfile, source, initial, proposedStrategy, onSaved, onCancel, onSwitchToLandmarks }: {
  matchId: string
  recordingId: string
  proxyUri?: string | null
  rawUri?: string | null
  captureProfile?: string | null
  source?: string | null
  initial?: CalibrationInitial | null
  /** Stratégie proposée par le moteur (D-25) : pré-sélectionnée, modifiable. */
  proposedStrategy?: CalibrationStrategy | null
  onSaved: (value: CalibrationSaved) => void
  onCancel: () => void
  onSwitchToLandmarks?: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const [frameUrl, setFrameUrl] = useState<string | null>(null)
  const [videoSize, setVideoSize] = useState<{ width: number; height: number } | null>(null)
  const [forceMultiInstants, setForceMultiInstants] = useState(false)
  const [tool, setTool] = useState<'place' | 'pan'>('place')
  const [view, setView] = useState<ViewState>({ zoom: 1, panX: 0, panY: 0 })
  const [dragIdx, setDragIdx] = useState(-1)
  const panRef = useRef<{ startX: number; startY: number; origX: number; origY: number; mode: 'pan' | 'click' } | null>(null)
  const [referenceMs, setReferenceMs] = useState<number>(0)
  const [durationMs, setDurationMs] = useState<number>(0)
  const [strategy, setStrategy] = useState<CalibrationStrategy>(
    initial?.strategy ?? proposedStrategy ?? 'polygon',
  )
  const [points, setPoints] = useState<NormPoint[]>(
    initial?.strategy === 'far_line' ? (initial.farLine ?? []) : (initial?.polygon ?? []),
  )
  const [matchSide, setMatchSide] = useState<'below' | 'above'>(initial?.matchSide ?? 'below')
  const [snap, setSnap] = useState<boolean>(initial?.snap ?? true)
  const [sideLines, setSideLines] = useState<SideLine[]>(initial?.sideLines ?? [])
  const [sideDraft, setSideDraft] = useState<NormPoint[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  /** Capture l'image de l'aperçu à l'instant choisi (rien ne quitte l'appareil). */
  const captureAt = useCallback(async (fraction: number) => {
    const video = videoRef.current
    if (!video) return
    const targetMs = Math.round((video.duration ? video.duration * fraction : 2) * 1000)
    setReferenceMs(targetMs)
    video.currentTime = targetMs / 1000
    await new Promise<void>((resolve) => {
      const done = () => { video.removeEventListener('seeked', done); resolve() }
      video.addEventListener('seeked', done)
    })
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d')?.drawImage(video, 0, 0)
    setFrameUrl(canvas.toDataURL('image/jpeg', 0.85))
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      const resolvedUrl = await resolveRecordingVideoUrl({ matchId, recordingId, proxyUri, rawUri })
      if (!active) return
      if (!resolvedUrl) {
        setError('Impossible de charger l’aperçu. Réessaie dans un instant.')
        setLoading(false)
        return
      }
      const video = videoRef.current
      if (!video) return
      video.src = resolvedUrl
      video.addEventListener('loadedmetadata', async () => {
        if (!active) return
        setDurationMs(Math.round((video.duration || 0) * 1000))
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          setVideoSize({ width: video.videoWidth, height: video.videoHeight })
        }
        await captureAt(REF_FRACTIONS[0].fraction)
        if (active) setLoading(false)
      })
      video.addEventListener('error', () => {
        if (!active) return
        setError('Impossible de charger l’aperçu. Réessaie dans un instant.')
        setLoading(false)
      })
    })()
    return () => { active = false }
  }, [matchId, recordingId, proxyUri, rawUri, captureAt])

  /** Change de stratégie en rechargeant la géométrie correspondante. */
  const switchStrategy = (next: CalibrationStrategy) => {
    setStrategy(next)
    setSideDraft(null)
    if (next === 'polygon') setPoints(initial?.polygon ?? [])
    else if (next === 'far_line') setPoints(initial?.farLine ?? [])
    else setPoints([])
  }

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (strategy === 'none') return
    e.preventDefault()
    const vp = viewportRef.current
    if (!vp) return
    const r = vp.getBoundingClientRect()
    const factor = e.deltaY < 0 ? 1.2 : 0.84
    setView((prev) => zoomAroundAnchor(prev, prev.zoom * factor, e.clientX - r.left, e.clientY - r.top, { width: r.width, height: r.height }))
  }

  const zoomStep = (factor: number) => {
    const vp = viewportRef.current
    if (!vp) return
    const r = vp.getBoundingClientRect()
    setView((prev) => zoomAroundAnchor(prev, prev.zoom * factor, r.width / 2, r.height / 2, { width: r.width, height: r.height }))
  }

  const onTraceDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (saving || strategy === 'none') return
    e.currentTarget.setPointerCapture(e.pointerId)
    if (e.button === 1 || e.button === 2 || tool === 'pan') {
      panRef.current = { startX: e.clientX, startY: e.clientY, origX: view.panX, origY: view.panY, mode: 'pan' }
      return
    }
    const rect = e.currentTarget.getBoundingClientRect()
    const p = clientToNormalizedWithView(e.clientX, e.clientY, rect, view)
    if (sideDraft === null) {
      const hit = findNearestHandle(points, p, 0.035 / view.zoom)
      if (hit >= 0) { setDragIdx(hit); return }
    }
    panRef.current = { startX: e.clientX, startY: e.clientY, origX: view.panX, origY: view.panY, mode: 'click' }
  }

  const onTraceMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (saving || strategy === 'none') return
    const pan = panRef.current
    if (pan?.mode === 'pan') {
      const r = e.currentTarget.getBoundingClientRect()
      const clamped = clampPan(pan.origX + (e.clientX - pan.startX), pan.origY + (e.clientY - pan.startY), r.width, r.height, view.zoom)
      setView((prev) => ({ ...prev, ...clamped }))
      return
    }
    if (dragIdx >= 0) {
      const rect = e.currentTarget.getBoundingClientRect()
      const p = clientToNormalizedWithView(e.clientX, e.clientY, rect, view)
      setPoints((prev) => prev.map((item, i) => (i === dragIdx ? p : item)))
    }
  }

  const onTraceUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const pan = panRef.current
    panRef.current = null
    if (dragIdx >= 0) { setDragIdx(-1); return }
    if (pan?.mode === 'pan') return
    if (pan && Math.hypot(e.clientX - pan.startX, e.clientY - pan.startY) > 5) return
    const rect = e.currentTarget.getBoundingClientRect()
    const p = clientToNormalizedWithView(e.clientX, e.clientY, rect, view)
    if (sideDraft !== null) setSideDraft((prev) => addPoint(prev ?? [], p))
    else setPoints((prev) => addPoint(prev, p))
  }

  /** Termine la limite latérale en cours : côté déduit automatiquement. */
  const finishSideLine = () => {
    if (!sideDraft || !canValidateLine(sideDraft)) return
    setSideLines((prev) => [...prev, { points: sideDraft, side: lateralMatchSide(sideDraft, points) }])
    setSideDraft(null)
  }

  const valid =
    strategy === 'polygon' ? canValidatePolygon(points)
    : strategy === 'far_line' ? canValidateLine(points)
    : true

  const onValidate = async () => {
    if (!valid || saving || sideDraft !== null) return
    setSaving(true)
    setError(null)
    // E-042 / D-23 : l'ordre est corrigé à l'enregistrement, pas au doigt.
    const payload = strategy === 'polygon'
      ? {
          strategy: 'polygon' as const,
          polygon: orderPolygonPoints(points),
          far_line: null, side_lines: null, match_side: 'below', snap: true,
        }
      : strategy === 'far_line'
        ? {
            strategy: 'far_line' as const,
            polygon: null,
            far_line: orderLinePoints(points),
            side_lines: sideLines.length ? sideLines : null,
            match_side: matchSide,
            snap,
          }
        : {
            strategy: 'none' as const,
            polygon: null, far_line: null, side_lines: null,
            match_side: 'below', snap: true,
          }
    const { error: writeError } = await supabase.from('pitch_calibrations')
      .upsert(
        { recording_id: recordingId, ...payload, reference_ms: referenceMs, proposed_by: 'user' },
        { onConflict: 'recording_id' },
      )
    if (writeError) {
      setError('L’enregistrement a été refusé. Seuls les responsables du match peuvent délimiter le terrain.')
      setSaving(false)
      return
    }
    // La détection seule est relancée (jamais l'ingestion). Pas de doublon :
    // si une détection est déjà en file ou en cours, on n'en ajoute pas.
    const { data: active } = await supabase.from('jobs').select('id')
      .eq('recording_id', recordingId).eq('type', 'detect')
      .in('status', ['queued', 'running']).limit(1)
    if (!active?.length) {
      const { error: enqueueError } = await supabase.rpc('enqueue_job', {
        p_match_id: matchId, p_type: 'detect', p_recording_id: recordingId,
      })
      if (enqueueError) {
        setError('La délimitation est enregistrée, mais la relance de la détection a échoué. Utilise « Relancer l’analyse ».')
        setSaving(false)
        return
      }
    }
    setSaving(false)
    onSaved({
      strategy,
      polygon: payload.polygon as NormPoint[] | null,
      farLine: (payload as { far_line?: NormPoint[] | null }).far_line ?? null,
      matchSide: payload.match_side as 'below' | 'above',
      sideLines: strategy === 'far_line' ? sideLines : [],
      snap: payload.snap,
      referenceMs,
    })
  }

  const isFixedCam = isFixedWideCamera({
    captureProfile,
    source,
    width: videoSize?.width,
    height: videoSize?.height,
  })
  const showMultiInstants = !isFixedCam || forceMultiInstants

  // Points affichés : ordre corrigé pour le dessin (E-042 / D-23), les
  // marqueurs restent sur les points effectivement touchés.
  const drawn = strategy === 'polygon' ? orderPolygonPoints(points) : orderLinePoints(points)

  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Délimiter le terrain</h2>
        {onSwitchToLandmarks && (
          <button
            type="button"
            onClick={onSwitchToLandmarks}
            className="rounded-lg border border-pitch/45 bg-pitch/15 px-2.5 py-1 text-xs font-medium text-pitch hover:bg-pitch/25"
          >
            Ou calibrer + délimiter en 1 fois (4 repères)
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Façon de délimiter">
        {STRATEGY_CHOICES.map(({ value, label }) => (
          <button
            key={value} type="button" disabled={saving}
            onClick={() => switchStrategy(value)}
            className={`rounded-xl border px-3 py-2 text-sm disabled:opacity-40 ${
              strategy === value ? 'border-brand bg-brand/10 text-white' : 'border-line text-white/70'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {strategy === 'polygon' && (
        <p className="text-sm text-white/60">
          Touche les coins de l’aire de jeu visible ({MIN_POLYGON_POINTS} points ou plus), dans
          n’importe quel ordre — le contour est remis en ordre automatiquement. Seules les
          personnes dont les pieds sont dans ce contour seront comptées.
        </p>
      )}
      {strategy === 'far_line' && (
        <p className="text-sm text-white/60">
          Trace la ligne du fond du terrain ({MIN_LINE_POINTS} points ou plus, de gauche à
          droite ou non — l’ordre est corrigé automatiquement). Les personnes au-delà de cette
          ligne ne seront pas comptées.
        </p>
      )}
      {strategy === 'none' && (
        <p className="text-sm text-white/60">
          Terrain fermé (city, futsal) : personne ne se tient hors du jeu à l’image, il n’y a
          rien à tracer. Toute personne visible sera comptée.
        </p>
      )}

      {/* Vidéo cachée : sert uniquement à extraire l'image de référence. */}
      <video ref={videoRef} muted playsInline preload="auto" crossOrigin="anonymous" className="hidden" />

      {showMultiInstants ? (
        <div className="flex gap-2">
          {REF_FRACTIONS.map(({ label, fraction }) => (
            <button
              key={label} type="button" disabled={loading || saving}
              onClick={() => { void captureAt(fraction) }}
              className="rounded-xl border border-line px-3 py-2 text-sm text-white/70 disabled:opacity-40"
            >
              {label}
              {durationMs > 0 && referenceMs === Math.round((durationMs * fraction)) ? ' ✓' : ''}
            </button>
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
          <span>Caméra panoramique / fixe détectée : 1 seule délimitation suffit pour tout le match.</span>
          <button
            type="button"
            onClick={() => setForceMultiInstants(true)}
            className="text-white/70 underline hover:text-white"
          >
            La caméra bouge ? (Début / Milieu / Fin)
          </button>
        </div>
      )}

      {error && <p className="text-sm text-red-300">{error}</p>}
      {loading && <p className="text-sm text-white/50">Chargement de l’image de référence…</p>}

      {frameUrl && strategy !== 'none' && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-night/80 p-2 text-xs">
            <button type="button" onClick={() => setTool('place')}
              className={`rounded-lg px-2.5 py-1 font-medium ${tool === 'place' ? 'bg-pitch text-white' : 'text-white/70'}`}>
              Placer / Glisser
            </button>
            <button type="button" onClick={() => setTool('pan')}
              className={`rounded-lg px-2.5 py-1 font-medium ${tool === 'pan' ? 'bg-pitch text-white' : 'text-white/70'}`}>
              Naviguer
            </button>
            <button type="button" onClick={() => zoomStep(1.25)} className="rounded-lg border border-line px-2 py-1">+</button>
            <button type="button" onClick={() => zoomStep(0.8)} className="rounded-lg border border-line px-2 py-1">−</button>
            <button type="button" onClick={() => setView({ zoom: 1, panX: 0, panY: 0 })} className="rounded-lg border border-line px-2 py-1">
              {Math.round(view.zoom * 100)} %
            </button>
            {strategy === 'polygon' && (
              <button type="button" onClick={() => setPoints([[0.08, 0.25], [0.92, 0.25], [0.96, 0.9], [0.04, 0.9]])}
                className="ml-auto rounded-lg border border-pitch/50 bg-pitch/15 px-2.5 py-1 text-pitch">
                Pré-placer 4 coins
              </button>
            )}
          </div>
          <div
            ref={viewportRef}
            onWheel={handleWheel}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={onTraceDown}
            onPointerMove={onTraceMove}
            onPointerUp={onTraceUp}
            role="application"
            aria-label="Zone de tracé de la délimitation du terrain"
            className={`relative w-full overflow-hidden rounded-xl border border-line select-none touch-none ${tool === 'pan' ? 'cursor-grab' : 'cursor-crosshair'}`}
          >
            <div style={{ transform: `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})`, transformOrigin: '0 0' }} className="relative w-full">
              <img src={frameUrl} alt="Image de référence de l’aperçu" className="w-full" draggable={false} />
              <svg
                viewBox="0 0 100 100" preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 h-full w-full"
              >
                {drawn.length >= 2 && (
                  <polyline
                    points={toSvgPoints(drawn)}
                    fill={strategy === 'polygon' && drawn.length >= MIN_POLYGON_POINTS ? 'rgba(74,222,128,0.18)' : 'none'}
                    stroke="#4ade80" strokeWidth="0.6" vectorEffect="non-scaling-stroke"
                  />
                )}
                {points.map(([x, y], i) => (
                  <g key={`m${i}`}>
                    <circle cx={x * 100} cy={y * 100} r={2 / Math.sqrt(view.zoom)} fill="#4ade80" stroke="#052e16" strokeWidth="0.35" />
                    <text x={x * 100} y={y * 100 + 0.7 / Math.sqrt(view.zoom)} textAnchor="middle"
                      fontSize={2.4 / Math.sqrt(view.zoom)} fontWeight="bold" fill="#052e16">{i + 1}</text>
                  </g>
                ))}
                {sideLines.map((line, li) => (
                  <polyline
                    key={`s${li}`} points={toSvgPoints(line.points)}
                    fill="none" stroke="#38bdf8" strokeWidth="0.5" strokeDasharray="2 1.4"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                {sideDraft && sideDraft.length > 0 && (
                  <polyline
                    points={toSvgPoints(sideDraft)} fill="none" stroke="#38bdf8"
                    strokeWidth="0.5" strokeDasharray="2 1.4" vectorEffect="non-scaling-stroke"
                  />
                )}
                {(sideDraft ?? []).map(([x, y], i) => (
                  <circle key={`d${i}`} cx={x * 100} cy={y * 100} r={1.4 / Math.sqrt(view.zoom)} fill="#38bdf8" stroke="#082f49" strokeWidth="0.3" />
                ))}
              </svg>
            </div>
          </div>
          <div className="flex flex-wrap gap-3 text-[11px] text-white/70">
            <span className="inline-flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-full bg-green-400" />Zone / Ligne de jeu (#1..N glissables)</span>
            <span className="inline-flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-full bg-sky-400" />Limites latérales</span>
          </div>
        </div>
      )}

      {strategy !== 'none' && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => (sideDraft !== null ? setSideDraft((p) => (p ? removeLastPoint(p) : p)) : setPoints((p) => removeLastPoint(p)))}
            disabled={(sideDraft !== null ? sideDraft.length === 0 : points.length === 0) || saving}
            className="rounded-xl border border-line px-3 py-2 text-sm text-white/70 disabled:opacity-40"
          >
            Annuler le dernier point
          </button>
          <button
            type="button"
            onClick={() => (sideDraft !== null ? setSideDraft([]) : setPoints(clearPoints()))}
            disabled={(sideDraft !== null ? sideDraft.length === 0 : points.length === 0) || saving}
            className="rounded-xl border border-line px-3 py-2 text-sm text-white/70 disabled:opacity-40"
          >
            Effacer
          </button>
          <button
            type="button" onClick={() => { void onValidate() }}
            disabled={!valid || saving || sideDraft !== null}
            className="btn-primary flex-1 disabled:opacity-40"
          >
            {saving ? 'Enregistrement…' : `Valider (${points.length} point${points.length > 1 ? 's' : ''})`}
          </button>
        </div>
      )}

      {strategy === 'far_line' && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Côté du match">
            <button
              type="button" disabled={saving} onClick={() => setMatchSide('below')}
              className={`rounded-xl border px-3 py-2 text-sm disabled:opacity-40 ${
                matchSide === 'below' ? 'border-brand bg-brand/10 text-white' : 'border-line text-white/70'
              }`}
            >
              Le match est sous la ligne (côté caméra)
            </button>
            <button
              type="button" disabled={saving} onClick={() => setMatchSide('above')}
              className={`rounded-xl border px-3 py-2 text-sm disabled:opacity-40 ${
                matchSide === 'above' ? 'border-brand bg-brand/10 text-white' : 'border-line text-white/70'
              }`}
            >
              Le match est au-dessus de la ligne
            </button>
          </div>
          <label className="flex items-center gap-2 text-sm text-white/70">
            <input type="checkbox" checked={snap} disabled={saving} onChange={(e) => setSnap(e.target.checked)} />
            Raccrocher automatiquement à la ligne blanche (décocher si le terrain n’en a pas)
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {sideLines.map((line, i) => (
              <span key={i} className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm text-white/70">
                Limite latérale {i + 1} (match à {line.side === 'left' ? 'gauche' : 'droite'})
                <button
                  type="button" aria-label={`Retirer la limite latérale ${i + 1}`}
                  disabled={saving} onClick={() => setSideLines((prev) => prev.filter((_, j) => j !== i))}
                  className="text-white/50 underline underline-offset-2 disabled:opacity-40"
                >
                  retirer
                </button>
              </span>
            ))}
            {sideDraft === null && sideLines.length < 2 && (
              <button
                type="button" disabled={saving} onClick={() => setSideDraft([])}
                className="rounded-xl border border-line px-3 py-2 text-sm text-white/70 disabled:opacity-40"
              >
                Ajouter une limite latérale (facultatif)
              </button>
            )}
            {sideDraft !== null && (
              <>
                <button
                  type="button" onClick={finishSideLine}
                  disabled={!canValidateLine(sideDraft)}
                  className="rounded-xl border border-sky-400 px-3 py-2 text-sm text-sky-200 disabled:opacity-40"
                >
                  Terminer cette limite ({sideDraft.length} point{sideDraft.length > 1 ? 's' : ''})
                </button>
                <button
                  type="button" onClick={() => setSideDraft(null)}
                  className="rounded-xl border border-line px-3 py-2 text-sm text-white/70"
                >
                  Annuler cette limite
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {strategy === 'none' && (
        <button
          type="button" onClick={() => { void onValidate() }}
          disabled={saving}
          className="btn-primary w-full disabled:opacity-40"
        >
          {saving ? 'Enregistrement…' : 'Valider — rien à délimiter'}
        </button>
      )}

      <button type="button" onClick={onCancel} className="w-full text-center text-sm text-white/50 underline underline-offset-2">
        Annuler
      </button>
    </section>
  )
}
