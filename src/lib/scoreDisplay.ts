/**
 * lib/scoreDisplay.ts — affichage HONNÊTE du score et des buts (E-032).
 *
 * Principe n° 1 : on n'affiche jamais une mesure qu'on n'a pas faite.
 * Le score n'est « connu » que s'il a été saisi/validé par un humain
 * (source manual/validated) ou produit par la détection (au moins un
 * événement but de source auto/assisted). Sinon : « Score non mesuré ».
 *
 * La confiance se CALCULE depuis les sources : manuel/validé = 1,
 * automatique = confiance moyenne des événements but, aucune source = null
 * (l'affichage rend alors « non mesurable », jamais 100 %).
 */
import type { Match, MatchEvent } from './types'

export interface ScoreDisplay {
  /** true si le score repose sur une source réelle. */
  known: boolean
  /** Mention affichée sous le score. */
  label: string
  /** Confiance calculée ; null si non mesurable. */
  confidence: number | null
}

const HUMAN_SOURCES = new Set(['manual', 'validated'])
const AUTO_SOURCES = new Set(['auto', 'assisted'])

/** Décrit le score d'un match à partir de sa source et des buts détectés. */
export function describeScore(
  match: Pick<Match, 'score_source' | 'confidence'>,
  goals: Pick<MatchEvent, 'source' | 'confidence'>[],
): ScoreDisplay {
  if (HUMAN_SOURCES.has(match.score_source)) {
    return { known: true, label: 'score confirmé par un humain', confidence: 1 }
  }
  const autoGoals = goals.filter((g) => AUTO_SOURCES.has(g.source))
  if (autoGoals.length > 0) {
    const known = autoGoals.map((g) => g.confidence).filter((c): c is number => typeof c === 'number')
    const confidence = known.length
      ? known.reduce((a, b) => a + b, 0) / known.length
      : match.confidence
    return { known: true, label: 'score détecté automatiquement', confidence }
  }
  return { known: false, label: 'Score non mesuré — saisis-le', confidence: null }
}

/** Confiance de la tuile « Buts » : 1 si humain, moyenne si auto, null sinon. */
export function goalsConfidence(
  match: Pick<Match, 'score_source' | 'confidence'>,
  goals: Pick<MatchEvent, 'source' | 'confidence'>[],
): number | null {
  return describeScore(match, goals).confidence
}

/** Résumé de détection déposé par le worker GPU (proxies/…/summary.json). */
export interface DetectSummary {
  players_per_frame?: { median?: number; p10?: number; p90?: number }
  ball_visibility?: number
  tracks?: number
  confidence?: number
  source?: string
  model?: string
  model_license?: string
  gpu_seconds?: number
  vram_max_mb?: number | null
  // C8 (D-25) : stratégie d'appartenance au match et mesures de captation.
  strategy?: 'polygon' | 'far_line' | 'none'
  capture_profile?: string
  profile_proposed?: string
  profile_overridden?: boolean
  profile_override_reason?: string | null
  lines_snap_rate?: number | null
  foreground_excluded?: number
  shot_cuts?: number[]
  /** Mode 2 téléphones (lot 7C) : synchro et stabilité de chaque téléphone. */
  stitch?: StitchSummary
}

export interface StitchSummary {
  syncOffset: number | null
  syncConfidence: number | null
  /** Par téléphone, dans l'ordre des vidéos : déplacements détectés et recalés. */
  motion: { moves: number; maxShift: number; lost: number; firstAt: number | null }[]
}

/** Lit le rapport d'assemblage (summary.stitch) ; undefined s'il manque. */
export function parseStitch(raw: unknown): StitchSummary | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const r = raw as Record<string, unknown>
  const sync = (typeof r.sync === 'object' && r.sync) ? r.sync as Record<string, unknown> : {}
  const pano = (typeof r.panorama === 'object' && r.panorama) ? r.panorama as Record<string, unknown> : {}
  const motionRaw = Array.isArray(r.motion) ? r.motion : Array.isArray(pano.motion) ? pano.motion : []
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  return {
    syncOffset: n(sync.offset_s),
    syncConfidence: n(sync.confidence),
    motion: motionRaw.map((m) => {
      const o = (typeof m === 'object' && m ? m : {}) as Record<string, unknown>
      const events = Array.isArray(o.events) ? o.events as Record<string, unknown>[] : []
      const first = events.find((e) => e.kind === 'moved')
      return { moves: n(o.moves) ?? 0, maxShift: n(o.max_shift) ?? 0, lost: n(o.lost) ?? 0, firstAt: first ? n(first.t) : null }
    }),
  }
}

/** Minute lisible « 34:12 » d'un instant en secondes. */
export function clockOf(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Lit le résumé JSON brut du worker ; null si la forme est inattendue. */
export function parseDetectSummary(raw: unknown): DetectSummary | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  const ppf = typeof r.players_per_frame === 'object' && r.players_per_frame !== null
    ? r.players_per_frame as Record<string, unknown>
    : {}
  const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
  return {
    players_per_frame: { median: num(ppf.median), p10: num(ppf.p10), p90: num(ppf.p90) },
    ball_visibility: num(r.ball_visibility),
    tracks: num(r.tracks),
    confidence: num(r.confidence),
    source: typeof r.source === 'string' ? r.source : undefined,
    model: typeof r.model === 'string' ? r.model : undefined,
    model_license: typeof r.model_license === 'string' ? r.model_license : undefined,
    gpu_seconds: num(r.gpu_seconds),
    vram_max_mb: typeof r.vram_max_mb === 'number' ? r.vram_max_mb : null,
    strategy: r.strategy === 'polygon' || r.strategy === 'far_line' || r.strategy === 'none'
      ? r.strategy : undefined,
    capture_profile: typeof r.capture_profile === 'string' ? r.capture_profile : undefined,
    profile_proposed: typeof r.profile_proposed === 'string' ? r.profile_proposed : undefined,
    profile_overridden: r.profile_overridden === true,
    profile_override_reason: typeof r.profile_override_reason === 'string' ? r.profile_override_reason : null,
    lines_snap_rate: typeof r.lines_snap_rate === 'number' ? r.lines_snap_rate : null,
    foreground_excluded: num(r.foreground_excluded),
    shot_cuts: Array.isArray(r.shot_cuts) ? r.shot_cuts.filter((c): c is number => typeof c === 'number') : [],
    stitch: parseStitch(r.stitch),
  }
}

// ────────────────────────────────────────────────────────────────────────────
// C8 (E-041) — statuts honnêtes : un job en attente n'est PAS « en cours ».
// ────────────────────────────────────────────────────────────────────────────

/** Texte de statut d'un job de détection, sans jamais mentir sur l'attente. */
export function detectStatusText(status: 'queued' | 'running' | 'failed' | 'done' | string): string | undefined {
  if (status === 'queued') {
    return 'En attente du GPU en ligne : l’analyse démarre dans un instant.'
  }
  if (status === 'running') {
    return 'Analyse IA en cours — tu peux fermer l’app, une notification arrivera à la fin.'
  }
  if (status === 'failed') {
    return 'La détection a été interrompue. L’aperçu reste disponible — tu peux la relancer.'
  }
  return undefined
}

/**
 * Stratégie déduite du profil proposé par le moteur — miroir exact de
 * `strategy_for_profile` côté worker (capture.py). null si rien à proposer.
 * `declared` est la réponse de l'utilisateur (recordings.capture_profile) :
 * comme `resolve_profile` côté worker, « terrain fermé » est une propriété
 * du lieu, non mesurable à l'image — la réponse fait foi, même si le
 * résumé téléchargé vient d'une détection antérieure à la réponse.
 */
export function proposedStrategyFor(
  profileProposed: string | undefined,
  declared?: string | null,
): 'polygon' | 'far_line' | 'none' | null {
  if (declared === 'closed') return 'none'
  if (profileProposed === 'fixed_wide') return 'polygon'
  if (profileProposed === 'handheld' || profileProposed === 'multi_cam') return 'far_line'
  if (profileProposed === 'closed') return 'none'
  return null
}

/**
 * Proposition de stratégie lisible, à partir du profil mesuré par le
 * worker. La réponse « terrain fermé » (declared) l'emporte sur la mesure,
 * comme `resolve_profile` côté worker.
 */
export function proposedStrategyLabel(
  summary: Pick<DetectSummary, 'profile_proposed' | 'strategy'>,
  declared?: string | null,
): string | null {
  const reasonByProfile: Record<string, string> = {
    fixed_wide: 'contour fermé — la caméra est fixe et le terrain entier est visible',
    handheld: 'ligne du fond — la caméra bouge et des lignes blanches sont visibles',
    closed: 'rien à délimiter — enceinte fermée, personne hors du jeu à l’image',
    multi_cam: 'ligne du fond par plan — des coupures de plan ont été détectées',
  }
  const proposed = declared === 'closed' ? 'closed' : summary.profile_proposed
  if (!proposed || proposed === 'unknown' || !(proposed in reasonByProfile)) return null
  return `Nous proposons : ${reasonByProfile[proposed]}.`
}
