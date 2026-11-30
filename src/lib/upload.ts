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
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function enqueueSegment(item: Omit<QueueItem, 'status' | 'attempts'>): Promise<void> {
  await tx('readwrite', (s) => s.put({ ...item, status: 'pending', attempts: 0 } as QueueItem))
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

/** Réseau jugé économe : on diffère l'envoi si l'utilisateur a choisi « Wi-Fi seulement ». */
export function isMeteredConnection(): boolean {
  const c = (navigator as Navigator & {
    connection?: { type?: string; effectiveType?: string; saveData?: boolean }
  }).connection
  if (!c) return false
  if (c.saveData) return true
  if (c.type && c.type !== 'wifi' && c.type !== 'ethernet') return true
  return ['slow-2g', '2g', '3g'].includes(c.effectiveType ?? '')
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
  wifiOnly?: boolean
  onProgress?: (p: UploadProgress) => void
  onItemDone?: (item: QueueItem) => void
}): Promise<void> {
  if (running) return
  if (!navigator.onLine) return
  if (opts?.wifiOnly && isMeteredConnection()) return
  running = true
  try {
    const db = await openDb()
    const all = await new Promise<QueueItem[]>((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll()
      req.onsuccess = () => resolve(req.result as QueueItem[])
      req.onerror = () => reject(req.error)
    })
    const pending = all
      .filter((i) => (i.status === 'pending' || i.status === 'error') && i.attempts < 10 && i.blob)
      .sort((a, b) => a.idx - b.idx)

    const { data: session } = await supabase.auth.getSession()
    const token = session.session?.access_token
    if (!token) return

    for (const item of pending) {
      await patchItem(item.id, { status: 'uploading' })
      try {
        await uploadOne(item, token, opts?.onProgress)
        await patchItem(item.id, { status: 'done' })
        await markSegmentUploaded(item)
        opts?.onItemDone?.(item)
        // Le fichier local n'est supprimé qu'après confirmation serveur.
        await removeItem(item.id)
      } catch (e) {
        await patchItem(item.id, {
          status: 'error',
          attempts: item.attempts + 1,
          error: (e as Error).message,
        })
      }
    }
  } finally {
    running = false
  }
}

function uploadOne(
  item: QueueItem,
  token: string,
  onProgress?: (p: UploadProgress) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!item.blob) return reject(new Error('segment absent du stockage local'))
    const upload = new tus.Upload(item.blob, {
      endpoint: resumableUploadUrl,
      retryDelays: [0, 3000, 10000, 30000, 60000],
      headers: {
        authorization: `Bearer ${token}`,
        'x-upsert': 'true',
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
      onError: (error) => reject(error),
      onProgress: (sent, total) =>
        onProgress?.({ id: item.id, sent, total, percent: total ? Math.round((sent / total) * 100) : 0 }),
      onSuccess: () => resolve(),
    })
    // Reprise d'un upload interrompu s'il en existe un.
    upload.findPreviousUploads().then((prev) => {
      if (prev.length) upload.resumeFromPreviousUpload(prev[0])
      upload.start()
    })
  })
}

async function markSegmentUploaded(item: QueueItem): Promise<void> {
  await supabase
    .from('recording_segments')
    .update({ uploaded: true, uri: `${item.bucket}/${item.path}`, bytes: item.bytes })
    .eq('recording_id', item.recordingId)
    .eq('idx', item.idx)
}

/** Démarre les reprises automatiques : retour du réseau, retour au premier plan, et toutes les 30 s. */
export function startQueueWatcher(opts?: { wifiOnly?: boolean }): () => void {
  const tick = () => void processQueue(opts)
  window.addEventListener('online', tick)
  document.addEventListener('visibilitychange', tick)
  const interval = window.setInterval(tick, 30_000)
  tick()
  return () => {
    window.removeEventListener('online', tick)
    document.removeEventListener('visibilitychange', tick)
    clearInterval(interval)
  }
}
