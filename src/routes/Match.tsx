import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { hasRecordingVideo } from '../lib/recordingMedia'
import { launchAndTrackRunpod, openLocalStudio, pollRunpodJob } from '../lib/studioLauncher'
import { supabase } from '../lib/supabase'
import { deleteDraft } from '../lib/fieldDraft'
import { useApp } from '../store'
import { StatValue } from '../components/StatValue'
import { RawMatchVideo } from '../components/RawMatchVideo'
import { ProxyMatchVideo } from '../components/ProxyMatchVideo'
import { AnalysisSection } from '../components/AnalysisSection'
import { LandmarkEditor } from '../components/LandmarkEditor'
import { PitchRadar, type RadarPoint } from '../components/PitchRadar'
import { describeScore, detectStatusText, goalsConfidence, parseDetectSummary, proposedStrategyFor, proposedStrategyLabel, type DetectSummary } from '../lib/scoreDisplay'
import { isValidFarLine, isValidPolygon, type CalibrationStrategy } from '../lib/pitchPolygon'
import { PitchCalibration, type CalibrationInitial, type SideLine } from '../components/PitchCalibration'
import type { AnalysisMeta } from '../lib/analysis'
import type { Lineup, Match, MatchEvent, MatchTeam, PitchProfile, PlayerMatchStats, Recording } from '../lib/types'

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

export default function MatchPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const profileId = useApp((state) => state.session?.user.id)
  const [match, setMatch] = useState<Match | null>(null)
  const [teams, setTeams] = useState<MatchTeam[]>([])
  const [lineups, setLineups] = useState<Lineup[]>([])
  const [events, setEvents] = useState<MatchEvent[]>([])
  const [stats, setStats] = useState<PlayerMatchStats[]>([])
  const [pitch, setPitch] = useState<PitchProfile | null>(null)
  const [recording, setRecording] = useState<Recording | null>(null)
  const [ingestJob, setIngestJob] = useState<{ status: string; error: string | null } | null>(null)
  const [summary, setSummary] = useState<DetectSummary | null>(null)
  const [canWrite, setCanWrite] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [retryError, setRetryError] = useState<string | null>(null)
  const [detectJob, setDetectJob] = useState<{ id?: number; status: string; error: string | null; provider?: string | null } | null>(null)
  const [calibration, setCalibration] = useState<(CalibrationInitial & { reference_ms: number }) | null>(null)
  const [showCalibrator, setShowCalibrator] = useState(false)
  const [showLandmarks, setShowLandmarks] = useState(false)
  const [proposedIgnored, setProposedIgnored] = useState(false)
  const [controlImages, setControlImages] = useState<string[]>([])
  const [controlDismissed, setControlDismissed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [isSuperAdmin, setIsSuperAdmin] = useState(false)
  const [adminActive, setAdminActive] = useState(false)
  const [superExecMode, setSuperExecMode] = useState<'local' | 'runpod'>('local')
  const [runpodFps, setRunpodFps] = useState<5 | 10>(10)
  const [runpodStatus, setRunpodStatus] = useState<{ ok: boolean; text: string; jobId?: number } | null>(null)
  const [localStudioMsg, setLocalStudioMsg] = useState<string | null>(null)
  const [runpodBusy, setRunpodBusy] = useState(false)
  const [analysisMeta, setAnalysisMeta] = useState<AnalysisMeta | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  useEffect(() => {
    if (!profileId) { setIsSuperAdmin(false); setAdminActive(false); return }
    let active = true
    void (async () => {
      const { data: roles } = await supabase.from('platform_roles').select('role').eq('profile_id', profileId)
      const found = (roles ?? []).some((r) => (r as { role?: string }).role === 'super_admin')
      if (!active) return
      setIsSuperAdmin(found)
      if (!found) { setAdminActive(false); return }
      const { data: sess } = await supabase.from('admin_sessions')
        .select('kind, revoked_at, expires_at').eq('profile_id', profileId).limit(10)
      if (!active) return
      setAdminActive((sess ?? []).some((s) =>
        s.kind === 'admin' && !s.revoked_at && Date.parse(String(s.expires_at)) > Date.now()))
    })()
    return () => { active = false }
  }, [profileId])

  useEffect(() => {
    if (!id) return
    let active = true
    setLoading(true)
    setRecording(null)
    setIngestJob(null)
    void (async () => {
      const { data: m } = await supabase.from('matches').select('*').eq('id', id).maybeSingle()
      if (!active) return
      setMatch((m as Match) ?? null)
      if (m) {
        const [t, l, e, s, r] = await Promise.all([
          supabase.from('match_teams').select('*').eq('match_id', id).order('side'),
          supabase.from('match_lineups').select('*').eq('match_id', id),
          supabase.from('events').select('*').eq('match_id', id).order('t_ms'),
          supabase.from('player_match_stats').select('*').eq('match_id', id),
          supabase.from('recordings').select('*').eq('match_id', id)
            .order('created_at', { ascending: false }).limit(1).maybeSingle(),
        ])
        if (!active) return
        setTeams((t.data ?? []) as MatchTeam[])
        setLineups((l.data ?? []) as Lineup[])
        setEvents((e.data ?? []) as MatchEvent[])
        setStats((s.data ?? []) as PlayerMatchStats[])
        setRecording((r.data as Recording) ?? null)
        const pid = (m as Match).pitch_profile_id
        setPitch(null)
        if (pid) {
          const { data: p } = await supabase.from('pitch_profiles').select('*').eq('id', pid).maybeSingle()
          if (!active) return
          setPitch((p as PitchProfile) ?? null)
        }
      }
      setLoading(false)
    })()
    return () => { active = false }
  }, [id, profileId])

  const recordingId = recording?.id
  const recordingMatchId = recording?.match_id
  const recordingStatus = recording?.status
  const hasVideo = hasRecordingVideo(recording)

  // Résumé de détection C6, déposé par le worker GPU à côté de l'aperçu.
  // Rechargé quand une détection relancée (ex. après délimitation) se termine.
  useEffect(() => {
    if (!id || !recordingId || recordingStatus !== 'ready') return
    if (detectJob && detectJob.status !== 'done' && detectJob.status !== 'failed') return
    let active = true
    void (async () => {
      try {
        const { data } = await supabase.storage.from('proxies').download(`${id}/${recordingId}/summary.json`)
        if (!active || !data) return
        setSummary(parseDetectSummary(JSON.parse(await data.text())))
      } catch {
        // Pas de résumé : la fiche reste entièrement lisible (dégradation gracieuse).
      }
    })()
    return () => { active = false }
  }, [id, recordingId, recordingStatus, detectJob])

  // Délimitation du terrain (D-21, D-23) : chargée dès que l'aperçu existe.
  // Rétrocompatible C7 : une calibration « contour » ancienne s'affiche telle quelle.
  useEffect(() => {
    if (!recordingId || !hasVideo) return
    let active = true
    void (async () => {
      const { data } = await supabase.from('pitch_calibrations')
        .select('strategy, polygon, far_line, match_side, side_lines, snap, reference_ms')
        .eq('recording_id', recordingId).maybeSingle()
      if (!active) return
      if (!data) { setCalibration(null); return }
      const strategy: CalibrationStrategy =
        data.strategy === 'far_line' || data.strategy === 'none' ? data.strategy : 'polygon'
      const polygon = isValidPolygon(data.polygon) ? data.polygon : null
      const farLine = isValidFarLine(data.far_line) ? data.far_line : null
      const sideLines: SideLine[] = Array.isArray(data.side_lines)
        ? (data.side_lines as unknown[]).filter(
            (entry): entry is SideLine =>
              typeof entry === 'object' && entry !== null &&
              isValidFarLine((entry as SideLine).points) &&
              ((entry as SideLine).side === 'left' || (entry as SideLine).side === 'right'),
          )
        : []
      // La géométrie requise par la stratégie doit être saine, sinon on
      // considère qu'il n'y a pas de calibration exploitable (jamais d'erreur).
      if ((strategy === 'polygon' && !polygon) || (strategy === 'far_line' && !farLine)) {
        setCalibration(null)
        return
      }
      setCalibration({
        strategy, polygon, farLine,
        matchSide: data.match_side === 'above' ? 'above' : 'below',
        sideLines, snap: data.snap !== false,
        reference_ms: data.reference_ms,
      })
    })()
    return () => { active = false }
  }, [recordingId, hasVideo])

  // D-25 : images de contrôle déposées par le worker à des places connues
  // (proxies/<match>/<enregistrement>/control-N.jpg), signées à la demande.
  // Elles ne sont pas inscrites dans tracking_artifacts : la contrainte CHECK
  // de 0001 n'y accepte que les Parquet.
  useEffect(() => {
    if (!id || !recordingId || detectJob?.status !== 'done') return
    let active = true
    void (async () => {
      const { data: listed } = await supabase.storage.from('proxies')
        .list(`${id}/${recordingId}`, { search: 'control-' })
      const available = new Set((listed ?? []).map((item) => item.name))
      const urls: string[] = []
      for (const n of [1, 2, 3]) {
        const fileName = `control-${n}.jpg`
        if (!available.has(fileName)) continue
        const { data: signed } = await supabase.storage.from('proxies')
          .createSignedUrl(`${id}/${recordingId}/${fileName}`, 900)
        if (signed?.signedUrl) urls.push(signed.signedUrl)
      }
      if (active && urls.length) setControlImages(urls)
    })()
    return () => { active = false }
  }, [id, recordingId, detectJob?.status])

  // « Relancer l'analyse » et « Délimiter le terrain » sont réservés aux
  // responsables du match (D-13) : on le sait dès que le match est chargé.
  useEffect(() => {
    if (!id) return
    let active = true
    void supabase.rpc('can_write_match', { p_match: id })
      .then(({ data }) => { if (active) setCanWrite(Boolean(data)) })
    return () => { active = false }
  }, [id])

  useEffect(() => {
    if (!recordingId || recordingMatchId !== id) return
    let active = true
    let timer: number | undefined
    const refresh = async () => {
      const { data: current } = await supabase.from('recordings').select('*')
        .eq('id', recordingId).eq('match_id', recordingMatchId).maybeSingle()
      if (!active) return
      if (current) setRecording(current as Recording)
      if (current?.status === 'ready') {
        setIngestJob(null)
        // C7 / E-034 : la détection a sa propre vie. On suit son dernier job
        // pour afficher « détection interrompue » sans cacher l'aperçu.
        const { data: djob } = await supabase.from('jobs').select('id, status, error, provider')
          .eq('recording_id', recordingId).eq('type', 'detect')
          .order('id', { ascending: false }).limit(1).maybeSingle()
        if (!active) return
        setDetectJob(djob)
        if (djob?.status === 'queued' || djob?.status === 'running') {
          timer = window.setTimeout(() => { void refresh() }, 5_000)
        }
        return
      }
      if (current?.status === 'uploaded' || current?.status === 'ingesting' || current?.status === 'failed') {
        const [{ data: job }, { data: djob }] = await Promise.all([
          supabase.from('jobs').select('status, error')
            .eq('recording_id', recordingId).eq('type', 'ingest').order('id', { ascending: false })
            .limit(1).maybeSingle(),
          supabase.from('jobs').select('id, status, error, provider')
            .eq('recording_id', recordingId).eq('type', 'detect').order('id', { ascending: false })
            .limit(1).maybeSingle(),
        ])
        if (!active) return
        setIngestJob(job)
        setDetectJob(djob)
      }
      if (current?.status !== 'failed') timer = window.setTimeout(() => { void refresh() }, 5_000)
    }
    void refresh()
    return () => { active = false; window.clearTimeout(timer) }
  }, [id, recordingId, recordingMatchId])

  // Synchronisation automatique du statut RunPod lorsque le calcul distant est actif.
  useEffect(() => {
    const jobId = detectJob?.id
    if (!jobId || detectJob.provider !== 'runpod' || detectJob.status !== 'running' || !isSuperAdmin || !adminActive) return
    let active = true
    const timer = window.setInterval(() => {
      if (!active) return
      void pollRunpodJob(jobId).then((res) => {
        if (!active) return
        setRunpodStatus({ ok: res.ok, text: res.message, jobId })
      }).catch(() => undefined)
    }, 15_000)
    return () => { active = false; window.clearInterval(timer) }
  }, [detectJob?.id, detectJob?.provider, detectJob?.status, isSuperAdmin, adminActive])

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
    // hls.js pèse ~400 Ko : chargement à la demande, pour tenir la cible
    // d'affichage en moins de 2,5 s sur un téléphone en 3G.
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
    // En attendant les trajectoires complètes, on place les positions moyennes :
    // c'est déjà une information tactique utile, et honnêtement étiquetée.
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

  if (loading) return <p className="text-white/50">Chargement…</p>
  if (!match) return <p className="text-white/60">Ce match n'existe pas, ou tu n'y as pas accès.</p>

  const teamA = teams.find((t) => t.side === 'A')
  const teamB = teams.find((t) => t.side === 'B')
  const goals = events.filter((e) => e.type === 'goal')
  // E-032 : le score n'est affiché que s'il a une source réelle.
  const score = describeScore(match, goals)
  const onRetry = async () => {
    if (!recording) return
    setRetrying(true)
    setRetryError(null)
    const { error } = await supabase.rpc('retry_analysis', { p_recording_id: recording.id })
    setRetrying(false)
    if (error) {
      setRetryError("La relance a été refusée. Seuls les responsables du match peuvent relancer une analyse en échec.")
      return
    }
    // 0018 : la relance refait le type qui a échoué. Ingestion → 'uploaded' ;
    // détection → l'enregistrement reste 'ready', on suit le nouveau job.
    if (recording.status === 'failed') {
      setRecording({ ...recording, status: 'uploaded' })
    } else {
      setDetectJob({ status: 'queued', error: null })
    }
  }
  // E-041 : un job en file n'est PAS « en cours » — le texte ne ment jamais.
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

  // D-25 : stratégie proposée par le moteur, tant qu'il n'y a pas de
  // délimitation. La réponse « terrain fermé » fait foi même quand le résumé
  // vient d'une détection antérieure à la réponse (resolve_profile, worker).
  const proposed = !calibration && summary
    ? proposedStrategyFor(summary.profile_proposed, recording?.capture_profile)
    : null
  const proposalLabel = proposed && summary
    ? proposedStrategyLabel(summary, recording?.capture_profile)
    : null

  /** Accepte la proposition « rien à délimiter » en un geste (proposed_by auto). */
  const acceptNoneProposal = async () => {
    if (!recording || !canWrite) return
    const { error: writeError } = await supabase.from('pitch_calibrations')
      .upsert(
        {
          recording_id: recording.id, strategy: 'none', polygon: null, far_line: null,
          side_lines: null, match_side: 'below', snap: true, reference_ms: 0, proposed_by: 'auto',
        },
        { onConflict: 'recording_id' },
      )
    if (writeError) return
    const { data: active } = await supabase.from('jobs').select('id')
      .eq('recording_id', recording.id).eq('type', 'detect')
      .in('status', ['queued', 'running']).limit(1)
    if (!active?.length) {
      await supabase.rpc('enqueue_job', {
        p_match_id: match.id, p_type: 'detect', p_recording_id: recording.id,
      })
    }
    setCalibration({
      strategy: 'none', polygon: null, farLine: null,
      matchSide: 'below', sideLines: [], snap: true, reference_ms: 0,
    })
    setDetectJob({ status: 'queued', error: null })
  }

  /** Supprime ce match (suppression douce en base + brouillon local) puis revient à l'accueil. */
  const onDeleteMatch = async () => {
    if (!match || deleting) return
    setDeleting(true)
    setDeleteError(null)
    try {
      if (isSuperAdmin && !adminActive) {
        await supabase.rpc('enable_admin_mode', { p_kind: 'admin' })
      }
      const { error } = await supabase.rpc('delete_my_match', { p_match_id: match.id })
      if (error) {
        setDeleteError(error.message)
        return
      }
      deleteDraft(match.id)
      navigate('/')
    } finally {
      setDeleting(false)
    }
  }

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
            <div className="text-sm text-white/60">{teamA?.label ?? 'Équipe A'}</div>
            <div className="text-4xl font-extrabold tabular-nums">{score.known ? match.score_a : '—'}</div>
          </div>
          <div className="text-white/30">—</div>
          <div className="flex-1 text-center">
            <div className="text-sm text-white/60">{teamB?.label ?? 'Équipe B'}</div>
            <div className="text-4xl font-extrabold tabular-nums">{score.known ? match.score_b : '—'}</div>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-xs text-white/50">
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
                  className="rounded-lg border border-red-400/50 bg-red-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-red-200 hover:bg-red-500/30"
                >
                  {deleting ? 'Suppression…' : 'Confirmer la suppression'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-lg px-2 py-0.5 text-[11px] text-white/60 hover:text-white"
                >
                  Annuler
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="rounded-lg border border-line px-2 py-0.5 text-[11px] text-white/60 hover:border-red-400/40 hover:text-red-300"
              >
                Supprimer ce match
              </button>
            )
          )}
        </div>
        {deleteError && <p className="mt-2 text-center text-xs text-red-300">{deleteError}</p>}
        {statusHint && (
          <p className="mt-3 rounded-xl bg-night px-3 py-2 text-center text-sm text-white/70">
            {statusHint}
          </p>
        )}
        {(recording?.status === 'failed' || detectJob?.status === 'failed') && canWrite && (
          <button type="button" className="btn-primary mt-3 w-full" disabled={retrying} onClick={() => { void onRetry() }}>
            {retrying ? 'Relance en cours…' : 'Relancer l’analyse'}
          </button>
        )}
        {retryError && (
          <p className="mt-2 text-center text-xs text-red-300">{retryError}</p>
        )}
        {isSuperAdmin && recording && (
          <div className="mt-3 space-y-2 rounded-xl border border-line bg-night p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-white/85">Super Admin · où exécuter le calcul ?</span>
              <div className="inline-flex rounded-lg border border-line p-0.5">
                <button type="button" onClick={() => setSuperExecMode('local')}
                  className={`rounded px-2.5 py-1 font-semibold ${superExecMode === 'local' ? 'bg-pitch text-white' : 'text-white/65'}`}>
                  Local PC (RTX)
                </button>
                <button type="button" onClick={() => setSuperExecMode('runpod')}
                  className={`rounded px-2.5 py-1 font-semibold ${superExecMode === 'runpod' ? 'bg-pitch text-white' : 'text-white/65'}`}>
                  En ligne · RunPod
                </button>
              </div>
            </div>
            {superExecMode === 'local' ? (
              <div className="space-y-1.5 text-white/70">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>Analyse gratuite sur la carte graphique du PC (Studio local).</span>
                  <button
                    type="button"
                    className="btn-primary py-1 text-xs"
                    onClick={() => {
                      void openLocalStudio(match.id).then((res) => setLocalStudioMsg(res.message))
                    }}
                  >
                    Ouvrir le Studio local
                  </button>
                </div>
                {localStudioMsg && <p role="status" className="text-sky-300">{localStudioMsg}</p>}
              </div>
            ) : (
              <div className="space-y-2 text-white/70">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>Calcul GPU en ligne facturable pour l’enregistrement {recording.id.slice(0, 8)}.</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Cadence d’analyse RunPod"
                      className="rounded-lg border border-line bg-surface px-2 py-1 text-xs text-white"
                      value={runpodFps}
                      disabled={runpodBusy}
                      onChange={(e) => setRunpodFps(e.target.value === '5' ? 5 : 10)}
                    >
                      <option value={10}>Précision RTX (10 fps)</option>
                      <option value={5}>Éco rapide (5 fps)</option>
                    </select>
                    {(runpodStatus?.jobId || (detectJob?.id && detectJob.provider?.startsWith('runpod'))) && (
                      <button
                        type="button"
                        className="btn-ghost py-1 text-xs"
                        disabled={runpodBusy}
                        onClick={() => {
                          const targetJob = runpodStatus?.jobId ?? detectJob?.id
                          if (!targetJob) return
                          setRunpodBusy(true)
                          void pollRunpodJob(targetJob).then((res) => {
                            setRunpodStatus({ ok: res.ok, text: res.message, jobId: res.jobId })
                          }).finally(() => setRunpodBusy(false))
                        }}
                      >
                        Actualiser RunPod
                      </button>
                    )}
                    <button type="button" className="btn-primary py-1 text-xs" disabled={runpodBusy}
                      onClick={() => {
                        setRunpodBusy(true)
                        setRunpodStatus(null)
                        void launchAndTrackRunpod({
                          recordingId: recording.id,
                          sampleFps: runpodFps,
                          ensureAdmin: async () => {
                            if (adminActive) return true
                            const { error: adminErr } = await supabase.rpc('enable_admin_mode', { p_kind: 'admin' })
                            if (adminErr) return false
                            setAdminActive(true)
                            return true
                          },
                        }).then((res) => {
                          setRunpodStatus({ ok: res.ok, text: res.message, jobId: res.jobId })
                        }).catch((err) => {
                          setRunpodStatus({
                            ok: false,
                            text: (err as { message?: string }).message ?? 'Impossible de joindre la file RunPod.',
                          })
                        }).finally(() => {
                          setRunpodBusy(false)
                        })
                      }}>
                      {runpodBusy ? 'Envoi…' : 'Lancer sur RunPod'}
                    </button>
                  </div>
                </div>
              </div>
            )}
            {runpodStatus && (
              <p role="status" className={runpodStatus.ok ? 'text-emerald-300' : 'text-amber-300'}>
                {runpodStatus.text}
              </p>
            )}
          </div>
        )}
        {match.status === 'draft' && (
          <Link to={`/match/${match.id}/filmer`} className="btn-primary mt-3 w-full">Filmer le match</Link>
        )}
      </section>

      {recording && hasVideo ? (
        // C12 : avec des résultats d'analyse publiés, le lecteur d'analyse
        // remplace l'aperçu simple (qui reste le repli, sans écran vide).
        <AnalysisSection key={`${recording.id}:${profileId ?? ''}`}
          matchId={match.id} recordingId={recording.id}
          proxyUri={recording.proxy_uri ?? ''} rawUri={recording.raw_uri}
          canWrite={canWrite} version={detectJob?.status ?? ''}
          onMeta={setAnalysisMeta}
          fallback={
            <ProxyMatchVideo key={`${recording.id}:${profileId ?? ''}:${recording.proxy_uri ?? recording.raw_uri ?? ''}`}
              matchId={match.id} recordingId={recording.id}
              proxyUri={recording.proxy_uri ?? ''} rawUri={recording.raw_uri} fallback={rawVideo} />
          } />
      ) : legacyHls ? (
        <video id="match-video" controls playsInline className="w-full rounded-2xl border border-line bg-black" />
      ) : rawVideo}

      {/* D-21 / D-25 : délimitation du terrain. Sans elle, on prévient que
          des personnes hors du match peuvent être comptées (E-038) ; si le
          moteur a mesuré la captation, il propose la stratégie adaptée. */}
      {hasVideo && !calibration && !showCalibrator && !proposalLabel && (
        <p className="rounded-xl bg-night px-3 py-2 text-sm text-white/70">
          Terrain non délimité : des personnes hors du match peuvent être comptées.
        </p>
      )}
      {hasVideo && !calibration && !showCalibrator && proposalLabel && (
        <div className="card space-y-2">
          <p className="text-sm text-white/80">{proposalLabel}</p>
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
      {hasVideo && canWrite && !showCalibrator && (
        <button type="button" className="btn-primary w-full" onClick={() => setShowCalibrator(true)}>
          {calibration ? 'Modifier la délimitation du terrain' : 'Délimiter le terrain'}
        </button>
      )}
      {/* C12 J4 : repères guidés en ligne, à plusieurs instants (D-31, E-050). */}
      {hasVideo && canWrite && !showLandmarks && (
        <button type="button" className="btn-ghost w-full" onClick={() => setShowLandmarks(true)}>
          Poser des repères sur l’image (recalage précis)
        </button>
      )}
      {hasVideo && recording && canWrite && showLandmarks && (
        <LandmarkEditor matchId={match.id} recordingId={recording.id} profileId={profileId}
          proxyUri={recording.proxy_uri} rawUri={recording.raw_uri}
          onClose={() => setShowLandmarks(false)}
          onSaved={() => setDetectJob({ status: 'queued', error: null })} />
      )}
      {showCalibrator && recording && (
        <PitchCalibration
          matchId={match.id}
          recordingId={recording.id}
          proxyUri={recording.proxy_uri}
          rawUri={recording.raw_uri}
          initial={calibration ?? undefined}
          proposedStrategy={calibration || proposedIgnored ? null : proposed}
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

      {/* D-25 : les images de contrôle montrent ce que le moteur a retenu.
          « C'est bon » les masque ; « Corriger » rouvre la délimitation. */}
      {controlImages.length > 0 && !controlDismissed && !showCalibrator && (
        <section className="card space-y-2">
          <h2 className="font-semibold">Images de contrôle</h2>
          <p className="text-sm text-white/60">
            Le moteur a retenu ces personnes comme étant dans le match. Si la
            délimitation est fausse, corrige-la : la détection repartira.
          </p>
          <div className="grid grid-cols-3 gap-2">
            {controlImages.map((url, i) => (
              <img
                key={url} src={url} alt={`Image de contrôle ${i + 1}`}
                className="w-full rounded-xl border border-line"
              />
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

      {pitch && radarPoints.length > 0 && (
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
          <p className="text-[11px] text-white/45">
            Terrain affiché aux dimensions réelles saisies : {Number(pitch.length_m)} × {Number(pitch.width_m)} m
            {pitch.is_estimated && ' (estimées)'}.
          </p>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="font-semibold">Déroulé du match</h2>
        {events.length === 0 ? (
          <p className="text-sm text-white/50">
            Aucun événement pour l'instant. Ils apparaîtront pendant la captation et après l'analyse.
          </p>
        ) : (
          <ul className="space-y-1">
            {events.map((e) => (
              <li key={e.id} className="card flex items-center justify-between py-2 text-sm">
                <span className="tabular-nums text-white/60">
                  {String(Math.floor(e.t_ms / 60000)).padStart(2, '0')}'
                </span>
                <span className="flex-1 px-3">
                  {EVENT_LABEL[e.type] ?? e.type}
                  {e.side ? ` · ${e.side === 'A' ? teamA?.label : teamB?.label}` : ''}
                </span>
                <span className="text-[11px] text-white/40">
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
            value={analysisMeta?.team_stats.A?.possession ?? null}
            unit="%"
            confidence={analysisMeta?.team_stats.A?.possession_confidence ?? null}
            hint="Disponible après l'analyse vidéo"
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
                  <span className="text-sm text-white/60">
                    {s.distance_m ? `${(s.distance_m / 1000).toFixed(2)} km` : '—'} ·{' '}
                    {s.goals ?? 0} but{(s.goals ?? 0) > 1 ? 's' : ''}
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
