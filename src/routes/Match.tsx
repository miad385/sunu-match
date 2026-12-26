import { runpodNeedsReload } from '../lib/runpodStatus'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { needsView, parseSlot } from '../lib/captureSlots'
import { getEnginePreference, requestCloudAnalysis, setEnginePreference } from '../lib/cloudDispatch'
import { supabase } from '../lib/supabase'
import { FEATURES } from '../lib/features'
import { isFixedWideCamera, parsePanoModel } from '../lib/landmarks'
import { useSuperAdmin } from '../hooks/useSuperAdmin'
import { useMatchData } from '../hooks/useMatchData'
import {
  proposeMatchScore,
  retryRecordingAnalysis,
  saveNoneCalibration,
  softDeleteMatch,
} from '../services/matchService'
import { PageHeader } from '../components/PageHeader'
import { MatchStepper } from '../components/MatchStepper'
import { RefereePanel } from '../components/RefereePanel'
import { MatchCountdownBar } from '../components/MatchCountdownBar'
import { MatchPrepCheckinPanel } from '../components/MatchPrepCheckinPanel'
import { RefereeDesignation } from '../components/ecosystem/RefereeDesignation'
import { StitchDetails } from '../components/capture/StitchDetails'
import { ShareMatchCard } from '../components/ShareMatchCard'
import { checkRefereeAccess } from '../services/profileService'
import { StatValue } from '../components/StatValue'
import { RawMatchVideo } from '../components/RawMatchVideo'
import { ProxyMatchVideo } from '../components/ProxyMatchVideo'
import { AnalysisSection } from '../components/AnalysisSection'
import { LandmarkEditor } from '../components/LandmarkEditor'
import { PitchRadar, type RadarPoint } from '../components/PitchRadar'
import { PitchCalibration } from '../components/PitchCalibration'
import {
  describeScore,
  detectStatusText,
  goalsConfidence,
  proposedStrategyFor,
  proposedStrategyLabel,
} from '../lib/scoreDisplay'
import { fmtPercent, matchPossession, possessionNote, type AnalysisMeta } from '../lib/analysis'
import type { PlayerMatchStats } from '../lib/types'
import { useApp } from '../store'
import { usePageTitle } from '../hooks/usePageTitle'

const EVENT_LABEL: Record<string, string> = {
  goal: 'But', shot: 'Tir', shot_on_target: 'Tir cadré', save: 'Arrêt', pass: 'Passe',
  pass_failed: 'Passe manquée', cross: 'Centre', header: 'Tête', drive: 'Conduite',
  tackle: 'Tacle', interception: 'Interception', block: 'Contre', foul: 'Faute',
  card_yellow: 'Carton jaune', card_red: 'Carton rouge', throw_in: 'Touche', corner: 'Corner',
  offside_hint: 'Hors-jeu (indicatif)', free_kick: 'Coup franc', penalty: 'Penalty',
  out: 'Sortie', kickoff: 'Coup d’envoi', half_start: 'Début de mi-temps',
  half_end: 'Fin de mi-temps', sub: 'Remplacement',
}

const STATUS_HINT: Record<string, string> = {
  draft: 'Le match est créé. Lance la captation pour commencer.',
  recording: 'Captation ou envoi en cours.',
  uploaded: 'Vidéo reçue, en attente d’analyse.',
  processing: 'Analyse en cours.',
  ready: '',
  failed: 'L’analyse a échoué. Les données déjà produites restent disponibles.',
  archived: 'Match archivé.',
}

function scrollToSection(id: string) {
  window.setTimeout(() => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, 50)
}

export default function MatchPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const profileId = useApp((state) => state.session?.user.id)
  const { isSuperAdmin, adminActive, enableMode } = useSuperAdmin()
  const {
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
    error: loadError,
    reload,
    setCalibration,
    setLandmarksCount,
    setDetectJob,
  } = useMatchData(id)

  const [retrying, setRetrying] = useState(false)
  const [retryError, setRetryError] = useState<string | null>(null)
  const [venueInfo, setVenueInfo] = useState<{ id: string; name: string; lat: number | null; lon: number | null; maps_url: string | null } | null>(null)
  const [pitchName, setPitchName] = useState<string | null>(null)

  useEffect(() => {
    const vid = match?.venue_id
    const pid = match?.venue_pitch_id
    if (!vid) { setVenueInfo(null); setPitchName(null); return }
    let active = true
    void (async () => {
      const sb = supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> }
      const { data: v } = await sb.from('venues').select('id, name, lat, lon, maps_url').eq('id', vid).maybeSingle()
      if (active) setVenueInfo((v as unknown as { id: string; name: string; lat: number | null; lon: number | null; maps_url: string | null } | null) ?? null)
      if (pid) {
        const { data: vp } = await supabase.from('venue_pitches').select('name').eq('id', pid).maybeSingle()
        if (active) setPitchName((vp as { name?: string } | null)?.name ?? null)
      } else if (active) {
        setPitchName(null)
      }
    })()
    return () => { active = false }
  }, [match?.venue_id, match?.venue_pitch_id])
  const [showCalibrator, setShowCalibrator] = useState(false)
  const [showLandmarks, setShowLandmarks] = useState(false)
  const [proposedIgnored, setProposedIgnored] = useState(false)
  const [controlDismissed, setControlDismissed] = useState(false)
  const [superExecMode, setSuperExecModeState] = useState<'local' | 'runpod'>(() => getEnginePreference())
  const setSuperExecMode = (mode: 'local' | 'runpod') => { setEnginePreference(mode); setSuperExecModeState(mode) }
  const autoDispatchKey = useRef<string | null>(null)
  const [runpodFps, setRunpodFps] = useState<5 | 10>(5)
  const [runpodStatus, setRunpodStatus] = useState<{ ok: boolean; text: string; jobId?: number } | null>(null)
  const [localStudioMsg, setLocalStudioMsg] = useState<string | null>(null)
  const [runpodBusy, setRunpodBusy] = useState(false)
  const [analysis, setAnalysis] = useState<{ recordingId: string; meta: AnalysisMeta } | null>(null)
  const recordingId = recording?.id
  const analysisMeta = analysis?.recordingId === recordingId ? analysis?.meta ?? null : null
  const onAnalysisMeta = useCallback((meta: AnalysisMeta) => {
    if (recordingId) setAnalysis({ recordingId, meta })
  }, [recordingId])
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [scoreDraftA, setScoreDraftA] = useState('0')
  const [scoreDraftB, setScoreDraftB] = useState('0')
  const [savingScore, setSavingScore] = useState(false)
  const [scoreMsg, setScoreMsg] = useState<string | null>(null)
  const [isReferee, setIsReferee] = useState(false)

  useEffect(() => {
    if (!id || !profileId) { setIsReferee(false); return }
    let active = true
    void checkRefereeAccess(id, profileId).then((ok) => {
      if (active) setIsReferee(ok)
    })
    return () => { active = false }
  }, [id, profileId])

  useEffect(() => {
    if (match) {
      setScoreDraftA(String(match.score_a ?? 0))
      setScoreDraftB(String(match.score_b ?? 0))
    }
  }, [match])

  // Statut RunPod affiché : effacé dès que la tâche n'est plus en cours (sinon
  // « IN_PROGRESS » restait affiché sous une analyse interrompue, #634).
  useEffect(() => {
    if (detectJob?.status !== 'running') setRunpodStatus((prev) => (prev && prev.ok ? null : prev))
  }, [detectJob?.status])

  // Synchronisation automatique du statut RunPod lorsque le calcul distant est actif
  // (tout responsable du match ; le webhook serveur finalise aussi app fermée).
  useEffect(() => {
    const jobId = detectJob?.id
    const isCloud = String(detectJob?.provider ?? '').startsWith('runpod')
    if (!jobId || !isCloud || detectJob?.status !== 'running' || !(canWrite || isSuperAdmin)) return
    let active = true
    const timer = window.setInterval(() => {
      if (!active) return
      void import('../lib/studioLauncher')
        .then(({ pollRunpodJob }) => pollRunpodJob(jobId))
        .then((res) => {
          if (!active) return
          setRunpodStatus({ ok: res.ok, text: res.message, jobId })
          if (runpodNeedsReload(res.runpodStatus, res.ok)) void reload()
        })
        .catch(() => undefined)
    }, 15_000)
    return () => { active = false; window.clearInterval(timer) }
  }, [detectJob?.id, detectJob?.provider, detectJob?.status, canWrite, isSuperAdmin, reload])

  // Lot 5A : une détection restée en attente du PC (ex. #628) part automatiquement
  // sur le GPU en ligne — sauf si le super admin a choisi le PC local.
  useEffect(() => {
    if (!recording || !(canWrite || isSuperAdmin)) return
    if (isSuperAdmin && superExecMode === 'local') return
    const provider = String(detectJob?.provider ?? '')
    const waiting = detectJob?.status === 'queued' && (provider === '' || provider === 'runpod-pending')
    if (!waiting) return
    const key = `${recording.id}:${detectJob?.id ?? 'new'}`
    if (autoDispatchKey.current === key) return
    autoDispatchKey.current = key
    setRunpodBusy(true)
    void requestCloudAnalysis(recording.id, runpodFps)
      .then((res) => {
        setRunpodStatus({ ok: res.ok, text: res.message, jobId: res.jobId })
        if (res.ok) setDetectJob({ id: res.jobId, status: 'running', error: null, provider: 'runpod' })
      })
      .finally(() => setRunpodBusy(false))
  }, [recording, detectJob?.id, detectJob?.status, detectJob?.provider, canWrite, isSuperAdmin, superExecMode, runpodFps, setDetectJob])

  // Compatibilité avec les anciens enregistrements qui disposent déjà d’un HLS.
  const legacyHls = recording?.proxy_uri ? null : recording?.hls_uri
  useEffect(() => {
    const url = legacyHls
    if (loading || !url) return
    const video = document.getElementById('match-video') as HTMLVideoElement | null
    if (!video) return
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url
      return
    }
    let destroy: (() => void) | undefined
    let active = true
    void (async () => {
      const { default: Hls } = await import('hls.js')
      if (!active || !Hls.isSupported()) return
      const hls = new Hls({ maxBufferLength: 20 })
      hls.loadSource(url)
      hls.attachMedia(video)
      destroy = () => hls.destroy()
    })()
    return () => { active = false; destroy?.() }
  }, [loading, legacyHls])

  const radarPoints = useMemo<RadarPoint[]>(() => {
    const bySide = new Map(lineups.map((l) => [l.id, teams.find((t) => t.id === l.match_team_id)?.side ?? null]))
    return stats
      .filter((s) => s.lineup_id && typeof (s as PlayerMatchStats & { avg_x_m?: number }).avg_x_m === 'number')
      .map((s) => {
        const ext = s as PlayerMatchStats & { avg_x_m: number; avg_y_m: number }
        return {
          x_m: ext.avg_x_m,
          y_m: ext.avg_y_m,
          side: bySide.get(s.lineup_id) ?? null,
          shirt: lineups.find((l) => l.id === s.lineup_id)?.shirt_number ?? null,
        }
      })
  }, [stats, lineups, teams])

  const titleA = teams.find((t) => t.side === 'A')?.label
  const titleB = teams.find((t) => t.side === 'B')?.label
  usePageTitle(titleA && titleB ? `${titleA} – ${titleB}` : null)

  // Vue réunissant plusieurs téléphones : sa courbure exacte sert à poser les repères.
  const assembled = (detectJob?.payload as { view?: { pano_model?: unknown } } | null | undefined)?.view?.pano_model
  const panoModel = useMemo(() => parsePanoModel(assembled), [assembled])

  if (loading) return <p className="text-ink/70">Chargement…</p>
  if (loadError) return <p className="text-alert">Erreur de chargement : {loadError}</p>
  if (!match) return <MatchAccessGate matchId={id ?? ''} loggedIn={Boolean(profileId)} />

  const teamA = teams.find((t) => t.side === 'A')
  const teamB = teams.find((t) => t.side === 'B')
  const goals = events.filter((e) => e.type === 'goal')
  const score = describeScore(match, goals)
  const possession = analysisMeta ? matchPossession(analysisMeta) : null
  const possessionA = possession?.share.A ?? null

  const openLandmarksEditor = () => {
    setShowLandmarks(true)
    scrollToSection('landmark-editor-anchor')
  }

  const onRetry = async () => {
    if (!recording) return
    setRetrying(true)
    setRetryError(null)
    const { error } = await retryRecordingAnalysis(match.id, recording.id)
    setRetrying(false)
    if (error) {
      setRetryError(`La relance a été refusée : ${error.message}`)
      return
    }
    void reload()
  }

  const acceptNoneProposal = async () => {
    if (!recording || !canWrite) return
    const ok = await saveNoneCalibration(match.id, recording.id)
    if (!ok) return
    setCalibration({
      strategy: 'none', polygon: null, farLine: null,
      matchSide: 'below', sideLines: [], snap: true, reference_ms: 0,
    })
    setDetectJob({ status: 'queued', error: null })
  }

  const onSaveScore = async (e: React.FormEvent) => {
    e.preventDefault()
    const a = Math.max(0, Number.parseInt(scoreDraftA, 10) || 0)
    const b = Math.max(0, Number.parseInt(scoreDraftB, 10) || 0)
    setSavingScore(true)
    setScoreMsg(null)
    const { error } = await proposeMatchScore(match.id, a, b)
    setSavingScore(false)
    if (error) {
      setScoreMsg(error.message || 'Saisie du score refusée.')
      return
    }
    setScoreMsg('Score enregistré.')
    void reload()
  }

  const onDeleteMatch = async () => {
    if (deleting) return
    setDeleting(true)
    setDeleteError(null)
    try {
      const err = await softDeleteMatch(match.id, async () =>
        isSuperAdmin && !adminActive ? enableMode('admin') : true,
      )
      if (err) { setDeleteError(err.message); return }
      navigate('/')
    } finally {
      setDeleting(false)
    }
  }

  const viewPending = needsView(recording)
  const captureSlot = parseSlot(recording?.device_label)
  const statusHint = recording?.status === 'ready'
    ? detectStatusText(detectJob?.status ?? '')
    : recording?.status === 'failed' ? (ingestJob?.error || 'L’analyse a échoué. La lecture brute reste disponible.')
    : recording?.status === 'ingesting' || ingestJob?.status === 'running' ? STATUS_HINT.processing
    : recording?.status === 'uploaded' ? STATUS_HINT.uploaded
    : recording?.status === 'uploading' ? STATUS_HINT.recording
    : STATUS_HINT[match.status]

  const rawVideo = recording && (
    <RawMatchVideo key={`${recording.id}:${profileId ?? ''}`} matchId={match.id}
      recordingId={recording.id} profileId={profileId}
      pollSegments={recording.status === 'pending' || recording.status === 'uploading'} />
  )

  const proposed = !calibration && summary
    ? proposedStrategyFor(summary.profile_proposed, recording?.capture_profile)
    : null
  const proposalLabel = proposed && summary
    ? proposedStrategyLabel(summary, recording?.capture_profile)
    : null

  return (
    <div className="space-y-5">
      <PageHeader
        backTo="/"
        backLabel="Matchs"
        crumbs={[{ label: 'Matchs', to: '/' }, { label: `${teamA?.label ?? 'Équipe A'} – ${teamB?.label ?? 'Équipe B'}` }]}
        actions={
          <>
            {(canWrite || isSuperAdmin) && (
              <Link to={`/match/${match.id}/filmer`} className="btn-ghost px-3 py-1.5 text-xs">
                Captation / Importer
              </Link>
            )}
            <Link to={`/match/${match.id}/rapport`} className="btn-ghost px-3 py-1.5 text-xs">
              Rapport complet
            </Link>
          </>
        }
      />

      <section className="card">
        <div className="flex items-center justify-between gap-3">
          <div className="flex-1 text-center">
            <div className="text-sm text-ink/60">{teamA?.label ?? 'Équipe A'}</div>
            <div className="text-4xl font-extrabold tabular-nums">{score.known ? match.score_a : '—'}</div>
          </div>
          <div className="text-ink/60">—</div>
          <div className="flex-1 text-center">
            <div className="text-sm text-ink/60">{teamB?.label ?? 'Équipe B'}</div>
            <div className="text-4xl font-extrabold tabular-nums">{score.known ? match.score_b : '—'}</div>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-xs text-ink/50">
          <span>
            {match.format} · {score.label}
            {score.confidence !== null && ` · fiabilité globale ${Math.round(score.confidence * 100)} %`}
          </span>
          {(canWrite || isSuperAdmin) && (
            confirmDelete ? (
              <span className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void onDeleteMatch()}
                  className="rounded-lg border border-red-400/50 bg-red-500/20 px-2.5 py-0.5 text-xs font-semibold text-bad hover:bg-red-500/30"
                >
                  {deleting ? 'Suppression…' : 'Confirmer la suppression'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-lg px-2 py-0.5 text-xs text-ink/60 hover:text-ink"
                >
                  Annuler
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="rounded-lg border border-line px-2 py-0.5 text-xs text-ink/60 hover:border-red-400/40 hover:text-bad"
              >
                Supprimer ce match
              </button>
            )
          )}
        </div>
        {deleteError && <p className="mt-2 text-center text-xs text-bad">{deleteError}</p>}
        {statusHint && (
          <p className="mt-3 rounded-xl bg-night px-3 py-2 text-center text-sm text-ink/70">
            {statusHint}
          </p>
        )}
        {(recording?.status === 'failed' || detectJob?.status === 'failed') && canWrite && (
          <button type="button" className="btn-primary mt-3 w-full" disabled={retrying} onClick={() => { void onRetry() }}>
            {retrying ? 'Relance en cours…' : 'Relancer l’analyse'}
          </button>
        )}
        {retryError && <p className="mt-2 text-center text-xs text-bad">{retryError}</p>}

        {recording && (canWrite || isSuperAdmin) && (
          <div className="mt-3 space-y-2 rounded-xl border border-line bg-night p-3 text-xs">
            {isSuperAdmin && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-ink/85">Super Admin · moteur d’analyse</span>
                <div className="inline-flex rounded-lg border border-line p-0.5" role="group" aria-label="Moteur d’analyse">
                  <button type="button" onClick={() => setSuperExecMode('runpod')}
                    className={`rounded px-2.5 py-1 font-semibold ${superExecMode === 'runpod' ? 'bg-pitch text-white' : 'text-ink/65'}`}>
                    En ligne · RunPod
                  </button>
                  <button type="button" onClick={() => setSuperExecMode('local')}
                    className={`rounded px-2.5 py-1 font-semibold ${superExecMode === 'local' ? 'bg-pitch text-white' : 'text-ink/65'}`}>
                    Local PC (RTX)
                  </button>
                </div>
              </div>
            )}
            {isSuperAdmin && superExecMode === 'local' ? (
              <div className="space-y-1.5 text-ink/70">
                <p>Analyse gratuite sur la carte graphique du PC (Studio local). Les autres comptes restent sur RunPod.</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-ghost py-1 text-xs"
                    disabled={runpodBusy}
                    onClick={() => {
                      setRunpodBusy(true)
                      void (async () => {
                        const ok = adminActive ? true : await enableMode('admin')
                        if (!ok) { setLocalStudioMsg('Mode admin requis pour rebasculer.'); return }
                        const { error } = await supabase.rpc('admin_route_to_local', { p_recording_id: recording.id })
                        setLocalStudioMsg(error ? error.message : 'Vidéo rebasculée en file sur le PC local.')
                        void reload()
                      })().finally(() => setRunpodBusy(false))
                    }}
                  >
                    Mettre en file sur le PC
                  </button>
                  <button
                    type="button"
                    className="btn-primary py-1 text-xs"
                    onClick={() => {
                      void import('../lib/studioLauncher')
                        .then(({ openLocalStudio }) => openLocalStudio(match.id))
                        .then((res) => setLocalStudioMsg(res.message))
                    }}
                  >
                    Ouvrir le Studio local
                  </button>
                </div>
                {localStudioMsg && <p role="status" className="text-info">{localStudioMsg}</p>}
              </div>
            ) : (
              <div className="space-y-2 text-ink/70">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {detectJob?.status === 'running' && String(detectJob.provider ?? '').startsWith('runpod')
                      ? viewPending ? 'Préparation de la vue du terrain en cours. Tu peux fermer l’app.' : 'Analyse IA en cours sur le GPU en ligne. Tu peux fermer l’app.'
                      : viewPending
                        ? viewsMissing ?? 'Les vidéos sont prêtes à être réunies en une seule vue du terrain.'
                      : detectJob?.status === 'done'
                        ? 'Analyse IA terminée. Tu peux la relancer après avoir corrigé les repères.'
                        : 'Analyse IA en ligne (GPU) : détection, suivi, ballon et statistiques.'}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {isSuperAdmin && (
                      <select
                        aria-label="Cadence d’analyse"
                        className="rounded-lg border border-line bg-surface px-2 py-1 text-xs text-ink"
                        value={runpodFps}
                        disabled={runpodBusy}
                        onChange={(e) => setRunpodFps(e.target.value === '10' ? 10 : 5)}
                      >
                        <option value={5}>Éco rapide (5 fps · défaut)</option>
                        <option value={10}>Précision (10 fps)</option>
                      </select>
                    )}
                    {detectJob?.id && String(detectJob.provider ?? '').startsWith('runpod') && detectJob.status === 'running' && (
                      <button
                        type="button"
                        className="btn-ghost py-1 text-xs"
                        disabled={runpodBusy}
                        onClick={() => {
                          const targetJob = detectJob.id
                          if (!targetJob) return
                          setRunpodBusy(true)
                          void import('../lib/studioLauncher')
                            .then(({ pollRunpodJob }) => pollRunpodJob(targetJob))
                            .then((res) => {
                              setRunpodStatus({ ok: res.ok, text: res.message, jobId: res.jobId })
                              if (runpodNeedsReload(res.runpodStatus, res.ok)) void reload()
                            })
                            .finally(() => setRunpodBusy(false))
                        }}
                      >
                        Actualiser
                      </button>
                    )}
                    {detectJob?.status !== 'running' && (
                      <button type="button" className="btn-primary py-1 text-xs" disabled={runpodBusy}
                        onClick={() => {
                          setRunpodBusy(true)
                          setRunpodStatus(null)
                          void requestCloudAnalysis(recording.id, runpodFps)
                            .then((res) => {
                              setRunpodStatus({ ok: res.ok, text: res.message, jobId: res.jobId })
                              if (res.ok) setDetectJob({ id: res.jobId, status: 'running', error: null, provider: 'runpod' })
                            })
                            .finally(() => setRunpodBusy(false))
                        }}>
                        {runpodBusy ? 'Envoi…' : viewPending ? 'Préparer la vue du terrain' : detectJob?.status === 'done' || detectJob?.status === 'failed' ? 'Relancer l’analyse IA' : 'Lancer l’analyse IA'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
            {runpodStatus && (
              <p role="status" className={runpodStatus.ok ? 'text-ok' : 'text-warn'}>
                {runpodStatus.text}
              </p>
            )}
          </div>
        )}
        {match.status === 'draft' && (
          <Link to={`/match/${match.id}/filmer`} className="btn-primary mt-3 w-full">Filmer le match</Link>
        )}
      </section>

      <MatchCountdownBar
        matchId={match.id}
        status={match.status}
        format={match.format}
        halves={match.halves}
        halfMinutes={match.half_minutes}
        kickoffAt={match.kickoff_at}
        checkinAt={(match as unknown as { checkin_at?: string | null }).checkin_at ?? null}
        teamALabel={teamA?.label ?? 'Équipe A'}
        teamBLabel={teamB?.label ?? 'Équipe B'}
        teamAColor={teamA?.color}
        teamBColor={teamB?.color}
        venue={venueInfo}
        pitchName={pitchName}
        canEdit={canWrite}
        onUpdated={() => { void reload() }}
      />

      <MatchStepper
        matchId={match.id}
        hasVideo={hasVideo}
        recordingStatus={recording?.status}
        detectStatus={detectJob?.status}
        detectError={detectJob?.error}
        ingestError={ingestJob?.error}
        landmarksCount={landmarksCount}
        hasCalibration={Boolean(calibration)}
        analysisMeta={analysisMeta}
        scoreKnown={score.known}
        canWrite={canWrite}
        needsView={viewPending}
        viewsMissing={viewsMissing}
        retrying={retrying}
        onOpenLandmarks={openLandmarksEditor}
        onRetry={() => { void onRetry() }}
        onJumpToReview={() => scrollToSection(analysisMeta?.players.length ? 'teams-review' : 'score-review')}
        onJumpToShare={() => scrollToSection('share-card')}
      />

      {captureSlot && (
        <div role="status" className="card border-pitch/40 text-sm text-ink/85">
          {viewPending ? (
            <p><strong className="text-ink">Mode {captureSlot.phones} téléphones</strong> · en deux temps : on réunit d’abord les vidéos en une seule vue du terrain, tu y places les repères, puis tu lances l’analyse.</p>
          ) : (
            <>
              <p><strong className="text-ink">Mode {captureSlot.phones} téléphones</strong> · les vidéos sont réunies en une seule vue du terrain.{detectJob?.status === 'cancelled' && landmarksCount < 4 ? ' Place maintenant au moins 4 repères (coins et poteaux), puis lance l’analyse.' : ''}</p>
              {summary?.stitch && <StitchDetails stitch={summary.stitch} />}
            </>
          )}
        </div>
      )}

      {recording && hasVideo ? (
        <AnalysisSection key={`${recording.id}:${profileId ?? ''}`}
          matchId={match.id} recordingId={recording.id}
          proxyUri={recording.proxy_uri ?? ''} rawUri={recording.raw_uri}
          teamLabelA={teamA?.label ?? 'Équipe A'}
          teamLabelB={teamB?.label ?? 'Équipe B'}
          joinCode={match.join_code}
          canWrite={canWrite} version={detectJob?.status ?? ''}
          onMeta={onAnalysisMeta}
          onRequestLandmarks={openLandmarksEditor}
          officialEvents={events
            .filter((e) => ['foul', 'penalty', 'card_yellow', 'card_red'].includes(e.type))
            .map((e) => ({ t_ms: Number(e.t_ms), type: e.type, side: e.side }))}
          fallback={
            <ProxyMatchVideo key={`${recording.id}:${profileId ?? ''}:${recording.proxy_uri ?? recording.raw_uri ?? ''}`}
              matchId={match.id} recordingId={recording.id}
              proxyUri={recording.proxy_uri ?? ''} rawUri={recording.raw_uri} fallback={rawVideo} />
          } />
      ) : legacyHls ? (
        <video id="match-video" controls playsInline className="w-full rounded-2xl border border-line bg-black" />
      ) : rawVideo}

      <div id="landmark-editor-anchor" className="space-y-3">
        {hasVideo && !viewPending && proposed && proposalLabel && !proposedIgnored && !showCalibrator && (
          <div className="card space-y-2 border-pitch/40">
            <h2 className="font-semibold">Proposition pour la détection</h2>
            <p className="text-sm text-ink/80">{proposalLabel}</p>
            {canWrite && (
              <div className="flex gap-2">
                {proposed === 'none' ? (
                  <button type="button" className="btn-primary flex-1" onClick={() => { void acceptNoneProposal() }}>
                    Utiliser cette proposition
                  </button>
                ) : (
                  <button type="button" className="btn-primary flex-1" onClick={() => setShowCalibrator(true)}>
                    Utiliser cette proposition
                  </button>
                )}
                <button
                  type="button" className="btn-ghost"
                  onClick={() => { setProposedIgnored(true); setShowCalibrator(true) }}
                >
                  Choisir moi-même
                </button>
              </div>
            )}
          </div>
        )}
        {hasVideo && !viewPending && canWrite && !showCalibrator && !showLandmarks && isFixedWideCamera({ captureProfile: recording?.capture_profile, source: recording?.source }) && (
          <button type="button" className="btn-primary w-full" onClick={openLandmarksEditor}>
            {calibration || landmarksCount >= 4
              ? 'Modifier repères & délimitation 180° (1 étape)'
              : 'Délimiter & calibrer le terrain 180° (1 étape)'}
          </button>
        )}
        {hasVideo && !viewPending && canWrite && !showCalibrator && (
          <button
            type="button"
            className={isFixedWideCamera({ captureProfile: recording?.capture_profile, source: recording?.source }) ? 'btn-ghost w-full' : 'btn-primary w-full'}
            onClick={() => setShowCalibrator(true)}
          >
            {calibration ? 'Modifier la délimitation du terrain' : 'Délimiter uniquement le contour'}
          </button>
        )}
        {hasVideo && !viewPending && canWrite && !showLandmarks && !isFixedWideCamera({ captureProfile: recording?.capture_profile, source: recording?.source }) && (
          <button type="button" className="btn-ghost w-full" onClick={openLandmarksEditor}>
            Poser des repères sur l’image (recalage précis)
          </button>
        )}
        {hasVideo && !viewPending && recording && canWrite && showLandmarks && (
          <LandmarkEditor matchId={match.id} recordingId={recording.id} profileId={profileId}
            proxyUri={recording.proxy_uri} rawUri={recording.raw_uri}
            captureProfile={recording.capture_profile}
            source={recording.source}
            hasPitchCalibration={Boolean(calibration)}
            panoModel={panoModel}
            onClose={() => setShowLandmarks(false)}
            onSaved={() => {
              setLandmarksCount((n) => Math.max(n, 4))
              setDetectJob({ status: 'queued', error: null })
              void reload()
            }} />
        )}
        {showCalibrator && recording && (
          <PitchCalibration
            matchId={match.id}
            recordingId={recording.id}
            proxyUri={recording.proxy_uri}
            rawUri={recording.raw_uri}
            captureProfile={recording.capture_profile}
            source={recording.source}
            initial={calibration ?? undefined}
            proposedStrategy={calibration || proposedIgnored ? null : proposed}
            onSwitchToLandmarks={() => {
              setShowCalibrator(false)
              openLandmarksEditor()
            }}
            onSaved={(value) => {
              setCalibration({
                strategy: value.strategy, polygon: value.polygon, farLine: value.farLine,
                matchSide: value.matchSide, sideLines: value.sideLines, snap: value.snap,
                reference_ms: value.referenceMs,
              })
              setDetectJob({ status: 'queued', error: null })
              setShowCalibrator(false)
            }}
            onCancel={() => setShowCalibrator(false)}
          />
        )}
      </div>

      {controlImages.length > 0 && !controlDismissed && !showCalibrator && (
        <section className="card space-y-2">
          <h2 className="font-semibold">Images de contrôle</h2>
          <p className="text-sm text-ink/60">
            Le moteur a retenu ces personnes comme étant dans le match. Si la
            délimitation est fausse, corrige-la : la détection repartira.
          </p>
          <div className="grid grid-cols-3 gap-2">
            {controlImages.map((url, i) => (
              <img key={url} src={url} alt={`Image de contrôle ${i + 1}`} className="w-full rounded-xl border border-line" />
            ))}
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn-ghost flex-1" onClick={() => setControlDismissed(true)}>
              C’est bon
            </button>
            {canWrite && (
              <button
                type="button" className="btn-primary flex-1"
                onClick={() => { setProposedIgnored(true); setShowCalibrator(true) }}
              >
                Corriger la délimitation
              </button>
            )}
          </div>
        </section>
      )}

      {canWrite && (
        <form id="score-review" onSubmit={(e) => { void onSaveScore(e) }} className="card space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">Saisir ou confirmer le score</h2>
            <span className="text-xs text-ink/50">{score.label}</span>
          </div>
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <label className="space-y-1 text-xs text-ink/65">
              <span>{teamA?.label ?? 'Équipe A'}</span>
              <input
                type="number" min={0} max={99} inputMode="numeric"
                className="input min-h-[44px] text-center text-lg font-bold"
                value={scoreDraftA} onChange={(e) => setScoreDraftA(e.target.value)}
              />
            </label>
            <span className="pt-5 text-ink/60">–</span>
            <label className="space-y-1 text-xs text-ink/65">
              <span>{teamB?.label ?? 'Équipe B'}</span>
              <input
                type="number" min={0} max={99} inputMode="numeric"
                className="input min-h-[44px] text-center text-lg font-bold"
                value={scoreDraftB} onChange={(e) => setScoreDraftB(e.target.value)}
              />
            </label>
          </div>
          <button type="submit" disabled={savingScore} className="btn-primary w-full">
            {savingScore ? 'Enregistrement…' : 'Enregistrer le score'}
          </button>
          {scoreMsg && <p role="status" className="text-xs text-ok">{scoreMsg}</p>}
        </form>
      )}

      <MatchPrepCheckinPanel
        matchId={match.id}
        teamAId={teamA?.id}
        teamBId={teamB?.id}
        teamALabel={teamA?.label ?? 'Équipe A'}
        teamBLabel={teamB?.label ?? 'Équipe B'}
        teamAColor={teamA?.color}
        teamBColor={teamB?.color}
        joinCode={match.join_code}
        currentUserId={profileId}
        canWrite={canWrite}
      />

      {canWrite && <RefereeDesignation matchId={match.id} />}

      {(canWrite || isReferee) && (
        <RefereePanel
          matchId={match.id}
          teamALabel={teamA?.label ?? 'Équipe A'}
          teamBLabel={teamB?.label ?? 'Équipe B'}
          scoreA={match.score_a ?? 0}
          scoreB={match.score_b ?? 0}
          scoreSource={match.score_source}
          canWrite={canWrite}
          isReferee={isReferee}
          onUpdated={() => { void reload() }}
        />
      )}

      {FEATURES.pitch2dHeatmap && pitch && radarPoints.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">Positions moyennes</h2>
          <PitchRadar
            lengthM={Number(pitch.length_m)}
            widthM={Number(pitch.width_m)}
            marking={pitch.marking}
            points={radarPoints}
            colorA={teamA?.color ?? undefined}
            colorB={teamB?.color ?? undefined}
          />
          <p className="text-xs text-ink/60">
            Terrain affiché aux dimensions réelles saisies : {Number(pitch.length_m)} × {Number(pitch.width_m)} m
            {pitch.is_estimated && ' (estimées)'}.
          </p>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="font-semibold">Déroulé du match</h2>
        {events.length === 0 ? (
          <p className="text-sm text-ink/50">
            Aucun événement pour l'instant. Ils apparaîtront pendant la captation et après l'analyse.
          </p>
        ) : (
          <ul className="space-y-1">
            {events.map((e) => (
              <li key={e.id} className="card flex items-center justify-between py-2 text-sm">
                <span className="tabular-nums text-ink/60">
                  {String(Math.floor(e.t_ms / 60000)).padStart(2, '0')}'
                </span>
                <span className="flex-1 px-3">
                  {EVENT_LABEL[e.type] ?? e.type}
                  {e.side ? ` · ${e.side === 'A' ? teamA?.label : teamB?.label}` : ''}
                </span>
                <span className="text-xs text-ink/60">
                  {e.source === 'manual' || e.source === 'validated' ? 'confirmé' : `${Math.round((e.confidence ?? 0) * 100)} %`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Statistiques d'équipe</h2>
        <div className="grid grid-cols-2 gap-2">
          <StatValue
            label="Buts"
            value={score.known ? goals.length || (match.score_a ?? 0) + (match.score_b ?? 0) : null}
            confidence={goalsConfidence(match, goals)}
            hint="Score non mesuré — saisis-le"
          />
          <StatValue label="Joueurs alignés" value={lineups.length || null} confidence={1} hint="Compose les équipes pour les suivre individuellement" />
          {summary && (
            <StatValue
              label="Joueurs détectés"
              value={summary.players_per_frame?.median ?? null}
              confidence={summary.confidence ?? null}
              hint="En attente de l'analyse des joueurs"
            />
          )}
          {summary && (
            <StatValue
              label="Ballon visible"
              value={summary.ball_visibility != null ? Math.round(summary.ball_visibility * 100) : null}
              unit="%"
              confidence={summary.confidence ?? null}
              hint="En attente de l'analyse"
            />
          )}
          <StatValue
            label="Possession A"
            value={possessionA === null ? null : fmtPercent(possessionA / 100)}
            confidence={possession?.coverage}
            hint={possession ? possessionNote(possession.coverage) : 'Disponible après l’analyse vidéo'}
          />
          <StatValue
            label="Distance totale"
            value={
              analysisMeta?.team_stats.A?.distance_m != null || analysisMeta?.team_stats.B?.distance_m != null
                ? Number((((analysisMeta.team_stats.A?.distance_m ?? 0) + (analysisMeta.team_stats.B?.distance_m ?? 0)) / 1000).toFixed(2))
                : null
            }
            unit="km"
            confidence={analysisMeta?.quality.confidence ?? null}
            hint="Disponible après l'analyse vidéo"
          />
        </div>
      </section>

      {stats.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">Joueurs</h2>
          <ul className="space-y-2">
            {stats.map((s) => {
              const l = lineups.find((x) => x.id === s.lineup_id)
              return (
                <li key={s.lineup_id} className="card flex items-center justify-between">
                  <span className="font-medium">
                    {l?.shirt_number ? `#${l.shirt_number} ` : ''}
                    {l?.guest_name ?? 'Joueur'}
                  </span>
                  <span className="text-sm text-ink/60">
                    {s.distance_m ? `${(s.distance_m / 1000).toFixed(2)} km` : '—'} ·{' '}
                    {s.goals ?? 0} but{(s.goals ?? 0) > 1 ? 's' : ''}
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <ShareMatchCard
        matchId={match.id}
        format={match.format}
        kickoffAt={match.kickoff_at}
        joinCode={match.join_code}
        teamALabel={teamA?.label ?? 'Équipe A'}
        teamBLabel={teamB?.label ?? 'Équipe B'}
        scoreKnown={score.known}
        scoreA={match.score_a ?? 0}
        scoreB={match.score_b ?? 0}
        scoreLabel={score.label}
        analysisMeta={analysisMeta}
      />
    </div>
  )
}

/**
 * Lien de match ouvert sans accès (audit UX, problème critique) : au lieu d'une
 * impasse, on explique et on propose la connexion avec retour automatique au match.
 */
function MatchAccessGate({ matchId, loggedIn }: { matchId: string; loggedIn: boolean }) {
  const next = encodeURIComponent(`/match/${matchId}`)
  if (!loggedIn) {
    return (
      <section className="mx-auto max-w-md space-y-4 py-8 text-center">
        <div aria-hidden="true" className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-pitch/20 text-2xl">⚽</div>
        <h1 className="text-2xl font-bold">Ce match est réservé aux membres</h1>
        <p className="text-ink/80">Connecte-toi pour voir la vidéo, le score et les statistiques. C’est gratuit.</p>
        <Link to={`/login?next=${next}`} className="btn-primary min-h-[48px] w-full text-base">
          Se connecter pour voir ce match
        </Link>
        <Link to="/rejoindre" className="inline-flex min-h-[44px] items-center text-sm text-ink/80 underline underline-offset-4 hover:text-ink">
          J’ai un code de match
        </Link>
      </section>
    )
  }
  return (
    <section className="mx-auto max-w-md space-y-4 py-8 text-center">
      <h1 className="text-2xl font-bold">Match introuvable</h1>
      <p className="text-ink/80">
        Ce match n’existe pas ou n’est pas partagé avec toi. Demande à l’organisateur de t’inviter, ou entre le code du match.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
        <Link to="/rejoindre" className="btn-primary min-h-[44px]">Entrer un code de match</Link>
        <Link to="/" className="btn-ghost min-h-[44px]">Retour à mes matchs</Link>
      </div>
    </section>
  )
}
