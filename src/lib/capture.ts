/**
 * Capture vidéo sur téléphone.
 *
 * Le problème central : MediaRecorder est documenté comme instable sur iOS pour
 * les enregistrements longs (page rechargée, fichier tronqué). Filmer 90 minutes
 * d'un seul bloc dans le navigateur, c'est perdre le match.
 *
 * Deux voies, choisies automatiquement :
 *  - iOS  : capture native (<input type="file" capture>) — l'application Caméra
 *           du système enregistre de façon fiable, l'utilisateur importe ensuite.
 *  - Autres : enregistrement SEGMENTÉ. On arrête et on relance le recorder
 *           toutes les 60 secondes par défaut, ce qui produit des fichiers complets et
 *           lisibles indépendamment (contrairement aux morceaux de `timeslice`,
 *           qui ne sont pas des fichiers valides pris isolément).
 */

import { openCamera } from './cameraLens'

export type CaptureMode = 'segmented' | 'native'

export interface PlatformInfo {
  isIOS: boolean
  isAndroid: boolean
  isStandalone: boolean
  supportsMediaRecorder: boolean
  recommendedMode: CaptureMode
  reason: string
}

export function detectPlatform(): PlatformInfo {
  const ua = navigator.userAgent
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const isAndroid = /Android/.test(ua)
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  const supportsMediaRecorder =
    typeof MediaRecorder !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function'

  let recommendedMode: CaptureMode = 'segmented'
  let reason = 'Enregistrement segmenté dans l’application, upload au fil du match.'
  if (isIOS) {
    recommendedMode = 'native'
    reason =
      'Sur iPhone et iPad, l’enregistrement long dans le navigateur n’est pas fiable : on passe par l’application Caméra, puis on importe.'
  } else if (!supportsMediaRecorder) {
    recommendedMode = 'native'
    reason = 'Ce navigateur ne sait pas enregistrer : on utilise la caméra du système.'
  }
  return { isIOS, isAndroid, isStandalone, supportsMediaRecorder, recommendedMode, reason }
}

/** Choisit le meilleur conteneur disponible, du plus souhaitable au plus universel. */
export function pickMimeType(): string {
  const candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2', // lisible partout, pas de transcodage
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ]
  for (const c of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c)) return c
  }
  return ''
}

export interface SegmentPayload {
  idx: number
  blob: Blob
  startedAt: number
  durationMs: number
  mimeType: string
  final: boolean
}

export interface SegmentedRecorderOptions {
  /** Durée d'un segment. La valeur par défaut vise le plafond de l'offre Free. */
  segmentMs?: number
  videoBitsPerSecond?: number
  /** Objectif : le plus large du téléphone, ou une caméra précise. */
  camera?: { wide: boolean; cameraId?: string | null }
  onSegment: (s: SegmentPayload) => void | Promise<void>
  onError?: (e: Error) => void
  onStateChange?: (state: RecorderState) => void
}

export type RecorderState = 'idle' | 'recording' | 'rotating' | 'stopped' | 'error'

export class SegmentedRecorder {
  private stream: MediaStream | null = null
  private recorder: MediaRecorder | null = null
  private chunks: Blob[] = []
  private idx = 0
  private segmentStart = 0
  private rotateTimer: number | null = null
  private wakeLock: { release: () => Promise<void> } | null = null
  private stopping = false
  private final = false
  private pendingStop: Promise<void> = Promise.resolve()
  private pendingSave: Promise<void> = Promise.resolve()
  private readonly segmentMs: number
  private readonly opts: SegmentedRecorderOptions
  state: RecorderState = 'idle'

  constructor(opts: SegmentedRecorderOptions) {
    this.opts = opts
    const seconds = Number(import.meta.env.VITE_SEGMENT_SECONDS)
    this.segmentMs = opts.segmentMs ?? (seconds > 0 && seconds <= 2_147_483 ? seconds * 1000 : 30_000)
  }

  private setState(s: RecorderState) {
    this.state = s
    this.opts.onStateChange?.(s)
  }

  /**
   * Ouvre la caméra puis enregistre. `delayMs` est lu une fois la caméra prête : plusieurs
   * téléphones peuvent ainsi partir au même instant malgré des démarrages plus ou moins lents.
   */
  async start(opts?: { delayMs?: () => number; onReady?: (stream: MediaStream) => void }): Promise<MediaStream> {
    // L'audio sert aussi à détecter les temps forts et à synchroniser plusieurs téléphones.
    const opened = await openCamera({ audio: true, wide: this.opts.camera?.wide ?? false, cameraId: this.opts.camera?.cameraId })
    this.stream = opened.stream
    opts?.onReady?.(opened.stream)
    await this.acquireWakeLock()
    document.addEventListener('visibilitychange', this.onVisibility)
    const wait = opts?.delayMs?.() ?? 0
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
    if (!this.stopping) this.startSegment()
    return this.stream
  }

  private onVisibility = () => {
    // L'onglet passe en arrière-plan (appel entrant, écran verrouillé) :
    // on clôture proprement le segment en cours pour ne rien perdre.
    if (!document.hidden) { void this.acquireWakeLock(); return }
    if ((this.state === 'recording' || this.state === 'rotating')) void this.stop(false)
  }

  private startSegment() {
    if (!this.stream) return
    const mimeType = pickMimeType()
    try {
      this.recorder = new MediaRecorder(
        this.stream,
        mimeType
          ? { mimeType, videoBitsPerSecond: this.opts.videoBitsPerSecond ?? 4_000_000 }
          : { videoBitsPerSecond: this.opts.videoBitsPerSecond ?? 4_000_000 },
      )
    } catch (e) {
      this.setState('error')
      this.opts.onError?.(e as Error)
      return
    }
    this.chunks = []
    this.segmentStart = Date.now()
    // Heure de la première image, plus juste que celle de la demande d'enregistrement.
    this.recorder.onstart = () => { this.segmentStart = Date.now() }
    this.recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) this.chunks.push(ev.data)
    }
    this.recorder.onerror = (ev) => {
      this.setState('error')
      this.opts.onError?.(new Error(`MediaRecorder: ${(ev as unknown as { error?: Error }).error?.message ?? 'erreur'}`))
    }
    const recorder = this.recorder
    let segmentClosed!: () => void
    this.pendingStop = new Promise((resolve) => { segmentClosed = resolve })
    recorder.onstop = () => {
      const blob = new Blob(this.chunks, { type: this.recorder?.mimeType || mimeType || 'video/webm' })
      const durationMs = Date.now() - this.segmentStart
      if (blob.size > 0) {
        const segment: SegmentPayload = {
          idx: this.idx++,
          blob,
          startedAt: this.segmentStart,
          durationMs,
          mimeType: blob.type,
          final: this.final,
        }
        this.pendingSave = this.pendingSave
          .then(() => this.opts.onSegment(segment))
          .catch((error: Error) => { this.opts.onError?.(error) })
      }
      this.chunks = []
      if (!this.stopping) this.startSegment()
      segmentClosed()
    }
    this.recorder.start()
    this.setState('recording')
    this.rotateTimer = window.setTimeout(() => this.rotate(), this.segmentMs)
  }

  /** Clôture le segment courant et en ouvre un nouveau, sans perdre une image utile. */
  rotate() {
    if (this.rotateTimer) {
      clearTimeout(this.rotateTimer)
      this.rotateTimer = null
    }
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.setState('rotating')
      this.recorder.stop() // onstop relance automatiquement le segment suivant
    }
  }

  /** Ferme le fichier en cours et rend la caméra au système. */
  async stop(final = true) {
    this.stopping = true
    this.final = this.final || final
    if (this.rotateTimer) clearTimeout(this.rotateTimer)
    document.removeEventListener('visibilitychange', this.onVisibility)
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop()
    this.stream?.getTracks().forEach((t) => t.stop())
    await this.pendingStop
    await this.pendingSave
    await this.releaseWakeLock()
    this.setState('stopped')
  }

  private async acquireWakeLock() {
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> }
      }
      if (nav.wakeLock) this.wakeLock = await nav.wakeLock.request('screen')
    } catch {
      // Pas de wakeLock : on prévient l'utilisateur dans l'interface, on ne bloque pas.
    }
  }

  private async releaseWakeLock() {
    try {
      await this.wakeLock?.release()
    } catch {
      /* sans conséquence */
    }
    this.wakeLock = null
  }
}
