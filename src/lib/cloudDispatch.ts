import { supabase } from './supabase'

/**
 * Lot 5A — Moteur d'analyse IA de la plateforme.
 *
 * RunPod Serverless (GPU en ligne) est le moteur par défaut pour tous les comptes.
 * Seul le Super Admin peut choisir le PC local (Studio RTX) pour ses tests ;
 * ce choix est mémorisé sur son navigateur uniquement.
 */
export type AnalysisEngine = 'runpod' | 'local'

const ENGINE_KEY = 'sunu.analysisEngine'

/** Moteur préféré mémorisé (défaut : RunPod). Ne vaut que pour le super admin. */
export function getEnginePreference(): AnalysisEngine {
  try {
    return window.localStorage.getItem(ENGINE_KEY) === 'local' ? 'local' : 'runpod'
  } catch {
    return 'runpod'
  }
}

/** Mémorise le moteur choisi par le super admin. */
export function setEnginePreference(engine: AnalysisEngine): void {
  try {
    window.localStorage.setItem(ENGINE_KEY, engine)
  } catch {
    // Stockage indisponible (navigation privée) : le défaut RunPod s'applique.
  }
}

/** Moteur effectivement utilisé : le PC local n'est possible que pour un super admin. */
export function resolveEngine(isSuperAdmin: boolean, preference: AnalysisEngine = getEnginePreference()): AnalysisEngine {
  return isSuperAdmin && preference === 'local' ? 'local' : 'runpod'
}

export interface CloudDispatchResult {
  ok: boolean
  jobId?: number
  remoteId?: string | null
  runpodStatus?: string
  needsSecrets?: boolean
  message: string
}

async function edgeErrorMessage(error: unknown): Promise<{ message: string; needsSecrets: boolean }> {
  const obj = error as { message?: string; context?: Response }
  if (obj?.context && typeof obj.context.clone === 'function') {
    try {
      const payload = (await obj.context.clone().json()) as { error?: string; needsSecrets?: boolean }
      if (payload?.error) return { message: payload.error, needsSecrets: Boolean(payload.needsSecrets) }
    } catch {
      // Réponse non JSON : on garde le message brut.
    }
  }
  return { message: obj?.message ?? 'Le service d’analyse en ligne ne répond pas.', needsSecrets: false }
}

/**
 * Met la détection en file RunPod (RPC `queue_cloud_analysis`, idempotente) puis
 * la soumet au GPU en ligne via l'Edge Function `dispatch-runpod`.
 * Fonctionne pour tout responsable du match ; aucune élévation admin nécessaire.
 */
export async function requestCloudAnalysis(recordingId: string, sampleFps: 5 | 10 = 5): Promise<CloudDispatchResult> {
  const { data: jobData, error: queueErr } = await supabase.rpc('queue_cloud_analysis', {
    p_recording_id: recordingId.trim(),
  })
  if (queueErr || jobData == null) {
    return { ok: false, message: queueErr?.message ?? 'Mise en file de l’analyse impossible.' }
  }
  const jobId = Number(jobData)
  const { data, error } = await supabase.functions.invoke('dispatch-runpod', {
    body: { action: 'dispatch', jobId, sampleFps },
  })
  if (error) {
    const parsed = await edgeErrorMessage(error)
    return {
      ok: false,
      jobId,
      needsSecrets: parsed.needsSecrets,
      // Garde-fou alpha (liste blanche, quota 24 h) : message tel quel, sans jargon technique.
      message: /^(Alpha privée|Limite alpha)/.test(parsed.message)
        ? parsed.message
        : `Analyse #${jobId} en file, envoi au GPU en ligne bloqué : ${parsed.message}`,
    }
  }
  const payload = data as { ok?: boolean; remoteId?: string; runpodStatus?: string; error?: string } | null
  if (!payload?.ok || !payload.remoteId) {
    return { ok: false, jobId, message: payload?.error ?? `Analyse #${jobId} non soumise (aucun identifiant retourné).` }
  }
  return {
    ok: true,
    jobId,
    remoteId: payload.remoteId,
    runpodStatus: payload.runpodStatus ?? 'IN_QUEUE',
    message: 'Analyse lancée sur le GPU en ligne. Tu peux fermer l’app : une notification arrivera à la fin.',
  }
}

/**
 * Point d'entrée unique pour (re)lancer la détection d'un enregistrement.
 * - Défaut, et tout compte standard : RunPod en ligne.
 * - Super admin ayant choisi « PC local » : file Postgres classique prise par le Studio.
 */
export async function startDetection(opts: {
  matchId: string
  recordingId: string
  sampleFps?: 5 | 10
}): Promise<CloudDispatchResult> {
  let engine: AnalysisEngine = 'runpod'
  if (getEnginePreference() === 'local') {
    // Le choix « PC local » n'est honoré que si le serveur confirme le rôle super admin.
    const { data: isSuper } = await supabase.rpc('is_super_admin')
    engine = resolveEngine(Boolean(isSuper))
  }
  if (engine === 'local') {
    const { data: active } = await supabase.from('jobs').select('id')
      .eq('recording_id', opts.recordingId).eq('type', 'detect')
      .in('status', ['queued', 'running']).limit(1)
    if (active?.length) return { ok: true, jobId: Number(active[0].id), message: 'Détection déjà en file sur le PC local.' }
    const { data, error } = await supabase.rpc('enqueue_job', {
      p_match_id: opts.matchId, p_type: 'detect', p_recording_id: opts.recordingId,
    })
    if (error) return { ok: false, message: error.message }
    return { ok: true, jobId: Number(data), message: 'Détection en file pour le Studio local (PC RTX).' }
  }
  return requestCloudAnalysis(opts.recordingId, opts.sampleFps ?? 5)
}
