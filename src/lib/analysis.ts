/**
 * Résultats d'analyse en ligne (C12, D-38) : même moteur que le Studio local.
 *
 * Le worker publie dans le bucket privé `proxies` :
 *   {match}/{enregistrement}/analyse/meta.json        (tout sauf la frise)
 *   {match}/{enregistrement}/analyse/timeline-NNN.json (tranches de 60 s, 5 Hz)
 *
 * La logique de calcul (statsAt, frameAt, fmtValue) est la copie TypeScript de
 * worker/src/eav/studio/static/studio-common.js. Un test de parité
 * (tests/analysis.spec.ts) exige des résultats identiques : le Studio et la
 * plateforme ne peuvent pas diverger sans que la CI le voie.
 */

export type Side = 'A' | 'B'
export type TeamLabel = 'A' | 'B' | 'autres' | 'hors' | 'inconnu'
export type ActorRole = 'player' | 'goalkeeper' | 'referee' | 'assistant_referee' | 'unknown'

export interface AnalysisEvent {
  t_ms: number
  type: string
  side: Side | null
  track_id: number | null
  confidence: number
  source?: string
  xg?: number | null
}

export interface PossessionSegment { start_ms: number; end_ms: number; side: Side | null; confidence?: number }

export interface TeamStats {
  possession: number | null
  possession_confidence: number | null
  passes: number | null
  passes_failed: number | null
  shots: number | null
  goals: number | null
  xg: number | null
  distance_m: number | null
  heatmap: number[][] | null
  confidence: number
  source: string
}

export interface PlayerStats {
  track_id: number
  name: string
  team: TeamLabel
  role?: ActorRole
  team_confidence: number
  team_source: string | null
  seconds: number
  distance_m: number | null
  top_speed_kmh: number | null
  sprints: number | null
  passes: number
  shots: number
  goals: number
  heatmap?: number[][] | null
  confidence: number
}

export interface AnalysisQuality {
  calibrated_rate: number
  ball_visibility?: number
  ball_ground_rate?: number
  calibration_method: string | null
  track_median_frames: number
  tracks_in_match: number
  indicative: boolean
  confidence: number
  notes: string[]
}

export interface AnalysisMeta {
  schema: 1
  /** events_version ≥ 2 (Lot 5E) : le worker publie corners, touches et sorties de but. */
  meta: { fps: number; width: number; height: number; length_m: number | null; width_m: number | null; events_version?: number }
  quality: AnalysisQuality
  teams: Record<string, { team: TeamLabel; role?: ActorRole; confidence: number; source: string | null }>
  team_stats: Partial<Record<Side, TeamStats>>
  players: PlayerStats[]
  events: AnalysisEvent[]
  possession: PossessionSegment[]
  template_local: number[][]
  timeline: { slice_ms: number; hz: number; files: string[]; first_ms: number; last_ms: number }
}

/** Une image de la frise, forme compacte publiée par le worker. */
export interface TimelineRow {
  t: number
  c: 0 | 1
  b?: [number, number, number, number, number, TeamLabel][]
  o?: [number, number, number, number]
  om?: [number, number]
  /** Ballon en l'air : `om` est alors sa trace au sol reconstruite. */
  oa?: 1
  p?: Record<string, [number, number]>
  k?: number
}

const COLORS: Record<string, string> = {
  A: '#22c55e', B: '#3b82f6', autres: '#facc15', hors: '#9ca3af', inconnu: '#f8fafc',
}

/** Couleur d'une équipe (identique au Studio). */
export function teamColor(label: string | null | undefined): string {
  return (label && COLORS[label]) || COLORS.inconnu
}

/** mm:ss. */
export function fmtTime(ms: number): string {
  let s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60)
  s = s % 60
  return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`
}

/** Affichage honnête : « non mesurable » si la valeur manque. */
export function fmtValue(v: number | string | null | undefined, unit?: string): string {
  if (v === null || v === undefined) return 'non mesurable'
  return `${v}${unit ? ` ${unit}` : ''}`
}

/** Garde visibles les très faibles taux sans les arrondir à zéro (parité Studio). */
export function fmtPercent(value: number): string {
  if (value > 0 && value < 0.001) return 'moins de 0,1 %'
  return new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 1 }).format(value)
}

/** Seuils de couverture honnêtes (terrain >= 60 %, ballon au sol >= 40 %). */
export function metaCoverage(meta: AnalysisMeta): {
  terrain: number
  ball: number | null
  ballGround: number | null
  groundMetrics: boolean
  ballMetrics: boolean
} {
  const terrain = Number(meta.quality.calibrated_rate || 0)
  const ball = typeof meta.quality.ball_visibility === 'number' ? meta.quality.ball_visibility : null
  const ballGround = typeof meta.quality.ball_ground_rate === 'number' ? meta.quality.ball_ground_rate : null
  const groundMetrics = terrain >= 0.6
  const ballMetrics = groundMetrics && (ballGround === null || ballGround >= 0.4)
  return { terrain, ball, ballGround, groundMetrics, ballMetrics }
}

/** Indice de l'image la plus proche avant ou à tMs ; -1 si aucune. */
export function frameAt<T extends { t: number } | { t_ms: number }>(rows: T[], tMs: number): number {
  const time = (r: T) => ('t' in r ? r.t : r.t_ms)
  let lo = 0
  let hi = rows.length - 1
  let best = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (time(rows[mid]) <= tMs) { best = mid; lo = mid + 1 } else { hi = mid - 1 }
  }
  return best
}

export interface LiveSide { goals: number; shots: number; passes: number; passes_failed: number; xg: number }
export interface LiveStats { A: LiveSide; B: LiveSide; possession: { A: number | null; B: number | null } }

/** Calcule la possession et sa couverture sur la même période, à partir de la frise publiée. */
export function possessionAt(segments: PossessionSegment[], startMs: number, endMs: number) {
  const elapsed = endMs - startMs
  let a = 0
  let b = 0
  for (const p of segments) {
    if (p.side !== 'A' && p.side !== 'B') continue
    const duration = Math.min(p.end_ms, endMs) - Math.max(p.start_ms, startMs)
    if (!(duration > 0)) continue
    if (p.side === 'A') a += duration
    else b += duration
  }
  const coverage = elapsed > 0 ? Math.min(1, (a + b) / elapsed) : null
  const share = coverage !== null && coverage >= 0.4 ? Math.round(1000 * a / (a + b)) : null
  return {
    share: { A: share === null ? null : share / 10, B: share === null ? null : (1000 - share) / 10 },
    coverage,
  }
}

/** Règle de publication commune aux vues du match, même pour les anciens résultats. */
export function matchPossession(meta: AnalysisMeta, endMs = meta.timeline.last_ms) {
  const measured = possessionAt(meta.possession, meta.timeline.first_ms, endMs)
  return metaCoverage(meta).groundMetrics ? measured : { ...measured, share: { A: null, B: null } }
}

/** Précise le dénominateur de la possession, y compris le temps sans attribution. */
export function possessionNote(coverage: number | null): string {
  if (coverage === null) return 'Temps de lecture insuffisant pour estimer la possession.'
  return `${fmtPercent(coverage)} du temps vidéo attribué à une équipe · ${fmtPercent(1 - coverage)} non attribué.`
}

/**
 * Statistiques CUMULÉES jusqu'à tMs (lecture en temps réel). La possession
 * n'est donnée que si au moins 40 % du temps écoulé est attribué — sinon
 * « non mesurable ». `firstMs` = instant de la première image analysée.
 */
export function statsAt(events: AnalysisEvent[], possession: PossessionSegment[], firstMs: number,
  tMs: number): LiveStats {
  const blank = (): LiveSide => ({ goals: 0, shots: 0, passes: 0, passes_failed: 0, xg: 0 })
  const out: LiveStats = { A: blank(), B: blank(), possession: { A: null, B: null } }
  for (const e of events) {
    if (e.t_ms > tMs || (e.side !== 'A' && e.side !== 'B')) continue
    const s = out[e.side]
    if (e.type === 'goal') s.goals += 1
    else if (e.type === 'shot') { s.shots += 1; s.xg += e.xg || 0 }
    else if (e.type === 'pass') s.passes += 1
    else if (e.type === 'pass_failed') s.passes_failed += 1
  }
  out.possession = possessionAt(possession, firstMs, tMs).share
  out.A.xg = Math.round(out.A.xg * 100) / 100
  out.B.xg = Math.round(out.B.xg * 100) / 100
  return out
}

/** Tranche de frise qui contient tMs. */
export function sliceIndexFor(tMs: number, sliceMs: number): number {
  return Math.max(0, Math.floor(tMs / Math.max(1, sliceMs)))
}

/** Nom du fichier d'une tranche (timeline-007.json). */
export function sliceFile(index: number): string {
  return `timeline-${String(index).padStart(3, '0')}.json`
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/**
 * Lecture défensive de meta.json : un fichier d'un autre schéma ou abîmé
 * donne null (la fiche retombe sur l'aperçu simple), jamais une erreur.
 */
export function parseMeta(raw: unknown): AnalysisMeta | null {
  if (!raw || typeof raw !== 'object') return null
  const m = raw as Partial<AnalysisMeta>
  if (m.schema !== 1 || !m.meta || !m.quality || !m.timeline) return null
  if (!num(m.meta.width) || !num(m.meta.height)) return null
  if (!Array.isArray(m.timeline.files) || !num(m.timeline.slice_ms)) return null
  return {
    schema: 1,
    meta: m.meta,
    quality: { ...m.quality, notes: Array.isArray(m.quality.notes) ? m.quality.notes : [] },
    teams: m.teams && typeof m.teams === 'object' ? m.teams : {},
    team_stats: m.team_stats && typeof m.team_stats === 'object' ? m.team_stats : {},
    players: Array.isArray(m.players) ? m.players : [],
    events: Array.isArray(m.events) ? m.events.filter((e) => num(e?.t_ms)) : [],
    possession: Array.isArray(m.possession) ? m.possession : [],
    template_local: Array.isArray(m.template_local) ? m.template_local : [],
    timeline: m.timeline,
  }
}

/** Lecture défensive d'une tranche de frise. */
export function parseSlice(raw: unknown): TimelineRow[] {
  if (!raw || typeof raw !== 'object') return []
  const rows = (raw as { frames?: unknown }).frames
  return Array.isArray(rows) ? rows.filter((r): r is TimelineRow => num((r as TimelineRow)?.t)) : []
}

/** Méthode de recalage en mots simples (identique au Studio). */
export function calibLabel(m: string | null | undefined): string {
  const labels: Record<string, string> = {
    landmarks: 'repères touchés', reperes: 'repères touchés', lines: 'lignes du terrain',
    lignes: 'lignes du terrain', spot: 'poste connu', none: 'aucun',
  }
  return (m && labels[m]) || m || '—'
}

export const EVENT_NAMES: Record<string, string> = {
  pass: 'Passe', pass_failed: 'Passe perdue', shot: 'Tir', goal: 'But', pic_sonore: 'Pic sonore',
  corner: 'Corner', throw_in: 'Touche', goal_kick: 'Sortie de but',
}

/**
 * Interpole linéairement les boîtes vidéo (joueurs + ballon) et les coordonnées 2D
 * entre deux images analysées afin de garder le suivi calé sur la vidéo à 60 FPS.
 */
export function interpolateTimelineRow(rows: TimelineRow[], tMs: number): TimelineRow | null {
  const k = frameAt(rows, tMs)
  if (k < 0) return null
  const r0 = rows[k]
  if (tMs - r0.t >= 450) return null
  const r1 = rows[k + 1]
  if (!r1 || r1.t <= r0.t || r1.t - r0.t > 1000) return r0
  const alpha = Math.max(0, Math.min(1, (tMs - r0.t) / (r1.t - r0.t)))
  const nextById = new Map<number, [number, number, number, number, number, string]>()
  for (const box of r1.b ?? []) nextById.set(box[0], box)
  const b: TimelineRow['b'] = (r0.b ?? []).map((box0) => {
    const box1 = nextById.get(box0[0])
    if (!box1) return box0
    return [
      box0[0],
      box0[1] + (box1[1] - box0[1]) * alpha,
      box0[2] + (box1[2] - box0[2]) * alpha,
      box0[3] + (box1[3] - box0[3]) * alpha,
      box0[4] + (box1[4] - box0[4]) * alpha,
      box0[5],
    ]
  })
  const o: [number, number, number, number] | undefined = r0.o && r1.o
    ? [
        r0.o[0] + (r1.o[0] - r0.o[0]) * alpha,
        r0.o[1] + (r1.o[1] - r0.o[1]) * alpha,
        r0.o[2] + (r1.o[2] - r0.o[2]) * alpha,
        r0.o[3] + (r1.o[3] - r0.o[3]) * alpha,
      ]
    : r0.o
  if (!r0.c || !r1.c) return { ...r0, b, o }
  const p: Record<string, [number, number]> = {}
  for (const [tid, pos0] of Object.entries(r0.p ?? {})) {
    const pos1 = r1.p?.[tid]
    p[tid] = pos1
      ? [pos0[0] + (pos1[0] - pos0[0]) * alpha, pos0[1] + (pos1[1] - pos0[1]) * alpha]
      : pos0
  }
  const om: [number, number] | undefined = r0.om && r1.om
    ? [r0.om[0] + (r1.om[0] - r0.om[0]) * alpha, r0.om[1] + (r1.om[1] - r0.om[1]) * alpha]
    : r0.om
  return { ...r0, b, o, p, om }
}
