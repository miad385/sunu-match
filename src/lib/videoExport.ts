import { teamColor, type AnalysisMeta, type Side, type TimelineRow } from './analysis'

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

const SYNC_MIN_MS = -800
const SYNC_MAX_MS = 800
const SYNC_STORAGE_PREFIX = 'sunu.syncOffset.'

/** Borne le décalage de synchronisation boîtes/vidéo entre -800 ms et +800 ms. */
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
 * Calcule la fenêtre de recadrage TV 16:9 (Follow-Cam IA) centrée sur le ballon
 * avec repli lissé sur la médiane des joueurs actifs en l'absence de ballon.
 */
export function computeBroadcastCrop(opts: {
  srcW: number
  srcH: number
  outW?: number
  outH?: number
  row: TimelineRow | null
  prevCenter?: BroadcastPoint | null
  smoothing?: number
}): BroadcastCrop {
  const srcW = Math.max(1, opts.srcW)
  const srcH = Math.max(1, opts.srcH)
  const outW = opts.outW ?? 1280
  const outH = opts.outH ?? 720
  const targetRatio = outW / Math.max(1, outH)

  let cropH = Math.min(srcH, Math.max(180, srcH * (srcW >= 2 * srcH ? 0.92 : 0.72)))
  const cropW = Math.min(srcW, cropH * targetRatio)
  cropH = Math.min(srcH, cropW / targetRatio)

  let targetX = opts.prevCenter?.x ?? srcW / 2
  let targetY = opts.prevCenter?.y ?? srcH / 2

  if (opts.row?.o && opts.row.o.length >= 4) {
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

  const alpha = Math.max(0.02, Math.min(1, opts.smoothing ?? 0.14))
  const cx = opts.prevCenter ? opts.prevCenter.x + alpha * (targetX - opts.prevCenter.x) : targetX
  const cy = opts.prevCenter ? opts.prevCenter.y + alpha * (targetY - opts.prevCenter.y) : targetY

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

    const color = isHighlight ? '#facc15' : teamColor(label)
    ctx.save()
    if (!row.c && !isHighlight) ctx.setLineDash([6 * strokeScale, 4 * strokeScale])
    ctx.strokeStyle = color
    ctx.lineWidth = (isHighlight ? 3.2 : label === 'hors' ? 1 : row.c ? 2.1 : 1.5) * strokeScale
    ctx.strokeRect(dx1, dy1, dw, dh)
    ctx.restore()

    if (label !== 'hors' || isHighlight) {
      ctx.fillStyle = color
      ctx.font = `bold ${Math.round((isHighlight ? 14 : 12) * strokeScale)}px system-ui, sans-serif`
      const text = label === 'autres' ? `#${tid} ARB` : `#${tid}`
      ctx.fillText(text, dx1, Math.max(14 * strokeScale, dy1 - 4 * strokeScale))
    }
  }

  if (row.o) {
    const [a, b, c, d] = row.o
    const bx = (((a + c) / 2) - crop.sx) * scaleX
    const by = (((b + d) / 2) - crop.sy) * scaleY
    if (bx >= -20 && bx <= opts.canvasWidth + 20 && by >= -20 && by <= opts.canvasHeight + 20) {
      ctx.strokeStyle = '#f97316'
      ctx.lineWidth = 2.8 * strokeScale
      ctx.beginPath()
      ctx.arc(bx, by, 8 * strokeScale, 0, Math.PI * 2)
      ctx.stroke()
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
