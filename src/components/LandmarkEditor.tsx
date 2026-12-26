import { useEffect, useMemo, useRef, useState } from 'react'
import { probeMediaOrigin } from '../lib/mediaOrigin'
import { supabase } from '../lib/supabase'
import { startDetection } from '../lib/cloudDispatch'
import { fmtTime } from '../lib/analysis'
import { resolveRecordingVideoUrl } from '../lib/recordingMedia'
import { clampPan, findNearestHandle, zoomAroundAnchor, type ViewState } from '../lib/calibrationView'
import {
  deriveNormalizedPitchPolygon,
  fitCalibrationModel,
  isFixedWideCamera,
  landmarkLabel,
  landmarkPoints,
  markingSegments,
  projectCalibration,
  subdivideSegment,
  validInstants,
  type CalibrationModel,
  type CameraLensMode,
  type Landmark,
  type PanoModel,
  type Pt,
  type VenueGeometry,
} from '../lib/landmarks'

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isPt = (v: unknown): v is Pt => Array.isArray(v) && v.length === 2 && num(v[0]) && num(v[1])

/** Libellés orientés caméra horizontale (But Gauche ↔ But Droit) pour un placement intuitif. */
const HORIZONTAL_LABELS: Record<string, string> = {
  corner_nw: 'Coin Haut-Gauche',
  corner_sw: 'Coin Haut-Droit',
  corner_se: 'Coin Bas-Droit',
  corner_ne: 'Coin Bas-Gauche',
  mid_west: 'Médiane Haut (ligne lointaine)',
  mid_east: 'Médiane Bas (ligne proche)',
  center: 'Point Central',
  circle_north: 'Rond central · Gauche',
  circle_south: 'Rond central · Droit',
  circle_west: 'Rond central · Haut',
  circle_east: 'Rond central · Bas',
  penalty_north: 'Point penalty Gauche',
  penalty_south: 'Point penalty Droit',
}

function horizontalName(key: string): string {
  return HORIZONTAL_LABELS[key] ?? landmarkLabel(key)
}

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

/** Ordre recommandé de 4 points facilement visibles sur caméra latérale horizontale. */
const DEFAULT_HORIZONTAL_ORDER = [
  'mid_west',
  'mid_east',
  'circle_west',
  'circle_east',
  'corner_nw',
  'corner_sw',
  'corner_se',
  'corner_ne',
  'center',
  'circle_north',
  'circle_south',
  'penalty_north',
  'penalty_south',
]

/**
 * Repères guidés en ligne (C12 J4) : terrain horizontal interactif par défaut,
 * glisser-déplacer fluide lorsque zoomé, mode Agrandir/Plein écran et aperçu
 * immédiat des lignes dès 4 points.
 */
export function LandmarkEditor({ matchId, recordingId, profileId, proxyUri, rawUri, captureProfile, source, hasPitchCalibration, panoModel = null, onSaved, onClose }: {
  matchId: string
  recordingId: string
  profileId: string | undefined
  proxyUri?: string | null
  rawUri?: string | null
  captureProfile?: string | null
  source?: string | null
  hasPitchCalibration?: boolean
  /** Courbure connue d'une vue réunissant plusieurs téléphones. */
  panoModel?: PanoModel | null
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
  const [videoSize, setVideoSize] = useState<{ width: number; height: number } | null>(null)
  const [forceMultiInstants, setForceMultiInstants] = useState(false)
  const [syncPitchBoundary, setSyncPitchBoundary] = useState(!hasPitchCalibration || isFixedWideCamera({ captureProfile, source }))
  const [name, setName] = useState('')
  const [quickFilter, setQuickFilter] = useState<'all' | 'corners'>('all')
  const [tool, setTool] = useState<'place' | 'pan'>('place')
  const [lensMode, setLensMode] = useState<CameraLensMode>('auto')
  const [flipVertical, setFlipVertical] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const [view, setView] = useState<ViewState>({ zoom: 1, panX: 0, panY: 0 })
  const [hoverIdx, setHoverIdx] = useState(-1)
  const [dragIdx, setDragIdx] = useState(-1)
  const panRef = useRef<{ startX: number; startY: number; origX: number; origY: number; mode: 'pan' | 'click' } | null>(null)
  const [preview, setPreview] = useState<CalibrationModel | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // Lot 5E : origine des temps de la vidéo (première image à 1,0 s sur certaines caméras).
  // En mémoire, les instants restent en temps vidéo ; en base, ils sont en temps d'analyse.
  const originRef = useRef(0)
  const storedInAnalysisBase = useRef(false)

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
          const l = lm as { name?: unknown; image?: unknown; ground?: unknown; t_ms?: unknown; time_base?: unknown }
          if (l.time_base === 'analysis') storedInAnalysisBase.current = true
          if (!isPt(l.image) || !isPt(l.ground)) return []
          return [{ name: typeof l.name === 'string' ? l.name : 'repère', image: l.image, ground: l.ground,
            t_ms: num(l.t_ms) ? l.t_ms : raw.reference_ms ?? 0 }]
        }))
      }
    })()
    return () => { active = false }
  }, [matchId, recordingId, proxyUri, rawUri])

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isExpanded) setIsExpanded(false)
    }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [isExpanded])

  const names = useMemo(() => (venue ? landmarkPoints(venue) : {}), [venue])
  const visibleNameKeys = useMemo(() => {
    const ordered = DEFAULT_HORIZONTAL_ORDER.filter((k) => k in names)
    // N'ajoute les coins du terrain loué que s'ils diffèrent du grand rectangle standard.
    const isCustomPoly = venue && venue.pitch_polygon_m.length === 4 &&
      venue.pitch_polygon_m.some(([x, y]) => (x !== 0 && x !== venue.width_m) || (y !== 0 && y !== venue.length_m))
    if (isCustomPoly) {
      for (const k of Object.keys(names)) {
        if (!ordered.includes(k)) ordered.push(k)
      }
    }
    return quickFilter === 'corners'
      ? ordered.filter((k) => k.startsWith('corner_') || k.startsWith('pitch_corner_'))
      : ordered
  }, [names, quickFilter, venue])

  useEffect(() => {
    if (visibleNameKeys.length && (!name || !visibleNameKeys.includes(name))) setName(visibleNameKeys[0])
  }, [visibleNameKeys, name])

  const isStaticCam = isFixedWideCamera({
    captureProfile,
    source,
    width: videoSize?.width,
    height: videoSize?.height,
  })
  const allowMultiInstants = !isStaticCam || forceMultiInstants

  const current = useMemo(
    () => landmarks.filter((l) => l.t_ms === instant),
    [landmarks, instant],
  )
  const instants = [...new Set(landmarks.map((l) => l.t_ms))].sort((a, b) => a - b)

  const handleVideoLoadedData = async () => {
    const v = video.current
    if (!v) return
    let loaded = landmarks
    if (instant === null) {
      const origin = (await probeMediaOrigin(v)) ?? 0
      originRef.current = origin
      if (storedInAnalysisBase.current) {
        storedInAnalysisBase.current = false
        if (origin > 0) {
          loaded = landmarks.map((l) => ({ ...l, t_ms: l.t_ms + origin }))
          setLandmarks(loaded)
        }
      }
    }
    if (v.videoWidth > 0 && v.videoHeight > 0) {
      setVideoSize({ width: v.videoWidth, height: v.videoHeight })
    }
    const wideNow = isFixedWideCamera({
      captureProfile,
      source,
      width: v.videoWidth,
      height: v.videoHeight,
    })
    if (instant === null && loaded.length > 0) {
      const firstT = loaded[0].t_ms
      v.currentTime = firstT / 1000
      setInstant(firstT)
    } else if (instant === null && wideNow) {
      v.pause()
      setInstant(0)
    }
  }

  // Vérification automatique dès que 4 repères sont placés (avec prise en charge panoramique / 180°).
  useEffect(() => {
    if (current.length < 4) {
      setPreview(null)
      return
    }
    const v = video.current
    const vw = v?.videoWidth || 1280
    const vh = v?.videoHeight || 720
    const model = fitCalibrationModel(
      current.map((l) => l.ground),
      current.map((l) => l.image),
      vw,
      vh,
      lensMode,
      panoModel,
    )
    setPreview(model)
    if (model) {
      const modeTxt = model.kind === 'panoramic' ? 'mode panoramique 180°' : 'mode caméra standard'
      setMessage(
        model.errorPx > 15
          ? `Écart de ${model.errorPx.toFixed(1)} px (${modeTxt}) : ajuste un repère sur la ligne.`
          : `Recalage prêt · écart ${model.errorPx.toFixed(1)} px (${modeTxt}).`,
      )
    }
  }, [current, lensMode, panoModel])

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
      const steps = preview.kind === 'panoramic' ? 20 : 1
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'
      ctx.lineWidth = 2 * z
      for (const [x1, y1, x2, y2] of markingSegments(venue)) {
        const pts = subdivideSegment([x1, y1], [x2, y2], steps)
          .map((p) => projectCalibration(preview, p))
          .filter((p): p is Pt => p !== null)
        if (pts.length < 2) continue
        ctx.beginPath()
        pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])))
        ctx.stroke()
      }
      const poly = venue.pitch_polygon_m
      if (poly.length > 2) {
        ctx.strokeStyle = '#60a5fa'
        ctx.lineWidth = 3 * z
        ctx.beginPath()
        let started = false
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i]
          const b = poly[(i + 1) % poly.length]
          for (const g of subdivideSegment(a, b, steps)) {
            const p = projectCalibration(preview, g)
            if (!p) continue
            if (!started) { ctx.moveTo(p[0], p[1]); started = true } else { ctx.lineTo(p[0], p[1]) }
          }
        }
        if (started) ctx.stroke()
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
      const txt = `#${focusIdx + 1} · ${horizontalName(focused.name)}`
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

  if (venue === undefined) return <p className="text-sm text-ink/60">Chargement des repères…</p>
  if (venue === null) {
    return (
      <div className="card space-y-2 text-sm text-ink/70">
        <p>
          Ce match n’est rattaché à aucun terrain : vérifie les dimensions du terrain dans la fiche du match.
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

  const panBy = (dx: number, dy: number) => {
    const vp = viewportRef.current
    if (!vp || view.zoom <= 1) return
    const r = vp.getBoundingClientRect()
    setView((prev) => ({ ...prev, ...clampPan(prev.panX + dx, prev.panY + dy, r.width, r.height, prev.zoom) }))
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
    // En mode Placer, glisser avec le doigt ou la souris quand zoomé déplace automatiquement la vue.
    if (pan && pan.mode === 'click' && view.zoom > 1 && Math.hypot(e.clientX - pan.startX, e.clientY - pan.startY) > 6) {
      pan.mode = 'pan'
    }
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
    if (pan && Math.hypot(e.clientX - pan.startX, e.clientY - pan.startY) > 6) return
    if (instant === null || !name || !names[name]) return
    const image = pointerToImage(e)
    const updated = [
      ...landmarks.filter((l) => !(l.t_ms === instant && l.name === name)),
      { name, image, ground: names[name], t_ms: instant },
    ]
    setLandmarks(updated)
    const placedNames = new Set(updated.filter((l) => l.t_ms === instant).map((l) => l.name))
    const nextUnplaced = visibleNameKeys.find((k) => k !== name && !placedNames.has(k))
    if (nextUnplaced) setName(nextUnplaced)
  }

  const undoLastAtInstant = () => {
    if (instant === null || current.length === 0) return
    const lastLm = current[current.length - 1]
    setLandmarks((prev) => prev.filter((l) => l !== lastLm))
    setName(lastLm.name)
    setPreview(null)
  }

  const check = () => {
    if (current.length < 4) { setMessage('Il faut 4 repères à cet instant.'); return }
    const v = video.current
    const model = fitCalibrationModel(
      current.map((l) => l.ground),
      current.map((l) => l.image),
      v?.videoWidth || 1280,
      v?.videoHeight || 720,
      lensMode,
      panoModel,
    )
    if (!model) { setMessage('Repères incohérents (alignés ?) : recommence.'); return }
    setPreview(model)
    const modeTxt = model.kind === 'panoramic' ? 'mode panoramique 180°' : 'mode caméra standard'
    setMessage(model.errorPx > 15
      ? `Écart de ${model.errorPx.toFixed(1)} px (${modeTxt}) : un repère est sans doute mal placé ou active Panoramique 180°.`
      : `Écart de ${model.errorPx.toFixed(1)} px (${modeTxt}). Les lignes épousent-elles le terrain ?`)
  }

  const save = async () => {
    const { valid, problems } = validInstants(landmarks)
    if (!valid.length) { setMessage(problems[0] ?? 'Aucun instant complet (4 repères).'); return }
    setSaving(true)
    // Le worker numérote les images depuis la première : on enregistre en temps d'analyse.
    const toAnalysis = (t: number) => Math.max(0, Math.round(t - originRef.current))
    const { error } = await supabase.from('recording_calibrations').upsert({
      recording_id: recordingId, method: 'landmarks', reference_ms: toAnalysis(valid[0].t_ms), created_by: profileId,
      landmarks: valid.map((l) => ({
        name: l.name, image: l.image, ground: l.ground, t_ms: toAnalysis(l.t_ms), time_base: 'analysis',
      })),
    }, { onConflict: 'recording_id' })
    if (error) {
      setSaving(false)
      setMessage('Enregistrement refusé : seuls les responsables du match peuvent poser des repères.')
      return
    }
    if (syncPitchBoundary && venue) {
      const v = video.current
      const vw = v?.videoWidth || videoSize?.width || 1280
      const vh = v?.videoHeight || videoSize?.height || 720
      const firstT = valid[0].t_ms
      const firstGroup = valid.filter((l) => l.t_ms === firstT)
      const model = fitCalibrationModel(
        firstGroup.map((l) => l.ground),
        firstGroup.map((l) => l.image),
        vw,
        vh,
        lensMode,
        panoModel,
      )
      const derivedPoly = model ? deriveNormalizedPitchPolygon(model, venue, vw, vh) : null
      if (derivedPoly) {
        await supabase.from('pitch_calibrations').upsert(
          {
            recording_id: recordingId,
            strategy: 'polygon',
            polygon: derivedPoly,
            far_line: null,
            side_lines: null,
            match_side: 'below',
            snap: true,
            reference_ms: firstT,
            proposed_by: 'user',
          },
          { onConflict: 'recording_id' },
        )
      }
    }
    const launch = await startDetection({ matchId, recordingId })
    setSaving(false)
    setIsExpanded(false)
    const base = problems.length ? `Enregistré. Ignorés : ${problems.join(' ')}` : 'Enregistré : délimitation et calibration appliquées sur tout le match.'
    setMessage(launch.ok ? `${base} ${launch.message}` : `${base} Analyse non relancée : ${launch.message}`)
    onSaved()
  }

  // Coordonnées horizontales SVG (But Gauche y=0 à gauche ↔ But Droit y=L à droite)
  const placedMap = new Map(current.map((lm, idx) => [lm.name, idx + 1]))
  const svgPt = (pt: Pt): [number, number] => {
    const sx = 10 + (pt[1] / Math.max(1, venue.length_m)) * 190
    const rawY = pt[0] / Math.max(1, venue.width_m)
    const sy = 10 + (flipVertical ? 1 - rawY : rawY) * 116
    return [sx, sy]
  }
  const pitchNodes = visibleNameKeys
    .filter((k) => Boolean(names[k]) && !k.startsWith('pitch_corner_'))
    .map((k) => ({ key: k, label: horizontalName(k), pt: svgPt(names[k]) }))

  return (
    <section
      className={
        isExpanded
          ? 'fixed inset-0 z-50 flex flex-col gap-3 overflow-y-auto bg-black/95 p-3 sm:p-5'
          : 'card space-y-3'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Repères sur l’image ({current.length}/4 min)</h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn-ghost min-h-[44px] px-2.5 py-1 text-xs"
            onClick={() => setIsExpanded((v) => !v)}
          >
            {isExpanded ? '✕ Réduire' : 'Agrandir / Plein écran'}
          </button>
          <button type="button" className="text-sm text-ink/60 underline" onClick={onClose}>Fermer</button>
        </div>
      </div>

      <p className="text-xs text-ink/60">
        {isStaticCam
          ? 'Caméra panoramique / fixe : un seul jeu de 4 repères suffit pour tout le match (délimitation + vue 2D en 1 étape). Clique sur un point du schéma puis sur la vidéo.'
          : '1. Choisis une image claire puis « Poser des repères ». 2. Sélectionne le point sur le terrain horizontal ci-dessous et clique sur la vidéo. 3. Zoome et glisse sur l’image pour ajuster avec précision.'}
      </p>

      {isStaticCam && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-ok">
          <span>Mode caméra panoramique / 180° fixe : aucun découpage Début / Milieu / Fin nécessaire.</span>
          {!allowMultiInstants && (
            <button type="button" onClick={() => setForceMultiInstants(true)} className="text-ink/70 underline hover:text-ink">
              La caméra bouge ? (plusieurs instants)
            </button>
          )}
        </div>
      )}

      {instant !== null && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-night/80 p-2 text-xs">
          <button type="button" onClick={() => setTool('place')}
            className={`min-h-[44px] rounded-lg px-2.5 font-medium ${tool === 'place' ? 'bg-pitch text-white' : 'text-ink/70'}`}>
            Placer
          </button>
          <button type="button" onClick={() => setTool('pan')}
            className={`min-h-[44px] rounded-lg px-2.5 font-medium ${tool === 'pan' ? 'bg-pitch text-white' : 'text-ink/70'}`}>
            Déplacer
          </button>
          <button type="button" onClick={() => zoomStep(1.3)} className="min-h-[44px] rounded-lg border border-line px-2.5 font-bold">+</button>
          <button type="button" onClick={() => zoomStep(0.75)} className="min-h-[44px] rounded-lg border border-line px-2.5 font-bold">−</button>
          <button type="button" onClick={() => setView({ zoom: 1, panX: 0, panY: 0 })} className="min-h-[44px] rounded-lg border border-line px-2">
            {Math.round(view.zoom * 100)} %
          </button>
          {view.zoom > 1 && (
            <div className="inline-flex items-center gap-1" aria-label="Déplacer la vue zoomée">
              <button type="button" onClick={() => panBy(80, 0)} className="min-h-[44px] rounded border border-line px-2" title="Gauche">◀</button>
              <button type="button" onClick={() => panBy(0, 60)} className="min-h-[44px] rounded border border-line px-2" title="Haut">▲</button>
              <button type="button" onClick={() => panBy(0, -60)} className="min-h-[44px] rounded border border-line px-2" title="Bas">▼</button>
              <button type="button" onClick={() => panBy(-80, 0)} className="min-h-[44px] rounded border border-line px-2" title="Droite">▶</button>
            </div>
          )}
          <select
            aria-label="Type d'optique caméra"
            value={lensMode}
            onChange={(e) => setLensMode(e.target.value as CameraLensMode)}
            className="min-h-[44px] rounded-lg border border-line bg-surface px-2 text-xs text-ink/85"
          >
            <option value="auto">Caméra : Auto</option>
            <option value="panoramic">Panoramique / 180°</option>
            <option value="planar">Normale / Trépied</option>
          </select>
          <button type="button" onClick={() => setQuickFilter((f) => (f === 'all' ? 'corners' : 'all'))}
            className="ml-auto min-h-[44px] rounded-lg border border-line px-2.5 text-ink/80">
            {quickFilter === 'corners' ? '4 Coins ✓' : '4 Coins'}
          </button>
        </div>
      )}

      <div ref={viewportRef} onWheel={handleWheel} className="relative overflow-hidden rounded-2xl border border-line bg-black touch-none select-none">
        <div style={{ transform: `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})`, transformOrigin: '0 0' }} className="relative">
          {src ? <video ref={video} src={src} controls={instant === null} playsInline preload="metadata" onLoadedData={() => { void handleVideoLoadedData() }} className="block w-full" />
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

      {instant !== null && (
        <div className="grid gap-3 rounded-xl border border-line bg-night/70 p-3 sm:grid-cols-[220px_1fr] sm:items-center">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-ink/65">
              <span>Schéma horizontal (But G ↔ But D)</span>
              <button
                type="button"
                onClick={() => setFlipVertical((f) => !f)}
                className="rounded border border-line px-1.5 py-0.5 text-xs hover:border-ink/40"
              >
                ↺ Haut/Bas
              </button>
            </div>
            <svg viewBox="0 0 210 136" className="w-full rounded-lg border border-pitch/40 bg-emerald-950/90">
              <rect x="10" y="10" width="190" height="116" fill="none" stroke="rgba(255,255,255,0.65)" strokeWidth="1.5" />
              <line x1="105" y1="10" x2="105" y2="126" stroke="rgba(255,255,255,0.55)" strokeWidth="1.2" />
              <circle cx="105" cy="68" r="16.5" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="1.2" />
              <rect x="10" y="34" width="28" height="68" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="1" />
              <rect x="172" y="34" width="28" height="68" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="1" />
              {pitchNodes.map((n) => {
                const selected = n.key === name
                const numPlaced = placedMap.get(n.key)
                return (
                  <g key={n.key} onClick={() => setName(n.key)} className="cursor-pointer">
                    <circle
                      cx={n.pt[0]}
                      cy={n.pt[1]}
                      r={selected ? 7 : numPlaced ? 6 : 4.5}
                      fill={selected ? '#22c55e' : numPlaced ? '#facc15' : 'rgba(255,255,255,0.35)'}
                      stroke={selected ? '#ffffff' : '#052e16'}
                      strokeWidth={selected ? 1.8 : 1}
                    />
                    {numPlaced && (
                      <text x={n.pt[0]} y={n.pt[1] + 0.5} textAnchor="middle" dominantBaseline="middle" fontSize="6.5" fontWeight="bold" fill="#000">
                        {numPlaced}
                      </text>
                    )}
                  </g>
                )
              })}
            </svg>
          </div>

          <div className="space-y-2">
            <div className="text-xs text-ink/70">
              Prochain repère à cliquer sur la vidéo :
              <span className="ml-1.5 font-bold text-pitch">{horizontalName(name)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select className="min-h-[44px] flex-1 rounded-lg bg-surface px-2.5 text-sm" value={name} onChange={(e) => setName(e.target.value)}>
                {visibleNameKeys.map((k) => <option key={k} value={k}>{horizontalName(k)}</option>)}
              </select>
              {current.length > 0 && (
                <button type="button" className="btn-ghost min-h-[44px] px-3 text-xs" onClick={undoLastAtInstant}>
                  ↶ Annuler dernier
                </button>
              )}
              <button type="button" className="btn-ghost min-h-[44px] px-3 text-xs" onClick={check}>
                Vérifier les lignes
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-3 text-xs text-ink/70">
        <span className="inline-flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-full bg-yellow-400" />Repères placés (#1..N)</span>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-full bg-white" />Lignes projetées</span>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-full bg-sky-400" />Aire du jeu</span>
      </div>

      <div className="flex flex-wrap gap-2">
        {instant === null
          ? <button type="button" className="btn-primary flex-1" onClick={useThisFrame}>Poser des repères à cet instant</button>
          : <button type="button" className="btn-ghost flex-1" onClick={() => { setInstant(null); setPreview(null); setView({ zoom: 1, panX: 0, panY: 0 }) }}>
              {allowMultiInstants ? `Changer d’instant (${fmtTime(instant)})` : `Choisir une autre image (${fmtTime(instant)})`}
            </button>}
      </div>

      {venue && (
        <label className="flex items-center gap-2 rounded-xl border border-line bg-night/60 px-3 py-2 text-xs text-ink/80">
          <input
            type="checkbox"
            checked={syncPitchBoundary}
            onChange={(e) => setSyncPitchBoundary(e.target.checked)}
          />
          <span>Enregistrer aussi l’aire de jeu automatiquement (tout-en-un : évite de délimiter 2 fois)</span>
        </label>
      )}

      {current.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {current.map((lm, idx) => (
            <span key={`${lm.t_ms}-${lm.name}`} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-night px-2 py-1 text-xs">
              <span className="inline-flex size-4 items-center justify-center rounded-full bg-yellow-400 text-xs font-bold text-black">{idx + 1}</span>
              <span>{horizontalName(lm.name)}</span>
              <button type="button" aria-label={`Retirer ${horizontalName(lm.name)}`}
                onClick={() => { setLandmarks((p) => p.filter((x) => x !== lm)); setPreview(null) }}
                className="text-ink/50 hover:text-ink">×</button>
            </span>
          ))}
        </div>
      )}
      {message && <p className="text-sm text-ok">{message}</p>}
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
                <button type="button" className="text-xs text-ink/50 underline"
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
