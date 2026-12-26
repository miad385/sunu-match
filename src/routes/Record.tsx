import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Camera, Check, Circle, Smartphone, Upload, Wifi } from 'lucide-react'
import { FramingAssistant, FramingOverlay } from '../components/capture/FramingAssistant'
import { SyncSignal } from '../components/capture/SyncSignal'
import { PhoneLink } from '../components/capture/PhoneLink'
import { LensPicker } from '../components/capture/LensPicker'
import { ReadyCheck } from '../components/capture/ReadyCheck'
import { CaptureProfileQuestion } from '../components/CaptureProfileQuestion'
import { PageHeader } from '../components/PageHeader'
import { SegmentedRecorder, detectPlatform, type RecorderState } from '../lib/capture'
import { openCamera, saveCamera, type OpenedCamera } from '../lib/cameraLens'
import { slotLabel, slotName, slotsOf, type PhoneCount } from '../lib/captureSlots'
import { captureSensors } from '../lib/captureSensors'
import { readDraft, syncQueuedMatch } from '../lib/fieldDraft'
import { currentCapture, saveCapture, type LocalCapture } from '../lib/localCapture'
import { startDelay, type ClockSample } from '../lib/phoneClock'
import type { CaptureProfile } from '../lib/pitchPolygon'
import { supabase } from '../lib/supabase'
import { enqueueEnd, enqueueSegment, listQueue, processQueue, type QueueItem } from '../lib/upload'
import { r2UploadEnabled } from '../lib/upload-limit'
import { canUpload, connection, isCameraApk, readUploadMode, setUploadMode, type UploadMode } from '../lib/uploadPolicy'
import { useApp } from '../store'

/** Formate une taille de fichier en octets en chaîne lisible en français. */
export function formatBytesFr(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Ko'
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2).replace('.', ',')} Go`
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`
  return `${Math.max(1, Math.round(bytes / 1024))} Ko`
}

export interface PickedVideoState {
  name: string
  sizeText: string
  stage: 'reading' | 'queuing' | 'uploading' | 'done' | 'error'
  detail?: string
}

type WizardStep = 1 | 2 | 3 | 4

const modeLabels: Record<UploadMode, string> = {
  wifi: 'Wi-Fi uniquement (recommandé)',
  mobile: 'Wi-Fi et données mobiles',
  manual: 'Envoi manuel',
}

/** Schéma simple vu de derrière le mât pour placer chaque téléphone sans erreur. */
function RigDiagram({ phones, slot }: { phones: Exclude<PhoneCount, 1>; slot: number }) {
  return (
    <div className="rounded-2xl border border-line bg-night/70 p-3 text-center">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink/55">
        Vue de derrière le trépied → face au terrain
      </p>
      <div className="mx-auto max-w-xs rounded-xl border border-pitch/40 bg-pitch/15 px-3 py-4 text-xs font-medium text-ok">
        TERRAIN DE FOOTBALL
      </div>
      <div className={`mx-auto mt-3 grid max-w-xs gap-2 ${phones === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {slotsOf(phones).map((n) => {
          const active = slot === n
          return (
            <div
              key={n}
              className={`rounded-xl border px-2 py-2 text-xs font-semibold ${
                active ? 'border-pitch bg-pitch text-white' : 'border-line bg-card text-ink/70'
              }`}
            >
              {slotName(phones, n)}
              {n === 1 && <span className="block text-[10px] opacity-85">Pilote</span>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Assistant Step-by-Step de captation (1, 2 ou 3 téléphones) et d'import vidéo R2. */
export default function Record() {
  const { id: matchId = '' } = useParams<{ id: string }>()
  const [params] = useSearchParams()
  const isDemoLimit = params.get('demo') === '5m' || params.get('demo') === '60s'
  const { session, offlineOwnerId } = useApp()
  const owner = session?.user.id ?? offlineOwnerId ?? ''
  const [platform] = useState(detectPlatform)
  const draft = readDraft(matchId, owner)
  const [capture, setCapture] = useState(() => currentCapture(matchId, owner))
  const current = useRef(capture)
  const videoRef = useRef<HTMLVideoElement>(null)
  const recorderRef = useRef<SegmentedRecorder | null>(null)
  const sensors = useRef<ReturnType<typeof captureSensors> | null>(null)

  const initialPhones: PhoneCount = (() => {
    const q = Number(params.get('phones'))
    if (q === 2 || q === 3) return q
    if (draft?.phones === 2 || draft?.phones === 3) return draft.phones
    if (draft?.camera === 'multi_cam' || draft?.source === 'panoramic') return 2
    return 1
  })()

  const [phones, setPhones] = useState<PhoneCount>(initialPhones)
  const [slot, setSlot] = useState<number>(initialPhones > 1 ? 0 : 1)
  const [viewMode, setViewMode] = useState<'import' | 'live'>(() => {
    if (isCameraApk()) return 'live'
    const wantsLive = !draft?.source || draft.source === 'phone_upload' || draft.source === 'panoramic' || draft.camera === 'multi_cam' || initialPhones > 1
    return wantsLive && platform.recommendedMode === 'segmented' ? 'live' : 'import'
  })
  const [step, setStep] = useState<WizardStep>(() => {
    if (capture && !capture.finished && capture.nextIdx > 0) return 4
    if (capture?.finished) return 4
    return 1
  })

  const [state, setState] = useState<RecorderState>('idle')
  const [error, setError] = useState('')
  const [mode, setMode] = useState(readUploadMode)
  const [working, setWorking] = useState(false)
  const [useSensors, setUseSensors] = useState(false)
  const [half, setHalf] = useState(1)
  const [score, setScore] = useState({ a: 0, b: 0 })
  const [elapsed, setElapsed] = useState(() => Math.floor((capture?.durationMs ?? 0) / 1000))
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [progress, setProgress] = useState<number | null>(null)
  const [pickedFile, setPickedFile] = useState<PickedVideoState | null>(null)
  const clock = useRef<ClockSample | null>(null)
  const [camera, setCamera] = useState<OpenedCamera | null>(null)
  const cameraId = useRef<string | null>(null)
  const [aboutToStart, setAboutToStart] = useState(false)
  const [iosTrial, setIosTrial] = useState(false)
  const previewStream = useRef<MediaStream | null>(null)
  /** Flux en cours d’enregistrement, à rebrancher quand l’écran de captation remplace l’aperçu. */
  const liveStream = useRef<MediaStream | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [viewFiles, setViewFiles] = useState<Record<string, string>>({})
  const [online, setOnline] = useState(navigator.onLine)
  const [sharing, setSharing] = useState<{ code: string; url: string; qr: string } | null>(null)

  const refresh = useCallback(async () => {
    try {
      const items = await listQueue()
      setQueue(items.filter((i) => i.matchId === matchId && (!i.ownerId || i.ownerId === owner)))
    } catch {
      setError('La file locale est indisponible dans ce navigateur.')
    }
  }, [matchId, owner])

  useEffect(() => {
    if (online && owner) void syncQueuedMatch(matchId, owner).catch(() => undefined)
  }, [matchId, owner, online])

  useEffect(() => {
    const onProgress = (ev: Event) => {
      const detail = (ev as CustomEvent<{ matchId?: string; percent?: number }>).detail
      if (detail?.matchId === matchId && typeof detail.percent === 'number') {
        setProgress(detail.percent >= 100 ? null : detail.percent)
      }
    }
    window.addEventListener('sunu-upload-progress', onProgress)
    return () => window.removeEventListener('sunu-upload-progress', onProgress)
  }, [matchId])

  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => {
      void refresh()
      setOnline(navigator.onLine)
      if (state === 'recording') setElapsed((n) => n + 1)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [refresh, state])

  // L’écran de captation a son propre lecteur : on lui rend l’image, sinon il reste noir.
  useEffect(() => {
    const video = videoRef.current
    const stream = liveStream.current
    if (state !== 'recording' || !video || !stream || video.srcObject === stream) return
    video.srcObject = stream
    void video.play().catch(() => undefined)
  }, [state])

  // Empêche la mise en veille pendant le cadrage, la captation ou l’envoi Wi-Fi.
  useEffect(() => {
    const needWakeLock = previewing || state === 'recording' || state === 'rotating' || queue.some((q) => q.status === 'uploading')
    if (!needWakeLock) return
    const navWake = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock
    if (!navWake) return
    let sentinel: { release: () => Promise<void> } | null = null
    let cancelled = false
    const acquire = () => {
      void navWake.request('screen').then((s) => {
        if (cancelled) void s.release().catch(() => undefined)
        else sentinel = s
      }).catch(() => undefined)
    }
    acquire()
    const onVis = () => { if (document.visibilityState === 'visible') acquire() }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVis)
      void sentinel?.release().catch(() => undefined)
    }
  }, [previewing, state, queue])

  // Déclenche automatiquement l’envoi dès que le téléphone retrouve le Wi-Fi après le match.
  useEffect(() => {
    const maybeFlush = () => {
      setOnline(navigator.onLine)
      if (canUpload() && owner) {
        void syncQueuedMatch(matchId, owner).catch(() => undefined)
        void processQueue({ matchId, onProgress: ({ percent }) => setProgress(percent) })
          .catch(() => undefined)
          .finally(() => { setProgress(null); void refresh() })
      }
    }
    window.addEventListener('online', maybeFlush)
    const conn = connection()
    conn?.addEventListener?.('change', maybeFlush)
    return () => {
      window.removeEventListener('online', maybeFlush)
      conn?.removeEventListener?.('change', maybeFlush)
    }
  }, [matchId, owner, refresh])

  useEffect(() => {
    return () => {
      void recorderRef.current?.stop(false)
      sensors.current?.stop()
      previewStream.current?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  function remember(value: LocalCapture) {
    saveCapture(value)
    current.current = value
    setCapture(value)
  }

  function sharedClock(): ClockSample | null {
    return phones > 1 && slot === 1 ? { offset: 0, rtt: 0 } : clock.current
  }

  function blank(source: LocalCapture['source']): LocalCapture {
    return {
      id: crypto.randomUUID(), ownerId: owner, matchId, source, position: draft?.position ?? 'unknown',
      camera: draft?.camera ?? 'unknown', createdAt: Date.now(), nextIdx: 0, durationMs: 0, finished: false,
      ...(source === 'phone_app' && phones > 1 ? {
        deviceLabel: slotLabel(phones, slot, sharedClock() !== null), camera: 'fixed_wide' as const,
        clockOffset: sharedClock()?.offset,
      } : {}),
    }
  }

  /** Ouvre l’aperçu de la caméra arrière sans démarrer l’enregistrement. */
  async function startPreview() {
    setError('')
    try {
      previewStream.current?.getTracks().forEach((t) => t.stop())
      const opened = await openCamera({ audio: false, wide: phones > 1, cameraId: cameraId.current })
      setCamera(opened)
      previewStream.current = opened.stream
      if (videoRef.current) {
        videoRef.current.srcObject = opened.stream
        await videoRef.current.play().catch(() => undefined)
      }
      setPreviewing(true)
    } catch (err) {
      setError(`Caméra indisponible : ${(err as Error).message}`)
    }
  }

  function stopPreview() {
    previewStream.current?.getTracks().forEach((t) => t.stop())
    previewStream.current = null
    setPreviewing(false)
  }

  async function saveVideoPart(details: LocalCapture, blob: Blob, startedAt: number, durationMs: number, ext: string) {
    const idx = details.nextIdx
    await enqueueSegment({
      id: `${details.id}-${idx}`, ownerId: owner, matchId, recordingId: details.id, idx,
      bucket: 'segments', mimeType: blob.type.split(';')[0] || 'video/mp4',
      path: `${matchId}/${details.id}/${String(idx).padStart(4, '0')}.${ext}`,
      bytes: blob.size, startedAt, durationMs, blob,
    })
    remember({ ...details, nextIdx: idx + 1, durationMs: details.durationMs + durationMs })
    void processQueue().catch(() => undefined)
    void refresh()
  }

  async function chooseCamera(id: string) {
    cameraId.current = id
    saveCamera(id)
    await startPreview()
  }

  /** Démarre la captation (seul ou synchronisé à `at` avec les autres téléphones). */
  async function start(at?: number) {
    if (!owner || working) return
    setWorking(true)
    setError('')
    try {
      void navigator.storage?.persist?.().catch(() => undefined)
      stopPreview()
      if (useSensors && !sensors.current) {
        sensors.current = captureSensors(window, (window as Window & {
          DeviceOrientationEvent?: { requestPermission?: () => Promise<string> }
        }).DeviceOrientationEvent)
      }
      const prior = current.current
      const details = prior && !prior.finished && prior.source === 'phone_app' ? prior : blank('phone_app')
      const local = await listQueue(details.id)
      const next = Math.max(details.nextIdx, ...local.filter((q) => !q.kind).map((q) => q.idx + 1))
      remember({ ...details, nextIdx: next })
      setElapsed(Math.floor(details.durationMs / 1000))
      const recorder = new SegmentedRecorder({
        camera: { wide: phones > 1, cameraId: cameraId.current },
        videoBitsPerSecond: phones > 1 ? 6_000_000 : undefined,
        onStateChange: (nextState) => {
          setState(nextState)
          if (nextState !== 'recording') return
          // Pas avant : quitter l’étape 3 plus tôt couperait la liaison pendant le compte à rebours.
          setStep(4)
          sensors.current?.start()
        },
        onError: (err) => {
          setError(`${err.message} Les segments déjà enregistrés sont conservés.`)
          void recorderRef.current?.stop(false)
        },
        onSegment: async (part) => {
          const ext = part.mimeType.startsWith('video/mp4') ? 'mp4' : 'webm'
          const active = current.current
          const shift = active?.deviceLabel?.endsWith(':sync') ? sharedClock()?.offset ?? active.clockOffset ?? 0 : 0
          if (active?.id === details.id) await saveVideoPart(active, part.blob, Math.round(part.startedAt + shift), part.durationMs, ext)
        },
      })
      recorderRef.current = recorder
      await recorder.start({
        onReady: (stream) => {
          liveStream.current = stream
          if (videoRef.current) {
            videoRef.current.srcObject = stream
            void videoRef.current.play().catch(() => undefined)
          }
        },
        delayMs: () => {
          const wait = at === undefined ? 0 : startDelay(at, sharedClock())
          if (wait > 0) setAboutToStart(true)
          return wait
        },
      })
      setAboutToStart(false)
    } catch (err) {
      setAboutToStart(false)
      await recorderRef.current?.stop(false)
      setError((err as Error).message)
    } finally {
      setWorking(false)
    }
  }

  async function pause() {
    setWorking(true)
    try {
      await recorderRef.current?.stop(false)
      recorderRef.current = null
      liveStream.current = null
      if (videoRef.current) videoRef.current.srcObject = null
      setState('stopped')
    } finally { setWorking(false) }
  }

  async function finish(details: LocalCapture) {
    if (!details.nextIdx) { setError('Aucun segment enregistré pour le moment.'); return }
    const samples = sensors.current?.stop()
    sensors.current = null
    if (samples) {
      const blob = new Blob([JSON.stringify(samples)], { type: 'application/json' })
      await enqueueSegment({
        id: details.id + '-sensors', ownerId: owner, matchId, recordingId: details.id, idx: -1, kind: 'sensors',
        bucket: 'segments', path: `${matchId}/${details.id}/sensors.json`, mimeType: blob.type, bytes: blob.size,
        startedAt: details.createdAt, durationMs: 0, blob,
      })
    }
    await enqueueEnd({ ownerId: owner, matchId, recordingId: details.id })
    remember({ ...details, finished: true })
    setState('stopped')
    void processQueue().catch(() => undefined)
    await refresh()
  }

  async function stop() {
    setWorking(true)
    try {
      await recorderRef.current?.stop(false)
      recorderRef.current = null
      liveStream.current = null
      if (videoRef.current) videoRef.current.srcObject = null
      if (current.current) await finish(current.current)
    } catch (err) { setError((err as Error).message) }
    finally { setWorking(false) }
  }

  async function importVideo(event: React.ChangeEvent<HTMLInputElement>, viewLabel?: string) {
    const file = event.target.files?.[0]
    if (!file || working) return
    if (viewLabel) setViewFiles((cur) => ({ ...cur, [viewLabel]: file.name }))
    const sizeText = formatBytesFr(file.size)
    setPickedFile({ name: file.name, sizeText, stage: 'reading', detail: 'Lecture des métadonnées vidéo…' })
    event.target.value = ''
    setWorking(true)
    setError('')
    try {
      const meta = await new Promise<{ durationMs: number; width: number; height: number }>((resolve) => {
        const probe = document.createElement('video')
        const url = URL.createObjectURL(file)
        probe.preload = 'metadata'
        probe.onloadedmetadata = () => {
          URL.revokeObjectURL(url)
          resolve({
            durationMs: Number.isFinite(probe.duration) ? Math.round(probe.duration * 1000) : 0,
            width: probe.videoWidth || 0,
            height: probe.videoHeight || 0,
          })
        }
        probe.onerror = () => { URL.revokeObjectURL(url); resolve({ durationMs: 0, width: 0, height: 0 }) }
        probe.src = url
      })
      if (isDemoLimit && meta.durationMs > 300_000) {
        const msg = 'En mode démo, l’extrait est limité à 5 minutes maximum.'
        setError(msg)
        setPickedFile({ name: file.name, sizeText, stage: 'error', detail: msg })
        return
      }
      const details = blank(draft?.source ?? 'phone_upload')
      if (viewLabel) {
        details.deviceLabel = viewLabel
        details.camera = 'fixed_wide'
      } else if (meta.width > 0 && meta.height > 0 && meta.width >= 2.15 * meta.height) {
        details.camera = 'multi_cam'
      } else if (details.camera === 'unknown') {
        details.camera = 'fixed_wide'
      }
      remember(details)
      const dims = meta.width > 0 && meta.height > 0 ? `${meta.width}×${meta.height}` : ''
      const dur = meta.durationMs > 0 ? `${Math.round(meta.durationMs / 1000)} s` : ''
      const infoParts = [dims, dur].filter(Boolean).join(' · ')
      setPickedFile({
        name: file.name, sizeText, stage: 'queuing',
        detail: infoParts ? `${infoParts} — Préparation pour Cloudflare R2…` : 'Préparation pour Cloudflare R2…',
      })
      const ext = file.name.split('.').pop()?.toLowerCase().match(/^(mp4|webm|mov|m4v|mkv)$/)?.[0] ?? 'mp4'
      await saveVideoPart(details, file, Date.now(), meta.durationMs, ext)
      if (current.current) await finish(current.current)
      setPickedFile({
        name: file.name, sizeText, stage: 'uploading',
        detail: infoParts ? `${infoParts} — Envoi mis en file` : 'Envoi mis en file',
      })
    } catch (err) {
      const msg = `Impossible d’enregistrer la copie sur cet appareil. ${(err as Error).message}`
      setError(msg)
      setPickedFile({ name: file.name, sizeText, stage: 'error', detail: msg })
    } finally { setWorking(false) }
  }

  async function goal(side: 'A' | 'B') {
    await syncQueuedMatch(matchId, owner).catch(() => undefined)
    const { error: problem } = await supabase.rpc('add_manual_event', {
      p_match: matchId, p_t_ms: elapsed * 1000, p_type: 'goal', p_side: side, p_half: half,
    })
    if (problem) setError(problem.message)
    else setScore((s) => side === 'A' ? { ...s, a: s.a + 1 } : { ...s, b: s.b + 1 })
  }

  async function undo() {
    const { error: problem } = await supabase.rpc('undo_last_manual_event', { p_match: matchId })
    if (problem) setError(problem.message)
  }

  function chooseProfile(cameraProfile: CaptureProfile) {
    const details = current.current
    if (!details) return
    remember({ ...details, camera: cameraProfile })
    if (online) void supabase.from('recordings').update({ capture_profile: cameraProfile }).eq('id', details.id)
  }

  async function showInvitation() {
    setError('')
    try {
      await syncQueuedMatch(matchId, owner)
      const { data, error: issue } = await supabase.from('matches').select('join_code').eq('id', matchId).single()
      if (issue || !data?.join_code) throw new Error(issue?.message || 'Code de partage indisponible.')
      const url = new URL('/rejoindre', window.location.origin)
      url.searchParams.set('code', data.join_code)
      const { default: QRCode } = await import('qrcode')
      setSharing({ code: data.join_code, url: url.href, qr: await QRCode.toDataURL(url.href, { margin: 1, width: 256 }) })
    } catch (err) { setError((err as Error).message) }
  }

  const capturing = state === 'recording' || state === 'rotating'
  const canFilm = platform.recommendedMode === 'segmented' || iosTrial
  const paused = !capturing && Boolean(capture && !capture.finished && capture.nextIdx > 0)
  const finished = !capturing && Boolean(capture?.finished)
  const queued = queue.filter((item) => !item.kind)
  const activeUpload = queue.some((q) => q.status === 'uploading') || progress !== null
  const hasWork = queue.length > 0
  const timer = [Math.floor(elapsed / 60), elapsed % 60].map((v) => String(v).padStart(2, '0')).join(':')
  const matchTitle = draft ? `${draft.teams[0].label} – ${draft.teams[1].label}` : 'Captation & Vidéo'
  const r2Ready = r2UploadEnabled()

  const wizardLabels = viewMode === 'import'
    ? ['1. Mode', '2. Importer']
    : phones > 1
      ? ['1. Mode', '2. Place', '3. Cadrage & Sync', '4. Filmer']
      : ['1. Mode', '2. Cadrage', '3. Filmer']

  const activePillIndex = viewMode === 'import'
    ? (step === 1 ? 0 : 1)
    : phones > 1
      ? step - 1
      : step === 1 ? 0 : step === 3 ? 1 : 2

  function selectMode(nextView: 'live' | 'import', nextPhones: PhoneCount) {
    clock.current = null
    setViewMode(nextView)
    setPhones(nextPhones)
    setSlot(nextPhones === 1 ? 1 : 0)
    if (nextView === 'import') {
      stopPreview()
      setStep(2)
    } else if (nextPhones > 1) {
      setStep(2)
    } else {
      setStep(3)
      if (canFilm) void startPreview()
    }
  }

  function pickSlotAndPreview(chosenSlot: number) {
    clock.current = null
    setSlot(chosenSlot)
    setStep(3)
    if (canFilm) void startPreview()
  }

  return (
    <div className="space-y-4">
      <PageHeader
        backTo={online ? `/match/${matchId}` : '/matchs'}
        backLabel={online ? 'Fiche du match' : 'Matchs'}
        title={matchTitle}
        subtitle={`${online ? 'En ligne' : 'Hors ligne'} · ${mode === 'wifi' ? 'Envoi auto sur Wi-Fi' : modeLabels[mode]}`}
        crumbs={[
          { label: 'Matchs', to: '/matchs' },
          { label: matchTitle, to: online ? `/match/${matchId}` : '/matchs' },
          { label: 'Filmer / Vidéo' },
        ]}
        actions={
          !capturing && online ? (
            <Link to={`/match/${matchId}`} className="btn-ghost px-3 py-1.5 text-xs">
              Fiche match →
            </Link>
          ) : undefined
        }
      />

      {/* Indicateur Step-by-Step clair */}
      {!capturing && (
        <ol className={`grid gap-1.5 ${wizardLabels.length === 4 ? 'grid-cols-4' : wizardLabels.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
          {wizardLabels.map((lbl, idx) => {
            const active = idx === activePillIndex
            const done = idx < activePillIndex
            return (
              <li
                key={lbl}
                className={`rounded-xl border px-2 py-2 text-center text-[11px] font-semibold transition sm:text-xs ${
                  active
                    ? 'border-pitch bg-pitch/20 text-ink'
                    : done
                      ? 'border-ok/40 bg-ok/10 text-ok'
                      : 'border-line bg-card/50 text-ink/55'
                }`}
              >
                {done ? '✓ ' : ''}{lbl}
              </li>
            )
          })}
        </ol>
      )}

      {/* ÉTAPE 1 — Choix clair du mode de captation */}
      {step === 1 && !capturing && (
        <section className="card space-y-4">
          <div>
            <h2 className="text-lg font-bold text-ink">Étape 1 : Comment veux-tu filmer ce match ?</h2>
            <p className="mt-1 text-xs text-ink/65">
              Rien ne démarre tout seul : tu pourras régler le cadrage et connecter les téléphones avant le coup d’envoi.
            </p>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => selectMode('live', 2)}
              className={`flex min-h-[76px] items-start gap-3 rounded-2xl border p-4 text-left transition ${
                viewMode === 'live' && phones === 2 ? 'border-pitch bg-pitch/15' : 'border-line bg-night/50 hover:border-pitch/50'
              }`}
            >
              <Smartphone className="mt-0.5 h-6 w-6 shrink-0 text-pitch" aria-hidden />
              <div>
                <p className="font-semibold text-ink">2 Téléphones (SUNU Sync)</p>
                <p className="mt-0.5 text-xs text-ink/65">Gauche + Droite synchronisés · grand angle 0,5× ou recul 8–10 m.</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => selectMode('live', 3)}
              className={`flex min-h-[76px] items-start gap-3 rounded-2xl border p-4 text-left transition ${
                viewMode === 'live' && phones === 3 ? 'border-pitch bg-pitch/15' : 'border-line bg-night/50 hover:border-pitch/50'
              }`}
            >
              <Smartphone className="mt-0.5 h-6 w-6 shrink-0 text-pitch" aria-hidden />
              <div>
                <p className="font-semibold text-ink">3 Téléphones (180° complet)</p>
                <p className="mt-0.5 text-xs text-ink/65">Couverture ~100 % dès 2 m de recul, même en objectif 1× (Tecno KL4).</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => selectMode('live', 1)}
              className={`flex min-h-[76px] items-start gap-3 rounded-2xl border p-4 text-left transition ${
                viewMode === 'live' && phones === 1 ? 'border-pitch bg-pitch/15' : 'border-line bg-night/50 hover:border-pitch/50'
              }`}
            >
              <Camera className="mt-0.5 h-6 w-6 shrink-0 text-pitch" aria-hidden />
              <div>
                <p className="font-semibold text-ink">1 Téléphone seul</p>
                <p className="mt-0.5 text-xs text-ink/65">Plan fixe en hauteur ou caméra à la main en direct.</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => selectMode('import', 1)}
              className={`flex min-h-[76px] items-start gap-3 rounded-2xl border p-4 text-left transition ${
                viewMode === 'import' ? 'border-pitch bg-pitch/15' : 'border-line bg-night/50 hover:border-pitch/50'
              }`}
            >
              <Upload className="mt-0.5 h-6 w-6 shrink-0 text-pitch" aria-hidden />
              <div>
                <p className="font-semibold text-ink">Importer des fichiers vidéo</p>
                <p className="mt-0.5 text-xs text-ink/65">App Caméra native, caméra 180°, drone ou PC ({r2Ready ? '5 Go R2' : '50 Mo'}).</p>
              </div>
            </button>
          </div>
        </section>
      )}

      {/* ÉTAPE 2 (MODE IMPORT) */}
      {step === 2 && viewMode === 'import' && !capturing && (
        <section className="card space-y-4 border-pitch/35">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-ink">Importer la ou les vidéos du match</h2>
            <button type="button" onClick={() => setStep(1)} className="btn-ghost px-3 py-1.5 text-xs">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Changer de mode
            </button>
          </div>

          <div role="radiogroup" aria-label="Nombre de fichiers caméras" className="grid grid-cols-3 gap-2">
            {([1, 2, 3] as const).map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={phones === n}
                onClick={() => { setPhones(n); setSlot(n === 1 ? 1 : 0) }}
                className={`min-h-[44px] rounded-xl border text-xs font-semibold sm:text-sm ${
                  phones === n ? 'border-pitch bg-pitch/20 text-ink' : 'border-line text-ink/75'
                }`}
              >
                {n === 1 ? '1 vidéo' : `${n} téléphones`}
              </button>
            ))}
          </div>

          {phones === 1 ? (
            <>
              <label className="label">Choisir le fichier vidéo (MP4, MOV, WebM)
                <input type="file" accept="video/*" disabled={working} onChange={(e) => void importVideo(e)} className="input mt-1" />
              </label>
              {platform.isIOS && (
                <label className="label">Ouvrir la caméra iPhone
                  <input type="file" accept="video/*" capture="environment" disabled={working} onChange={(e) => void importVideo(e)} className="input mt-1" />
                </label>
              )}
            </>
          ) : (
            <div className="space-y-3">
              {slotsOf(phones).map((n) => {
                const label = slotLabel(phones, n)!
                return (
                  <label key={label} className="label">
                    Vidéo du téléphone {n} ({slotName(phones, n)})
                    {viewFiles[label] && <span className="ml-2 text-ok">✓ {viewFiles[label]}</span>}
                    <input type="file" accept="video/*" disabled={working} onChange={(e) => void importVideo(e, label)} className="input mt-1" />
                  </label>
                )
              })}
              <p className="text-xs text-ink/70">
                Ajoute les {phones} vidéos dans n’importe quel ordre : la gauche et la droite sont recalées automatiquement.
              </p>
            </div>
          )}

          {pickedFile && (
            <div role="status" aria-live="polite" className="space-y-1.5 rounded-xl border border-pitch/45 bg-night/90 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold text-ink">{pickedFile.name}</span>
                <span className="shrink-0 rounded-full bg-ink/10 px-2 py-0.5">{pickedFile.sizeText}</span>
              </div>
              <p className={pickedFile.stage === 'error' ? 'font-medium text-alert' : 'font-medium text-pitch'}>
                {pickedFile.detail}
              </p>
              {activeUpload && <progress max={100} value={progress ?? undefined} className="h-1.5 w-full accent-pitch" />}
            </div>
          )}
        </section>
      )}

      {/* ÉTAPE 2 (MODE LIVE 2–3 TÉLÉPHONES) — Choix de la place de CE téléphone */}
      {step === 2 && viewMode === 'live' && phones !== 1 && !capturing && (
        <section className="card space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-ink">Étape 2 : Quelle est la place de CE téléphone ?</h2>
            <button type="button" onClick={() => setStep(1)} className="btn-ghost px-3 py-1.5 text-xs">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Retour
            </button>
          </div>
          <RigDiagram phones={phones} slot={slot} />
          <div className={`grid gap-2.5 ${phones === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
            {slotsOf(phones).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => pickSlotAndPreview(n)}
                className={`flex min-h-[72px] flex-col items-start justify-center rounded-2xl border p-4 text-left transition ${
                  slot === n ? 'border-pitch bg-pitch/20 text-ink' : 'border-line bg-night/50 hover:border-pitch/50'
                }`}
              >
                <span className="text-base font-bold text-ink">
                  Caméra {slotName(phones, n)} {n === 1 ? '(Pilote)' : ''}
                </span>
                <span className="mt-0.5 text-xs text-ink/65">
                  {n === 1
                    ? 'Démarre et arrête tous les téléphones ensemble'
                    : 'Se synchronise automatiquement sur Gauche'}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* ÉTAPE 3 — Cadrage, objectif & appairage temps réel avant départ */}
      {step === 3 && viewMode === 'live' && !capturing && (
        <section className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-ink">
                {phones > 1 ? `Étape 3 : Cadrage & connexion (${slotName(phones, slot)})` : 'Étape 2 : Vérifie le cadrage'}
              </h2>
              <p className="text-xs text-ink/65">
                {phones > 1
                  ? 'Pose les téléphones en paysage sur le mât. Dès que les voyants sont verts, démarre depuis Gauche.'
                  : 'Place ton téléphone en paysage, stable, puis démarre quand tu es prêt.'}
              </p>
            </div>
            <button type="button" disabled={working} onClick={() => { stopPreview(); setStep(phones > 1 ? 2 : 1) }} className="btn-ghost px-3 py-1.5 text-xs">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Retour
            </button>
          </div>

          {!canFilm ? (
            <div className="space-y-3 rounded-xl border border-warn/40 bg-warn/10 p-4 text-sm">
              <p>{platform.reason}</p>
              <button type="button" onClick={() => selectMode('import', phones)} className="btn-primary w-full">
                Passer à l’import vidéo →
              </button>
              {platform.isIOS && platform.supportsMediaRecorder && (
                <button type="button" onClick={() => setIosTrial(true)} className="btn-ghost w-full">
                  Essayer la captation directe iPhone (à l’essai)
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="relative overflow-hidden rounded-2xl border border-line bg-black">
                <video ref={videoRef} muted playsInline className="aspect-video w-full" />
                {previewing && <FramingOverlay phones={phones} slot={slot || 1} />}
                {aboutToStart && (
                  <p role="status" className="absolute inset-0 flex items-center justify-center bg-black/70 px-4 text-center text-lg font-bold text-white">
                    Départ synchronisé dans un instant…
                  </p>
                )}
                {!previewing && !working && (
                  <button type="button" onClick={() => void startPreview()} className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 text-sm font-semibold text-white">
                    <Camera className="h-8 w-8 text-pitch" aria-hidden />
                    Toucher pour activer la caméra
                  </button>
                )}
              </div>

              {previewing && <LensPicker camera={camera} wanted={phones > 1} onChoose={(id) => void chooseCamera(id)} />}

              {phones !== 1 && slot > 0 ? (
                <PhoneLink
                  matchId={matchId}
                  phones={phones}
                  slot={slot}
                  videoRef={videoRef}
                  active={previewing || working}
                  recording={false}
                  onStart={(at) => void start(at)}
                  onStop={() => { if (recorderRef.current) void stop() }}
                  onClock={(value) => { clock.current = value }}
                />
              ) : (
                <button type="button" disabled={working} onClick={() => void start()} className="btn-primary min-h-[54px] w-full text-base">
                  <Circle className="h-4 w-4 fill-current" aria-hidden /> Démarrer l’enregistrement
                </button>
              )}

              <details className="rounded-xl border border-line bg-night/50 p-3 text-xs">
                <summary className="cursor-pointer font-semibold text-ink">
                  Aide au placement, niveau à bulle & check-list terrain
                </summary>
                <div className="mt-3 space-y-3">
                  <ReadyCheck phones={phones} />
                  <FramingAssistant key={phones} phones={phones} slot={slot || 1} wide={camera?.wide ?? true} />
                  <label className="flex items-center gap-2 text-ink/75">
                    <input type="checkbox" checked={useSensors} onChange={(e) => setUseSensors(e.target.checked)} />
                    Utiliser les capteurs d’orientation pour le recalage
                  </label>
                </div>
              </details>

              {phones > 1 && (
                <details className="rounded-xl border border-line bg-night/50 p-3 text-xs text-ink/70">
                  <summary className="cursor-pointer font-medium text-ink">Secours sans réseau (démarrer ce téléphone seul)</summary>
                  <p className="mt-1.5">
                    À utiliser uniquement si le réseau mobile/Wi-Fi est absent entre les téléphones. Ensuite touche « Signal de synchro ».
                  </p>
                  <button type="button" className="btn-ghost mt-2 w-full" disabled={working || slot === 0} onClick={() => void start()}>
                    Démarrer ce téléphone seul (secours)
                  </button>
                </details>
              )}
            </>
          )}
        </section>
      )}

      {/* ÉTAPE 4 — Captation en cours (épurée) OU Match enregistré & Envoi Wi-Fi */}
      {(step === 4 || capturing) && (
        <section className="card space-y-4">
          {capturing ? (
            <>
              <div className="flex items-center justify-between gap-2 rounded-xl border border-alert/50 bg-alert/15 px-3 py-2">
                <span className="flex items-center gap-2 text-sm font-bold text-alert">
                  <Circle className="h-3 w-3 animate-pulse fill-current" aria-hidden />
                  ENREGISTREMENT {phones > 1 ? `· ${slotName(phones, slot).toUpperCase()}` : ''}
                </span>
                <span className="font-mono text-2xl font-extrabold tabular-nums text-ink">{timer}</span>
              </div>

              <div className="relative overflow-hidden rounded-2xl border border-line bg-black">
                <video ref={videoRef} muted playsInline className="aspect-video w-full" />
                <FramingOverlay phones={phones} slot={slot || 1} />
              </div>

              {phones !== 1 && slot > 0 && (
                <PhoneLink
                  matchId={matchId}
                  phones={phones}
                  slot={slot}
                  videoRef={videoRef}
                  active={true}
                  recording={true}
                  onStart={(at) => { if (!capturing) void start(at) }}
                  onStop={() => { if (recorderRef.current) void stop() }}
                  onClock={(value) => { clock.current = value }}
                />
              )}

              {phones > 1 && <SyncSignal />}

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-ink/65">{queued.length} segment(s) sauvegardé(s) sur cet appareil</span>
                <button type="button" onClick={() => setHalf((v) => v % (draft?.halves ?? 2) + 1)} className="btn-ghost px-3 py-1.5 text-xs">
                  Période {half}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button type="button" className="btn-ghost min-h-[48px]" disabled={!online} onClick={() => void goal('A')}>
                  But {draft?.teams[0].label ?? 'A'} ({score.a})
                </button>
                <button type="button" className="btn-ghost min-h-[48px]" disabled={!online} onClick={() => void goal('B')}>
                  But {draft?.teams[1].label ?? 'B'} ({score.b})
                </button>
              </div>
              {online && <button type="button" className="btn-ghost w-full text-xs" onClick={() => void undo()}>Annuler le dernier but saisi</button>}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button type="button" className="btn-ghost min-h-[50px]" disabled={working} onClick={() => void pause()}>
                  Pause
                </button>
                <button type="button" className="btn-danger min-h-[50px]" disabled={working} onClick={() => void stop()}>
                  {phones > 1 ? 'Arrêter ce téléphone' : 'Terminer le match'}
                </button>
              </div>
            </>
          ) : paused ? (
            <div className="space-y-3 text-center">
              <p className="text-base font-bold text-ink">Enregistrement en pause ({timer})</p>
              <p className="text-xs text-ink/70">{capture?.nextIdx ?? 0} segment(s) déjà sécurisés sur ce téléphone.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <button type="button" className="btn-primary min-h-[50px]" disabled={working} onClick={() => void start()}>
                  Reprendre la captation
                </button>
                <button type="button" className="btn-danger min-h-[50px]" disabled={working} onClick={() => void stop()}>
                  Terminer et préparer l’envoi
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-ok">
                <Check className="h-5 w-5" aria-hidden />
                <h2 className="text-base font-bold">{finished ? 'Captation terminée et sauvegardée ✓' : 'Prêt pour une nouvelle captation'}</h2>
              </div>
              <p className="text-xs text-ink/70">
                Les segments restent stockés sur ce téléphone jusqu’à confirmation serveur. Dès que le téléphone est connecté au Wi-Fi, l’envoi démarre automatiquement.
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <button type="button" className="btn-ghost min-h-[46px]" onClick={() => setStep(1)}>
                  Filmer ou importer une autre vue
                </button>
                <Link to={online ? `/match/${matchId}` : '/matchs'} className="btn-primary min-h-[46px]">
                  Ouvrir la fiche & Analyse IA <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
              </div>
            </div>
          )}
        </section>
      )}

      {capture && !capture.deviceLabel && !capturing && <CaptureProfileQuestion onChoose={chooseProfile} />}

      {/* File d’envoi Wi-Fi automatique (toujours visible hors tournage ou si segments en attente) */}
      {!capturing && (hasWork || step === 4 || viewMode === 'import') && (
        <section className="card space-y-2.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 font-semibold text-ink">
              <Wifi className="h-4 w-4 text-pitch" aria-hidden /> Envoi vers SUNU MATCH
            </span>
            <span className="text-xs text-ink/65">
              {queued.length} segment(s) en attente{progress !== null ? ` · ${progress} %` : ''}
            </span>
          </div>
          <label className="label text-xs">Politique réseau
            <select
              className="input mt-1 text-sm"
              value={mode}
              onChange={(e) => {
                const next = e.target.value as UploadMode
                setMode(next)
                setUploadMode(next)
              }}
            >
              {Object.entries(modeLabels).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
            </select>
          </label>
          {activeUpload && (
            <progress max={100} value={progress ?? undefined} className="h-2 w-full overflow-hidden rounded-full accent-pitch" />
          )}
          {mode === 'wifi' && online && !canUpload() && hasWork && (
            <p className="text-xs text-ink/65">
              En attente d’un réseau Wi-Fi (envoi automatique dès reconnexion). Tu peux aussi forcer l’envoi ci-dessous.
            </p>
          )}
          {hasWork && (
            <button
              type="button"
              className="btn-ghost w-full"
              disabled={!online || activeUpload}
              onClick={async () => {
                setError('')
                try {
                  if (mode === 'wifi' && !canUpload()) {
                    setMode('mobile')
                    setUploadMode('mobile')
                  }
                  await syncQueuedMatch(matchId, owner)
                  await processQueue({ manual: true, matchId, onProgress: ({ percent }) => setProgress(percent) })
                } catch (err) { setError((err as Error).message) }
                finally { setProgress(null); await refresh() }
              }}
            >
              Envoyer ou reprendre maintenant
            </button>
          )}
          {queue.filter((item) => item.status === 'error').map((item) => (
            <p key={item.id} className="text-xs text-alert">{item.error}</p>
          ))}
        </section>
      )}

      {!capturing && online && draft?.visibility !== 'private' && step === 1 && (
        <details className="card text-sm">
          <summary className="cursor-pointer font-semibold text-ink">Code & QR d’invitation au match</summary>
          <div className="mt-3">
            {sharing ? (
              <div className="space-y-2 text-center">
                <img src={sharing.qr} alt="QR d’invitation au match" className="mx-auto w-36 rounded bg-white p-2" />
                <a href={sharing.url} className="block font-semibold underline">Code du match {sharing.code}</a>
              </div>
            ) : (
              <button type="button" className="btn-ghost w-full" onClick={() => void showInvitation()}>
                Afficher le code du match
              </button>
            )}
          </div>
        </details>
      )}

      {error && <p role="alert" className="rounded-xl border border-alert/40 bg-alert/10 px-3 py-2 text-sm text-alert">{error}</p>}
    </div>
  )
}
