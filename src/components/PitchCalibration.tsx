/**
 * components/PitchCalibration.tsx — délimitation du terrain (D-21).
 *
 * Un responsable trace le contour de l'aire de jeu VISIBLE (4 points ou
 * plus, au doigt) sur une image de l'aperçu. Le contour est enregistré en
 * coordonnées normalisées, puis la détection est relancée : seules les
 * personnes dont les pieds sont dans le contour compteront (E-038).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import {
  addPoint, canValidatePolygon, clearPoints, removeLastPoint,
  toNormalized, toSvgPoints, MIN_POLYGON_POINTS, type NormPoint,
} from '../lib/pitchPolygon'

/** Instants proposés pour l'image de référence (fraction de la durée). */
const REF_FRACTIONS = [
  { label: 'Début', fraction: 0.1 },
  { label: 'Milieu', fraction: 0.5 },
  { label: 'Fin', fraction: 0.9 },
]

export function PitchCalibration({ matchId, recordingId, initialPolygon, onSaved, onCancel }: {
  matchId: string
  recordingId: string
  initialPolygon?: NormPoint[] | null
  onSaved: (points: NormPoint[], referenceMs: number) => void
  onCancel: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [frameUrl, setFrameUrl] = useState<string | null>(null)
  const [referenceMs, setReferenceMs] = useState<number>(0)
  const [durationMs, setDurationMs] = useState<number>(0)
  const [points, setPoints] = useState<NormPoint[]>(initialPolygon ?? [])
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
      const { data, error: signError } = await supabase.storage
        .from('proxies').createSignedUrl(`${matchId}/${recordingId}/proxy.mp4`, 900)
      if (!active) return
      if (signError || !data?.signedUrl) {
        setError('Impossible de charger l’aperçu. Réessaie dans un instant.')
        setLoading(false)
        return
      }
      const video = videoRef.current
      if (!video) return
      video.src = data.signedUrl
      video.addEventListener('loadedmetadata', async () => {
        if (!active) return
        setDurationMs(Math.round((video.duration || 0) * 1000))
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
  }, [matchId, recordingId, captureAt])

  const onTrace = (e: React.PointerEvent<HTMLDivElement>) => {
    if (saving) return
    const rect = e.currentTarget.getBoundingClientRect()
    setPoints((prev) => addPoint(prev, toNormalized(e.clientX, e.clientY, rect)))
  }

  const onValidate = async () => {
    if (!canValidatePolygon(points) || saving) return
    setSaving(true)
    setError(null)
    const { error: writeError } = await supabase.from('pitch_calibrations')
      .upsert(
        { recording_id: recordingId, polygon: points, reference_ms: referenceMs },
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
        setError('Le contour est enregistré, mais la relance de la détection a échoué. Utilise « Relancer l’analyse ».')
        setSaving(false)
        return
      }
    }
    setSaving(false)
    onSaved(points, referenceMs)
  }

  return (
    <section className="card space-y-3">
      <h2 className="font-semibold">Délimiter le terrain</h2>
      <p className="text-sm text-white/60">
        Touche les coins de l’aire de jeu visible ({MIN_POLYGON_POINTS} points ou plus).
        Le contour peut ne couvrir qu’une partie du terrain. Seules les personnes
        dont les pieds sont dans ce contour seront comptées.
      </p>

      {/* Vidéo cachée : sert uniquement à extraire l'image de référence. */}
      <video ref={videoRef} muted playsInline preload="auto" crossOrigin="anonymous" className="hidden" />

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

      {error && <p className="text-sm text-red-300">{error}</p>}
      {loading && <p className="text-sm text-white/50">Chargement de l’image de référence…</p>}

      {frameUrl && (
        <div
          className="relative w-full select-none touch-none"
          onPointerDown={onTrace}
          role="application"
          aria-label="Zone de tracé du contour du terrain"
        >
          <img src={frameUrl} alt="Image de référence de l’aperçu" className="w-full rounded-xl" draggable={false} />
          <svg
            viewBox="0 0 100 100" preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            {points.length >= 2 && (
              <polyline
                points={toSvgPoints(points)}
                fill={points.length >= MIN_POLYGON_POINTS ? 'rgba(74,222,128,0.18)' : 'none'}
                stroke="#4ade80" strokeWidth="0.6" vectorEffect="non-scaling-stroke"
              />
            )}
            {points.map(([x, y], i) => (
              <circle key={i} cx={x * 100} cy={y * 100} r="1.2" fill="#4ade80" stroke="#052e16" strokeWidth="0.3" />
            ))}
          </svg>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button" onClick={() => setPoints((p) => removeLastPoint(p))}
          disabled={points.length === 0 || saving}
          className="rounded-xl border border-line px-3 py-2 text-sm text-white/70 disabled:opacity-40"
        >
          Annuler le dernier point
        </button>
        <button
          type="button" onClick={() => setPoints(clearPoints())}
          disabled={points.length === 0 || saving}
          className="rounded-xl border border-line px-3 py-2 text-sm text-white/70 disabled:opacity-40"
        >
          Effacer
        </button>
        <button
          type="button" onClick={() => { void onValidate() }}
          disabled={!canValidatePolygon(points) || saving}
          className="btn-primary flex-1 disabled:opacity-40"
        >
          {saving ? 'Enregistrement…' : `Valider (${points.length} point${points.length > 1 ? 's' : ''})`}
        </button>
      </div>
      <button type="button" onClick={onCancel} className="w-full text-center text-sm text-white/50 underline underline-offset-2">
        Annuler
      </button>
    </section>
  )
}
