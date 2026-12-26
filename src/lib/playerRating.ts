/**
 * Moteur de notation joueur SUNU MATCH (/10), transparent et pondéré par poste.
 * Chaque note porte sa source ('auto' | 'assisted' | 'validated' | 'manual') et sa
 * confiance, conformément aux règles d'honnêteté produit.
 */

export type PositionBucket = 'GK' | 'DEF' | 'MID' | 'ATT'

export type RatingSource = 'auto' | 'assisted' | 'validated' | 'manual'

export interface RatingWeights {
  goal: number
  assist: number
  shot_on: number
  key_pass: number
  pass_accuracy_bonus: number
  duels_bonus: number
  tackle_interception: number
  distance_bonus: number
  foul_penalty: number
  min_minutes_full: number
}

export interface PositionMultiplier {
  goal: number
  assist: number
  tackle: number
  duel: number
  pass: number
}

export interface RatingConfig {
  base_score: number
  min_score: number
  max_score: number
  weights: RatingWeights
  position_multipliers: Record<PositionBucket, PositionMultiplier>
  updated_at?: string | null
}

export interface PlayerRatingInput {
  position?: string | null
  minutes?: number | null
  goals?: number | null
  assists?: number | null
  shots?: number | null
  shots_on?: number | null
  passes?: number | null
  passes_ok?: number | null
  key_passes?: number | null
  duels?: number | null
  duels_won?: number | null
  tackles?: number | null
  interceptions?: number | null
  fouls?: number | null
  distance_m?: number | null
  confidence?: number | null
  admin_rating?: number | null
  rating_source?: RatingSource | null
  rating_note?: string | null
}

export interface RatingBreakdownItem {
  label: string
  delta: number
}

export interface PlayerRatingResult {
  score: number
  autoScore: number
  source: RatingSource
  confidence: number
  bucket: PositionBucket
  tier: 'exceptionnel' | 'très bon' | 'solide' | 'moyen' | 'difficile'
  breakdown: RatingBreakdownItem[]
  note: string | null
}

export const DEFAULT_RATING_CONFIG: RatingConfig = {
  base_score: 6.0,
  min_score: 1.0,
  max_score: 10.0,
  weights: {
    goal: 1.0,
    assist: 0.7,
    shot_on: 0.2,
    key_pass: 0.25,
    pass_accuracy_bonus: 0.7,
    duels_bonus: 0.5,
    tackle_interception: 0.2,
    distance_bonus: 0.4,
    foul_penalty: -0.15,
    min_minutes_full: 20,
  },
  position_multipliers: {
    GK: { goal: 1.4, assist: 1.1, tackle: 1.3, duel: 1.2, pass: 1.0 },
    DEF: { goal: 1.25, assist: 1.1, tackle: 1.35, duel: 1.25, pass: 1.05 },
    MID: { goal: 1.05, assist: 1.15, tackle: 1.1, duel: 1.05, pass: 1.3 },
    ATT: { goal: 1.2, assist: 1.1, tackle: 0.85, duel: 1.0, pass: 0.95 },
  },
}

/** Classe un libellé de poste libre (FR/EN) dans l'une des 4 familles tactiques. */
export function positionBucket(position?: string | null): PositionBucket {
  const raw = (position ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  if (/(gardien|goalkeeper|\bgk\b|\bgb\b)/.test(raw)) return 'GK'
  if (/(defens|arriere|lateral|stoppeur|libero|\bdef\b|\bcb\b|\blb\b|\brb\b)/.test(raw)) return 'DEF'
  if (/(attaq|buteur|ailier|avant|pointe|striker|forward|\batt\b|\bst\b|\blw\b|\brw\b)/.test(raw)) return 'ATT'
  return 'MID'
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function round1(v: number): number {
  return Math.round(v * 10) / 10
}

/**
 * Calcule une note joueur fiable sur 10 avec décomposition explicable.
 * Si le Super Admin a saisi une note manuelle (`admin_rating`), elle prime
 * tout en conservant `autoScore` pour la transparence.
 */
export function computePlayerRating(
  input: PlayerRatingInput,
  config: RatingConfig = DEFAULT_RATING_CONFIG,
): PlayerRatingResult {
  const w = { ...DEFAULT_RATING_CONFIG.weights, ...(config.weights ?? {}) }
  const bucket = positionBucket(input.position)
  const mult = config.position_multipliers?.[bucket] ?? DEFAULT_RATING_CONFIG.position_multipliers[bucket]

  const breakdown: RatingBreakdownItem[] = []
  let delta = 0

  const goals = Math.max(0, input.goals ?? 0)
  if (goals > 0) {
    const d = goals * w.goal * mult.goal
    delta += d
    breakdown.push({ label: `${goals} but${goals > 1 ? 's' : ''}`, delta: round1(d) })
  }

  const assists = Math.max(0, input.assists ?? 0)
  if (assists > 0) {
    const d = assists * w.assist * mult.assist
    delta += d
    breakdown.push({ label: `${assists} passe${assists > 1 ? 's' : ''} déc.`, delta: round1(d) })
  }

  const shotsOn = Math.max(0, input.shots_on ?? 0)
  if (shotsOn > 0) {
    const d = Math.min(1.0, shotsOn * w.shot_on)
    delta += d
    breakdown.push({ label: `${shotsOn} tir${shotsOn > 1 ? 's' : ''} cadré${shotsOn > 1 ? 's' : ''}`, delta: round1(d) })
  }

  const keyPasses = Math.max(0, input.key_passes ?? 0)
  if (keyPasses > 0) {
    const d = Math.min(1.0, keyPasses * w.key_pass)
    delta += d
    breakdown.push({ label: `${keyPasses} passe${keyPasses > 1 ? 's' : ''} clé${keyPasses > 1 ? 's' : ''}`, delta: round1(d) })
  }

  const passes = Math.max(0, input.passes ?? 0)
  const passesOk = Math.max(0, Math.min(passes, input.passes_ok ?? 0))
  if (passes >= 5) {
    const acc = passesOk / passes
    // Référence amateur réaliste : 72 % de passes réussies
    const d = clamp((acc - 0.72) * 3.0 * w.pass_accuracy_bonus * mult.pass, -0.8, 0.9)
    if (Math.abs(d) >= 0.05) {
      delta += d
      breakdown.push({ label: `Passes ${Math.round(acc * 100)} %`, delta: round1(d) })
    }
  }

  const duels = Math.max(0, input.duels ?? 0)
  const duelsWon = Math.max(0, Math.min(duels, input.duels_won ?? 0))
  if (duels >= 3) {
    const rate = duelsWon / duels
    const d = clamp((rate - 0.5) * 2.2 * w.duels_bonus * mult.duel, -0.6, 0.7)
    if (Math.abs(d) >= 0.05) {
      delta += d
      breakdown.push({ label: `Duels ${Math.round(rate * 100)} %`, delta: round1(d) })
    }
  }

  const defActions = Math.max(0, input.tackles ?? 0) + Math.max(0, input.interceptions ?? 0)
  if (defActions > 0) {
    const d = Math.min(1.1, defActions * w.tackle_interception * mult.tackle)
    delta += d
    breakdown.push({ label: `${defActions} récup.`, delta: round1(d) })
  }

  const mins = input.minutes ?? null
  if (mins && mins >= 10 && input.distance_m && input.distance_m > 0) {
    const kmPer90 = (input.distance_m / 1000) * (90 / mins)
    const d = clamp(((kmPer90 - 8.0) / 3.5) * w.distance_bonus, -0.4, 0.6)
    if (Math.abs(d) >= 0.05) {
      delta += d
      breakdown.push({ label: `Volume ${kmPer90.toFixed(1)} km/90`, delta: round1(d) })
    }
  }

  const fouls = Math.max(0, input.fouls ?? 0)
  if (fouls > 0) {
    const d = Math.max(-1.0, fouls * w.foul_penalty)
    delta += d
    breakdown.push({ label: `${fouls} faute${fouls > 1 ? 's' : ''}`, delta: round1(d) })
  }

  // Amortissement si le joueur a disputé peu de minutes (< min_minutes_full)
  const damping = mins != null && mins > 0 && w.min_minutes_full > 0
    ? clamp(mins / w.min_minutes_full, 0.35, 1.0)
    : 1.0

  const autoScore = round1(clamp(config.base_score + delta * damping, config.min_score, config.max_score))
  const hasOverride = typeof input.admin_rating === 'number' && Number.isFinite(input.admin_rating)
  const score = hasOverride ? round1(clamp(input.admin_rating!, 0, 10)) : autoScore
  const source: RatingSource = hasOverride ? 'manual' : (input.rating_source ?? 'auto')
  const confidence = hasOverride ? 1.0 : Number(clamp(input.confidence ?? 0.5, 0, 1).toFixed(2))

  const tier: PlayerRatingResult['tier'] =
    score >= 8.5 ? 'exceptionnel'
      : score >= 7.5 ? 'très bon'
        : score >= 6.5 ? 'solide'
          : score >= 5.5 ? 'moyen'
            : 'difficile'

  return {
    score,
    autoScore,
    source,
    confidence,
    bucket,
    tier,
    breakdown,
    note: input.rating_note ?? null,
  }
}

/** Classe visuelle (couleurs thème) associée à une note joueur /10. */
export function ratingBadgeTone(score: number | null | undefined): string {
  if (score == null || !Number.isFinite(score)) return 'bg-ink/10 text-ink/60 border-line'
  if (score >= 8.0) return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
  if (score >= 7.0) return 'bg-pitch/20 text-pitch border-pitch/40'
  if (score >= 6.0) return 'bg-amber-500/20 text-warn border-amber-500/40'
  return 'bg-red-500/20 text-alert border-red-500/40'
}

/** Calcule les 5 axes normalisés (0..100) pour le radar de performance du joueur. */
export function computePlayerRadarAxes(rows: PlayerRatingInput[]): { label: string; value: number }[] {
  if (!rows.length) {
    return [
      { label: 'Finition', value: 0 },
      { label: 'Passes', value: 0 },
      { label: 'Duels', value: 0 },
      { label: 'Volume', value: 0 },
      { label: 'Discipline', value: 0 },
    ]
  }
  const n = rows.length
  const goalsPerMatch = rows.reduce((s, r) => s + (r.goals ?? 0), 0) / n
  const shotsOnPerMatch = rows.reduce((s, r) => s + (r.shots_on ?? 0), 0) / n
  const finishing = clamp(Math.round(35 + goalsPerMatch * 35 + shotsOnPerMatch * 12), 10, 100)

  const totalPasses = rows.reduce((s, r) => s + (r.passes ?? 0), 0)
  const okPasses = rows.reduce((s, r) => s + (r.passes_ok ?? 0), 0)
  const assistsPerMatch = rows.reduce((s, r) => s + (r.assists ?? 0), 0) / n
  const passing = totalPasses > 0
    ? clamp(Math.round((okPasses / totalPasses) * 85 + assistsPerMatch * 20), 15, 100)
    : clamp(Math.round(45 + assistsPerMatch * 30), 15, 100)

  const totalDuels = rows.reduce((s, r) => s + (r.duels ?? 0), 0)
  const wonDuels = rows.reduce((s, r) => s + (r.duels_won ?? 0), 0)
  const duels = totalDuels > 0 ? clamp(Math.round((wonDuels / totalDuels) * 100), 15, 100) : 55

  const totalMin = rows.reduce((s, r) => s + (r.minutes ?? 0), 0)
  const totalDist = rows.reduce((s, r) => s + (r.distance_m ?? 0), 0)
  const kmPer90 = totalMin > 0 && totalDist > 0 ? (totalDist / 1000) * (90 / totalMin) : 7.0
  const volume = clamp(Math.round((kmPer90 / 11.5) * 100), 15, 100)

  const foulsPerMatch = rows.reduce((s, r) => s + (r.fouls ?? 0), 0) / n
  const discipline = clamp(Math.round(92 - foulsPerMatch * 14), 20, 100)

  return [
    { label: 'Finition', value: finishing },
    { label: 'Passes', value: passing },
    { label: 'Duels', value: duels },
    { label: 'Volume', value: volume },
    { label: 'Discipline', value: discipline },
  ]
}
