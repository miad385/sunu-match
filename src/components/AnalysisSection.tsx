import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { downloadFresh } from '../lib/freshStorage'
import {
  calibLabel, EVENT_NAMES, fmtPercent, fmtTime, fmtValue, frameAt, interpolateTimelineRow, metaCoverage, parseSlice, sliceFile, statsAt, teamColor,
  type AnalysisMeta, type Side, type TimelineRow,
} from '../lib/analysis'
import { useAnalysis } from '../lib/useAnalysis'
import { resolveRecordingVideoUrl } from '../lib/recordingMedia'
import { drawHeat, drawPitch2D } from '../lib/pitchDraw'
import {
  DERIVED_EVENT_NAMES, ballAt, buildRefinedTimeline, countableEvents, extraStatsAt, positionsAt,
  type Dot2D, type OfficialEvent, type Pt as GroundPt, type RefinedTimeline,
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
  const indicative = q.indicative || !cov.ballMetrics
  return (
    <div className={indicative
      ? 'rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-100'
      : 'rounded-xl border border-pitch/40 bg-pitch/10 px-3 py-2 text-sm text-white/90'}>
      <b>{indicative ? 'Chiffres indicatifs.' : 'Données fiables.'}</b>{' '}
      Terrain recalé sur {fmtPercent(cov.terrain)} des images ({calibLabel(q.calibration_method)}).
      {cov.ball !== null && ` Ballon détecté sur ${fmtPercent(cov.ball)} des images`}
      {cov.ballGround !== null && `, projeté au sol sur ${fmtPercent(cov.ballGround)}`}.
      {' '}Pistes de {q.track_median_frames} images en médiane. {q.notes.join(' ')}
      {cov.terrain < 0.6 && canWrite && onRequestLandmarks && (
        <button
          type="button"
          onClick={onRequestLandmarks}
          className="ml-2 inline-flex items-center rounded-lg border border-amber-300/60 bg-amber-400/20 px-2 py-0.5 text-xs font-semibold text-amber-100 hover:bg-amber-400/30"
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

function drawRadar(
  canvas: HTMLCanvasElement,
  meta: AnalysisMeta,
  row: TimelineRow | null,
  heat: HeatSelection,
  team2d: TeamFilter,
  groundMetrics: boolean,
  ballTrail: [number, number][] = [],
  dots: Dot2D[] | null = null,
  ballPos: GroundPt | null = null,
) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const xf = drawPitch2D(ctx, meta, canvas.width, canvas.height)
  if (groundMetrics) {
    if (heat === 'AB') {
      if (meta.team_stats.A?.heatmap) drawHeat(ctx, meta.team_stats.A.heatmap, canvas.width, canvas.height, teamColor('A'), true)
      if (meta.team_stats.B?.heatmap) drawHeat(ctx, meta.team_stats.B.heatmap, canvas.width, canvas.height, teamColor('B'), true)
    } else if (heat && meta.team_stats[heat]) {
      drawHeat(ctx, meta.team_stats[heat]?.heatmap, canvas.width, canvas.height, teamColor(heat))
    }
  }
  if (!xf || !row?.c) return
  if (ballTrail.length > 1) {
    for (let i = 0; i < ballTrail.length - 1; i++) {
      ctx.beginPath()
      ctx.moveTo(xf.tx(ballTrail[i][0]), xf.ty(ballTrail[i][1]))
      ctx.lineTo(xf.tx(ballTrail[i + 1][0]), xf.ty(ballTrail[i + 1][1]))
      ctx.strokeStyle = `rgba(249,115,22,${((i + 1) / ballTrail.length) * 0.65})`
      ctx.lineWidth = 2.5
      ctx.stroke()
    }
  }
  if (dots) {
    // Vue fiabilisée : pistes raccordées, trous interpolés, arbitres projetés.
    for (const d of dots) {
      if (team2d !== 'all' && d.team !== team2d) continue
      const referee = d.role === 'referee' || d.role === 'assistant_referee' || d.team === 'autres'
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
      if (team2d !== 'all' && team !== team2d) continue
      ctx.fillStyle = teamColor(team)
      ctx.beginPath(); ctx.arc(xf.tx(x), xf.ty(y), 7, 0, 7); ctx.fill()
      if (row.k === Number(tid)) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke() }
    }
  }
  const ball = ballPos ?? row.om ?? null
  if (ball) {
    ctx.fillStyle = '#ffffff'
    ctx.beginPath(); ctx.arc(xf.tx(ball[0]), xf.ty(ball[1]), 5.5, 0, 7); ctx.fill()
    ctx.strokeStyle = '#f97316'; ctx.lineWidth = 2.5; ctx.stroke()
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
  const { state, meta, rowsAt, loadAll, loadedRows, loadedCount } =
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
  const [showSyncPanel, setShowSyncPanel] = useState(false)
  const [showDownloadMenu, setShowDownloadMenu] = useState(false)
  const [syncOffsetMs, setSyncOffsetMs] = useState(() => loadMatchSyncOffset(matchId))
  // Origine des temps de la vidéo (première image à 1,0 s sur certaines caméras) : mesurée au chargement.
  const [mediaOriginMs, setMediaOriginMs] = useState(0)
  // Temps d'analyse = temps vidéo + timeShiftMs.
  const timeShiftMs = syncOffsetMs - mediaOriginMs
  const [activeTrackId, setActiveTrackId] = useState<number | null>(null)
  const [videoError, setVideoError] = useState(false)
  const [exportState, setExportState] = useState<{ label: string; pct: number } | null>(null)
  const [exportNotice, setExportNotice] = useState<string | null>(null)
  const [heat, setHeat] = useState<HeatSelection>('AB')
  const [team2d, setTeam2d] = useState<TeamFilter>('all')
  const [changes, setChanges] = useState<Record<string, string>>({})
  const [teamMsg, setTeamMsg] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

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
      const trail: [number, number][] = []
      if (ref) {
        for (let j = 6; j >= 0; j--) {
          const p = ballAt(ref, lookupMs - j * 200)
          if (p) trail.push(p)
        }
      } else {
        for (let i = Math.max(0, k - 5); i <= k; i++) {
          if (rows[i]?.om) trail.push(rows[i].om as [number, number])
        }
        if (smoothRow?.om) trail.push(smoothRow.om)
      }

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

      if (radar.current) {
        drawRadar(radar.current, meta, smoothRow, heat, team2d, cov.groundMetrics, trail,
          ref ? positionsAt(ref, lookupMs) : null, ref ? ballAt(ref, lookupMs) : null)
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
        v.cancelVideoFrameCallback?.(vfcId)
        v.removeEventListener('seeked', onSyncEvent)
        v.removeEventListener('loadeddata', onSyncEvent)
        v.removeEventListener('pause', onSyncEvent)
      }
    }

    raf = requestAnimationFrame(tickFallback)
    return () => {
      active = false
      cancelAnimationFrame(raf)
    }
  }, [meta, rowsAt, showOut, showTracking, activeTrackId, heat, team2d, playerMode, timeShiftMs, teamLabelA, teamLabelB])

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
    setShowDownloadMenu(false)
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

  if (state === 'loading') return <p className="text-sm text-white/60">Chargement de l’analyse…</p>
  if (state === 'absent' || !meta) return <>{fallback}</>

  const cov = metaCoverage(meta)
  const live = statsAt(meta.events, meta.possession, meta.timeline.first_ms, Math.max(0, nowS * 1000 + timeShiftMs))
  const hasTeamEvents = meta.events.some((e) => e.side === 'A' || e.side === 'B')
  const showBall = cov.ballMetrics || hasTeamEvents || (cov.ball !== null && cov.ball > 0)
  const ballTag = !cov.ballMetrics && showBall ? ' (indicatif)' : ''
  const tNowMs = Math.max(0, nowS * 1000 + timeShiftMs)
  const extra = refined || meta.events.some((e) => e.type === 'corner' || e.type === 'throw_in' || e.type === 'goal_kick')
    ? extraStatsAt(countableEvents(meta, refined), officialEvents, tNowMs)
    : null
  const pending = !fullLoaded && (autoFull || fullRequested)
  const extraVal = (v: number | undefined) => (pending ? '…' : extra ? String(v ?? 0) : 'non mesurable')
  const ballSeenPct = cov.ball !== null ? Math.round(cov.ball * 100) : null
  const timelineEvents = [
    ...meta.events.map((e) => ({ ...e, derived: false })),
    ...(refined?.events ?? []).map((e) => ({ ...e, derived: true })),
  ].sort((a, b) => a.t_ms - b.t_ms)
  const distA = meta.team_stats.A?.distance_m != null ? `${(meta.team_stats.A.distance_m / 1000).toFixed(2)} km` : 'non mesurable'
  const distB = meta.team_stats.B?.distance_m != null ? `${(meta.team_stats.B.distance_m / 1000).toFixed(2)} km` : 'non mesurable'
  const topSpeed = (side: Side) => {
    const mx = meta.players.filter((p) => p.team === side && p.top_speed_kmh != null)
      .reduce((m, p) => Math.max(m, p.top_speed_kmh ?? 0), 0)
    return mx > 0 ? `${mx.toFixed(1)} km/h` : 'non mesurable'
  }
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

  const row = (label: string, a: string, b: string) => (
    <tr key={label} className="border-t border-line">
      <td className="py-1 text-white/70">{label}</td>
      <td className="py-1 text-right tabular-nums">{a}</td>
      <td className="py-1 text-right tabular-nums">{b}</td>
    </tr>
  )

  const expanded = isFullscreen || isCinema

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Analyse du match</h2>
        <Link to={`/match/${matchId}/rapport`} className="text-sm text-pitch underline underline-offset-2">
          Rapport imprimable
        </Link>
      </div>
      <QualityBanner meta={meta} canWrite={canWrite} onRequestLandmarks={onRequestLandmarks} />

      <div className="lg:grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-start lg:gap-5">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-line bg-night p-1 text-xs" role="tablist" aria-label="Mode d’affichage vidéo">
              <button
                type="button"
                role="tab"
                aria-selected={playerMode === 'wide'}
                onClick={() => setPlayerMode('wide')}
                className={`min-h-[34px] rounded-lg px-3 font-semibold transition ${
                  playerMode === 'wide' ? 'bg-pitch text-white' : 'text-white/70 hover:text-white'
                }`}
              >
                Vue terrain
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={playerMode === 'broadcast'}
                onClick={() => setPlayerMode('broadcast')}
                className={`min-h-[34px] rounded-lg px-3 font-semibold transition ${
                  playerMode === 'broadcast' ? 'bg-pitch text-white' : 'text-white/70 hover:text-white'
                }`}
              >
                Diffusion TV 16:9
              </button>
            </div>
            <button
              type="button"
              onClick={() => { void toggleExpand() }}
              className="btn-ghost min-h-[36px] px-3 py-1 text-xs"
            >
              {expanded ? 'Réduire' : 'Agrandir / Plein écran'}
            </button>
          </div>

          <div
            ref={stageRef}
            className={
              isCinema
                ? 'fixed inset-0 z-50 flex flex-col items-center justify-center bg-black p-2 sm:p-5'
                : 'relative flex flex-col items-center justify-center overflow-hidden rounded-2xl border border-line bg-black'
            }
          >
            {expanded && (
              <div className="mb-2 flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPlayerMode((m) => (m === 'wide' ? 'broadcast' : 'wide'))}
                    className="rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-xs font-semibold text-white"
                  >
                    {playerMode === 'broadcast' ? 'Passer en Vue terrain' : 'Passer en Diffusion TV 16:9'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowTracking((v) => !v)}
                    className="rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-xs text-white"
                  >
                    {showTracking ? 'Suivi IA : ON' : 'Suivi IA : OFF'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => { void toggleExpand() }}
                  className="rounded-lg bg-white/20 px-3 py-1 text-xs font-bold text-white hover:bg-white/30"
                >
                  ✕ Réduire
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
                  controls={playerMode === 'wide'}
                  disablePictureInPicture
                  playsInline
                  preload="metadata"
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onLoadedMetadata={() => {
                    if (video.current && Number.isFinite(video.current.duration)) {
                      setDurationS(video.current.duration)
                    }
                  }}
                  className={
                    playerMode === 'wide'
                      ? 'block h-full w-full object-fill'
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
                    className="block h-full w-full cursor-pointer rounded-xl bg-black"
                  />
                )}
              </div>
            ) : (
              <p className="grid aspect-video w-full place-items-center px-3 text-center text-sm text-white/70">
                {videoError ? 'Aperçu vidéo indisponible.' : 'Chargement de l’aperçu vidéo…'}
              </p>
            )}

            {src && playerMode === 'broadcast' && (
              <div className="mt-2 flex w-full max-w-6xl items-center gap-2 rounded-xl border border-white/15 bg-night/90 px-3 py-1.5 text-xs text-white">
                <button
                  type="button"
                  onClick={togglePlay}
                  className="min-h-[32px] rounded-lg bg-pitch px-2.5 font-semibold text-white"
                >
                  {isPlaying ? 'Pause' : 'Lire'}
                </button>
                <input
                  type="range"
                  aria-label="Position de lecture Diffusion TV"
                  min={0}
                  max={Math.max(1, durationS)}
                  step={0.1}
                  value={Math.min(durationS || 1, nowS)}
                  onChange={(e) => {
                    const nextS = Number(e.target.value)
                    if (video.current) video.current.currentTime = nextS
                    setNowS(Math.floor(nextS))
                  }}
                  className="h-2 flex-1 accent-pitch"
                />
                <span className="tabular-nums text-white/75">{fmtTime(nowS * 1000)} / {fmtTime(durationS * 1000)}</span>
                <button
                  type="button"
                  onClick={() => {
                    if (!video.current) return
                    video.current.muted = !video.current.muted
                    setIsMuted(video.current.muted)
                  }}
                  className="rounded-lg border border-white/15 px-2 py-1 text-[11px] text-white/80"
                >
                  {isMuted ? 'Son OFF' : 'Son ON'}
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={`btn-ghost min-h-[38px] px-3 text-xs ${showTracking ? 'border-pitch/50 text-pitch' : ''}`}
              aria-pressed={showTracking}
              onClick={() => setShowTracking((visible) => !visible)}
            >
              Suivi des joueurs {showTracking ? '✓' : ''}
            </button>
            <button
              type="button"
              className={`btn-ghost min-h-[38px] px-3 text-xs ${syncOffsetMs !== 0 ? 'border-amber-400/50 text-amber-200' : ''}`}
              onClick={() => setShowSyncPanel((v) => !v)}
            >
              Synchro {syncOffsetMs === 0 ? '0 ms' : `${syncOffsetMs > 0 ? '+' : ''}${syncOffsetMs} ms`}
            </button>
            <button
              type="button"
              className="btn-ghost min-h-[38px] px-3 text-xs"
              onClick={() => setShowDownloadMenu((v) => !v)}
            >
              Télécharger ▾
            </button>
            {showTracking && (
              <label className="flex items-center gap-1.5 text-xs text-white/70">
                <input type="checkbox" checked={showOut} onChange={(e) => setShowOut(e.target.checked)} />
                Hors match
              </label>
            )}
          </div>

          {showSyncPanel && (
            <div className="card space-y-2.5 border-amber-400/30 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white">Barre de synchronisation boîtes / vidéo</span>
                <span className="font-mono font-bold tabular-nums text-amber-200">
                  {syncOffsetMs > 0 ? `+${syncOffsetMs}` : syncOffsetMs} ms
                </span>
              </div>
              <p className="text-[11px] text-white/60">
                Réglage fin seulement : le décalage d’origine de la vidéo est corrigé automatiquement
                {mediaOriginMs > 0 ? ` (${mediaOriginMs} ms détectés sur ce fichier)` : ''}. Si l’encadrement reste en avance, glisse vers la gauche ; en retard, vers la droite. Mémorisé pour ce match.
              </p>
              <div className="flex items-center gap-2">
                <span className="text-[11px] tabular-nums text-white/50">-2,5 s</span>
                <input
                  type="range"
                  aria-label="Barre de synchronisation vidéo"
                  min={-2500}
                  max={2500}
                  step={50}
                  value={syncOffsetMs}
                  onChange={(e) => updateSyncOffset(Number(e.target.value))}
                  className="h-2 flex-1 cursor-pointer accent-amber-400"
                />
                <span className="text-[11px] tabular-nums text-white/50">+2,5 s</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[-500, -100, 0, 100, 500].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    onClick={() => updateSyncOffset(delta === 0 ? 0 : syncOffsetMs + delta)}
                    className={`min-h-[32px] rounded-lg border px-2.5 text-xs font-medium ${
                      delta === 0 && syncOffsetMs === 0
                        ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                        : 'border-line bg-night text-white/80 hover:border-white/40'
                    }`}
                  >
                    {delta === 0 ? 'Reset (0 ms)' : `${delta > 0 ? '+' : ''}${delta} ms`}
                  </button>
                ))}
              </div>
            </div>
          )}

          {showDownloadMenu && (
            <div className="card space-y-2 border-pitch/35 p-3">
              <div className="text-xs font-semibold text-white">Téléchargements & Exports</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {src && (
                  <a
                    href={src}
                    download={`sunu-match-${matchId.slice(0, 8)}.mp4`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-ghost min-h-[40px] justify-center text-xs"
                  >
                    Vidéo originale / aperçu (.mp4)
                  </a>
                )}
                <button
                  type="button"
                  disabled={!src || Boolean(exportState)}
                  onClick={() => { void startClientExport('broadcast') }}
                  className="btn-primary min-h-[40px] text-xs"
                >
                  Exporter Diffusion TV 16:9
                </button>
                <button
                  type="button"
                  disabled={!src || Boolean(exportState)}
                  onClick={() => { void startClientExport('tracked') }}
                  className="btn-ghost min-h-[40px] text-xs"
                >
                  Exporter Vidéo Suivi IA
                </button>
                <button
                  type="button"
                  onClick={() => triggerJsonDownload(meta, `sunu-match-stats-${matchId.slice(0, 8)}.json`)}
                  className="btn-ghost min-h-[40px] text-xs"
                >
                  Statistiques complètes (.json)
                </button>
              </div>
            </div>
          )}

          {exportState && (
            <div className="card space-y-2 border-pitch/40 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span>{exportState.label}… {exportState.pct} %</span>
                <button
                  type="button"
                  onClick={() => exportAbortRef.current?.abort()}
                  className="rounded border border-red-400/50 px-2 py-0.5 text-red-200"
                >
                  Annuler
                </button>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-night">
                <div className="h-full bg-pitch transition-all" style={{ width: `${exportState.pct}%` }} />
              </div>
            </div>
          )}
          {exportNotice && <p role="status" className="text-xs text-emerald-300">{exportNotice}</p>}
          {src && videoError && (
            <p role="status" className="text-sm text-alert">
              La vidéo ne répond plus. Recharge la fiche pour renouveler l’accès à l’aperçu.
            </p>
          )}
        </div>

        <div className="mt-3 space-y-3 lg:mt-0">
          <div className="card">
            <div className="flex items-center justify-between text-sm text-white/60">
              <span>En direct</span><span className="tabular-nums">{fmtTime(nowS * 1000)}</span>
            </div>
            <div className="my-1 flex justify-around text-3xl font-extrabold tabular-nums">
              <span style={{ color: teamColor('A') }}>{showBall ? live.A.goals : '—'}</span>
              <span className="text-white/30">–</span>
              <span style={{ color: teamColor('B') }}>{showBall ? live.B.goals : '—'}</span>
            </div>
            <table className="w-full text-sm">
              <thead><tr className="text-white/50"><th /><th className="text-right">A</th><th className="text-right">B</th></tr></thead>
              <tbody>
                {row(`Possession${ballTag}`, fmtValue(showBall ? live.possession.A : null, '%'), fmtValue(showBall ? live.possession.B : null, '%'))}
                {showBall
                  ? <>
                      {row(`Passes réussies${ballTag}`, String(live.A.passes), String(live.B.passes))}
                      {row(`Passes perdues${ballTag}`, String(live.A.passes_failed), String(live.B.passes_failed))}
                      {row(`Tirs${ballTag}`, String(live.A.shots + (extra?.A.shots ?? 0)), String(live.B.shots + (extra?.B.shots ?? 0)))}
                      {row(`Tirs cadrés${ballTag}`, extraVal(extra?.A.on_target), extraVal(extra?.B.on_target))}
                      {row('xG (estimation)', String(Math.round((live.A.xg + (extra?.A.xg ?? 0)) * 100) / 100), String(Math.round((live.B.xg + (extra?.B.xg ?? 0)) * 100) / 100))}
                      {row(`Corners${ballTag}`, extraVal(extra?.A.corners), extraVal(extra?.B.corners))}
                      {row(`Touches${ballTag}`, extraVal(extra?.A.throw_ins), extraVal(extra?.B.throw_ins))}
                      {row(`Sorties de but${ballTag}`, extraVal(extra?.A.goal_kicks), extraVal(extra?.B.goal_kicks))}
                      {row('Buts probables (à valider)', extraVal(extra?.A.goals_probable), extraVal(extra?.B.goals_probable))}
                    </>
                  : row('Passes, tirs et xG', 'non mesurable', 'non mesurable')}
                {row('Fautes (arbitre)', String(extra?.A.fouls ?? officialEvents.filter((e) => e.side === 'A' && (e.type === 'foul' || e.type === 'penalty') && e.t_ms <= tNowMs).length), String(extra?.B.fouls ?? officialEvents.filter((e) => e.side === 'B' && (e.type === 'foul' || e.type === 'penalty') && e.t_ms <= tNowMs).length))}
                {row('Cartons (J / R)', `${extra?.A.yellow ?? 0} / ${extra?.A.red ?? 0}`, `${extra?.B.yellow ?? 0} / ${extra?.B.red ?? 0}`)}
                {row('Distance équipe', distA, distB)}
                {row('Vitesse pointe max', topSpeed('A'), topSpeed('B'))}
              </tbody>
            </table>
            <p className="mt-1 text-[11px] text-white/45">
              Chiffres cumulés jusqu’à l’instant lu.
              {ballSeenPct !== null && ` Ballon vu sur ${ballSeenPct} % du match : une action où le ballon n’est pas vu n’est pas comptée.`}
              {' '}Fautes et cartons : saisis dans la console arbitre.
            </p>
            {!autoFull && !fullRequested && (
              <button type="button" className="btn-ghost mt-2 w-full text-xs" onClick={() => setFullRequested(true)}>
                Calculer corners, touches, tirs et vue 2D complète ({totalSlices} min de frise à télécharger)
              </button>
            )}
            {pending && <p className="mt-1 text-[11px] text-sky-300">Calcul des statistiques détaillées… {loadedCount}/{totalSlices}</p>}
          </div>

          <div className="card space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">Vue 2D</h3>
              <div className="flex flex-wrap gap-2">
                <select aria-label="Filtre joueurs 2D" className="rounded-lg bg-night px-2 py-1 text-sm" value={team2d}
                  onChange={(e) => setTeam2d(e.target.value as TeamFilter)}>
                  <option value="all">Tous (équipes + arbitres)</option>
                  <option value="A">Équipe A</option>
                  <option value="B">Équipe B</option>
                </select>
                <select aria-label="Carte de chaleur" className="rounded-lg bg-night px-2 py-1 text-sm" value={heat}
                  onChange={(e) => setHeat(e.target.value as HeatSelection)}>
                  <option value="AB">Chaleur A + B</option>
                  <option value="A">Chaleur équipe A</option>
                  <option value="B">Chaleur équipe B</option>
                  <option value="">Sans carte de chaleur</option>
                </select>
              </div>
            </div>
            <canvas ref={radar} width={900} height={560} className="w-full rounded-xl" />
            {refined && (
              <p className="text-[11px] text-white/50">
                ● joueur · ◆ arbitre · contour jaune : gardien · point pâle : joueur momentanément masqué, position estimée
                entre deux apparitions (au plus 8 s).
              </p>
            )}
            {heat && !cov.groundMetrics && (
              <div className="space-y-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-amber-200">
                <p>Carte de chaleur et vue 2D indisponibles : terrain recalé sur moins de 60 % du match.</p>
                {canWrite && onRequestLandmarks && (
                  <button
                    type="button"
                    onClick={onRequestLandmarks}
                    className="rounded-lg bg-amber-400 px-2.5 py-1 text-xs font-semibold text-black hover:brightness-110"
                  >
                    Poser 4 repères sur l’image
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="card space-y-1">
        <h3 className="font-semibold">Frise des événements</h3>
        <div className="max-h-64 overflow-auto text-sm">
          {timelineEvents.length === 0 && <p className="text-white/50">Aucun événement détecté.</p>}
          {timelineEvents.map((e, i) => (
            <button key={i} type="button" onClick={() => seek(e.t_ms)}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left hover:bg-white/5">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: e.side ? teamColor(e.side) : '#9ca3af' }} />
              <span className="tabular-nums text-white/60">{fmtTime(e.t_ms)}</span>
              <span>
                {EVENT_NAMES[e.type] ?? DERIVED_EVENT_NAMES[e.type] ?? e.type}{e.track_id !== null ? ` (#${e.track_id})` : ''}
                {e.derived && <span className="ml-1 text-[11px] text-white/45">· trajectoire du ballon</span>}
              </span>
              <span className="ml-auto rounded-full bg-white/10 px-2 text-[11px] text-white/60">
                {Math.round(e.confidence * 100)} %
              </span>
            </button>
          ))}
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
