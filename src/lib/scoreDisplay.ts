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
  }
}
