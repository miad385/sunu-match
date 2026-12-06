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
import { r2UploadEnabled, uploadSizeError } from './upload-limit'
import { canUpload, connection } from './uploadPolicy'
import { syncQueuedMatch } from './fieldDraft'
import { readCapture } from './localCapture'

const DB_NAME = 'sunu-match-uploads'
const STORE = 'queue'
const DB_VERSION = 1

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
  error?: string
  blob?: Blob
  kind?: 'sensors' | 'complete'
  ownerId?: string
  final?: boolean
  stored?: boolean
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
    const pending = all
      .filter((i) => !opts?.matchId || i.matchId === opts.matchId)
      .filter((i) => (i.attempts < 10 || opts?.manual) && (i.blob || i.kind === 'complete'))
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
        if (!canUpload(opts?.manual)) { await patchItem(item.id, { status: 'pending' }); break }
        await patchItem(item.id, {
          status: 'error',
          attempts: item.attempts + 1,
          error: (e as { message?: string }).message || 'L’envoi a échoué. Le segment est conservé ici.',
        })
      }
    }
  } finally {
    running = false
  }
}

async function uploadToR2(
  item: QueueItem,
  onProgress?: (p: UploadProgress) => void,
  manual = false,
): Promise<string> {
  if (!item.blob) throw new Error('segment absent du stockage local')
  const { data, error } = await supabase.functions.invoke('presign-r2-upload', {
    body: { matchId: item.matchId, recordingId: item.recordingId, path: item.path },
  })
  if (error || !data?.url || !data?.key) {
    let detail = (data as { error?: string } | null)?.error
    const ctx = (error as { context?: Response } | null)?.context
    if (!detail && ctx && typeof ctx.json === 'function') {
      try {
        const body = await ctx.clone().json() as { error?: string }
        detail = body?.error
      } catch { /* ignore JSON parse fallback */ }
    }
    throw new Error(detail || error?.message || 'URL Cloudflare R2 indisponible.')
  }
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const stopIfNeeded = () => { if (!canUpload(manual)) xhr.abort() }
    window.addEventListener('offline', stopIfNeeded)
    window.addEventListener('sunu-upload-policy', stopIfNeeded)
    xhr.open('PUT', String(data.url), true)
    xhr.setRequestHeader('Content-Type', item.mimeType || 'video/mp4')
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        onProgress?.({ id: item.id, sent: ev.loaded, total: ev.total, percent: Math.round((ev.loaded / ev.total) * 100) })
      }
    }
    xhr.onload = () => {
      window.removeEventListener('offline', stopIfNeeded)
      window.removeEventListener('sunu-upload-policy', stopIfNeeded)
      if (xhr.status >= 200 && xhr.status < 300) resolve()
      else reject(new Error(`Envoi R2 refusé (${xhr.status}).`))
    }
    xhr.onerror = () => {
      window.removeEventListener('offline', stopIfNeeded)
      window.removeEventListener('sunu-upload-policy', stopIfNeeded)
      reject(new Error('Connexion perdue pendant l’envoi R2.'))
    }
    xhr.onabort = () => {
      window.removeEventListener('offline', stopIfNeeded)
      window.removeEventListener('sunu-upload-policy', stopIfNeeded)
      reject(new Error('Envoi mis en pause.'))
    }
    xhr.send(item.blob)
  })
  if (item.final || item.idx === 0) {
    await supabase.from('recordings').update({ raw_uri: `r2://${data.key}` }).eq('id', item.recordingId)
  }
  return String(data.key)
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
