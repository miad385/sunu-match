import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { FEATURES } from '../lib/features'
import { downloadFresh } from '../lib/freshStorage'
import {
  calibLabel, fmtPercent, fmtTime, frameAt, interpolateTimelineRow, matchPossession, metaCoverage, parseSlice, possessionNote, sliceFile, statsAt, teamColor,
  type AnalysisMeta, type Side, type TimelineRow,
} from '../lib/analysis'
import { useAnalysis } from '../lib/useAnalysis'
import { hasRecordingVideo, resolveRecordingDownloadUrl, resolveRecordingVideoUrl } from '../lib/recordingMedia'
import { drawHeat, drawPitch2D, insidePitch, observedHeatmaps, type PitchTransform } from '../lib/pitchDraw'
import {
  ball2DAt, buildRefinedTimeline, countableEvents, extraStatsAt, positionsAt, publishedBall2D,
  type Ball2D, type Dot2D, type OfficialEvent, type RefinedTimeline,
} from '../lib/analysisRefine'
import { ballPxAt, buildCameraPath, cameraAt, cameraCovers, type CameraPath } from '../lib/ballTrack'
import { probeMediaOrigin, toVideoSeconds } from '../lib/mediaOrigin'
import {
  broadcastCropSize,
  clampSyncOffsetMs,
  computeBroadcastCrop,
  drawBroadcastHud,
  drawVideoOverlayBoxes,
  loadMatchSyncOffset,
  pickSupportedRecorderMime,
  saveMatchSyncOffset,
  selectLookaheadTarget,
  triggerBlobDownload,
  triggerJsonDownload,
  type BroadcastPoint,
} from '../lib/videoExport'
import { PlayerReviewPanel } from './PlayerReviewPanel'
import { ActionsList, filterActions, type ActionItem } from './analysis/ActionsList'
import { MoreMenu } from './analysis/MoreMenu'
import { Scoreboard } from './analysis/Scoreboard'
import { SegmentedTabs } from './analysis/SegmentedTabs'
import { StatsPanel, buildStatGroups } from './analysis/StatsPanel'
import { reliabilityOf } from './analysis/reliability'
import { findPlayerFirstTimestampMs } from '../services/playerTagService'

type VideoFrameCallbackVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number
  cancelVideoFrameCallback?: (id: number) => void
  captureStream?: (fps?: number) => MediaStream
}

/** Bandeau QUALITÉ, toujours en tête (principe n° 1 : dire ce qu'on sait). */
export function QualityBanner({
  meta,
  canWrite,
  onRequestLandmarks,
}: {
  meta: AnalysisMeta
  canWrite?: boolean
  onRequestLandmarks?: () => void
}) {
  const q = meta.quality
  const cov = metaCoverage(meta)
  const indicative = reliabilityOf(cov, q.indicative).level !== 'good'
  return (
    <div className={indicative
      ? 'rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-warn'
      : 'rounded-xl border border-pitch/40 bg-pitch/10 px-3 py-2 text-sm text-ink/90'}>
      <b>{indicative ? 'Chiffres indicatifs.' : 'Analyse automatique.'}</b>{' '}
      Terrain recalé sur {fmtPercent(cov.terrain)} des images ({calibLabel(q.calibration_method)}).
      {cov.ball !== null && ` Ballon détecté sur ${fmtPercent(cov.ball)} des images`}
      {cov.ballGround !== null && `, projeté au sol sur ${fmtPercent(cov.ballGround)}`}.
      {' '}Pistes de {q.track_median_frames} images en médiane. {q.notes.join(' ')}
      {cov.terrain < 0.6 && canWrite && onRequestLandmarks && (
        <button
          type="button"
          onClick={onRequestLandmarks}
          className="ml-2 inline-flex items-center rounded-lg border border-amber-300/60 bg-amber-400/20 px-2 py-0.5 text-xs font-semibold text-warn hover:bg-amber-400/30"
        >
          Poser 4 repères →
        </button>
      )}
    </div>
  )
}

type HeatSelection = '' | 'AB' | Side
type TeamFilter = 'all' | Side
type PlayerMode = 'wide' | 'broadcast'
type DataTab = 'stats' | '2d' | 'actions'

function drawRadar(
  canvas: HTMLCanvasElement,
  meta: AnalysisMeta,
  row: TimelineRow | null,
  backdrop: { canvas: HTMLCanvasElement; transform: PitchTransform } | null,
  team2d: TeamFilter,
  dots: Dot2D[] | null,
  ball: Ball2D | null,
) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const L = meta.meta.length_m
  const W = meta.meta.width_m
  if (!L || !W) return
  const xf = backdrop?.transform ?? drawPitch2D(ctx, meta, canvas.width, canvas.height)
  if (backdrop) ctx.drawImage(backdrop.canvas, 0, 0)
  if (!xf || !row?.c) return
  if (dots) {
    // Vue fiabilisée : pistes raccordées, trous interpolés, arbitres projetés.
    for (const d of dots) {
      if (team2d !== 'all' && d.team !== team2d) continue
      const referee = d.role === 'referee' || d.role === 'assistant_referee'
      ctx.globalAlpha = d.ghost ? 0.45 : 1
      ctx.fillStyle = teamColor(d.team)
      ctx.beginPath()
      if (referee) {
        const cx = xf.tx(d.x); const cy = xf.ty(d.y)
        ctx.moveTo(cx, cy - 7); ctx.lineTo(cx + 7, cy); ctx.lineTo(cx, cy + 7); ctx.lineTo(cx - 7, cy); ctx.closePath()
      } else {
        ctx.arc(xf.tx(d.x), xf.ty(d.y), 7, 0, 7)
      }
      ctx.fill()
      if (d.role === 'goalkeeper') { ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2; ctx.stroke() }
      if (row.k === d.id) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke() }
      ctx.globalAlpha = 1
    }
  } else {
    for (const [tid, [x, y]] of Object.entries(row.p ?? {})) {
      const team = meta.teams[tid]?.team
      if (!insidePitch(x, y, L, W) || team === 'hors' || (team2d !== 'all' && team !== team2d)) continue
      ctx.fillStyle = teamColor(team)
      ctx.beginPath(); ctx.arc(xf.tx(x), xf.ty(y), 7, 0, 7); ctx.fill()
      if (row.k === Number(tid)) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke() }
    }
  }
  if (ball) {
    const bx = xf.tx(ball.point[0])
    const by = xf.ty(ball.point[1])
    ctx.beginPath()
    ctx.arc(bx, by, 5.5, 0, Math.PI * 2)
    if (!ball.estimated) {
      ctx.fillStyle = '#fff'
      ctx.fill()
    }
    ctx.strokeStyle = '#f97316'
    ctx.lineWidth = 2.5
    ctx.setLineDash(ball.estimated ? [3, 2] : [])
    ctx.stroke()
    ctx.setLineDash([])
  }
}

/**
 * Section « Analyse » de la fiche du match (C12, D-38) : lecteur synchronisé
 * (RVFC + réglage fin ±800 ms), Mode Diffusion TV 16:9 Follow-Cam IA,
 * plein écran / Cinéma mobile, radar 2D, revue des joueurs/arbitres et exports.
 */
export function AnalysisSection({
  matchId,
  recordingId,
  proxyUri,
  rawUri,
  teamLabelA = 'Équipe A',
  teamLabelB = 'Équipe B',
  joinCode,
  canWrite,
  version,
  fallback,
  onMeta,
  onRequestLandmarks,
  officialEvents = [],
}: {
  matchId: string
  recordingId: string
  proxyUri: string
  rawUri?: string | null
  teamLabelA?: string
  teamLabelB?: string
  joinCode?: string | null
  canWrite: boolean
  version: unknown
  fallback: ReactNode
  onMeta?: (meta: AnalysisMeta) => void
  onRequestLandmarks?: () => void
  /** Décisions saisies par l'arbitre (fautes, cartons) : comptées telles quelles. */
  officialEvents?: OfficialEvent[]
}) {
  const [reload, setReload] = useState(0)
  const { state, meta, rowsAt, loadAll, loadedRows, loadedCount, failedCount, rowsTick } =
    useAnalysis(matchId, recordingId, `${String(version)}:${reload}`)
  const totalSlices = meta?.timeline.files.length ?? 0
  // Matchs ≤ 40 min : frise complète chargée d'office ; au-delà, à la demande (données mobiles).
  const autoFull = totalSlices > 0 && totalSlices <= 40
  const [fullRequested, setFullRequested] = useState(false)
  useEffect(() => {
    if (meta && (autoFull || fullRequested)) void loadAll()
  }, [meta, autoFull, fullRequested, loadAll])
  const fullLoaded = totalSlices > 0 && loadedCount >= totalSlices
  // Recalcul par paliers (première tranche, toutes les 10, puis frise complète) :
  // évite de tout recalculer à chaque tranche sur un match de 90 min.
  const refineKey = loadedCount === 0 ? 'none' : fullLoaded ? 'full' : `p${Math.floor(loadedCount / 10)}`
  const refined = useMemo<RefinedTimeline | null>(
    () => {
      if (!meta || refineKey === 'none') return null
      const ref = buildRefinedTimeline(meta, loadedRows())
      if (ref && fullLoaded) {
        // Étiquettes vidéo cohérentes avec la 2D : un seul « GB » par équipe.
        const keepers = new Set([...ref.tracks].filter(([, s]) => s.role === 'goalkeeper').map(([id]) => String(id)))
        for (const [id, info] of Object.entries(meta.teams)) {
          if (info.role === 'goalkeeper' && !keepers.has(id)) info.role = 'player'
        }
        // Gardien au maillot différent, d'abord rangé avec les arbitres : « GB » de son équipe.
        for (const k of ref.promotedKeepers) {
          const info = meta.teams[String(k.id)]
          meta.teams[String(k.id)] = { ...(info ?? { confidence: 0.5, source: 'derived' }), team: k.team, role: 'goalkeeper' }
        }
      }
      return ref
    },
    // loadedRows lit un ref : refineKey porte le déclencheur.
    [meta, refineKey, loadedRows, fullLoaded],
  )
  const refinedRef = useRef<RefinedTimeline | null>(null)
  refinedRef.current = refined
  // Caméra « réalisateur » (Lot 5D) : chemin calculé à l'avance, ballon centré, sans à-coups.
  const cameraPath = useMemo<CameraPath | null>(() => {
    if (!meta || !refined) return null
    const { cropW, cropH } = broadcastCropSize(meta.meta.width, meta.meta.height, 1280, 720)
    return buildCameraPath(loadedRows(), refined.ballPx, {
      srcW: meta.meta.width, srcH: meta.meta.height, cropW, cropH,
    })
  }, [meta, refined, loadedRows])
  const cameraPathRef = useRef<CameraPath | null>(null)
  cameraPathRef.current = cameraPath
  const stageRef = useRef<HTMLDivElement>(null)
  const video = useRef<VideoFrameCallbackVideo>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const broadcastCanvas = useRef<HTMLCanvasElement>(null)
  const radar = useRef<HTMLCanvasElement>(null)
  const renderFrameRef = useRef<((mediaMs: number) => void) | null>(null)
  const followCenterRef = useRef<BroadcastPoint | null>(null)
  const exportAbortRef = useRef<AbortController | null>(null)

  const [src, setSrc] = useState<string | null>(null)
  const [allowCors, setAllowCors] = useState(true)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [isCinema, setIsCinema] = useState(false)
  const [playerMode, setPlayerMode] = useState<PlayerMode>('wide')
  const [isPlaying, setIsPlaying] = useState(false)
  const [isMuted, setIsMuted] = useState(false)
  const [durationS, setDurationS] = useState(0)
  const [nowS, setNowS] = useState(0)
  const [showTracking, setShowTracking] = useState(true)
  const [showOut, setShowOut] = useState(false)
  const [syncOffsetMs, setSyncOffsetMs] = useState(() => loadMatchSyncOffset(matchId))
  // Origine des temps de la vidéo (première image à 1,0 s sur certaines caméras) : mesurée au chargement.
  const [mediaOriginMs, setMediaOriginMs] = useState(0)
  // Temps d'analyse = temps vidéo + timeShiftMs.
  const timeShiftMs = syncOffsetMs - mediaOriginMs
  const [activeTrackId, setActiveTrackId] = useState<number | null>(null)
  const [videoError, setVideoError] = useState(false)
  const [exportState, setExportState] = useState<{ label: string; pct: number } | null>(null)
  const [exportNotice, setExportNotice] = useState<string | null>(null)
  const [downloadBusy, setDownloadBusy] = useState(false)
  const [heat, setHeat] = useState<HeatSelection>('')
  const [team2d, setTeam2d] = useState<TeamFilter>('all')
  const [tab, setTab] = useState<DataTab>('stats')
  const [scope, setScope] = useState<'now' | 'full'>('now')
  const [changes, setChanges] = useState<Record<string, string>>({})
  const [teamMsg, setTeamMsg] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const heatmaps = useMemo(() => fullLoaded && meta && metaCoverage(meta).groundMetrics
    ? observedHeatmaps(meta, loadedRows()) : null, [meta, fullLoaded, loadedRows])
  const radarBackdrop = useMemo(() => {
    if (!meta || tab !== '2d') return null
    const canvas = document.createElement('canvas')
    canvas.width = 900
    canvas.height = 560
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const transform = drawPitch2D(ctx, meta, canvas.width, canvas.height)
    if (!transform) return null
    if (heat && heatmaps) {
      for (const side of ['A', 'B'] as const) {
        if (heat === 'AB' || heat === side) drawHeat(ctx, heatmaps[side], canvas.width, canvas.height, teamColor(side), heat === 'AB')
      }
    }
    return { canvas, transform }
  }, [meta, tab, heat, heatmaps])


  useEffect(() => {
    setSyncOffsetMs(loadMatchSyncOffset(matchId))
  }, [matchId])

  useEffect(() => {
    setMediaOriginMs(0)
    const v = video.current
    if (!v || !src) return
    let active = true
    const measure = () => {
      void probeMediaOrigin(v).then((origin) => {
        if (active && origin !== null) setMediaOriginMs(origin)
      })
    }
    // preload="metadata" : la première image n'est chargée qu'au positionnement fait par la mesure.
    if (v.readyState >= 1) measure()
    else v.addEventListener('loadedmetadata', measure, { once: true })
    return () => {
      active = false
      v.removeEventListener('loadedmetadata', measure)
    }
  }, [src])

  useEffect(() => {
    if (meta && onMeta) onMeta(meta)
  }, [meta, onMeta])

  useEffect(() => {
    if (state !== 'ready') return
    setSrc(null)
    setAllowCors(true)
    setVideoError(false)
    let active = true
    void resolveRecordingVideoUrl({ matchId, recordingId, proxyUri, rawUri })
      .then((signedUrl) => {
        if (!active) return
        if (signedUrl) setSrc(signedUrl)
        else setVideoError(true)
      })
      .catch(() => { if (active) setVideoError(true) })
    return () => { active = false }
  }, [state, matchId, recordingId, proxyUri, rawUri])

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isCinema) setIsCinema(false)
    }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [isCinema])

  useEffect(() => {
    const onFsChange = () => {
      if (document.fullscreenElement && document.fullscreenElement === video.current && stageRef.current) {
        void document.exitFullscreen().then(() => stageRef.current?.requestFullscreen()).catch(() => undefined)
        return
      }
      setIsFullscreen(document.fullscreenElement === stageRef.current)
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  // Rendu synchronisé : privilégie requestVideoFrameCallback (mediaTime exact de l'image peinte)
  // avec repli rAF et événements lecture/seek pour éliminer l'avance des boîtes.
  useEffect(() => {
    if (!meta) return
    const cov = metaCoverage(meta)
    let raf = 0
    let vfcId = 0
    let lastS = -1
    let lastRenderAt = performance.now()
    let active = true

    const renderAt = (mediaMs: number) => {
      if (!active) return
      const nowPerf = performance.now()
      const dtSec = Math.max(0.008, Math.min(0.25, (nowPerf - lastRenderAt) / 1000))
      lastRenderAt = nowPerf
      const lookupMs = Math.max(0, mediaMs + timeShiftMs)
      const rows = rowsAt(lookupMs)
      const k = frameAt(rows, lookupMs)
      const smoothRow = interpolateTimelineRow(rows, lookupMs)
      const ref = refinedRef.current
      const path = cameraPathRef.current
      const covered = cameraCovers(path, lookupMs)
      // Ballon nettoyé quand la frise est analysée autour de l'instant, sinon détection brute.
      const ballPx = ref && covered ? ballPxAt(ref.ballPx, lookupMs) : undefined

      if (overlay.current && playerMode === 'wide') {
        const cv = overlay.current
        if (cv.width !== meta.meta.width) cv.width = meta.meta.width
        if (cv.height !== meta.meta.height) cv.height = meta.meta.height
        const ctx = cv.getContext('2d')
        if (ctx) {
          ctx.clearRect(0, 0, cv.width, cv.height)
          if (showTracking) {
            drawVideoOverlayBoxes(ctx, meta, smoothRow, {
              showOut,
              highlightTrackId: activeTrackId,
              canvasWidth: cv.width,
              canvasHeight: cv.height,
              ball: ballPx,
            })
          }
        }
      }

      if (broadcastCanvas.current && playerMode === 'broadcast' && video.current && video.current.readyState >= 2) {
        const bc = broadcastCanvas.current
        const ctx = bc.getContext('2d')
        if (ctx) {
          const vw = video.current.videoWidth || meta.meta.width
          const vh = video.current.videoHeight || meta.meta.height
          const fixedCenter = covered && path ? cameraAt(path, lookupMs) : null
          let targetOverride = null
          if (!fixedCenter) {
            const nextRows = rowsAt(lookupMs + 1200)
            const windowRows = nextRows === rows ? rows : [...rows, ...nextRows]
            targetOverride = selectLookaheadTarget({
              rows: windowRows,
              tMs: lookupMs,
              srcW: meta.meta.width,
              srcH: meta.meta.height,
              prevCenter: followCenterRef.current,
            })
          }
          const crop = computeBroadcastCrop({
            srcW: meta.meta.width,
            srcH: meta.meta.height,
            outW: bc.width,
            outH: bc.height,
            row: smoothRow,
            targetOverride,
            prevCenter: followCenterRef.current,
            dtSec,
            fixedCenter,
          })
          followCenterRef.current = crop.center
          const rx = vw / Math.max(1, meta.meta.width)
          const ry = vh / Math.max(1, meta.meta.height)
          ctx.drawImage(video.current, crop.sx * rx, crop.sy * ry, crop.sw * rx, crop.sh * ry, 0, 0, bc.width, bc.height)
          if (showTracking) {
            drawVideoOverlayBoxes(ctx, meta, smoothRow, {
              showOut,
              highlightTrackId: activeTrackId,
              crop,
              canvasWidth: bc.width,
              canvasHeight: bc.height,
              ball: ballPx,
            })
          }
          const liveNow = statsAt(meta.events, meta.possession, meta.timeline.first_ms, lookupMs)
          const hasScore = cov.ballMetrics || meta.events.some((e) => e.side === 'A' || e.side === 'B')
          drawBroadcastHud(ctx, bc.width, {
            teamLabelA,
            teamLabelB,
            scoreA: hasScore ? liveNow.A.goals : null,
            scoreB: hasScore ? liveNow.B.goals : null,
            timeLabel: fmtTime(lookupMs),
          })
        }
      }

      if (radar.current && tab === '2d') {
        const sampledRow = rows[k] && lookupMs - rows[k].t < 450 ? rows[k] : null
        const published = sampledRow ? publishedBall2D(sampledRow) : null
        const ball = ref && covered && !published?.airborne ? ball2DAt(ref, lookupMs) : published
        drawRadar(radar.current, meta, sampledRow, radarBackdrop, team2d, ref && covered ? positionsAt(ref, lookupMs) : null, ball)
      }

      const s = Math.floor(mediaMs / 1000)
      if (s !== lastS) {
        lastS = s
        setNowS(s)
      }
    }

    const tickFallback = () => {
      if (!active) return
      renderAt((video.current?.currentTime ?? 0) * 1000)
      raf = requestAnimationFrame(tickFallback)
    }

    renderFrameRef.current = renderAt
    const v = video.current
    if (v && typeof v.requestVideoFrameCallback === 'function') {
      const onVideoFrame = (_now: number, vMeta: { mediaTime: number }) => {
        if (!active) return
        renderAt(vMeta.mediaTime * 1000)
        vfcId = v.requestVideoFrameCallback!(onVideoFrame)
      }
      vfcId = v.requestVideoFrameCallback(onVideoFrame)
      const onSyncEvent = () => renderAt((v.currentTime ?? 0) * 1000)
      v.addEventListener('seeked', onSyncEvent)
      v.addEventListener('loadeddata', onSyncEvent)
      v.addEventListener('pause', onSyncEvent)
      onSyncEvent()
      return () => {
        active = false
        renderFrameRef.current = null
        v.cancelVideoFrameCallback?.(vfcId)
        v.removeEventListener('seeked', onSyncEvent)
        v.removeEventListener('loadeddata', onSyncEvent)
        v.removeEventListener('pause', onSyncEvent)
      }
    }

    raf = requestAnimationFrame(tickFallback)
    return () => {
      active = false
      renderFrameRef.current = null
      cancelAnimationFrame(raf)
    }
  }, [meta, rowsAt, showOut, showTracking, activeTrackId, radarBackdrop, tab, team2d, playerMode, timeShiftMs, teamLabelA, teamLabelB])

  // Une tranche chargée après un déplacement dans la vidéo doit aussi redessiner la 2D en pause.
  useEffect(() => {
    const media = video.current
    if (media?.paused) renderFrameRef.current?.(media.currentTime * 1000)
  }, [rowsTick])

  const updateSyncOffset = (next: number) => {
    const clamped = clampSyncOffsetMs(next)
    setSyncOffsetMs(clamped)
    saveMatchSyncOffset(matchId, clamped)
  }

  const toggleExpand = async () => {
    if (isCinema) {
      setIsCinema(false)
      return
    }
    if (document.fullscreenElement === stageRef.current) {
      await document.exitFullscreen().catch(() => undefined)
      return
    }
    if (stageRef.current?.requestFullscreen) {
      try {
        await stageRef.current.requestFullscreen()
        return
      } catch {
        // Repli automatique sur le mode Cinéma (indispensable sur iOS Safari et mobile).
      }
    }
    setIsCinema(true)
  }

  const togglePlay = () => {
    const v = video.current
    if (!v) return
    if (v.paused) void v.play().catch(() => undefined)
    else v.pause()
  }

  const downloadNormal = async () => {
    if (downloadBusy) return
    setDownloadBusy(true)
    setExportNotice('Préparation du téléchargement de la vidéo…')
    try {
      const url = await resolveRecordingDownloadUrl({ matchId, recordingId, proxyUri, rawUri })
      if (!url) throw new Error('Vidéo indisponible')
      const link = document.createElement('a')
      link.href = url
      link.referrerPolicy = 'no-referrer'
      document.body.append(link)
      link.click()
      link.remove()
      setExportNotice('Téléchargement demandé. Suis sa progression dans ton navigateur.')
    } catch {
      setExportNotice('Téléchargement indisponible. Vérifie ton accès au match et réessaie.')
    } finally {
      setDownloadBusy(false)
    }
  }

  const startClientExport = async (kind: 'broadcast' | 'tracked') => {
    const v = video.current
    if (!v || !meta) return
    const mimePick = pickSupportedRecorderMime()
    if (!mimePick) {
      setExportNotice("Export vidéo local non pris en charge par ce navigateur. Utilise le téléchargement MP4 source.")
      return
    }

    const abort = new AbortController()
    exportAbortRef.current = abort
    setExportNotice(null)
    setExportState({ label: kind === 'broadcast' ? 'Préparation Diffusion TV…' : 'Préparation Suivi IA…', pct: 0 })

    const outCanvas = document.createElement('canvas')
    if (kind === 'broadcast') {
      outCanvas.width = 1280
      outCanvas.height = 720
    } else {
      const scale = Math.min(1, 1280 / Math.max(1, meta.meta.width))
      outCanvas.width = Math.max(320, Math.round(meta.meta.width * scale))
      outCanvas.height = Math.max(180, Math.round(meta.meta.height * scale))
    }
    const ctx = outCanvas.getContext('2d')
    if (!ctx) {
      setExportState(null)
      setExportNotice('Contexte graphique indisponible.')
      return
    }

    const prevTime = v.currentTime
    const wasPaused = v.paused
    const wasMuted = v.muted
    const prevCenter = followCenterRef.current
    let exportCenter: BroadcastPoint | null = null

    try {
      v.pause()
      v.muted = true
      v.currentTime = 0
      await new Promise<void>((resolve) => {
        const done = () => { v.removeEventListener('seeked', done); resolve() }
        v.addEventListener('seeked', done)
        window.setTimeout(done, 800)
      })

      const stream = outCanvas.captureStream(25)
      if (typeof v.captureStream === 'function') {
        try {
          for (const track of v.captureStream().getAudioTracks()) stream.addTrack(track)
        } catch {
          // Flux audio ignoré si restriction cross-origin.
        }
      }
      const chunks: BlobPart[] = []
      const recorder = new MediaRecorder(stream, { mimeType: mimePick.mime, videoBitsPerSecond: 3_500_000 })
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data)
      }

      const cov = metaCoverage(meta)
      await new Promise<void>((resolve, reject) => {
        let rafId = 0
        const finish = () => {
          cancelAnimationFrame(rafId)
          v.removeEventListener('ended', finish)
          abort.signal.removeEventListener('abort', onAbort)
          if (recorder.state !== 'inactive') recorder.stop()
        }
        const onAbort = () => {
          finish()
          reject(new Error('ABORTED'))
        }
        recorder.onstop = () => resolve()
        recorder.onerror = () => reject(new Error('RECORDER_ERROR'))
        abort.signal.addEventListener('abort', onAbort)
        v.addEventListener('ended', finish)

        const drawFrame = () => {
          if (abort.signal.aborted || v.paused || v.ended) return
          const tMs = (v.currentTime ?? 0) * 1000
          const lookupMs = Math.max(0, tMs + timeShiftMs)
          const rows = rowsAt(lookupMs)
          const row = interpolateTimelineRow(rows, lookupMs)
          const path = cameraPathRef.current
          const covered = cameraCovers(path, lookupMs)
          const ref = refinedRef.current
          const ballPx = ref && covered ? ballPxAt(ref.ballPx, lookupMs) : undefined
          const vw = v.videoWidth || meta.meta.width
          const vh = v.videoHeight || meta.meta.height

          if (kind === 'broadcast') {
            const crop = computeBroadcastCrop({
              srcW: meta.meta.width,
              srcH: meta.meta.height,
              outW: outCanvas.width,
              outH: outCanvas.height,
              row,
              prevCenter: exportCenter,
              fixedCenter: covered && path ? cameraAt(path, lookupMs) : null,
            })
            exportCenter = crop.center
            const rx = vw / Math.max(1, meta.meta.width)
            const ry = vh / Math.max(1, meta.meta.height)
            ctx.drawImage(v, crop.sx * rx, crop.sy * ry, crop.sw * rx, crop.sh * ry, 0, 0, outCanvas.width, outCanvas.height)
            if (showTracking) {
              drawVideoOverlayBoxes(ctx, meta, row, {
                showOut,
                crop,
                canvasWidth: outCanvas.width,
                canvasHeight: outCanvas.height,
                ball: ballPx,
              })
            }
            const liveNow = statsAt(meta.events, meta.possession, meta.timeline.first_ms, lookupMs)
            const hasScore = cov.ballMetrics || meta.events.some((e) => e.side === 'A' || e.side === 'B')
            drawBroadcastHud(ctx, outCanvas.width, {
              teamLabelA,
              teamLabelB,
              scoreA: hasScore ? liveNow.A.goals : null,
              scoreB: hasScore ? liveNow.B.goals : null,
              timeLabel: fmtTime(lookupMs),
            })
          } else {
            ctx.drawImage(v, 0, 0, outCanvas.width, outCanvas.height)
            drawVideoOverlayBoxes(ctx, meta, row, {
              showOut,
              canvasWidth: outCanvas.width,
              canvasHeight: outCanvas.height,
              ball: ballPx,
            })
          }

          const pct = v.duration > 0 ? Math.min(99, Math.round((v.currentTime / v.duration) * 100)) : 0
          setExportState({
            label: kind === 'broadcast' ? 'Export Diffusion TV' : 'Export Suivi IA',
            pct,
          })
          rafId = requestAnimationFrame(drawFrame)
        }

        recorder.start(500)
        void v.play().then(() => {
          rafId = requestAnimationFrame(drawFrame)
        }).catch(reject)
      })

      const blob = new Blob(chunks, { type: mimePick.mime })
      triggerBlobDownload(blob, `sunu-match-${kind}-${matchId.slice(0, 8)}.${mimePick.ext}`)
      setExportNotice(`Export ${kind === 'broadcast' ? 'Diffusion TV' : 'Suivi IA'} téléchargé.`)
    } catch (err) {
      if ((err as Error).message === 'ABORTED') {
        setExportNotice('Export annulé.')
      } else {
        setExportNotice('Export bloqué (restriction CORS vidéo ou navigateur). Utilise le téléchargement source.')
      }
    } finally {
      v.pause()
      v.muted = wasMuted
      v.currentTime = prevTime
      followCenterRef.current = prevCenter
      if (!wasPaused) void v.play().catch(() => undefined)
      setExportState(null)
      exportAbortRef.current = null
    }
  }

  if (state === 'loading') return <p className="text-sm text-ink/60">Chargement de l’analyse…</p>
  if (state === 'absent' || !meta) return <>{fallback}</>

  const cov = metaCoverage(meta)
  const live = statsAt(meta.events, meta.possession, meta.timeline.first_ms, Math.max(0, nowS * 1000 + timeShiftMs))
  const showBall = cov.ballMetrics
  const tNowMs = Math.max(0, nowS * 1000 + timeShiftMs)
  const extra = refined || meta.events.some((e) => e.type === 'corner' || e.type === 'throw_in' || e.type === 'goal_kick')
    ? extraStatsAt(countableEvents(meta, refined), officialEvents, tNowMs)
    : null
  const pending = !fullLoaded && failedCount === 0 && (autoFull || fullRequested)
  const seek = (tMs: number) => {
    if (!video.current) return
    video.current.currentTime = Math.max(0, toVideoSeconds(tMs, mediaOriginMs, syncOffsetMs) - 2)
    void video.current.play().catch(() => undefined)
  }
  const seekTrack = async (trackId: number) => {
    setActiveTrackId(trackId)
    setShowTracking(true)
    stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    let targetMs = findPlayerFirstTimestampMs(meta.events, trackId)
    if (targetMs === null) {
      const localRows = rowsAt(nowS * 1000)
      const matchRow = localRows.find((r) => r.b?.some((b) => b[0] === trackId))
      if (matchRow) targetMs = matchRow.t
    }
    if (targetMs === null) {
      const prefix = `${matchId}/${recordingId}/analyse`
      for (let i = 0; i < Math.min(3, meta.timeline.files.length); i++) {
        const file = meta.timeline.files[i] || sliceFile(i)
        const data = await downloadFresh('proxies', `${prefix}/${file}`)
        if (!data) continue
        const parsed = parseSlice(JSON.parse(await data.text()))
        const found = parsed.find((r) => r.b?.some((b) => b[0] === trackId))
        if (found) { targetMs = found.t; break }
      }
    }
    if (video.current && targetMs !== null) {
      video.current.currentTime = toVideoSeconds(targetMs, mediaOriginMs, syncOffsetMs)
      video.current.pause()
    }
  }

  const saveTeams = async () => {
    if (!Object.keys(changes).length) { setTeamMsg('Aucune correction.'); return }
    setSaving(true)
    setTeamMsg('Enregistrement…')
    const { data: jobId, error } = await supabase.rpc('set_team_overrides', {
      p_recording_id: recordingId, p_overrides: changes,
    })
    if (error || typeof jobId !== 'number') {
      setSaving(false)
      setTeamMsg('Correction refusée. Seuls les responsables du match peuvent corriger les équipes.')
      return
    }
    setTeamMsg('Recalcul des statistiques sur le poste d’analyse…')
    const poll = async (): Promise<void> => {
      const { data } = await supabase.from('jobs').select('status').eq('id', jobId).maybeSingle()
      if (data?.status === 'done') {
        setSaving(false); setChanges({}); setTeamMsg('Statistiques recalculées.'); setReload((n) => n + 1)
        return
      }
      if (data?.status === 'failed') {
        setSaving(false); setTeamMsg('Le recalcul a échoué. Les corrections sont gardées.')
        return
      }
      window.setTimeout(() => { void poll() }, 4_000)
    }
    void poll()
  }

  const expanded = isFullscreen || isCinema
  const reliability = reliabilityOf(cov, meta.quality.indicative)

  // Statistiques à l'instant lu ou sur le match entier (bascule du panneau).
  const statT = scope === 'full' ? meta.timeline.last_ms : tNowMs
  const possession = matchPossession(meta, statT)
  const liveS = scope === 'full' ? statsAt(meta.events, meta.possession, meta.timeline.first_ms, meta.timeline.last_ms) : live
  const derivedOk = !pending && Boolean(extra)
  const ex = extraStatsAt(countableEvents(meta, refined), officialEvents, statT)
  const pair = (f: (s: Side) => number) => ({ A: f('A'), B: f('B') })
  const maxSpeed = (side: Side) => {
    const mx = meta.players.filter((p) => p.team === side && p.top_speed_kmh != null)
      .reduce((m, p) => Math.max(m, p.top_speed_kmh ?? 0), 0)
    return mx > 0 ? mx : null
  }
  const km = (side: Side) => (meta.team_stats[side]?.distance_m != null ? (meta.team_stats[side]!.distance_m as number) / 1000 : null)
  const statGroups = buildStatGroups({
    showBall,
    possession: possession.share,
    possessionNote: `${possession.share.A === null ? 'Possession non mesurable. ' : ''}${possessionNote(possession.coverage)}`,
    disciplineRecorded: officialEvents.length > 0,
    passes: pair((s) => liveS[s].passes),
    passesFailed: pair((s) => liveS[s].passes_failed),
    shots: pair((s) => liveS[s].shots + (derivedOk ? ex[s].shots : 0)),
    onTarget: derivedOk ? pair((s) => ex[s].on_target) : null,
    xg: pair((s) => Math.round((liveS[s].xg + (derivedOk ? ex[s].xg : 0)) * 100) / 100),
    goalsProbable: derivedOk ? pair((s) => ex[s].goals_probable) : null,
    corners: derivedOk ? pair((s) => ex[s].corners) : null,
    throwIns: derivedOk ? pair((s) => ex[s].throw_ins) : null,
    goalKicks: derivedOk ? pair((s) => ex[s].goal_kicks) : null,
    fouls: pair((s) => ex[s].fouls),
    yellow: pair((s) => ex[s].yellow),
    red: pair((s) => ex[s].red),
    distanceKm: { A: km('A'), B: km('B') },
    topSpeedKmh: { A: maxSpeed('A'), B: maxSpeed('B') },
  })
  const actions: ActionItem[] = [
    ...meta.events.map((e) => ({ t_ms: e.t_ms, type: e.type, side: e.side, track_id: e.track_id, confidence: e.confidence, origin: 'auto' as const })),
    ...(refined?.events ?? []).map((e) => ({ t_ms: e.t_ms, type: e.type, side: e.side, track_id: e.track_id, confidence: e.confidence, origin: 'derived' as const })),
    ...officialEvents.map((e) => ({ t_ms: e.t_ms, type: e.type, side: e.side, track_id: null, confidence: null, origin: 'referee' as const })),
  ].sort((a, b) => a.t_ms - b.t_ms)
  const actionCount = filterActions(actions, 'all').length
  const iconBtn = 'grid h-11 w-11 shrink-0 place-items-center rounded-lg text-ink hover:bg-ink/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pitch disabled:opacity-40'

  return (
    <section className="space-y-4" aria-labelledby="analysis-title">
      <h2 id="analysis-title" className="sr-only">Analyse du match</h2>
      <Scoreboard
        teamLabelA={teamLabelA}
        teamLabelB={teamLabelB}
        scoreA={showBall ? live.A.goals : null}
        scoreB={showBall ? live.B.goals : null}
        minute={Math.floor(tNowMs / 60000)}
        reliability={reliability}
        onRequestLandmarks={canWrite ? onRequestLandmarks : undefined}
      />

      <div className="lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start lg:gap-6">
        <div className="space-y-2">
          {/* Téléphone : le lecteur reste visible pendant qu'on parcourt les onglets. */}
          <div className={expanded ? '' : 'sticky top-16 z-20 space-y-2 bg-night pb-2 pt-1 lg:static lg:bg-transparent lg:p-0'}>
            <SegmentedTabs
              ariaLabel="Mode d’affichage vidéo"
              items={[{ id: 'wide', label: 'Vue terrain' }, { id: 'broadcast', label: 'Diffusion TV' }]}
              value={playerMode}
              onChange={(m) => setPlayerMode(m as PlayerMode)}
            />
            <div
              ref={stageRef}
              className={
                isCinema
                  ? 'fixed inset-0 z-50 flex flex-col items-center justify-center bg-black p-2 sm:p-5'
                  : 'relative flex flex-col items-center justify-center overflow-hidden rounded-2xl border border-line bg-black'
              }
            >
              {expanded && (
                <div className="mb-2 flex w-full max-w-6xl items-center justify-between gap-2 px-2">
                  <button type="button" onClick={() => setPlayerMode((m) => (m === 'wide' ? 'broadcast' : 'wide'))}
                    className="min-h-[44px] rounded-lg border border-ink/20 bg-ink/10 px-3 text-sm font-semibold text-ink">
                    {playerMode === 'broadcast' ? 'Vue terrain' : 'Diffusion TV'}
                  </button>
                  <button type="button" onClick={() => { void toggleExpand() }}
                    className="min-h-[44px] rounded-lg bg-ink/20 px-3 text-sm font-bold text-ink hover:bg-ink/30">
                    ✕ Quitter le plein écran
                  </button>
                </div>
              )}

              {src ? (
                <div
                  className="relative w-full"
                  style={
                    playerMode === 'broadcast'
                      ? { aspectRatio: '16 / 9', maxHeight: expanded ? '82vh' : undefined }
                      : { aspectRatio: `${meta.meta.width} / ${meta.meta.height}`, maxHeight: expanded ? '82vh' : undefined }
                  }
                >
                  <video
                    ref={video}
                    src={src}
                    crossOrigin={allowCors ? 'anonymous' : undefined}
                    controls={false}
                    disablePictureInPicture
                    playsInline
                    preload="metadata"
                    onClick={togglePlay}
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onLoadedMetadata={() => {
                      if (video.current && Number.isFinite(video.current.duration)) {
                        setDurationS(video.current.duration)
                      }
                    }}
                    aria-label="Vidéo du match"
                    className={
                      playerMode === 'wide'
                        ? 'block h-full w-full cursor-pointer object-fill'
                        : 'pointer-events-none absolute h-px w-px opacity-0'
                    }
                    onError={() => {
                      if (allowCors) {
                        setAllowCors(false)
                      } else {
                        setVideoError(true)
                      }
                    }}
                  />
                  {playerMode === 'wide' && showTracking && (
                    <canvas ref={overlay} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
                  )}
                  {playerMode === 'broadcast' && (
                    <canvas
                      ref={broadcastCanvas}
                      width={1280}
                      height={720}
                      onClick={togglePlay}
                      aria-label="Vidéo du match en Diffusion TV, la caméra suit le ballon"
                      className="block h-full w-full cursor-pointer bg-black"
                    />
                  )}
                </div>
              ) : (
                <div className="grid aspect-video w-full place-items-center gap-3 px-3 text-center text-sm text-ink/70">
                  {videoError ? (
                    <div className="space-y-2">
                      <p className="text-alert">La vidéo ne répond plus.</p>
                      <button type="button" className="btn-ghost min-h-[44px] px-4 py-2 text-sm" onClick={() => setReload((n) => n + 1)}>
                        Réessayer
                      </button>
                    </div>
                  ) : <p>Chargement de la vidéo…</p>}
                </div>
              )}

              {src && (
                <div className="flex w-full max-w-6xl items-center gap-1 bg-night/95 px-1.5 py-1 text-ink">
                  <button type="button" onClick={togglePlay} aria-label={isPlaying ? 'Pause' : 'Lire'} className={iconBtn}>
                    {isPlaying
                      ? <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-current"><path d="M7 5h4v14H7zM13 5h4v14h-4z" /></svg>
                      : <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-current"><path d="M8 5l11 7-11 7z" /></svg>}
                  </button>
                  <input
                    type="range"
                    aria-label="Position de lecture"
                    aria-valuetext={`${fmtTime(nowS * 1000)} sur ${fmtTime(durationS * 1000)}`}
                    min={0}
                    max={Math.max(1, durationS)}
                    step={0.1}
                    value={Math.min(durationS || 1, nowS)}
                    onChange={(e) => {
                      const nextS = Number(e.target.value)
                      if (video.current) video.current.currentTime = nextS
                      setNowS(Math.floor(nextS))
                    }}
                    className="h-11 min-w-0 flex-1 cursor-pointer accent-pitch"
                  />
                  <span className="shrink-0 px-1 text-xs tabular-nums text-ink/70">
                    {fmtTime(nowS * 1000)}<span className="hidden sm:inline"> / {fmtTime(durationS * 1000)}</span>
                  </span>
                  <button type="button" aria-label={isMuted ? 'Activer le son' : 'Couper le son'} className={`${iconBtn} hidden sm:grid`}
                    onClick={() => {
                      if (!video.current) return
                      video.current.muted = !video.current.muted
                      setIsMuted(video.current.muted)
                    }}>
                    {isMuted
                      ? <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-current"><path d="M4 9h4l5-4v14l-5-4H4zM16 9l5 6M21 9l-5 6" stroke="currentColor" strokeWidth="2" /></svg>
                      : <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-current"><path d="M4 9h4l5-4v14l-5-4H4z" /><path d="M16 8a5 5 0 010 8" fill="none" stroke="currentColor" strokeWidth="2" /></svg>}
                  </button>
                  <button type="button" onClick={() => { void toggleExpand() }} className={iconBtn}
                    aria-label={expanded ? 'Quitter le plein écran' : 'Plein écran'}>
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
                      {expanded ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
                    </svg>
                  </button>
                  <MoreMenu
                    showTracking={showTracking}
                    onShowTracking={setShowTracking}
                    showOut={showOut}
                    onShowOut={setShowOut}
                    syncOffsetMs={syncOffsetMs}
                    mediaOriginMs={mediaOriginMs}
                    onSyncOffset={updateSyncOffset}
                    videoHref={src}
                    canDownload={hasRecordingVideo({ proxy_uri: proxyUri, raw_uri: rawUri })}
                    downloadBusy={downloadBusy}
                    onDownload={() => void downloadNormal()}
                    exportBusy={Boolean(exportState)}
                    onExport={(kind) => { void startClientExport(kind) }}
                    onJson={() => triggerJsonDownload(meta, `sunu-match-stats-${matchId.slice(0, 8)}.json`)}
                    reportHref={`/match/${matchId}/rapport`}
                  />
                </div>
              )}
            </div>
          </div>

          {exportState && (
            <div role="status" className="card space-y-2 border-pitch/40 p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span>{exportState.label}… {exportState.pct} %</span>
                <button type="button" onClick={() => exportAbortRef.current?.abort()}
                  className="min-h-[44px] rounded-lg border border-alert/60 px-3 text-alert">
                  Annuler
                </button>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-night">
                <div className="h-full bg-pitch transition-all" style={{ width: `${exportState.pct}%` }} />
              </div>
            </div>
          )}
          {exportNotice && <p role="status" className="text-sm text-ok">{exportNotice}</p>}
          {src && videoError && (
            <p role="status" className="text-sm text-alert">
              La vidéo ne répond plus. Recharge la fiche pour renouveler l’accès.
            </p>
          )}
        </div>

        <div className="mt-4 space-y-3 lg:mt-0">
          <SegmentedTabs
            stretch
            ariaLabel="Données du match"
            panelPrefix="analysis-panel"
            items={FEATURES.pitch2dHeatmap
              ? [
                  { id: 'stats', label: 'Statistiques' },
                  { id: '2d', label: 'Vue 2D' },
                  { id: 'actions', label: 'Actions', badge: actionCount },
                ]
              : [
                  { id: 'stats', label: 'Statistiques' },
                  { id: 'actions', label: 'Actions', badge: actionCount },
                ]}
            value={!FEATURES.pitch2dHeatmap && tab === '2d' ? 'stats' : tab}
            onChange={(t) => setTab(t as DataTab)}
          />

          <div id="analysis-panel-stats" role="tabpanel" aria-labelledby="analysis-panel-tab-stats" hidden={tab !== 'stats'} className="card">
            <StatsPanel
              groups={statGroups}
              teamLabelA={teamLabelA}
              teamLabelB={teamLabelB}
              scope={scope}
              onScopeChange={setScope}
              timeLabel={fmtTime(tNowMs)}
              progress={pending ? `Calcul des corners et des tirs… ${loadedCount}/${totalSlices}` : null}
              onComputeDetails={!autoFull && !fullRequested
                ? { label: `Calculer les statistiques détaillées (${totalSlices} min de données à télécharger)`, run: () => setFullRequested(true) }
                : null}
            />
          </div>

          {/* Vue 2D & Heatmap masquées en alpha (FEATURES.pitch2dHeatmap = false) ; la ROI terrain reste active. */}
          {FEATURES.pitch2dHeatmap && (
          <div id="analysis-panel-2d" role="tabpanel" aria-labelledby="analysis-panel-tab-2d" hidden={tab !== '2d'} className="card space-y-3">
            {cov.groundMetrics ? (
              <>
                <canvas ref={radar} width={900} height={560} className="w-full rounded-xl"
                  aria-label="Vue 2D du terrain : position des joueurs, des arbitres et du ballon à l’instant lu" />
                <p className="text-xs text-ink/70">● joueur · ◆ arbitre · ○ gardien · point pâle pour une position estimée. Cercle orange plein pour un candidat ballon détecté, pointillé pour une estimation.</p>
                <div className="space-y-2">
                  <div role="group" aria-label="Afficher" className="flex flex-wrap items-center gap-2">
                    <span className="w-16 text-xs text-ink/70">Afficher</span>
                    {([['all', 'Tous'], ['A', teamLabelA], ['B', teamLabelB]] as const).map(([id, label]) => (
                      <button key={id} type="button" aria-pressed={team2d === id} onClick={() => setTeam2d(id as TeamFilter)}
                        className={`min-h-[44px] max-w-[11rem] truncate rounded-full border px-3 text-sm ${team2d === id ? 'border-pitch bg-pitch/20 text-ink' : 'border-line text-ink/70 hover:border-pitch/60'}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <div role="group" aria-label="Carte de chaleur" className="flex flex-wrap items-center gap-2">
                    <span className="w-16 text-xs text-ink/70">Chaleur</span>
                    {([['', 'Aucune'], ['AB', 'Les deux'], ['A', teamLabelA], ['B', teamLabelB]] as const).map(([id, label]) => (
                      <button key={id || 'none'} type="button" aria-pressed={heat === id} onClick={() => { setHeat(id as HeatSelection); if (id) setFullRequested(true) }}
                        className={`min-h-[44px] max-w-[11rem] truncate rounded-full border px-3 text-sm ${heat === id ? 'border-pitch bg-pitch/20 text-ink' : 'border-line text-ink/70 hover:border-pitch/60'}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                  {heat && (
                    <p className="text-xs text-ink/70">
                      {heatmaps?.A || heatmaps?.B
                        ? 'Positions observées sur terrain recalé. Les équipes sont estimées.'
                        : failedCount > 0
                          ? <button type="button" className="underline" onClick={() => void loadAll(true)}>Frise incomplète · Réessayer</button>
                          : fullLoaded ? 'Aucune position observée exploitable.' : `Chargement de la carte · ${loadedCount}/${totalSlices} tranches`}
                    </p>
                  )}
                </div>
              </>
            ) : (
              <div className="space-y-3 py-6 text-center text-sm text-ink/80">
                <p>La vue 2D a besoin que le terrain soit repéré.</p>
                {canWrite && onRequestLandmarks
                  ? <button type="button" onClick={onRequestLandmarks} className="btn-primary min-h-[44px] px-4 py-2 text-sm">Poser 4 repères</button>
                  : <p className="text-ink/70">Demande à l’organisateur de poser les repères.</p>}
              </div>
            )}
          </div>
          )}

          <div id="analysis-panel-actions" role="tabpanel" aria-labelledby="analysis-panel-tab-actions" hidden={tab !== 'actions'} className="card">
            <ActionsList items={actions} nowMs={tNowMs} teamLabelA={teamLabelA} teamLabelB={teamLabelB} onSeek={seek} />
          </div>
        </div>
      </div>

      {meta.players.length > 0 && (
        <PlayerReviewPanel
          matchId={matchId}
          players={meta.players}
          events={meta.events}
          teamLabelA={teamLabelA}
          teamLabelB={teamLabelB}
          joinCode={joinCode}
          canWrite={canWrite}
          changes={changes}
          onChangesChange={setChanges}
          savingTeams={saving}
          teamMsg={teamMsg}
          onSaveTeams={() => { void saveTeams() }}
          activeTrackId={activeTrackId}
          onSeekTrack={(tid) => { void seekTrack(tid) }}
        />
      )}
    </section>
  )
}
