import { supabase } from '../lib/supabase'
import { downloadFresh } from '../lib/freshStorage'
import { startDetection } from '../lib/cloudDispatch'
import { captureGroup, missingViews, needsView, pickRecording } from '../lib/captureSlots'
import { deleteDraft } from '../lib/fieldDraft'
import { isValidFarLine, isValidPolygon, type CalibrationStrategy } from '../lib/pitchPolygon'
import { parseDetectSummary, type DetectSummary } from '../lib/scoreDisplay'
import type { CalibrationInitial, SideLine } from '../components/PitchCalibration'
import type { Lineup, Match, MatchEvent, MatchTeam, PitchProfile, PlayerMatchStats, Recording } from '../lib/types'

export type LoadedCalibration = CalibrationInitial & { reference_ms: number }

export interface MatchBundle {
  match: Match | null
  teams: MatchTeam[]
  lineups: Lineup[]
  events: MatchEvent[]
  stats: PlayerMatchStats[]
  recording: Recording | null
  pitch: PitchProfile | null
  calibration: LoadedCalibration | null
  landmarksCount: number
  /** Plusieurs téléphones : ce qui manque encore avant de réunir les vidéos, sinon null. */
  viewsMissing: string | null
  canWrite: boolean
  error: string | null
}

function parseCalibrationRow(raw: Record<string, unknown> | null): LoadedCalibration | null {
  if (!raw) return null
  const strategy: CalibrationStrategy =
    raw.strategy === 'far_line' || raw.strategy === 'none' ? raw.strategy : 'polygon'
  const polygon = isValidPolygon(raw.polygon) ? raw.polygon : null
  const farLine = isValidFarLine(raw.far_line) ? raw.far_line : null
  const sideLines: SideLine[] = Array.isArray(raw.side_lines)
    ? (raw.side_lines as unknown[]).filter(
        (entry): entry is SideLine =>
          typeof entry === 'object' &&
          entry !== null &&
          isValidFarLine((entry as SideLine).points) &&
          ((entry as SideLine).side === 'left' || (entry as SideLine).side === 'right'),
      )
    : []
  if ((strategy === 'polygon' && !polygon) || (strategy === 'far_line' && !farLine)) {
    return null
  }
  return {
    strategy,
    polygon,
    farLine,
    matchSide: raw.match_side === 'above' ? 'above' : 'below',
    sideLines,
    snap: raw.snap !== false,
    reference_ms: Number(raw.reference_ms ?? 0),
  }
}

/** Charge toutes les données utiles d'un match en limitant les allers-retours réseau. */
export async function fetchMatchBundle(matchId: string): Promise<MatchBundle> {
  const { data: matchRow, error: matchErr } = await supabase
    .from('matches')
    .select('*')
    .eq('id', matchId)
    .maybeSingle()

  if (matchErr) {
    return {
      match: null, teams: [], lineups: [], events: [], stats: [],
      recording: null, pitch: null, calibration: null, landmarksCount: 0, viewsMissing: null,
      canWrite: false, error: matchErr.message,
    }
  }
  if (!matchRow) {
    return {
      match: null, teams: [], lineups: [], events: [], stats: [],
      recording: null, pitch: null, calibration: null, landmarksCount: 0, viewsMissing: null,
      canWrite: false, error: null,
    }
  }

  const m = matchRow as Match
  const [t, l, e, s, r, cw, pRes] = await Promise.all([
    supabase.from('match_teams').select('*').eq('match_id', matchId).order('side'),
    supabase.from('match_lineups').select('*').eq('match_id', matchId),
    supabase.from('events').select('*').eq('match_id', matchId).order('t_ms'),
    supabase.from('player_match_stats').select('*').eq('match_id', matchId),
    supabase.from('recordings').select('*').eq('match_id', matchId).order('created_at', { ascending: false }).limit(30),
    supabase.rpc('can_write_match', { p_match: matchId }),
    m.pitch_profile_id
      ? supabase.from('pitch_profiles').select('*').eq('id', m.pitch_profile_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  const recordings = (r.data ?? []) as Recording[]
  const rec = pickRecording(recordings)
  let calibration: LoadedCalibration | null = null
  let landmarksCount = 0
  if (rec) {
    const [calRes, lmRes] = await Promise.all([
      supabase
        .from('pitch_calibrations')
        .select('strategy, polygon, far_line, match_side, side_lines, snap, reference_ms')
        .eq('recording_id', rec.id)
        .maybeSingle(),
      supabase
        .from('recording_calibrations')
        .select('landmarks')
        .eq('recording_id', rec.id)
        .maybeSingle(),
    ])
    calibration = parseCalibrationRow((calRes.data as Record<string, unknown> | null) ?? null)
    const lm = (lmRes.data as { landmarks?: unknown } | null)?.landmarks
    landmarksCount = Array.isArray(lm) ? lm.length : 0
  }

  return {
    match: m,
    teams: (t.data ?? []) as MatchTeam[],
    lineups: (l.data ?? []) as Lineup[],
    events: (e.data ?? []) as MatchEvent[],
    stats: (s.data ?? []) as PlayerMatchStats[],
    recording: rec,
    pitch: (pRes.data as PitchProfile) ?? null,
    calibration,
    landmarksCount,
    viewsMissing: rec && needsView(rec) ? missingViews(captureGroup(recordings, rec)) : null,
    canWrite: Boolean(cw.data),
    error: null,
  }
}

/** Rafraîchit l'état courant de l'enregistrement et des jobs associés. */
export async function fetchRecordingProgress(recordingId: string, matchId: string) {
  const { data: current } = await supabase
    .from('recordings')
    .select('*')
    .eq('id', recordingId)
    .eq('match_id', matchId)
    .maybeSingle()

  if (!current) return { recording: null, ingestJob: null, detectJob: null }

  if (current.status === 'ready') {
    const { data: djob } = await supabase
      .from('jobs')
      .select('id, status, error, provider, payload')
      .eq('recording_id', recordingId)
      .eq('type', 'detect')
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle()
    return { recording: current as Recording, ingestJob: null, detectJob: djob }
  }

  if (current.status === 'uploaded' || current.status === 'ingesting' || current.status === 'failed') {
    const [{ data: ijob }, { data: djob }] = await Promise.all([
      supabase
        .from('jobs')
        .select('status, error')
        .eq('recording_id', recordingId)
        .eq('type', 'ingest')
        .order('id', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('jobs')
        .select('id, status, error, provider, payload')
        .eq('recording_id', recordingId)
        .eq('type', 'detect')
        .order('id', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ])
    return { recording: current as Recording, ingestJob: ijob, detectJob: djob }
  }

  return { recording: current as Recording, ingestJob: null, detectJob: null }
}

/** Télécharge le résumé JSON léger produit par la détection. */
export async function fetchDetectSummary(matchId: string, recordingId: string): Promise<DetectSummary | null> {
  try {
    const data = await downloadFresh('proxies', `${matchId}/${recordingId}/summary.json`)
    if (!data) return null
    return parseDetectSummary(JSON.parse(await data.text()))
  } catch {
    return null
  }
}

/** Signe les images de contrôle déposées par le worker local dans proxies/. */
export async function fetchControlImageUrls(matchId: string, recordingId: string): Promise<string[]> {
  const { data: listed } = await supabase.storage.from('proxies').list(`${matchId}/${recordingId}`, { search: 'control-' })
  const available = new Set((listed ?? []).map((item) => item.name))
  const urls: string[] = []
  for (const n of [1, 2, 3]) {
    const fileName = `control-${n}.jpg`
    if (!available.has(fileName)) continue
    const { data: signed } = await supabase.storage
      .from('proxies')
      .createSignedUrl(`${matchId}/${recordingId}/${fileName}`, 900)
    if (signed?.signedUrl) urls.push(signed.signedUrl)
  }
  return urls
}

/**
 * Relance une analyse : d'abord sur le moteur par défaut (RunPod en ligne, ou PC
 * local si le super admin l'a choisi), sinon via l'ancienne RPC `retry_analysis`
 * (ex. vidéo encore sans original R2 ni aperçu, qui doit repasser par l'ingestion).
 */
export async function retryRecordingAnalysis(matchId: string, recordingId: string): Promise<{ error: { message: string } | null }> {
  const first = await startDetection({ matchId, recordingId })
  if (first.ok) return { error: null }
  const { error } = await supabase.rpc('retry_analysis', { p_recording_id: recordingId })
  if (error) return { error: { message: first.message || error.message } }
  return { error: null }
}

/** Enregistre une délimitation « rien à exclure » et place la détection en file. */
export async function saveNoneCalibration(matchId: string, recordingId: string): Promise<boolean> {
  const { error } = await supabase.from('pitch_calibrations').upsert(
    {
      recording_id: recordingId,
      strategy: 'none',
      polygon: null,
      far_line: null,
      side_lines: null,
      match_side: 'below',
      snap: true,
      reference_ms: 0,
      proposed_by: 'auto',
    },
    { onConflict: 'recording_id' },
  )
  if (error) return false
  await startDetection({ matchId, recordingId })
  return true
}

/** Saisit ou confirme le score officiel du match via la RPC sécurisée `propose_score`. */
export async function proposeMatchScore(matchId: string, scoreA: number, scoreB: number) {
  return supabase.rpc('propose_score', { p_match: matchId, p_score_a: scoreA, p_score_b: scoreB })
}

/** Supprime un match de manière logique en base puis efface son brouillon local. */
export async function softDeleteMatch(matchId: string, ensureAdmin?: () => Promise<boolean>) {
  if (ensureAdmin) await ensureAdmin()
  const { error } = await supabase.rpc('delete_my_match', { p_match_id: matchId })
  if (!error) deleteDraft(matchId)
  return error
}
