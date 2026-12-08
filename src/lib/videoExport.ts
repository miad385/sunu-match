import { teamColor, type AnalysisMeta, type Side, type TimelineRow } from './analysis'
import type { BallPx } from './ballTrack'

export interface BroadcastPoint {
  x: number
  y: number
}

export interface BroadcastCrop {
  sx: number
  sy: number
  sw: number
  sh: number
  center: BroadcastPoint
}

const SYNC_MIN_MS = -2500
const SYNC_MAX_MS = 2500
// v2 (Lot 5D) : l'origine des temps de la vidéo est désormais corrigée automatiquement ;
// les anciens réglages manuels (qui la compensaient) sont ignorés.
const SYNC_STORAGE_PREFIX = 'sunu.syncOffset.v2.'

/** Borne le décalage de synchronisation boîtes/vidéo entre -2500 ms et +2500 ms. */
export function clampSyncOffsetMs(ms: number): number {
  if (!Number.isFinite(ms)) return 0
  return Math.max(SYNC_MIN_MS, Math.min(SYNC_MAX_MS, Math.round(ms)))
}

/** Charge le décalage de synchro mémorisé localement pour un match. */
export function loadMatchSyncOffset(matchId: string): number {
  try {
    const raw = window.localStorage.getItem(`${SYNC_STORAGE_PREFIX}${matchId}`)
    if (!raw) return 0
    return clampSyncOffsetMs(Number(raw))
  } catch {
    return 0
  }
}

/** Sauvegarde localement le décalage de synchro d'un match. */
export function saveMatchSyncOffset(matchId: string, ms: number): void {
  try {
    const clamped = clampSyncOffsetMs(ms)
    if (clamped === 0) window.localStorage.removeItem(`${SYNC_STORAGE_PREFIX}${matchId}`)
    else window.localStorage.setItem(`${SYNC_STORAGE_PREFIX}${matchId}`, String(clamped))
  } catch {
    // Stockage local indisponible (navigation privée stricte).
  }
}

/**
 * Sélectionne une cible moyenne pondérée autour de l'instant courant sur la frise
 * pour absorber les faux positifs ponctuels et anticiper les transitions de jeu.
 */
export function selectLookaheadTarget(opts: {
  rows: TimelineRow[]
  tMs: number
  srcW: number
  srcH: number
  prevCenter?: BroadcastPoint | null
}): BroadcastPoint {
  const ballPts: Array<{ x: number; y: number; w: number }> = []
  const playerPts: Array<{ x: number; y: number; w: number }> = []

  for (const r of opts.rows) {
    const dt = r.t - opts.tMs
    if (dt < -700 || dt > 1200) continue
    // Fenêtre gaussienne centrée légèrement en avance (+250 ms) pour un cadrage TV naturel.
    const w = Math.exp(-Math.pow((dt - 250) / 700, 2))
    if (r.o && r.o.length >= 4) {
      ballPts.push({ x: (r.o[0] + r.o[2]) / 2, y: (r.o[1] + r.o[3]) / 2, w })
    }
    if (r.b && r.b.length > 0) {
      const active = r.b.filter((box) => box[5] !== 'hors')
      const pool = active.length > 0 ? active : r.b
      const xs = pool.map((b) => (b[1] + b[3]) / 2).sort((a, b) => a - b)
      const ys = pool.map((b) => (b[2] + b[4]) / 2).sort((a, b) => a - b)
      playerPts.push({ x: xs[Math.floor(xs.length / 2)], y: ys[Math.floor(ys.length / 2)], w })
    }
  }

  if (ballPts.length >= 2) {
    const xs = ballPts.map((p) => p.x).sort((a, b) => a - b)
    const ys = ballPts.map((p) => p.y).sort((a, b) => a - b)
    const medX = xs[Math.floor(xs.length / 2)]
    const medY = ys[Math.floor(ys.length / 2)]
    const maxJump = opts.srcW * 0.22
    const clean = ballPts.filter((p) => Math.hypot(p.x - medX, p.y - medY) <= maxJump)
    const used = clean.length > 0 ? clean : ballPts
    const sumW = used.reduce((acc, p) => acc + p.w, 0) || 1
    return {
      x: used.reduce((acc, p) => acc + p.x * p.w, 0) / sumW,
      y: used.reduce((acc, p) => acc + p.y * p.w, 0) / sumW,
    }
  }

  if (ballPts.length === 1) {
    const only = ballPts[0]
    if (!opts.prevCenter || Math.hypot(only.x - opts.prevCenter.x, only.y - opts.prevCenter.y) <= opts.srcW * 0.25) {
      return { x: only.x, y: only.y }
    }
  }

  if (playerPts.length > 0) {
    const sumW = playerPts.reduce((acc, p) => acc + p.w, 0) || 1
    return {
      x: playerPts.reduce((acc, p) => acc + p.x * p.w, 0) / sumW,
      y: playerPts.reduce((acc, p) => acc + p.y * p.w, 0) / sumW,
    }
  }

  return opts.prevCenter ?? { x: opts.srcW / 2, y: opts.srcH / 2 }
}

/** Taille de la fenêtre TV dans l'image source (cadrage large et stable, ratio de sortie). */
export function broadcastCropSize(srcW: number, srcH: number, outW = 1280, outH = 720): { cropW: number; cropH: number } {
  const targetRatio = outW / Math.max(1, outH)
  let cropH = Math.min(srcH, Math.max(180, srcH * (srcW >= 2 * srcH ? 0.96 : 0.84)))
  const cropW = Math.min(srcW, cropH * targetRatio)
  cropH = Math.min(srcH, cropW / targetRatio)
  return { cropW, cropH }
}

/**
 * Calcule la fenêtre de recadrage TV 16:9 (Follow-Cam IA) avec zone morte centrale,
 * lissage temporel indépendant des FPS et limitation de vitesse panoramique.
 */
export function computeBroadcastCrop(opts: {
  srcW: number
  srcH: number
  outW?: number
  outH?: number
  row: TimelineRow | null
  targetOverride?: BroadcastPoint | null
  prevCenter?: BroadcastPoint | null
  dtSec?: number
  smoothing?: number
  /** Centre imposé (chemin de caméra « réalisateur ») : pas de zone morte ni de lissage ici. */
  fixedCenter?: BroadcastPoint | null
}): BroadcastCrop {
  const srcW = Math.max(1, opts.srcW)
  const srcH = Math.max(1, opts.srcH)
  const outW = opts.outW ?? 1280
  const outH = opts.outH ?? 720

  const { cropW, cropH } = broadcastCropSize(srcW, srcH, outW, outH)

  if (opts.fixedCenter) {
    const sx = Math.max(0, Math.min(srcW - cropW, opts.fixedCenter.x - cropW / 2))
    const sy = Math.max(0, Math.min(srcH - cropH, opts.fixedCenter.y - cropH / 2))
    return { sx, sy, sw: cropW, sh: cropH, center: { x: sx + cropW / 2, y: sy + cropH / 2 } }
  }

  let targetX = opts.prevCenter?.x ?? srcW / 2
  let targetY = opts.prevCenter?.y ?? srcH / 2

  if (opts.targetOverride) {
    targetX = opts.targetOverride.x
    targetY = opts.targetOverride.y
  } else if (opts.row?.o && opts.row.o.length >= 4) {
    targetX = (opts.row.o[0] + opts.row.o[2]) / 2
    targetY = (opts.row.o[1] + opts.row.o[3]) / 2
  } else if (opts.row?.b && opts.row.b.length > 0) {
    const active = opts.row.b.filter((box) => box[5] !== 'hors')
    const pool = active.length > 0 ? active : opts.row.b
    const xs = pool.map((b) => (b[1] + b[3]) / 2).sort((a, b) => a - b)
    const ys = pool.map((b) => (b[2] + b[4]) / 2).sort((a, b) => a - b)
    targetX = xs[Math.floor(xs.length / 2)]
    targetY = ys[Math.floor(ys.length / 2)]
  }

  let desiredX = targetX
  let desiredY = targetY
  if (opts.prevCenter) {
    // Zone morte : tant que l'action reste au cœur du cadre TV, la caméra reste fixe et nette.
    const dzX = cropW * 0.14
    const dzY = cropH * 0.16
    const dx = targetX - opts.prevCenter.x
    const dy = targetY - opts.prevCenter.y
    desiredX = Math.abs(dx) <= dzX ? opts.prevCenter.x : targetX - Math.sign(dx) * dzX
    desiredY = Math.abs(dy) <= dzY ? opts.prevCenter.y : targetY - Math.sign(dy) * dzY
  }

  const dtSec = Math.max(0.008, Math.min(0.25, opts.dtSec ?? 1 / 30))
  const alpha =
    opts.smoothing !== undefined
      ? Math.max(0.02, Math.min(1, opts.smoothing))
      : 1 - Math.exp(-dtSec / 1.15)

  let cx = opts.prevCenter ? opts.prevCenter.x + alpha * (desiredX - opts.prevCenter.x) : desiredX
  let cy = opts.prevCenter ? opts.prevCenter.y + alpha * (desiredY - opts.prevCenter.y) : desiredY

  // Plafond de vitesse de déplacement horizontal pour éviter le flou et les coups d'accélération.
  if (opts.prevCenter && opts.smoothing === undefined) {
    const maxStepX = srcW * 0.24 * dtSec
    const maxStepY = srcH * 0.18 * dtSec
    const stepX = cx - opts.prevCenter.x
    const stepY = cy - opts.prevCenter.y
    if (Math.abs(stepX) > maxStepX) cx = opts.prevCenter.x + Math.sign(stepX) * maxStepX
    if (Math.abs(stepY) > maxStepY) cy = opts.prevCenter.y + Math.sign(stepY) * maxStepY
  }

  const sx = Math.max(0, Math.min(srcW - cropW, cx - cropW / 2))
  const sy = Math.max(0, Math.min(srcH - cropH, cy - cropH / 2))

  return {
    sx,
    sy,
    sw: cropW,
    sh: cropH,
    center: { x: cx, y: cy },
  }
}

/** Dessine les boîtes joueurs (#ID) et le ballon en tenant compte du recadrage courant. */
export function drawVideoOverlayBoxes(
  ctx: CanvasRenderingContext2D,
  meta: AnalysisMeta,
  row: TimelineRow | null,
  opts: {
    showOut: boolean
    highlightTrackId?: number | null
    crop?: { sx: number; sy: number; sw: number; sh: number } | null
    canvasWidth: number
    canvasHeight: number
    /** Ballon nettoyé (Lot 5D) : null = pas de ballon fiable ; absent = détection brute. */
    ball?: BallPx | null
  },
): void {
  if (!row) return
  const srcW = Math.max(1, meta.meta.width)
  const srcH = Math.max(1, meta.meta.height)
  const crop = opts.crop ?? { sx: 0, sy: 0, sw: srcW, sh: srcH }
  const scaleX = opts.canvasWidth / Math.max(1, crop.sw)
  const scaleY = opts.canvasHeight / Math.max(1, crop.sh)
  const strokeScale = Math.max(1, opts.canvasWidth / 720)

  for (const [tid, x1, y1, x2, y2, label] of row.b ?? []) {
    const isHighlight = opts.highlightTrackId === tid
    if (label === 'hors' && !opts.showOut && !isHighlight) continue

    const dx1 = (x1 - crop.sx) * scaleX
    const dy1 = (y1 - crop.sy) * scaleY
    const dw = (x2 - x1) * scaleX
    const dh = (y2 - y1) * scaleY
    if (dx1 + dw < 0 || dx1 > opts.canvasWidth || dy1 + dh < 0 || dy1 > opts.canvasHeight) continue

    // Gardien au maillot différent (rangé d'abord avec les arbitres) : couleur de son équipe.
    const info = meta.teams[String(tid)]
    const shown = info?.role === 'goalkeeper' && (info.team === 'A' || info.team === 'B') ? info.team : label
    const color = isHighlight ? '#facc15' : teamColor(shown)
    ctx.save()
    if (!row.c && !isHighlight) ctx.setLineDash([6 * strokeScale, 4 * strokeScale])
    ctx.strokeStyle = color
    ctx.lineWidth = (isHighlight ? 3.2 : label === 'hors' ? 1 : row.c ? 2.1 : 1.5) * strokeScale
    ctx.strokeRect(dx1, dy1, dw, dh)
    ctx.restore()

    if (label !== 'hors' || isHighlight) {
      ctx.fillStyle = color
      ctx.font = `bold ${Math.round((isHighlight ? 14 : 12) * strokeScale)}px system-ui, sans-serif`
      const role = meta.teams[String(tid)]?.role
      const suffix =
        role === 'goalkeeper'
          ? ' GB'
          : role === 'assistant_referee'
            ? ' ADT'
            : role === 'referee' || (!role && shown === 'autres')
              ? ' ARB'
              : ''
      const text = `#${tid}${suffix}`
      ctx.fillText(text, dx1, Math.max(14 * strokeScale, dy1 - 4 * strokeScale))
    }
  }

  const ball: BallPx | null = opts.ball !== undefined
    ? opts.ball
    : row.o ? { x: (row.o[0] + row.o[2]) / 2, y: (row.o[1] + row.o[3]) / 2, interp: false } : null
  if (ball) {
    const bx = (ball.x - crop.sx) * scaleX
    const by = (ball.y - crop.sy) * scaleY
    if (bx >= -20 && bx <= opts.canvasWidth + 20 && by >= -20 && by <= opts.canvasHeight + 20) {
      ctx.save()
      ctx.strokeStyle = '#f97316'
      ctx.lineWidth = 2.8 * strokeScale
      // Pointillés : position estimée entre deux détections.
      if (ball.interp) ctx.setLineDash([4 * strokeScale, 3 * strokeScale])
      ctx.beginPath()
      ctx.arc(bx, by, 8 * strokeScale, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }
  }
}

export interface BroadcastHudInfo {
  teamLabelA: string
  teamLabelB: string
  scoreA: number | null
  scoreB: number | null
  timeLabel: string
}

/** Incruste un bandeau score TV discret en haut à gauche du mode Diffusion. */
export function drawBroadcastHud(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  info: BroadcastHudInfo,
): void {
  const s = Math.max(0.75, canvasWidth / 1280)
  const padX = Math.round(16 * s)
  const padY = Math.round(14 * s)
  const h = Math.round(38 * s)
  const w = Math.round(Math.min(canvasWidth - padX * 2, 460 * s))

  ctx.save()
  ctx.fillStyle = 'rgba(7, 15, 11, 0.82)'
  ctx.beginPath()
  ctx.roundRect(padX, padY, w, h, 10 * s)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,0.16)'
  ctx.lineWidth = 1
  ctx.stroke()

  ctx.textBaseline = 'middle'
  const midY = padY + h / 2
  const scoreText =
    info.scoreA !== null && info.scoreB !== null ? `${info.scoreA} – ${info.scoreB}` : 'LIVE'

  ctx.font = `700 ${Math.round(13 * s)}px system-ui, sans-serif`
  ctx.fillStyle = teamColor('A' as Side)
  ctx.textAlign = 'left'
  ctx.fillText(info.teamLabelA.slice(0, 12), padX + 12 * s, midY)

  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'center'
  ctx.fillText(scoreText, padX + w * 0.45, midY)

  ctx.fillStyle = teamColor('B' as Side)
  ctx.textAlign = 'right'
  ctx.fillText(info.teamLabelB.slice(0, 12), padX + w - 68 * s, midY)

  ctx.fillStyle = 'rgba(255,255,255,0.65)'
  ctx.font = `600 ${Math.round(12 * s)}px ui-monospace, monospace`
  ctx.fillText(info.timeLabel, padX + w - 12 * s, midY)
  ctx.restore()
}

/** Détecte le meilleur conteneur MediaRecorder pris en charge par le navigateur. */
export function pickSupportedRecorderMime(): { mime: string; ext: string } | null {
  if (typeof MediaRecorder === 'undefined') return null
  const candidates: Array<{ mime: string; ext: string }> = [
    { mime: 'video/mp4;codecs=avc1', ext: 'mp4' },
    { mime: 'video/webm;codecs=vp9', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ]
  for (const cand of candidates) {
    if (typeof MediaRecorder.isTypeSupported !== 'function' || MediaRecorder.isTypeSupported(cand.mime)) {
      return cand
    }
  }
  return null
}

/** Déclenche le téléchargement d'un Blob généré localement. */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Exporte un objet JSON (statistiques, événements) sans solliciter le serveur. */
export function triggerJsonDownload(payload: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  triggerBlobDownload(blob, filename)
}
