import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { fmtTime } from '../lib/analysis'
import { resolveRecordingVideoUrl } from '../lib/recordingMedia'
import { clampPan, findNearestHandle, zoomAroundAnchor, type ViewState } from '../lib/calibrationView'
import {
  fitHomography, landmarkLabel, landmarkPoints, markingSegments, medianError, project, validInstants,
  type Homography, type Landmark, type Pt, type VenueGeometry,
} from '../lib/landmarks'

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isPt = (v: unknown): v is Pt => Array.isArray(v) && v.length === 2 && num(v[0]) && num(v[1])

/** Lit la carte du complexe rattachée au match, ou repli sur le profil du terrain (pitch_profiles). */
async function loadVenue(matchId: string): Promise<VenueGeometry | null> {
  const { data: m } = await supabase.from('matches').select('venue_pitch_id, pitch_profile_id').eq('id', matchId).maybeSingle()
  const row = m as { venue_pitch_id?: string | null; pitch_profile_id?: string | null } | null
  const pitchId = row?.venue_pitch_id
  if (pitchId) {
    const { data: pitch } = await supabase.from('venue_pitches').select('field_id, polygon_m').eq('id', pitchId).maybeSingle()
    if (pitch) {
      const { data: field } = await supabase.from('venue_fields').select('length_m, width_m, marking_template')
        .eq('id', (pitch as { field_id: string }).field_id).maybeSingle()
      if (field) {
        const f = field as { length_m: number; width_m: number; marking_template: string | null }
        const polygon = (pitch as { polygon_m: unknown }).polygon_m
        return {
          length_m: Number(f.length_m), width_m: Number(f.width_m), marking_template: f.marking_template ?? 'full_11',
          pitch_polygon_m: Array.isArray(polygon) ? polygon.filter(isPt) : [],
        }
      }
    }
  }
  const profileId = row?.pitch_profile_id
  if (profileId) {
    const { data: pp } = await supabase.from('pitch_profiles').select('length_m, width_m, marking').eq('id', profileId).maybeSingle()
    if (pp) {
      const p = pp as { length_m: number; width_m: number; marking: string | null }
      const lm = Number(p.length_m) || 105
      const wm = Number(p.width_m) || 68
      const markingTemplate = p.marking === 'half' ? 'half_pitch' : p.marking === 'none' ? 'none' : 'full_11'
      return {
        length_m: lm,
        width_m: wm,
        marking_template: markingTemplate,
        pitch_polygon_m: [[0, 0], [wm, 0], [wm, lm], [0, lm]],
      }
    }
  }
  return null
}

/**
 * Repères guidés en ligne (C12 J4) : on choisit un instant de l'aperçu, on
 * touche les repères nommés sur l'image (4 par instant, jamais 3 alignés),
 * on vérifie les lignes projetées, puis on enregistre et la détection repart.
 * Avec une caméra qui bouge, on pose des repères à plusieurs instants (E-050).
 */
export function LandmarkEditor({ matchId, recordingId, profileId, proxyUri, rawUri, onSaved, onClose }: {
  matchId: string
  recordingId: string
  profileId: string | undefined
  proxyUri?: string | null
  rawUri?: string | null
  onSaved: () => void
  onClose: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const [venue, setVenue] = useState<VenueGeometry | null | undefined>(undefined)
  const [src, setSrc] = useState<string | null>(null)
  const [landmarks, setLandmarks] = useState<Landmark[]>([])
  const [instant, setInstant] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [quickFilter, setQuickFilter] = useState<'all' | 'corners'>('all')
  const [tool, setTool] = useState<'place' | 'pan'>('place')
  const [view, setView] = useState<ViewState>({ zoom: 1, panX: 0, panY: 0 })
  const [hoverIdx, setHoverIdx] = useState(-1)
  const [dragIdx, setDragIdx] = useState(-1)
  const panRef = useRef<{ startX: number; startY: number; origX: number; origY: number; mode: 'pan' | 'click' } | null>(null)
  const [preview, setPreview] = useState<Homography | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    void (async () => {
      const [v, signedUrl, cal] = await Promise.all([
        loadVenue(matchId),
        resolveRecordingVideoUrl({ matchId, recordingId, proxyUri, rawUri }),
        supabase.from('recording_calibrations').select('landmarks, reference_ms').eq('recording_id', recordingId).maybeSingle(),
      ])
      if (!active) return
      setVenue(v)
      setSrc(signedUrl)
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
  }, [matchId, recordingId, proxyUri, rawUri])

  const names = useMemo(() => (venue ? landmarkPoints(venue) : {}), [venue])
  const visibleNameKeys = useMemo(() => {
    const keys = Object.keys(names)
    return quickFilter === 'corners' ? keys.filter((k) => k.startsWith('corner_') || k.startsWith('pitch_corner_')) : keys
  }, [names, quickFilter])
  useEffect(() => {
    if (visibleNameKeys.length && (!name || !visibleNameKeys.includes(name))) setName(visibleNameKeys[0])
  }, [visibleNameKeys, name])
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
    const z = Math.max(0.22, w / Math.max(1, cv.getBoundingClientRect().width))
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
    current.forEach((lm, idx) => {
      const active = idx === dragIdx || idx === hoverIdx
      ctx.fillStyle = active ? '#fb923c' : '#facc15'
      ctx.strokeStyle = '#052e16'
      ctx.lineWidth = 2 * z
      ctx.beginPath(); ctx.arc(lm.image[0], lm.image[1], (active ? 11 : 9) * z, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
      ctx.fillStyle = '#111'
      ctx.font = `bold ${Math.round(11 * z)}px system-ui`
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.fillText(String(idx + 1), lm.image[0], lm.image[1] + 0.5 * z)
    })
    const focusIdx = dragIdx >= 0 ? dragIdx : hoverIdx
    const focused = focusIdx >= 0 ? current[focusIdx] : null
    if (focused) {
      const txt = `#${focusIdx + 1} · ${landmarkLabel(focused.name)}`
      ctx.font = `bold ${Math.round(12 * z)}px system-ui`
      const tw = ctx.measureText(txt).width + 12 * z
      const bh = 20 * z
      const bx = Math.max(4 * z, Math.min(w - tw - 4 * z, focused.image[0] - tw / 2))
      const by = Math.max(4 * z, focused.image[1] - 18 * z - bh)
      ctx.fillStyle = 'rgba(11,18,16,0.92)'
      ctx.fillRect(bx, by, tw, bh)
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.5 * z
      ctx.strokeRect(bx, by, tw, bh)
      ctx.fillStyle = '#fef08a'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
      ctx.fillText(txt, bx + 6 * z, by + bh / 2)
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'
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

  const pointerToImage = (e: React.PointerEvent<HTMLCanvasElement>): Pt => {
    const cv = e.currentTarget
    const r = cv.getBoundingClientRect()
    return [
      Math.max(0, Math.min(cv.width, Math.round((((e.clientX - r.left) * cv.width) / Math.max(1, r.width)) * 10) / 10)),
      Math.max(0, Math.min(cv.height, Math.round((((e.clientY - r.top) * cv.height) / Math.max(1, r.height)) * 10) / 10)),
    ]
  }

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (instant === null) return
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

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (instant === null) {
      setMessage('Choisis d’abord une image avec « Poser des repères à cet instant ».')
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (e.button === 1 || e.button === 2 || tool === 'pan') {
      panRef.current = { startX: e.clientX, startY: e.clientY, origX: view.panX, origY: view.panY, mode: 'pan' }
      return
    }
    const imgPt = pointerToImage(e)
    const zScale = e.currentTarget.width / Math.max(1, e.currentTarget.getBoundingClientRect().width)
    const hit = findNearestHandle(current.map((l) => l.image), imgPt, 15 * zScale)
    if (hit >= 0) {
      setDragIdx(hit); setHoverIdx(hit)
      return
    }
    panRef.current = { startX: e.clientX, startY: e.clientY, origX: view.panX, origY: view.panY, mode: 'click' }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (instant === null) return
    const pan = panRef.current
    if (pan?.mode === 'pan') {
      const vp = viewportRef.current
      const r = vp?.getBoundingClientRect()
      if (r) {
        const clamped = clampPan(pan.origX + (e.clientX - pan.startX), pan.origY + (e.clientY - pan.startY), r.width, r.height, view.zoom)
        setView((prev) => ({ ...prev, ...clamped }))
      }
      return
    }
    const imgPt = pointerToImage(e)
    if (dragIdx >= 0) {
      const target = current[dragIdx]
      if (target) {
        setLandmarks((prev) => prev.map((l) => (l === target ? { ...l, image: imgPt } : l)))
        setPreview(null)
      }
      return
    }
    const zScale = e.currentTarget.width / Math.max(1, e.currentTarget.getBoundingClientRect().width)
    setHoverIdx(findNearestHandle(current.map((l) => l.image), imgPt, 15 * zScale))
  }

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pan = panRef.current
    panRef.current = null
    if (dragIdx >= 0) { setDragIdx(-1); return }
    if (pan?.mode === 'pan') return
    if (pan && Math.hypot(e.clientX - pan.startX, e.clientY - pan.startY) > 5) return
    if (instant === null || !name || !names[name]) return
    const image = pointerToImage(e)
    setLandmarks([
      ...landmarks.filter((l) => !(l.t_ms === instant && l.name === name)),
      { name, image, ground: names[name], t_ms: instant },
    ])
    setPreview(null)
    const next = visibleNameKeys[visibleNameKeys.indexOf(name) + 1]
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
        1. Avance sur une image lisible puis « Poser des repères ». 2. Zoome à la molette ou glisse les pastilles #1..N pour un placement précis.
        3. « Vérifier les lignes ». Si la caméra bouge, pose des repères à 2 instants.
      </p>
      {instant !== null && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-night/80 p-2 text-xs">
          <button type="button" onClick={() => setTool('place')}
            className={`rounded-lg px-2.5 py-1 font-medium ${tool === 'place' ? 'bg-pitch text-white' : 'text-white/70'}`}>
            Placer / Ajuster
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
          <button type="button" onClick={() => setQuickFilter((f) => (f === 'all' ? 'corners' : 'all'))}
            className="ml-auto rounded-lg border border-line px-2.5 py-1 text-white/80">
            {quickFilter === 'corners' ? '4 Coins uniquement ✓' : 'Filtrer : 4 Coins'}
          </button>
        </div>
      )}
      <div ref={viewportRef} onWheel={handleWheel} className="relative overflow-hidden rounded-2xl border border-line bg-black touch-none select-none">
        <div style={{ transform: `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})`, transformOrigin: '0 0' }} className="relative">
          {src ? <video ref={video} src={src} controls={instant === null} playsInline preload="metadata" className="block w-full" />
            : <div className="aspect-video" />}
          <canvas ref={overlay}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            className={instant === null
              ? 'pointer-events-none absolute inset-0 h-full w-full'
              : `absolute inset-0 h-full w-full ${hoverIdx >= 0 || tool === 'pan' ? 'cursor-grab' : 'cursor-crosshair'}`} />
        </div>
      </div>
      <div className="flex flex-wrap gap-3 text-[11px] text-white/70">
        <span className="inline-flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-full bg-yellow-400" />Repères numérotés (#1..N)</span>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-full bg-white" />Lignes projetées</span>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-full bg-sky-400" />Aire du jeu</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {instant === null
          ? <button type="button" className="btn-primary flex-1" onClick={useThisFrame}>Poser des repères à cet instant</button>
          : <button type="button" className="btn-ghost flex-1" onClick={() => { setInstant(null); setPreview(null); setView({ zoom: 1, panX: 0, panY: 0 }) }}>
              Changer d’instant ({fmtTime(instant)})
            </button>}
      </div>
      {instant !== null && (
        <div className="flex flex-wrap items-center gap-2">
          <select className="flex-1 rounded-lg bg-night px-2 py-2 text-sm" value={name} onChange={(e) => setName(e.target.value)}>
            {visibleNameKeys.map((k) => <option key={k} value={k}>{landmarkLabel(k)}</option>)}
          </select>
          <button type="button" className="btn-ghost" onClick={check}>Vérifier les lignes</button>
        </div>
      )}
      {current.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {current.map((lm, idx) => (
            <span key={`${lm.t_ms}-${lm.name}`} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-night px-2 py-1 text-xs">
              <span className="inline-flex size-4 items-center justify-center rounded-full bg-yellow-400 text-[10px] font-bold text-black">{idx + 1}</span>
              <span>{landmarkLabel(lm.name)}</span>
              <button type="button" aria-label={`Retirer ${landmarkLabel(lm.name)}`}
                onClick={() => { setLandmarks((p) => p.filter((x) => x !== lm)); setPreview(null) }}
                className="text-white/50 hover:text-white">×</button>
            </span>
          ))}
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
