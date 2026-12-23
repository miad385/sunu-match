/**
 * Choix de l'objectif pour filmer dans l'application. Un terrain entouré d'un grillage se filme
 * avec l'objectif le plus large (0,5×), alors que le navigateur ouvre l'objectif principal (1×).
 * Android expose souvent un zoom inférieur à 1 ; l'iPhone expose chaque objectif comme une caméra.
 */

const KEY = 'sunu.camera'

export interface RearCamera { id: string; label: string; wide: boolean }

const FRONT = /front|avant|user|facetime/i
const WIDE = /ultra[\s-]?(wide|grand)|0[.,]5/i

/** Caméras arrière, la plus large d'abord quand son nom le dit. */
export function rearCameras(devices: Pick<MediaDeviceInfo, 'kind' | 'deviceId' | 'label'>[]): RearCamera[] {
  return devices
    .filter((d) => d.kind === 'videoinput' && d.deviceId && !FRONT.test(d.label))
    .map((d) => ({ id: d.deviceId, label: d.label, wide: WIDE.test(d.label) }))
    .sort((a, b) => Number(b.wide) - Number(a.wide))
}

export interface OpenedCamera {
  stream: MediaStream
  cameras: RearCamera[]
  /** Caméra effectivement ouverte. */
  cameraId: string
  /** Zoom le plus large disponible sur cette caméra (0,5 à 1), null si non réglable. */
  minZoom: number | null
  zoom: number | null
  wide: boolean
}

type ZoomCapabilities = MediaTrackCapabilities & { zoom?: { min: number; max: number } }
type ZoomSettings = MediaTrackSettings & { zoom?: number }

export function savedCamera(): string | null {
  try { return localStorage.getItem(KEY) } catch { return null }
}

export function saveCamera(id: string): void {
  try { localStorage.setItem(KEY, id) } catch { /* navigation privée : choix valable pour cette fois */ }
}

function constraints(id: string | null): MediaTrackConstraints {
  return {
    ...(id ? { deviceId: { exact: id } } : { facingMode: { ideal: 'environment' } }),
    width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 },
  }
}

async function grab(id: string | null, audio: boolean): Promise<MediaStream> {
  const sound = audio ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : false
  return navigator.mediaDevices.getUserMedia({ video: constraints(id), audio: sound })
}

/** Ouvre la caméra choisie, ou la plus large trouvée si `wide` est demandé. */
export async function openCamera(opts: { audio: boolean; wide: boolean; cameraId?: string | null }): Promise<OpenedCamera> {
  const wanted = opts.cameraId ?? savedCamera()
  let stream: MediaStream
  try {
    stream = await grab(wanted, opts.audio)
  } catch (error) {
    if (!wanted) throw error
    stream = await grab(null, opts.audio) // caméra mémorisée disparue ou renommée
  }
  // Les noms des caméras ne sont lisibles qu'après l'autorisation.
  const cameras = rearCameras(await navigator.mediaDevices.enumerateDevices().catch(() => []))
  let track = stream.getVideoTracks()[0]
  if (opts.wide && !wanted && cameras[0]?.wide && track.getSettings().deviceId !== cameras[0].id) {
    stream.getTracks().forEach((t) => t.stop())
    stream = await grab(cameras[0].id, opts.audio).catch(() => grab(null, opts.audio))
    track = stream.getVideoTracks()[0]
  }
  const caps = (track.getCapabilities?.() ?? {}) as ZoomCapabilities
  const minZoom = caps.zoom && caps.zoom.min < 1 ? caps.zoom.min : null
  if (opts.wide && minZoom !== null) {
    await track.applyConstraints({ advanced: [{ zoom: minZoom } as MediaTrackConstraintSet] }).catch(() => undefined)
  }
  const settings = track.getSettings() as ZoomSettings
  const cameraId = settings.deviceId ?? ''
  const zoom = settings.zoom ?? null
  return {
    stream, cameras, cameraId, minZoom, zoom,
    wide: Boolean(cameras.find((c) => c.id === cameraId)?.wide) || (minZoom !== null && zoom !== null && zoom < 0.95),
  }
}
