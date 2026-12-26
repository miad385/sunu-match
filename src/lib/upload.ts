/**
 * File d'upload persistante et reprenable.
 *
 * Contrainte de terrain : au Sénégal, le réseau au bord d'un terrain est
 * irrégulier. Le téléphone peut perdre la 4G pendant vingt minutes. Donc :
 *  - chaque segment est stocké en IndexedDB dès qu'il est produit ;
 *  - l'upload utilise TUS (reprise à l'octet près, morceaux de 6 Mo) ;
 *  - rien n'est supprimé du téléphone avant confirmation du serveur ;
 *  - mode « Wi-Fi seulement » : filmer sans réseau, tout envoyer le soir.
 */
import * as tus from 'tus-js-client'
import { supabase, resumableUploadUrl } from './supabase'
import { FEATURES } from './features'
import { r2UploadEnabled, uploadSizeError } from './upload-limit'
import { canUpload, connection } from './uploadPolicy'
import { syncQueuedMatch } from './fieldDraft'
import { readCapture } from './localCapture'

const DB_NAME = 'sunu-match-uploads'
const STORE = 'queue'
const DB_VERSION = 1

export const R2_PART_SIZE = 8 * 1024 * 1024
export const R2_MULTIPART_MIN_BYTES = 16 * 1024 * 1024

export interface R2MultipartPart {
  partNumber: number
  etag: string
}

export interface R2MultipartState {
  key: string
  uploadId: string
  partSize: number
  parts: R2MultipartPart[]
}

export type QueueStatus = 'pending' | 'uploading' | 'done' | 'error'

export interface QueueItem {
  id: string
  matchId: string
  recordingId: string
  idx: number
  bucket: string
  path: string
  mimeType: string
  bytes: number
  startedAt: number
  durationMs: number
  status: QueueStatus
  attempts: number
  nextRetryAt?: number
  r2Upload?: R2MultipartState
  error?: string
  blob?: Blob
  kind?: 'sensors' | 'complete'
  ownerId?: string
  final?: boolean
  stored?: boolean
}

/** Calcule le délai d'attente exponentiel (5 s → 5 min) après une coupure réseau. */
export function computeRetryDelayMs(attempts: number): number {
  const step = Math.max(0, Math.min(6, attempts))
  return Math.min(300_000, 5_000 * 2 ** step)
}

/** Découpe une taille totale en tranches 1-indexées de taille `partSize`. */
export function buildPartRanges(
  totalBytes: number,
  partSize = R2_PART_SIZE,
): Array<{ partNumber: number; start: number; end: number }> {
  if (totalBytes <= 0 || partSize <= 0) return []
  const ranges: Array<{ partNumber: number; start: number; end: number }> = []
  let start = 0
  let partNumber = 1
  while (start < totalBytes) {
    const end = Math.min(totalBytes, start + partSize)
    ranges.push({ partNumber, start, end })
    start = end
    partNumber += 1
  }
  return ranges
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' })
        store.createIndex('byStatus', 'status')
        store.createIndex('byRecording', 'recordingId')
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    const req = fn(t.objectStore(STORE))
    t.oncomplete = () => { db.close(); resolve(req.result) }
    t.onabort = () => { db.close(); reject(t.error ?? req.error) }
  })
}

export async function enqueueSegment(item: Omit<QueueItem, 'status' | 'attempts'>): Promise<void> {
  const error = uploadSizeError(item.blob?.size ?? item.bytes)
  await tx('readwrite', (s) => s.put({ ...item, status: error ? 'error' : 'pending', attempts: 0, error } satisfies QueueItem))
}

export async function listQueue(recordingId?: string): Promise<QueueItem[]> {
  const all = await tx<QueueItem[]>('readonly', (s) => s.getAll() as unknown as IDBRequest<QueueItem[]>)
  const items = recordingId ? all.filter((i) => i.recordingId === recordingId) : all
  return items.sort((a, b) => a.idx - b.idx).map(({ blob: _blob, ...rest }) => rest as QueueItem)
}

async function getItem(id: string): Promise<QueueItem | undefined> {
  return tx<QueueItem | undefined>('readonly', (s) => s.get(id) as unknown as IDBRequest<QueueItem | undefined>)
}

async function patchItem(id: string, patch: Partial<QueueItem>): Promise<void> {
  const current = await getItem(id)
  if (!current) return
  await tx('readwrite', (s) => s.put({ ...current, ...patch }))
}

async function removeItem(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id) as unknown as IDBRequest<undefined>)
}

export interface UploadProgress {
  id: string
  sent: number
  total: number
  percent: number
}

let running = false

/**
 * Traite la file. Idempotent : on peut l'appeler à chaque reprise de réseau,
 * à chaque retour au premier plan, ou toutes les 30 secondes.
 */
export async function processQueue(opts?: {
  manual?: boolean
  matchId?: string
  onProgress?: (p: UploadProgress) => void
  onItemDone?: (item: QueueItem) => void
}): Promise<void> {
  if (running) return
  if (!canUpload(opts?.manual)) return
  running = true
  try {
    const all = await tx<QueueItem[]>('readonly', (s) => s.getAll() as IDBRequest<QueueItem[]>)
    const now = Date.now()
    const pending = all
      .filter((i) => !opts?.matchId || i.matchId === opts.matchId)
      .filter((i) => opts?.manual || (i.attempts < 10 && (!i.nextRetryAt || i.nextRetryAt <= now)))
      .filter((i) => i.blob || i.kind === 'complete')
      .sort((a, b) => a.idx - b.idx)

    const { data: session } = await supabase.auth.getSession()
    const token = session.session?.access_token
    const owner = session.session?.user.id
    if (!token || !owner) return
    const prepared = new Set<string>()

    for (const item of pending) {
      if (!canUpload(opts?.manual)) break
      if (item.ownerId && item.ownerId !== owner) continue
      const sizeError = item.blob ? uploadSizeError(item.blob.size) : null
      if (sizeError) {
        if (item.status !== 'error' || item.error !== sizeError) {
          await patchItem(item.id, { status: 'error', error: sizeError })
        }
        continue
      }
      await patchItem(item.id, { status: 'uploading', error: undefined })
      try {
        if (!prepared.has(item.recordingId)) {
          await prepareRecording(item, owner)
          prepared.add(item.recordingId)
        }
        if (item.kind !== 'complete' && !item.stored) {
          const emitProgress = (p: UploadProgress) => {
            opts?.onProgress?.(p)
            window.dispatchEvent(new CustomEvent('sunu-upload-progress', {
              detail: { matchId: item.matchId, recordingId: item.recordingId, ...p },
            }))
          }
          const useR2 = r2UploadEnabled() && item.kind !== 'sensors'
          if (useR2) {
            const key = await uploadToR2(item, emitProgress, opts?.manual)
            await patchItem(item.id, { stored: true, bucket: 'r2', path: key })
            item.bucket = 'r2'
            item.path = key
          } else {
            const storage = supabase.storage.from(item.bucket)
            const existing = item.status === 'pending' && item.attempts === 0 ? null : await storage.info(item.path)
            if (existing?.data?.size !== item.bytes) await uploadOne(item, token, emitProgress, opts?.manual)
            await patchItem(item.id, { stored: true })
          }
          window.dispatchEvent(new CustomEvent('sunu-upload-progress', {
            detail: { matchId: item.matchId, recordingId: item.recordingId, percent: 100 },
          }))
        }
        if (!item.kind) await markSegmentUploaded(item)
        if (item.final || item.kind === 'complete') {
          const outstanding = (await listQueue(item.recordingId)).some((segment) => segment.id !== item.id && segment.kind !== 'sensors')
          if (outstanding) {
            await patchItem(item.id, { status: 'pending' })
            continue
          }
          const details = readCapture(item.recordingId, owner)
          const { error: recordingError } = await supabase.from('recordings')
            .update({ status: 'uploaded', ...(details && { duration_ms: details.durationMs, capture_profile: details.camera }) }).eq('id', item.recordingId).eq('status', 'uploading')
          if (recordingError) throw recordingError
          const { error: matchError } = await supabase.from('matches')
            .update({ status: 'uploaded' }).eq('id', item.matchId).eq('status', 'recording')
          if (matchError) throw matchError
          // Captation et import passent tous deux ici, même après une reprise hors ligne.
          // Le dernier segment reste dans la file tant que l’enfilement n’est pas confirmé.
          const { error: enqueueError } = await supabase.rpc('enqueue_job', {
            p_match_id: item.matchId, p_type: 'ingest', p_recording_id: item.recordingId,
          })
          if (enqueueError && !(enqueueError.code === '23505'
            && enqueueError.message.includes('jobs_one_active_ingest_per_recording'))) throw enqueueError
        }
        opts?.onItemDone?.(item)
        // Le fichier local n'est supprimé qu'après confirmation serveur.
        await removeItem(item.id)
      } catch (e) {
        if (!canUpload(opts?.manual)) { await patchItem(item.id, { status: 'pending', nextRetryAt: undefined }); break }
        const nextAttempts = item.attempts + 1
        await patchItem(item.id, {
          status: 'error',
          attempts: nextAttempts,
          nextRetryAt: Date.now() + computeRetryDelayMs(nextAttempts),
          error: (e as { message?: string }).message || 'L’envoi a échoué. Le segment est conservé ici.',
        })
      }
    }
  } finally {
    running = false
  }
}

async function invokePresign(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('presign-r2-upload', { body })
  if (error || !data) {
    let detail = (data as { error?: string } | null)?.error
    const ctx = (error as { context?: Response } | null)?.context
    if (!detail && ctx && typeof ctx.json === 'function') {
      try {
        const parsed = (await ctx.clone().json()) as { error?: string }
        detail = parsed?.error
      } catch { /* ignore JSON parse fallback */ }
    }
    throw new Error(detail || error?.message || 'Service Cloudflare R2 indisponible.')
  }
  return data as Record<string, unknown>
}

function putBlobWithAbort(opts: {
  url: string
  body: Blob
  contentType?: string
  manual: boolean
  onProgress?: (loaded: number, total: number) => void
}): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const stopIfNeeded = () => { if (!canUpload(opts.manual)) xhr.abort() }
    const cleanup = () => {
      window.removeEventListener('offline', stopIfNeeded)
      window.removeEventListener('sunu-upload-policy', stopIfNeeded)
    }
    window.addEventListener('offline', stopIfNeeded)
    window.addEventListener('sunu-upload-policy', stopIfNeeded)
    xhr.open('PUT', opts.url, true)
    if (opts.contentType) xhr.setRequestHeader('Content-Type', opts.contentType)
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) opts.onProgress?.(ev.loaded, ev.total)
    }
    xhr.onload = () => {
      cleanup()
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(xhr.getResponseHeader('ETag') ?? xhr.getResponseHeader('etag'))
      } else {
        reject(new Error(`Envoi R2 refusé (${xhr.status}).`))
      }
    }
    xhr.onerror = () => {
      cleanup()
      reject(new Error('Connexion perdue pendant l’envoi R2.'))
    }
    xhr.onabort = () => {
      cleanup()
      reject(new Error('Envoi mis en pause.'))
    }
    xhr.send(opts.body)
  })
}

async function uploadToR2Multipart(
  item: QueueItem,
  onProgress?: (p: UploadProgress) => void,
  manual = false,
): Promise<string> {
  if (!item.blob) throw new Error('segment absent du stockage local')
  const totalBytes = item.blob.size
  let state = item.r2Upload

  if (!state || !state.uploadId || !state.key) {
    const init = await invokePresign({
      action: 'multipart-init',
      matchId: item.matchId,
      recordingId: item.recordingId,
      path: item.path,
      contentType: item.mimeType || 'video/mp4',
      bytes: totalBytes,
    })
    state = {
      key: String(init.key ?? ''),
      uploadId: String(init.uploadId ?? ''),
      partSize: R2_PART_SIZE,
      parts: [],
    }
    if (!state.key || !state.uploadId) throw new Error('Initialisation multipart R2 incomplète.')
    item.r2Upload = state
    await patchItem(item.id, { r2Upload: state })
  }

  const ranges = buildPartRanges(totalBytes, state.partSize || R2_PART_SIZE)
  const doneMap = new Map<number, string>(state.parts.map((p) => [p.partNumber, p.etag]))
  let uploadedBefore = 0
  for (const r of ranges) {
    if (doneMap.has(r.partNumber)) uploadedBefore += r.end - r.start
  }

  for (const r of ranges) {
    if (doneMap.has(r.partNumber)) continue
    if (!canUpload(manual)) throw new Error('Envoi mis en pause.')
    const signed = await invokePresign({
      action: 'multipart-part',
      matchId: item.matchId,
      recordingId: item.recordingId,
      path: item.path,
      uploadId: state.uploadId,
      partNumber: r.partNumber,
    })
    const partUrl = String(signed.url ?? '')
    if (!partUrl) throw new Error(`URL R2 manquante pour le morceau ${r.partNumber}.`)
    const slice = item.blob.slice(r.start, r.end)
    const rawEtag = await putBlobWithAbort({
      url: partUrl,
      body: slice,
      manual,
      onProgress: (loaded) => {
        const sent = Math.min(totalBytes, uploadedBefore + loaded)
        onProgress?.({ id: item.id, sent, total: totalBytes, percent: Math.round((sent / totalBytes) * 100) })
      },
    })
    const cleanEtag = (rawEtag ?? '').replace(/["\s]/g, '')
    if (!cleanEtag) {
      throw new Error('ETag R2 absent en réponse navigateur (vérifie ExposeHeaders: ETag sur CORS R2).')
    }
    doneMap.set(r.partNumber, cleanEtag)
    uploadedBefore += r.end - r.start
    const updatedParts = [...doneMap.entries()]
      .map(([partNumber, etag]) => ({ partNumber, etag }))
      .sort((a, b) => a.partNumber - b.partNumber)
    state = { ...state, parts: updatedParts }
    item.r2Upload = state
    await patchItem(item.id, { r2Upload: state })
  }

  const finalParts = [...doneMap.entries()]
    .map(([partNumber, etag]) => ({ partNumber, etag }))
    .sort((a, b) => a.partNumber - b.partNumber)

  await invokePresign({
    action: 'multipart-complete',
    matchId: item.matchId,
    recordingId: item.recordingId,
    path: item.path,
    uploadId: state.uploadId,
    parts: finalParts,
  })
  await patchItem(item.id, { r2Upload: undefined })
  return state.key
}

async function uploadToR2(
  item: QueueItem,
  onProgress?: (p: UploadProgress) => void,
  manual = false,
): Promise<string> {
  if (!item.blob) throw new Error('segment absent du stockage local')
  let key: string
  if (FEATURES.r2Multipart && item.blob.size >= R2_MULTIPART_MIN_BYTES) {
    key = await uploadToR2Multipart(item, onProgress, manual)
  } else {
    const data = await invokePresign({
      action: 'put',
      matchId: item.matchId,
      recordingId: item.recordingId,
      path: item.path,
      bytes: item.blob.size,
    })
    if (!data.url || !data.key) throw new Error('URL Cloudflare R2 indisponible.')
    await putBlobWithAbort({
      url: String(data.url),
      body: item.blob,
      contentType: item.mimeType || 'video/mp4',
      manual,
      onProgress: (sent, total) => {
        onProgress?.({ id: item.id, sent, total, percent: total ? Math.round((sent / total) * 100) : 0 })
      },
    })
    key = String(data.key)
  }
  if (item.final || item.idx === 0) {
    await supabase.from('recordings').update({ raw_uri: `r2://${key}` }).eq('id', item.recordingId)
  }
  return key
}

function uploadOne(
  item: QueueItem,
  token: string,
  onProgress?: (p: UploadProgress) => void,
  manual = false,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!item.blob) return reject(new Error('segment absent du stockage local'))
    const c = connection()
    const clean = () => {
      window.removeEventListener('offline', stopIfNeeded)
      window.removeEventListener('sunu-upload-policy', stopIfNeeded)
      c?.removeEventListener('change', stopIfNeeded)
    }
    const failed = (error: Error) => { clean(); reject(error) }
    const stopIfNeeded = () => {
      if (!canUpload(manual)) void upload.abort(false).finally(() => failed(new Error('Envoi mis en pause.')))
    }
    const upload = new tus.Upload(item.blob, {
      endpoint: resumableUploadUrl,
      retryDelays: [0, 3000, 10000, 30000, 60000],
      headers: {
        authorization: `Bearer ${token}`,
      },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      metadata: {
        bucketName: item.bucket,
        objectName: item.path,
        contentType: item.mimeType || 'video/mp4',
        cacheControl: '3600',
      },
      chunkSize: 6 * 1024 * 1024, // la taille attendue par le Storage Supabase
      onError: failed,
      onProgress: (sent, total) =>
        onProgress?.({ id: item.id, sent, total, percent: total ? Math.round((sent / total) * 100) : 0 }),
      onSuccess: () => { clean(); resolve() },
    })
    // Reprise d'un upload interrompu s'il en existe un.
    window.addEventListener('offline', stopIfNeeded)
    window.addEventListener('sunu-upload-policy', stopIfNeeded)
    c?.addEventListener('change', stopIfNeeded)
    upload.findPreviousUploads().then((prev) => {
      if (!canUpload(manual)) { failed(new Error('Envoi mis en pause.')); return }
      if (prev.length) upload.resumeFromPreviousUpload(prev[0])
      upload.start()
    }).catch(failed)
  })
}

async function markSegmentUploaded(item: QueueItem): Promise<void> {
  const { error } = await supabase
    .from('recording_segments')
    .upsert({
      recording_id: item.recordingId, idx: item.idx, uploaded: true,
      uri: `${item.bucket}/${item.path}`, bytes: item.bytes,
      started_at: new Date(item.startedAt).toISOString(), duration_ms: item.durationMs || null,
    }, { onConflict: 'recording_id,idx' })
    .select('id').single()
  if (error) throw error
}

/** Inscrit la fin de capture même si un dernier segment n’est pas nécessaire. */
export async function enqueueEnd(item: Pick<QueueItem, 'recordingId' | 'matchId' | 'ownerId'>) {
  await enqueueSegment({
    ...item, id: item.recordingId + '-end', kind: 'complete', idx: Number.MAX_SAFE_INTEGER,
    bytes: 0, startedAt: Date.now(), durationMs: 0, bucket: 'segments', path: '', mimeType: '',
  })
}

async function prepareRecording(item: QueueItem, owner: string) {
  const details = readCapture(item.recordingId, owner)
  if (!details) return
  await syncQueuedMatch(item.matchId, owner)
  const { error } = await supabase.from('recordings').insert({
    id: details.id, match_id: item.matchId, source: details.source, position: details.position,
    capture_profile: details.camera, started_at: new Date(details.createdAt).toISOString(),
    device_label: details.deviceLabel ?? null,
    status: 'uploading',
  })
  if (error && error.code !== '23505') throw error
  const response = await supabase.from('matches').update({ status: 'recording' })
    .eq('id', item.matchId).eq('status', 'draft')
  if (response.error) throw response.error
}

/** Reprend les uploads autorisés lorsque le réseau ou la visibilité changent. */
export function startQueueWatcher(): () => void {
  const tick = () => {
    if (!document.hidden) void processQueue().catch(() => undefined)
  }
  const c = connection()
  window.addEventListener('online', tick)
  window.addEventListener('sunu-upload-policy', tick)
  document.addEventListener('visibilitychange', tick)
  c?.addEventListener('change', tick)
  const interval = window.setInterval(tick, 30_000)
  tick()
  return () => {
    window.removeEventListener('online', tick)
    window.removeEventListener('sunu-upload-policy', tick)
    document.removeEventListener('visibilitychange', tick)
    c?.removeEventListener('change', tick)
    clearInterval(interval)
  }
}
