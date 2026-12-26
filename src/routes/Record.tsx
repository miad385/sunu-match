import { FramingAssistant, FramingOverlay } from '../components/capture/FramingAssistant'
import { SyncSignal } from '../components/capture/SyncSignal'
import { PhoneLink } from '../components/capture/PhoneLink'
import { LensPicker } from '../components/capture/LensPicker'
import { ReadyCheck } from '../components/capture/ReadyCheck'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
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

const modeLabels: Record<UploadMode, string> = {
  wifi: 'Wi-Fi uniquement',
  mobile: 'Wi-Fi et données mobiles',
  manual: 'Envoi manuel',
}

/** Nombre de téléphones posés sur le mât. */
function PhoneCountChoice({ value, onChange }: { value: PhoneCount; onChange: (n: PhoneCount) => void }) {
  return (
    <div role="radiogroup" aria-label="Nombre de téléphones" className="grid grid-cols-3 gap-2">
      {([1, 2, 3] as const).map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} onClick={() => onChange(n)}
          className={`min-h-[44px] rounded-xl border text-sm font-semibold ${value === n ? 'border-pitch bg-pitch/20 text-ink' : 'border-line text-ink/75'}`}>
          {n} téléphone{n > 1 ? 's' : ''}
        </button>
      ))}
    </div>
  )
}

/** Filme ou importe sur l'appareil et reprend les segments après une fermeture. */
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
  // Nombre de téléphones sur le mât et place de celui-ci (1 = gauche) : reprend le choix du match.
  const initialPhones: PhoneCount = (() => {
    const q = Number(params.get('phones'))
    if (q === 2 || q === 3) return q
    if (draft?.phones === 2 || draft?.phones === 3) return draft.phones
    if (draft?.camera === 'multi_cam' || draft?.source === 'panoramic') return 2
    return 1
  })()
  const [phones, setPhones] = useState<PhoneCount>(initialPhones)
  const [slot, setSlot] = useState(initialPhones > 1 ? 0 : 1) // 0 = place à choisir avant toute capture
  const clock = useRef<ClockSample | null>(null)
  const [camera, setCamera] = useState<OpenedCamera | null>(null)
  const cameraId = useRef<string | null>(null)
  const [aboutToStart, setAboutToStart] = useState(false)
  const [iosTrial, setIosTrial] = useState(false)
  const previewStream = useRef<MediaStream | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [viewFiles, setViewFiles] = useState<Record<string, string>>({})
  const [online, setOnline] = useState(navigator.onLine)
  const [sharing, setSharing] = useState<{ code: string; url: string; qr: string } | null>(null)
  const [viewMode, setViewMode] = useState<'import' | 'live'>(() => {
    if (isCameraApk()) return 'live'
    const wantsLive = !draft?.source || draft.source === 'phone_upload' || draft.source === 'panoramic' || draft.camera === 'multi_cam' || initialPhones > 1
    return wantsLive && platform.recommendedMode === 'segmented' ? 'live' : 'import'
  })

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
    }
  }, [])

  function remember(value: LocalCapture) {
    saveCapture(value)
    current.current = value
    setCapture(value)
  }

  /** Heure du téléphone 1 ; il est lui-même la référence. */
  function sharedClock(): ClockSample | null {
    return phones > 1 && slot === 1 ? { offset: 0, rtt: 0 } : clock.current
  }

  function blank(source: LocalCapture['source']): LocalCapture {
    return {
      id: crypto.randomUUID(), ownerId: owner, matchId, source, position: draft?.position ?? 'unknown',
      camera: draft?.camera ?? 'unknown', createdAt: Date.now(), nextIdx: 0, durationMs: 0, finished: false,
      // Plusieurs téléphones : la vidéo porte sa place, et l'heure du téléphone 1 si elle est connue.
      ...(source === 'phone_app' && phones > 1 ? {
        deviceLabel: slotLabel(phones, slot, sharedClock() !== null), camera: 'fixed_wide' as const,
        clockOffset: sharedClock()?.offset,
      } : {}),
    }
  }

  /** Aperçu de la caméra arrière, sans enregistrer, pour régler le cadrage. */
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

  useEffect(() => () => previewStream.current?.getTracks().forEach((t) => t.stop()), [])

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

  /** Change d'objectif pendant le cadrage. */
  async function chooseCamera(id: string) {
    cameraId.current = id
    saveCamera(id)
    await startPreview()
  }

  /** Démarre ; avec `at`, tous les téléphones du mât partent au même instant. */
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
          if (nextState === 'recording') sensors.current?.start()
        },
        onError: (err) => {
          setError(`${err.message} Les segments déjà enregistrés sont conservés.`)
          void recorderRef.current?.stop(false)
        },
        onSegment: async (part) => {
          const ext = part.mimeType.startsWith('video/mp4') ? 'mp4' : 'webm'
          const active = current.current
          // Heure du téléphone 1 : la mesure la plus récente, sinon celle du départ.
          const shift = active?.deviceLabel?.endsWith(':sync') ? sharedClock()?.offset ?? active.clockOffset ?? 0 : 0
          if (active?.id === details.id) await saveVideoPart(active, part.blob, Math.round(part.startedAt + shift), part.durationMs, ext)
        },
      })
      recorderRef.current = recorder
      await recorder.start({
        onReady: (stream) => {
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
    // Affiche immédiatement le fichier sélectionné avant la lecture des métadonnées ou l'envoi.
    setPickedFile({
      name: file.name,
      sizeText,
      stage: 'reading',
      detail: 'Lecture des métadonnées vidéo…',
    })
    event.target.value = ''
    setWorking(true)
    setError('')
    try {
      // Détection automatique de la durée et du ratio (panoramique vs plan large) avant envoi.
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
        probe.onerror = () => {
          URL.revokeObjectURL(url)
          resolve({ durationMs: 0, width: 0, height: 0 })
        }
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
        // Chaque téléphone filme une partie fixe du terrain : l'analyse les réunira.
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
        name: file.name,
        sizeText,
        stage: 'queuing',
        detail: infoParts ? `${infoParts} — Préparation pour Cloudflare R2…` : 'Préparation pour Cloudflare R2…',
      })
      const ext = file.name.split('.').pop()?.toLowerCase().match(/^(mp4|webm|mov|m4v|mkv)$/)?.[0] ?? 'mp4'
      await saveVideoPart(details, file, Date.now(), meta.durationMs, ext)
      if (current.current) await finish(current.current)
      setPickedFile({
        name: file.name,
        sizeText,
        stage: 'uploading',
        detail: infoParts ? `${infoParts} — Fichier sélectionné et mis en file d’envoi` : 'Fichier sélectionné et mis en file d’envoi',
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

  function chooseProfile(camera: CaptureProfile) {
    const details = current.current
    if (!details) return
    remember({ ...details, camera })
    if (online) void supabase.from('recordings').update({ capture_profile: camera }).eq('id', details.id)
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
  // iPhone : filmer dans l'app est possible mais encore à l'essai ; l'app Caméra reste la voie sûre.
  const canFilm = platform.recommendedMode === 'segmented' || iosTrial
  const paused = !capturing && capture && !capture.finished && capture.nextIdx > 0
  const queued = queue.filter((item) => !item.kind)
  const activeUpload = queue.some((q) => q.status === 'uploading') || progress !== null
  const hasWork = queue.length > 0
  const timer = [Math.floor(elapsed / 60), elapsed % 60].map((v) => String(v).padStart(2, '0')).join(':')
  const matchTitle = draft ? `${draft.teams[0].label} – ${draft.teams[1].label}` : 'Captation & Vidéo'
  const r2Ready = r2UploadEnabled()
  return (
    <div className="space-y-4">
      <PageHeader
        backTo={online ? `/match/${matchId}` : '/'}
        backLabel={online ? 'Fiche du match' : 'Matchs'}
        title={matchTitle}
        subtitle={`${online ? 'En ligne' : 'Hors ligne'} · ${r2Ready ? 'Cloudflare R2 (jusqu’à 5 Go par fichier)' : 'Stockage standard'}`}
        crumbs={[
          { label: 'Matchs', to: '/' },
          { label: matchTitle, to: online ? `/match/${matchId}` : '/' },
          { label: 'Captation & Vidéo' },
        ]}
        actions={
          !capturing && online ? (
            <Link to={`/match/${matchId}`} className="btn-primary px-3 py-1.5 text-xs">
              Analyse & Fiche →
            </Link>
          ) : undefined
        }
      />

      {/* Sélecteur rapide selon matériel : Importer un fichier (Caméra/Drone/PC) vs Filmer en direct (Téléphone) */}
      {!capturing && !paused && (
        <div role="tablist" aria-label="Mode de capture" className="grid grid-cols-2 gap-2 rounded-2xl border border-line bg-surface p-1">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'import'}
            onClick={() => setViewMode('import')}
            className={`rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold transition ${
              viewMode === 'import' ? 'bg-pitch text-white' : 'text-ink/70 hover:text-ink'
            }`}
          >
            Importer une vidéo (5 Go)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'live'}
            onClick={() => setViewMode('live')}
            className={`rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold transition ${
              viewMode === 'live' ? 'bg-pitch text-white' : 'text-ink/70 hover:text-ink'
            }`}
          >
            Filmer en direct
          </button>
        </div>
      )}

      {(viewMode === 'import' && !capturing && !paused) && (
        <section className="card space-y-3 border-pitch/35">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Importer la vidéo du match</h2>
            <span className="rounded-full bg-pitch/15 px-2.5 py-0.5 text-xs font-medium text-pitch">
              {r2Ready ? 'Direct R2 · 5 Go max' : '50 Mo max'}
            </span>
          </div>
          <p className="text-xs text-ink/65">
            Compatible téléphone, caméra 180°/panoramique, grand angle, drone, action cam ou fichier PC (MP4, MOV, WebM). Le ratio panoramique est détecté automatiquement.
          </p>
          <PhoneCountChoice value={phones} onChange={(n) => { setPhones(n); setSlot(n === 1 ? 1 : 0) }} />
          {phones === 1 ? (
            <>
              <label className="label">Choisir le fichier vidéo
                <input type="file" accept="video/*" disabled={working} onChange={(e) => void importVideo(e)} className="input mt-1" />
              </label>
              {platform.isIOS && <label className="label">Ouvrir la caméra iPhone
                <input type="file" accept="video/*" capture="environment" disabled={working} onChange={(e) => void importVideo(e)} className="input mt-1" />
              </label>}
            </>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl border border-line bg-night/60 p-3 text-sm text-ink/80">
                <p className="font-semibold text-ink">Comment filmer</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  <li>{phones === 3 ? 'Trois' : 'Deux'} téléphones fixes sur le même mât, à la ligne médiane, objectifs côte à côte.</li>
                  <li>{phones === 3 ? 'Un vers la gauche, un en face, un vers la droite' : 'L’un vers la moitié gauche, l’autre vers la moitié droite'}, avec une bande de terrain commune entre voisins.</li>
                  <li>Pas besoin de démarrer en même temps : le calage est automatique.</li>
                </ul>
              </div>
              {slotsOf(phones).map((n) => {
                const label = slotLabel(phones, n)!
                return (
                  <label key={label} className="label">
                    Vidéo du téléphone {n}
                    {viewFiles[label] && <span className="ml-2 text-ok">✓ {viewFiles[label]}</span>}
                    <input type="file" accept="video/*" disabled={working} onChange={(e) => void importVideo(e, label)} className="input mt-1" />
                  </label>
                )
              })}
              <p className="text-sm text-ink/70">
                {slotsOf(phones).every((n) => viewFiles[slotLabel(phones, n)!])
                  ? 'Toutes les vidéos sont en file d’envoi. Ensuite, sur la fiche du match, touche « Préparer la vue du terrain ».'
                  : `Ajoute les ${phones} vidéos, dans n’importe quel ordre : la gauche et la droite sont trouvées automatiquement.`}
              </p>
            </div>
          )}
          {pickedFile && (
            <div role="status" aria-live="polite" className="rounded-xl border border-pitch/45 bg-night/90 p-3 text-xs space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="truncate font-semibold text-ink">{pickedFile.name}</span>
                <span className="shrink-0 rounded-full bg-ink/10 px-2 py-0.5 text-xs font-medium text-ink/85">
                  {pickedFile.sizeText}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={
                  pickedFile.stage === 'error'
                    ? 'text-alert font-medium'
                    : (pickedFile.stage === 'uploading' && !hasWork) || pickedFile.stage === 'done'
                      ? 'text-ok font-medium'
                      : 'text-pitch font-medium'
                }>
                  {pickedFile.stage === 'reading' && 'Analyse des métadonnées…'}
                  {pickedFile.stage === 'queuing' && 'Préparation et mise en file…'}
                  {pickedFile.stage === 'uploading' && hasWork && (progress !== null ? `Envoi Cloudflare R2 · ${progress} %` : 'Fichier sélectionné · envoi en file')}
                  {((pickedFile.stage === 'uploading' && !hasWork) || pickedFile.stage === 'done') && 'Envoyé sur Cloudflare R2 ✓'}
                  {pickedFile.stage === 'error' && 'Sélection bloquée'}
                </span>
                {pickedFile.detail && <span className="text-ink/60">{pickedFile.detail}</span>}
              </div>
              {activeUpload && (
                <progress max={100} value={progress ?? undefined} className="h-1.5 w-full overflow-hidden rounded-full accent-pitch" />
              )}
            </div>
          )}
        </section>
      )}

      {(viewMode === 'live' || capturing || paused) && (
        <section className="card space-y-3">
          <p className="text-xs text-ink/65">{platform.reason}</p>
          {!capturing && canFilm && <label className="flex items-center gap-2 text-xs text-ink/75">
            <input type="checkbox" checked={useSensors} onChange={(e) => setUseSensors(e.target.checked)} />
            Aider le recalage avec les capteurs du téléphone
          </label>}
          {canFilm ? (
            <>
              {!capturing && !paused && (
                <>
                  <PhoneCountChoice value={phones} onChange={(n) => { if (n !== phones) { clock.current = null; setPhones(n); setSlot(n === 1 ? 1 : 0) } }} />
                  {phones > 1 && (
                    <div role="radiogroup" aria-label="Place de ce téléphone" className={`grid gap-2 ${phones === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                      {slotsOf(phones).map((n) => (
                        <button key={n} type="button" role="radio" aria-checked={slot === n} onClick={() => { if (n !== slot) { clock.current = null; setSlot(n) } }}
                          className={`min-h-[44px] rounded-xl border text-sm font-semibold ${slot === n ? 'border-pitch bg-pitch/20 text-ink' : 'border-line text-ink/70'}`}>
                          {slotName(phones, n)}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
              {!capturing && !paused && phones > 1 && (
                <ol className="grid gap-1.5 rounded-xl border border-pitch/35 bg-pitch/10 p-3 text-xs text-ink/90 sm:grid-cols-4">
                  <li className={slot > 0 ? 'font-semibold text-ok' : 'font-semibold text-pitch'}>1. Choisir sa place ({slot > 0 ? slotName(phones, slot) : 'à choisir'})</li>
                  <li className={previewing ? 'font-semibold text-ok' : 'text-ink/75'}>2. Ouvrir le cadrage</li>
                  <li className="text-ink/75">3. Vérifier l’appairage & horloge</li>
                  <li className="text-ink/75">4. Démarrer ensemble depuis Gauche</li>
                </ol>
              )}
              <div className="relative overflow-hidden rounded-xl border border-line bg-black">
                <video ref={videoRef} muted playsInline className="aspect-video w-full" />
                {(previewing || capturing) && <FramingOverlay phones={phones} slot={slot || 1} />}
                {aboutToStart && (
                  <p role="status" className="absolute inset-0 flex items-center justify-center bg-black/60 text-lg font-bold text-white">Départ commun dans un instant…</p>
                )}
                {!previewing && !capturing && !paused && !working && (
                  <button type="button" onClick={() => void startPreview()} className="absolute inset-0 flex items-center justify-center text-sm font-semibold text-white/90">
                    Préparer le cadrage
                  </button>
                )}
              </div>
              {previewing && !capturing && <LensPicker camera={camera} wanted={phones > 1} onChoose={(id) => void chooseCamera(id)} />}
              {phones !== 1 && slot === 0 && <p className="text-sm font-medium text-warn">Choisis la place de ce téléphone, vu de derrière le mât.</p>}
              {phones !== 1 && slot > 0 && (
                <PhoneLink matchId={matchId} phones={phones} slot={slot} videoRef={videoRef} active={previewing || capturing} recording={capturing}
                  onStart={(at) => { if (!capturing) void start(at) }}
                  onStop={() => { if (recorderRef.current) void stop() }}
                  onClock={(value) => { clock.current = value }} />
              )}
              {!capturing && !paused && <ReadyCheck phones={phones} />}
              {!capturing && !paused && <FramingAssistant key={phones} phones={phones} slot={slot || 1} wide={camera?.wide ?? true} />}
              {capturing && phones > 1 && <SyncSignal />}
              <div className="flex items-center justify-between">
                <p className="text-3xl font-semibold tabular-nums">{timer}</p>
                <button onClick={() => setHalf((v) => v % (draft?.halves ?? 2) + 1)} className="btn-ghost text-xs">Période {half}</button>
              </div>
              {capturing ? <>
                <div className="grid grid-cols-2 gap-2">
                  <button className="btn-ghost" disabled={!online} onClick={() => void goal('A')}>But A ({score.a})</button>
                  <button className="btn-ghost" disabled={!online} onClick={() => void goal('B')}>But B ({score.b})</button>
                </div>
                {online && <button className="btn-ghost w-full" onClick={() => void undo()}>Annuler la dernière saisie</button>}
                <div className="grid grid-cols-2 gap-2">
                  <button className="btn-ghost" disabled={working} onClick={() => void pause()}>Mettre en pause</button>
                  <button className="btn-danger" disabled={working} onClick={() => void stop()}>{phones > 1 ? 'Terminer celui-ci' : 'Terminer'}</button>
                </div>
              </> : paused ? (
                <button className="btn-primary w-full" disabled={working} onClick={() => void start()}>
                  Reprendre l’enregistrement
                </button>
              ) : phones > 1 ? (
                <details className="rounded-xl border border-line bg-night/50 p-2.5 text-xs text-ink/75">
                  <summary className="cursor-pointer font-medium text-ink">Secours sans réseau (démarrer ce téléphone seul)</summary>
                  <p className="mt-1.5 text-ink/65">
                    En mode normal, démarre les {phones} téléphones ensemble depuis le bloc d’appairage ci-dessus. Utilise ce bouton uniquement s’il n’y a pas de connexion entre les téléphones.
                  </p>
                  <button className="btn-ghost mt-2 w-full" disabled={working || slot === 0} onClick={() => void start()}>
                    Démarrer ce téléphone seul (secours)
                  </button>
                </details>
              ) : (
                <button className="btn-primary w-full" disabled={working} onClick={() => void start()}>
                  Démarrer l’enregistrement
                </button>
              )}
            </>
          ) : (
            <div className="space-y-2 text-sm text-ink/70">
              <p>Sur cet appareil, importe directement ton fichier vidéo (jusqu’à 5 Go sur Cloudflare R2).</p>
              <button type="button" onClick={() => setViewMode('import')} className="btn-primary w-full">
                Passer à l’import vidéo →
              </button>
              {platform.isIOS && platform.supportsMediaRecorder && (
                <button type="button" onClick={() => setIosTrial(true)} className="btn-ghost w-full">
                  Essayer de filmer dans l’app (iPhone, à l’essai)
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {paused && <section className="card space-y-2 text-sm">
        <p>{capture.nextIdx} segment(s) sauvegardé(s). Tu peux reprendre ou terminer cette vidéo.</p>
        <button className="btn-ghost w-full" disabled={working} onClick={() => void stop()}>Terminer la vidéo sauvegardée</button>
      </section>}

      {capture && !capture.deviceLabel && <CaptureProfileQuestion onChoose={chooseProfile} />}
      <section className="card space-y-2.5 text-sm">
        <label className="label">Mode d’envoi
          <select className="input mt-1" value={mode} onChange={(e) => {
            const next = e.target.value as UploadMode
            setMode(next)
            setUploadMode(next)
          }}>
            {Object.entries(modeLabels).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
          </select>
        </label>
        <p role="status">{queued.length} segment(s) sur cet appareil{activeUpload ? ' · Envoi en cours' : ''}
          {progress !== null ? ` · ${progress} %` : ''}</p>
        {activeUpload && (
          <progress max={100} value={progress ?? undefined} className="h-2 w-full overflow-hidden rounded-full accent-pitch" />
        )}
        {mode === 'wifi' && online && !canUpload() && <p className="text-ink/65">
          Wi-Fi non confirmé par le navigateur. Clique ci-dessous pour envoyer immédiatement.
        </p>}
        {hasWork && <button className="btn-ghost w-full" disabled={!online || activeUpload}
          onClick={async () => {
            setError('')
            try {
              if (mode === 'wifi' && !canUpload()) {
                setMode('mobile')
                setUploadMode('mobile')
              }
              await syncQueuedMatch(matchId, owner)
              await processQueue({ manual: true, matchId, onProgress: ({ percent }) => setProgress(percent) })
            }
            catch (err) { setError((err as Error).message) }
            finally { setProgress(null); await refresh() }
          }}>Envoyer ou reprendre maintenant</button>}
        {queue.filter((item) => item.status === 'error').map((item) => <p key={item.id} className="text-alert">{item.error}</p>)}
        <p className="text-xs text-ink/55">Les segments restent sur cet appareil jusqu’à confirmation serveur.</p>
      </section>
      {!capturing && online && draft?.visibility !== 'private' && <section className="card space-y-3">
        <h2 className="font-semibold">Inviter les participants</h2>
        {sharing ? <div className="space-y-2 text-center">
          <img src={sharing.qr} alt="QR d’invitation au match" className="mx-auto w-36 rounded bg-white p-2" />
          <a href={sharing.url} className="block font-semibold underline">Code du match {sharing.code}</a>
        </div> : <button className="btn-ghost w-full" onClick={() => void showInvitation()}>Afficher le code du match</button>}
      </section>}
      {!capturing && (
        <div className="grid gap-2 sm:grid-cols-2">
          <Link to="/" className="btn-ghost w-full">← Retour aux matchs</Link>
          <Link to={online ? `/match/${matchId}` : '/'} className="btn-primary w-full">
            {online ? 'Continuer vers la fiche & Analyse IA →' : 'Matchs de cet appareil'}
          </Link>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-alert">{error}</p>}
    </div>
  )
}
