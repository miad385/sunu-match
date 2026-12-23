import { metaCoverage, type AnalysisMeta } from './analysis'
import { detectStatusText } from './scoreDisplay'

export type ProgressStepId = 'video' | 'calibration' | 'analysis' | 'review' | 'share'
export type ProgressStepState = 'done' | 'current' | 'warning' | 'error' | 'pending'

export interface ProgressStep {
  id: ProgressStepId
  number: 1 | 2 | 3 | 4 | 5
  title: string
  detail: string
  state: ProgressStepState
}

export interface MatchProgressInput {
  hasVideo: boolean
  recordingStatus?: string | null
  detectStatus?: string | null
  detectError?: string | null
  ingestError?: string | null
  landmarksCount: number
  hasCalibration: boolean
  analysisMeta: AnalysisMeta | null
  scoreKnown: boolean
  canWrite: boolean
  /** Plusieurs téléphones : la vue du terrain n'est pas encore préparée. */
  needsView?: boolean
  /** Vidéo manquante ou envoi inachevé, en clair. */
  viewsMissing?: string | null
}

export interface MatchProgressSummary {
  steps: ProgressStep[]
  currentStepId: ProgressStepId
  blockerHint: string | null
}

/**
 * Calcule l'avancement guidé en 5 étapes d'un match et explique honnêtement
 * ce qui manque pour débloquer la Vue 2D, les passes ou les distances.
 */
export function computeMatchProgress(input: MatchProgressInput): MatchProgressSummary {
  const cov = input.analysisMeta ? metaCoverage(input.analysisMeta) : null
  const terrainCov = cov?.terrain ?? null
  const hasGoodCalibration =
    input.landmarksCount >= 4 || (input.hasCalibration && (terrainCov === null || terrainCov >= 0.6))
  const lowTerrain = terrainCov !== null && terrainCov < 0.6
  const hasAnalysis = input.analysisMeta !== null || input.detectStatus === 'done'
  const teamValidatedCount = input.analysisMeta
    ? input.analysisMeta.players.filter((p) => p.team_source === 'validated').length
    : 0
  const needsTeamReview =
    Boolean(input.analysisMeta?.players.length) &&
    teamValidatedCount === 0 &&
    !(input.analysisMeta?.events.some((e) => e.side === 'A' || e.side === 'B'))
  const hasFailed = input.recordingStatus === 'failed' || input.detectStatus === 'failed'
  const analysisActive =
    input.recordingStatus === 'ingesting' ||
    input.detectStatus === 'running' ||
    input.detectStatus === 'queued'

  const videoState: ProgressStepState = input.hasVideo ? 'done' : 'current'
  const calState: ProgressStepState = !input.hasVideo || input.needsView
    ? 'pending'
    : lowTerrain
      ? 'warning'
      : hasGoodCalibration
        ? 'done'
        : 'current'
  const analysisState: ProgressStepState = !input.hasVideo
    ? 'pending'
    : hasFailed
      ? 'error'
      : hasAnalysis
        ? 'done'
        : 'current'
  const reviewState: ProgressStepState = !hasAnalysis && !input.scoreKnown
    ? 'pending'
    : input.scoreKnown && !needsTeamReview
      ? 'done'
      : 'current'
  const shareState: ProgressStepState = hasAnalysis || input.scoreKnown ? 'current' : 'pending'

  let currentStepId: ProgressStepId = 'share'
  if (videoState !== 'done') currentStepId = 'video'
  else if (calState === 'warning' || (calState === 'current' && !hasAnalysis)) currentStepId = 'calibration'
  else if (analysisState !== 'done') currentStepId = 'analysis'
  else if (reviewState !== 'done') currentStepId = 'review'

  let blockerHint: string | null = null
  if (!input.hasVideo) {
    blockerHint = 'Étape 1 : importe ou filme le match pour démarrer.'
  } else if (input.needsView && !hasFailed) {
    blockerHint = analysisActive
      ? 'Préparation de la vue du terrain en cours. Tu peux fermer l’app ; il restera à placer les repères.'
      : input.viewsMissing ?? 'Toutes les vidéos sont là. Touche « Préparer la vue du terrain », puis place les repères dessus.'
  } else if (lowTerrain && input.canWrite) {
    blockerHint =
      `Terrain recalé à ${Math.round((terrainCov ?? 0) * 100)} % : pose 4 repères sur l'image pour débloquer la Vue 2D, les passes et les distances.`
  } else if (!hasGoodCalibration && !hasAnalysis && input.canWrite) {
    blockerHint =
      'Conseil : pose 4 repères (30 s) sur le terrain avant l’analyse pour obtenir la carte 2D et les vitesses exactes.'
  } else if (hasFailed) {
    blockerHint = input.ingestError || input.detectError || 'Traitement interrompu. Tu peux relancer sans renvoyer la vidéo.'
  } else if (analysisActive) {
    blockerHint = detectStatusText(input.detectStatus ?? 'queued') ?? null
  } else if (hasAnalysis && (!input.scoreKnown || needsTeamReview) && input.canWrite) {
    blockerHint = 'Revue rapide (2 min) : confirme les équipes et le score pour finaliser la fiche partageable.'
  }

  const steps: ProgressStep[] = [
    {
      id: 'video',
      number: 1,
      title: 'Vidéo',
      detail: input.hasVideo ? 'Vidéo prête' : 'À filmer / importer',
      state: videoState,
    },
    {
      id: 'calibration',
      number: 2,
      title: 'Repères',
      detail: input.needsView
        ? 'Après la vue'
        : lowTerrain
        ? `Recalé ${Math.round((terrainCov ?? 0) * 100)} %`
        : hasGoodCalibration
          ? `${input.landmarksCount >= 4 ? `${input.landmarksCount} repères` : 'Terrain délimité'}`
          : '4 coins (30 s)',
      state: calState,
    },
    {
      id: 'analysis',
      number: 3,
      title: 'Analyse IA',
      detail: hasFailed
        ? 'Interrompue'
        : hasAnalysis
          ? 'Terminée'
          : analysisActive
            ? (input.detectStatus === 'running' ? 'En cours' : 'En file')
            : input.needsView ? 'Vue à préparer' : 'En attente',
      state: analysisState,
    },
    {
      id: 'review',
      number: 4,
      title: 'Équipes & Score',
      detail: reviewState === 'done' ? 'Validés' : 'À confirmer',
      state: reviewState,
    },
    {
      id: 'share',
      number: 5,
      title: 'Partage',
      detail: shareState === 'pending' ? 'Après analyse' : 'Carte WhatsApp',
      state: shareState,
    },
  ]

  return { steps, currentStepId, blockerHint }
}
