import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { fmtTime } from '../lib/analysis'
import {
  fitHomography, landmarkLabel, landmarkPoints, markingSegments, medianError, project, validInstants,
  type Homography, type Landmark, type Pt, type VenueGeometry,
} from '../lib/landmarks'

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isPt = (v: unknown): v is Pt => Array.isArray(v) && v.length === 2 && num(v[0]) && num(v[1])

/** Lit la carte du complexe rattachée au match (ADR-006) ; null s'il n'y en a pas. */
async function loadVenue(matchId: string): Promise<VenueGeometry | null> {
  const { data: m } = await supabase.from('matches').select('venue_pitch_id').eq('id', matchId).maybeSingle()
  const pitchId = (m as { venue_pitch_id?: string | null } | null)?.venue_pitch_id
  if (!pitchId) return null
  const { data: pitch } = await supabase.from('venue_pitches').select('field_id, polygon_m').eq('id', pitchId).maybeSingle()
  if (!pitch) return null
  const { data: field } = await supabase.from('venue_fields').select('length_m, width_m, marking_template')
    .eq('id', (pitch as { field_id: string }).field_id).maybeSingle()
  if (!field) return null
  const f = field as { length_m: number; width_m: number; marking_template: string | null }
  const polygon = (pitch as { polygon_m: unknown }).polygon_m
  return {
    length_m: Number(f.length_m), width_m: Number(f.width_m), marking_template: f.marking_template ?? 'full_11',
    pitch_polygon_m: Array.isArray(polygon) ? polygon.filter(isPt) : [],
  }
}

/**
 * Repères guidés en ligne (C12 J4) : on choisit un instant de l'aperçu, on
 * touche les repères nommés sur l'image (4 par instant, jamais 3 alignés),
 * on vérifie les lignes projetées, puis on enregistre et la détection repart.
 * Avec une caméra qui bouge, on pose des repères à plusieurs instants (E-050).
 */
export function LandmarkEditor({ matchId, recordingId, profileId, onSaved, onClose }: {
  matchId: string
  recordingId: string
  profileId: string | undefined
  onSaved: () => void
  onClose: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const [venue, setVenue] = useState<VenueGeometry | null | undefined>(undefined)
  const [src, setSrc] = useState<string | null>(null)
  const [landmarks, setLandmarks] = useState<Landmark[]>([])
  const [instant, setInstant] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [preview, setPreview] = useState<Homography | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    void (async () => {
      const [v, signed, cal] = await Promise.all([
        loadVenue(matchId),
        supabase.storage.from('proxies').createSignedUrl(`${matchId}/${recordingId}/proxy.mp4`, 3_600),
        supabase.from('recording_calibrations').select('landmarks, reference_ms').eq('recording_id', recordingId).maybeSingle(),
      ])
      if (!active) return
      setVenue(v)
      setSrc(signed.data?.signedUrl ?? null)
      const raw = (cal.data as { landmarks?: unknown; reference_ms?: number } | null)
      if (raw && Array.isArray(raw.landmarks)) {
        setLandmarks(raw.landmarks.flatMap((lm) => {
          const l = lm as { name?: unknown; image?: unknown; ground?: unknown; t_ms?: unknown }
          if (!isPt(l.image) || !isPt(l.ground)) return []
          return [{ name: typeof l.name === 'string' ? l.name : 'repère', image: l.image, ground: l.ground,
            t_ms: num(l.t_ms) ? l.t_ms : raw.reference_ms ?? 0 }]
        }))
      }
    })()
    return () => { active = false }
  }, [matchId, recordingId])

  const names = useMemo(() => (venue ? landmarkPoints(venue) : {}), [venue])
  useEffect(() => { if (!name && Object.keys(names).length) setName(Object.keys(names)[0]) }, [names, name])
  const current = landmarks.filter((l) => l.t_ms === instant)
  const instants = [...new Set(landmarks.map((l) => l.t_ms))].sort((a, b) => a - b)

  useEffect(() => {
    const cv = overlay.current
    const v = video.current
    if (!cv || !v || !venue) return
    const w = v.videoWidth || 1280
    const h = v.videoHeight || 720
    cv.width = w
    cv.height = h
    const ctx = cv.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, w, h)
    const z = w / Math.max(1, cv.getBoundingClientRect().width)
    if (preview) {
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'
      ctx.lineWidth = 2 * z
      for (const [x1, y1, x2, y2] of markingSegments(venue)) {
        const a = project(preview, [x1, y1])
        const b = project(preview, [x2, y2])
        if (!a || !b) continue
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke()
      }
      const zone = venue.pitch_polygon_m.map((p) => project(preview, p)).filter((p): p is Pt => p !== null)
      if (zone.length > 2) {
        ctx.strokeStyle = '#60a5fa'
        ctx.lineWidth = 3 * z
        ctx.beginPath()
        zone.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])))
        ctx.closePath(); ctx.stroke()
      }
    }
    for (const lm of current) {
      ctx.fillStyle = '#facc15'
      ctx.beginPath(); ctx.arc(lm.image[0], lm.image[1], 6 * z, 0, 7); ctx.fill()
      ctx.font = `bold ${Math.round(13 * z)}px system-ui`
      ctx.lineWidth = 3 * z
      ctx.strokeStyle = '#000'
      ctx.strokeText(landmarkLabel(lm.name), lm.image[0] + 9 * z, lm.image[1] - 9 * z)
      ctx.fillText(landmarkLabel(lm.name), lm.image[0] + 9 * z, lm.image[1] - 9 * z)
    }
  })

  if (venue === undefined) return <p className="text-sm text-white/60">Chargement des repères…</p>
  if (venue === null) {
    return (
      <div className="card space-y-2 text-sm text-white/70">
        <p>
          Ce match n’est rattaché à aucun terrain cartographié : les repères en ligne ne sont pas possibles.
          Rattache le match à un complexe, ou utilise le Studio SUNU MATCH sur le PC.
        </p>
        <button type="button" className="btn-ghost" onClick={onClose}>Fermer</button>
      </div>
    )
  }

  const useThisFrame = () => {
    const t = Math.round((video.current?.currentTime ?? 0) * 1000)
    video.current?.pause()
    setInstant(t)
    setPreview(null)
    setMessage(null)
  }

  const onTap = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (instant === null || !name || !names[name]) {
      setMessage('Choisis d’abord une image avec « Poser des repères à cet instant ».')
      return
    }
    const cv = e.currentTarget
    const r = cv.getBoundingClientRect()
    const image: Pt = [
      Math.round(((e.clientX - r.left) * cv.width) / r.width * 10) / 10,
      Math.round(((e.clientY - r.top) * cv.height) / r.height * 10) / 10,
    ]
    setLandmarks([
      ...landmarks.filter((l) => !(l.t_ms === instant && l.name === name)),
      { name, image, ground: names[name], t_ms: instant },
    ])
    setPreview(null)
    const keys = Object.keys(names)
    const next = keys[keys.indexOf(name) + 1]
    if (next) setName(next)
  }

  const check = () => {
    if (current.length < 4) { setMessage('Il faut 4 repères à cet instant.'); return }
    const H = fitHomography(current.map((l) => l.ground), current.map((l) => l.image))
    if (!H) { setMessage('Repères incohérents (alignés ?) : recommence.'); return }
    const err = medianError(H, current.map((l) => l.ground), current.map((l) => l.image))
    setPreview(H)
    setMessage(err > 15
      ? `Écart de ${err.toFixed(1)} px : un repère est sans doute mal placé ou mal nommé.`
      : `Écart de ${err.toFixed(1)} px. Les lignes blanches tombent-elles sur les lignes peintes ?`)
  }

  const save = async () => {
    const { valid, problems } = validInstants(landmarks)
    if (!valid.length) { setMessage(problems[0] ?? 'Aucun instant complet (4 repères).'); return }
    setSaving(true)
    const { error } = await supabase.from('recording_calibrations').upsert({
      recording_id: recordingId, method: 'landmarks', reference_ms: valid[0].t_ms, created_by: profileId,
      landmarks: valid.map((l) => ({ name: l.name, image: l.image, ground: l.ground, t_ms: l.t_ms })),
    }, { onConflict: 'recording_id' })
    if (error) {
      setSaving(false)
      setMessage('Enregistrement refusé : seuls les responsables du match peuvent poser des repères.')
      return
    }
    const { data: active } = await supabase.from('jobs').select('id').eq('recording_id', recordingId)
      .eq('type', 'detect').in('status', ['queued', 'running']).limit(1)
    if (!active?.length) {
      await supabase.rpc('enqueue_job', { p_match_id: matchId, p_type: 'detect', p_recording_id: recordingId })
    }
    setSaving(false)
    setMessage(problems.length ? `Enregistré. Ignorés : ${problems.join(' ')}` : 'Enregistré : l’analyse repart avec ces repères.')
    onSaved()
  }

  return (
    <section className="card space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Repères sur l’image</h2>
        <button type="button" className="text-sm text-white/60 underline" onClick={onClose}>Fermer</button>
      </div>
      <p className="text-xs text-white/60">
        1. Avance la vidéo sur une image où l’on voit bien les lignes, puis « Poser des repères à cet instant ».
        2. Choisis un repère, touche-le sur l’image (4 par instant, jamais 3 alignés). 3. « Vérifier les lignes ».
        Si la caméra bouge, recommence toutes les 20 à 30 secondes.
      </p>
      <div className="relative overflow-hidden rounded-2xl border border-line bg-black">
        {src ? <video ref={video} src={src} controls={instant === null} playsInline preload="metadata" className="block w-full" />
          : <div className="aspect-video" />}
        <canvas ref={overlay} onClick={onTap}
          className={instant === null ? 'pointer-events-none absolute inset-0 h-full w-full' : 'absolute inset-0 h-full w-full cursor-crosshair'} />
      </div>
      <div className="flex flex-wrap gap-2">
        {instant === null
          ? <button type="button" className="btn-primary flex-1" onClick={useThisFrame}>Poser des repères à cet instant</button>
          : <button type="button" className="btn-ghost flex-1" onClick={() => { setInstant(null); setPreview(null) }}>
              Changer d’instant ({fmtTime(instant)})
            </button>}
      </div>
      {instant !== null && (
        <div className="flex flex-wrap items-center gap-2">
          <select className="flex-1 rounded-lg bg-night px-2 py-2 text-sm" value={name} onChange={(e) => setName(e.target.value)}>
            {Object.keys(names).map((k) => <option key={k} value={k}>{landmarkLabel(k)}</option>)}
          </select>
          <button type="button" className="btn-ghost" onClick={check}>Vérifier les lignes</button>
        </div>
      )}
      {message && <p className="text-sm text-white/75">{message}</p>}
      {instants.length > 0 && (
        <ul className="space-y-1 text-sm">
          {instants.map((t) => {
            const n = landmarks.filter((l) => l.t_ms === t).length
            return (
              <li key={t} className="flex items-center justify-between rounded-lg bg-night px-2 py-1">
                <button type="button" className="underline-offset-2 hover:underline" onClick={() => {
                  if (video.current) video.current.currentTime = t / 1000
                  setInstant(t); setPreview(null)
                }}>
                  {fmtTime(t)} — {n} repère(s) {n >= 4 ? '✓' : '(il en faut 4)'}
                </button>
                <button type="button" className="text-xs text-white/50 underline"
                  onClick={() => setLandmarks(landmarks.filter((l) => l.t_ms !== t))}>retirer</button>
              </li>
            )
          })}
        </ul>
      )}
      <button type="button" className="btn-primary w-full" disabled={saving || !landmarks.length} onClick={() => { void save() }}>
        Enregistrer et relancer l’analyse
      </button>
    </section>
  )
}
