import { supabase } from './supabase'

export const LOCAL_STUDIO_URL = 'http://127.0.0.1:48763'

/** Construit l'URL de protocole Windows `sunu-studio://` pour ouvrir le Studio PC sur un match donné. */
export function buildStudioProtocolUrl(matchId?: string): string {
  const clean = (matchId ?? '').trim()
  return clean ? `sunu-studio://open?match=${encodeURIComponent(clean)}` : 'sunu-studio://open'
}

/** Ouvre le Studio local via HTTP s'il tourne déjà, ou démarre l'application via `sunu-studio://`. */
export async function openLocalStudio(matchId?: string): Promise<{ ok: boolean; via: 'http' | 'protocol'; message: string }> {
  const targetHttp = matchId ? `${LOCAL_STUDIO_URL}/?match=${encodeURIComponent(matchId)}` : `${LOCAL_STUDIO_URL}/`
  try {
    const res = await fetch(`${LOCAL_STUDIO_URL}/api/instance`, {
      method: 'GET',
      signal: AbortSignal.timeout(800),
    })
    if (res.ok) {
      window.open(targetHttp, '_blank', 'noopener')
      return { ok: true, via: 'http', message: 'Studio local ouvert dans un onglet.' }
    }
  } catch {
    // Le serveur local n'est pas encore démarré : on déclenche le protocole système Windows.
  }
  window.location.assign(buildStudioProtocolUrl(matchId))
  return {
    ok: true,
    via: 'protocol',
    message: 'Ouverture de SUNU MATCH Studio sur ce PC… (si rien ne s’ouvre, exécute scripts/installer-studio.ps1 une fois).',
  }
}

export interface RunpodLaunchResult {
  ok: boolean
  jobId?: number
  remoteId?: string | null
  runpodStatus?: string
  needsSecrets?: boolean
  message: string
}

async function extractEdgeError(error: unknown): Promise<{ message: string; needsSecrets: boolean }> {
  const obj = error as { message?: string; context?: Response }
  if (obj?.context && typeof obj.context.clone === 'function') {
    try {
      const payload = (await obj.context.clone().json()) as { error?: string; needsSecrets?: boolean }
      if (payload?.error) {
        return { message: payload.error, needsSecrets: Boolean(payload.needsSecrets) }
      }
    } catch {
      // Fallback sur le message brut.
    }
  }
  return { message: obj?.message ?? 'Erreur lors de la communication avec RunPod.', needsSecrets: false }
}

/** Met en file Postgres puis soumet réellement le calcul à l'API RunPod Serverless via Edge Function. */
export async function launchAndTrackRunpod(opts: {
  recordingId: string
  sampleFps?: 5 | 10
  ensureAdmin: () => Promise<boolean>
}): Promise<RunpodLaunchResult> {
  const ok = await opts.ensureAdmin()
  if (!ok) {
    return { ok: false, message: 'Mode super-administrateur requis pour RunPod.' }
  }
  const { data: jobData, error: queueErr } = await supabase.rpc('queue_runpod_analysis', {
    p_recording_id: opts.recordingId.trim(),
  })
  if (queueErr || jobData == null) {
    return { ok: false, message: `Erreur file RunPod : ${queueErr?.message ?? 'inconnue'}` }
  }
  const jobId = Number(jobData)
  const sampleFps = opts.sampleFps === 5 ? 5 : 10
  const { data: dispData, error: dispErr } = await supabase.functions.invoke('dispatch-runpod', {
    body: { action: 'dispatch', jobId, sampleFps },
  })
  if (dispErr) {
    const parsed = await extractEdgeError(dispErr)
    return {
      ok: false,
      jobId,
      needsSecrets: parsed.needsSecrets,
      message: `Tâche #${jobId} en file, mais envoi RunPod bloqué : ${parsed.message}`,
    }
  }
  const payload = dispData as { ok?: boolean; remoteId?: string; runpodStatus?: string; error?: string } | null
  if (!payload?.ok || !payload.remoteId) {
    return {
      ok: false,
      jobId,
      message: `Tâche #${jobId} non soumise à RunPod : ${payload?.error ?? 'aucun identifiant retourné'}`,
    }
  }
  return {
    ok: true,
    jobId,
    remoteId: payload.remoteId,
    runpodStatus: payload.runpodStatus ?? 'IN_QUEUE',
    message: `RunPod Serverless démarré (#${jobId} · ${payload.remoteId}). Tu peux quitter l’app, une notification arrivera à la fin.`,
  }
}

/** Interroge le statut RunPod d'une tâche existante et publie les résultats dès qu'elle est terminée. */
export async function pollRunpodJob(jobId: number): Promise<RunpodLaunchResult> {
  const { data, error } = await supabase.functions.invoke('dispatch-runpod', {
    body: { action: 'poll', jobId },
  })
  if (error) {
    const parsed = await extractEdgeError(error)
    return { ok: false, jobId, needsSecrets: parsed.needsSecrets, message: parsed.message }
  }
  const res = data as {
    ok?: boolean
    remoteId?: string | null
    runpodStatus?: string
    jobStatus?: string
    error?: string
  } | null
  if (!res) return { ok: false, jobId, message: 'Réponse RunPod vide.' }
  if (res.jobStatus === 'done') {
    return { ok: true, jobId, remoteId: res.remoteId, runpodStatus: 'COMPLETED', message: 'Analyse RunPod terminée et publiée ✓' }
  }
  if (!res.ok) {
    return { ok: false, jobId, remoteId: res.remoteId, runpodStatus: res.runpodStatus, message: res.error ?? 'Échec RunPod.' }
  }
  return {
    ok: true,
    jobId,
    remoteId: res.remoteId,
    runpodStatus: res.runpodStatus,
    message: `RunPod #${jobId} (${res.remoteId ?? '—'}) · statut : ${res.runpodStatus ?? 'en file'}`,
  }
}
