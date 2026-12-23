import { runpodStatusLabel } from './runpodStatus'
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

/**
 * Met en file puis soumet le calcul à RunPod Serverless. Depuis le Lot 5A, aucune
 * élévation admin n'est requise : la RPC `queue_cloud_analysis` et l'Edge Function
 * vérifient côté serveur que l'appelant est responsable du match ou super admin.
 */
export async function launchAndTrackRunpod(opts: {
  recordingId: string
  sampleFps?: 5 | 10
  ensureAdmin?: () => Promise<boolean>
}): Promise<RunpodLaunchResult> {
  const { requestCloudAnalysis } = await import('./cloudDispatch')
  return requestCloudAnalysis(opts.recordingId, opts.sampleFps === 10 ? 10 : 5)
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
    progress?: number
    continuation?: number
  } | null
  if (!res) return { ok: false, jobId, message: 'Réponse RunPod vide.' }
  if (res.runpodStatus === 'PARTIAL' && res.ok) {
    return {
      ok: true, jobId, remoteId: res.remoteId, runpodStatus: 'PARTIAL',
      message: `Match long : ${res.progress ?? '—'} % analysés, la suite repart automatiquement (reprise ${res.continuation ?? ''}).`,
    }
  }
  if (res.runpodStatus === 'PREPARED') {
    return { ok: true, jobId, remoteId: res.remoteId, runpodStatus: 'PREPARED', message: 'Vue du terrain prête : place les repères, puis lance l’analyse.' }
  }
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
    message: `Analyse #${jobId} · ${runpodStatusLabel(res.runpodStatus)}`,
  }
}

