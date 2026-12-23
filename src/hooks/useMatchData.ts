import { useCallback, useEffect, useState } from 'react'
import {
  fetchControlImageUrls,
  fetchDetectSummary,
  fetchMatchBundle,
  fetchRecordingProgress,
  type LoadedCalibration,
} from '../services/matchService'
import { hasRecordingVideo } from '../lib/recordingMedia'
import type { DetectSummary } from '../lib/scoreDisplay'
import type { Lineup, Match, MatchEvent, MatchTeam, PitchProfile, PlayerMatchStats, Recording } from '../lib/types'

export interface JobStatusLite {
  id?: number
  status: string
  error: string | null
  provider?: string | null
  payload?: unknown
}

/**
 * Hook centralisé d'état et de synchronisation temps réel d'un match.
 * Isoler les appels Supabase ici permet de garder `Match.tsx` concis et lisible.
 */
export function useMatchData(matchId?: string) {
  const [match, setMatch] = useState<Match | null>(null)
  const [teams, setTeams] = useState<MatchTeam[]>([])
  const [lineups, setLineups] = useState<Lineup[]>([])
  const [events, setEvents] = useState<MatchEvent[]>([])
  const [stats, setStats] = useState<PlayerMatchStats[]>([])
  const [pitch, setPitch] = useState<PitchProfile | null>(null)
  const [recording, setRecording] = useState<Recording | null>(null)
  const [calibration, setCalibration] = useState<LoadedCalibration | null>(null)
  const [landmarksCount, setLandmarksCount] = useState(0)
  const [viewsMissing, setViewsMissing] = useState<string | null>(null)
  const [canWrite, setCanWrite] = useState(false)
  const [summary, setSummary] = useState<DetectSummary | null>(null)
  const [ingestJob, setIngestJob] = useState<{ status: string; error: string | null } | null>(null)
  const [detectJob, setDetectJob] = useState<JobStatusLite | null>(null)
  const [controlImages, setControlImages] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    if (!matchId) return
    setLoading(true)
    setError(null)
    const bundle = await fetchMatchBundle(matchId)
    setMatch(bundle.match)
    setTeams(bundle.teams)
    setLineups(bundle.lineups)
    setEvents(bundle.events)
    setStats(bundle.stats)
    setRecording(bundle.recording)
    setPitch(bundle.pitch)
    setCalibration(bundle.calibration)
    setLandmarksCount(bundle.landmarksCount)
    setViewsMissing(bundle.viewsMissing)
    setCanWrite(bundle.canWrite)
    setError(bundle.error)
    setLoading(false)
  }, [matchId])

  useEffect(() => {
    void reload()
  }, [reload])

  const recordingId = recording?.id
  const recordingMatchId = recording?.match_id
  const recordingStatus = recording?.status
  const hasVideo = hasRecordingVideo(recording)

  useEffect(() => {
    if (!matchId || !recordingId) {
      setSummary(null)
      return
    }
    if (recordingStatus !== 'ready' && detectJob?.status !== 'done') {
      setSummary(null)
      return
    }
    let active = true
    void fetchDetectSummary(matchId, recordingId).then((parsed) => {
      if (active) setSummary(parsed)
    })
    return () => { active = false }
  }, [matchId, recordingId, recordingStatus, detectJob?.status])

  useEffect(() => {
    if (!matchId || !recordingId || detectJob?.status !== 'done') return
    let active = true
    void fetchControlImageUrls(matchId, recordingId).then((urls) => {
      if (active && urls.length) setControlImages(urls)
    })
    return () => { active = false }
  }, [matchId, recordingId, detectJob?.status])

  useEffect(() => {
    if (!matchId || !recordingId || recordingMatchId !== matchId) return
    let active = true
    let timer: number | undefined
    const tick = async () => {
      const progress = await fetchRecordingProgress(recordingId, matchId)
      if (!active) return
      if (progress.recording) setRecording(progress.recording)
      setIngestJob(progress.ingestJob)
      setDetectJob(progress.detectJob)
      const keepPolling =
        progress.recording?.status === 'ready'
          ? progress.detectJob?.status === 'queued' || progress.detectJob?.status === 'running'
          : progress.recording?.status !== 'failed'
      if (keepPolling) {
        timer = window.setTimeout(() => { void tick() }, 5_000)
      }
    }
    void tick()
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [matchId, recordingId, recordingMatchId])

  return {
    match,
    teams,
    lineups,
    events,
    stats,
    pitch,
    recording,
    hasVideo,
    calibration,
    landmarksCount,
    viewsMissing,
    canWrite,
    summary,
    ingestJob,
    detectJob,
    controlImages,
    loading,
    error,
    reload,
    setRecording,
    setCalibration,
    setLandmarksCount,
    setDetectJob,
  }
}
