import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useApp } from '../store'
import { StatValue } from '../components/StatValue'
import { RawMatchVideo } from '../components/RawMatchVideo'
import { ProxyMatchVideo } from '../components/ProxyMatchVideo'
import { PitchRadar, type RadarPoint } from '../components/PitchRadar'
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
  const profileId = useApp((state) => state.session?.user.id)
  const [match, setMatch] = useState<Match | null>(null)
  const [teams, setTeams] = useState<MatchTeam[]>([])
  const [lineups, setLineups] = useState<Lineup[]>([])
  const [events, setEvents] = useState<MatchEvent[]>([])
  const [stats, setStats] = useState<PlayerMatchStats[]>([])
  const [pitch, setPitch] = useState<PitchProfile | null>(null)
  const [recording, setRecording] = useState<Recording | null>(null)
  const [ingestJob, setIngestJob] = useState<{ status: string; error: string | null } | null>(null)
  const [loading, setLoading] = useState(true)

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

  useEffect(() => {
    if (!recordingId || recordingMatchId !== id) return
    let active = true
    let timer: number | undefined
    const refresh = async () => {
      const { data: current } = await supabase.from('recordings').select('*')
        .eq('id', recordingId).eq('match_id', recordingMatchId).maybeSingle()
      if (!active) return
      if (current) setRecording(current as Recording)
      if (current?.status === 'ready') { setIngestJob(null); return }
      if (current?.status === 'uploaded' || current?.status === 'ingesting' || current?.status === 'failed') {
        const { data: job } = await supabase.from('jobs').select('status, error')
          .eq('recording_id', recordingId).eq('type', 'ingest').order('id', { ascending: false })
          .limit(1).maybeSingle()
        if (!active) return
        setIngestJob(job)
      }
      if (current?.status !== 'failed') timer = window.setTimeout(() => { void refresh() }, 5_000)
    }
    void refresh()
    return () => { active = false; window.clearTimeout(timer) }
  }, [id, recordingId, recordingMatchId])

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
  const statusHint = recording?.status === 'ready' ? undefined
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

  return (
    <div className="space-y-5">
      <section className="card">
        <div className="flex items-center justify-between gap-3">
          <div className="flex-1 text-center">
            <div className="text-sm text-white/60">{teamA?.label ?? 'Équipe A'}</div>
            <div className="text-4xl font-extrabold tabular-nums">{match.score_a}</div>
          </div>
          <div className="text-white/30">—</div>
          <div className="flex-1 text-center">
            <div className="text-sm text-white/60">{teamB?.label ?? 'Équipe B'}</div>
            <div className="text-4xl font-extrabold tabular-nums">{match.score_b}</div>
          </div>
        </div>
        <div className="mt-2 text-center text-xs text-white/50">
          {match.format} · {match.score_source === 'manual' || match.score_source === 'validated'
            ? 'score confirmé par un humain'
            : 'score détecté automatiquement'}
          {match.confidence !== null && ` · fiabilité globale ${Math.round(match.confidence * 100)} %`}
        </div>
        {statusHint && (
          <p className="mt-3 rounded-xl bg-night px-3 py-2 text-center text-sm text-white/70">
            {statusHint}
          </p>
        )}
        {match.status === 'draft' && (
          <Link to={`/match/${match.id}/filmer`} className="btn-primary mt-3 w-full">Filmer le match</Link>
        )}
      </section>

      {recording?.status === 'ready' && recording.proxy_uri ? (
        <ProxyMatchVideo key={`${recording.id}:${profileId ?? ''}:${recording.proxy_uri}`}
          matchId={match.id} recordingId={recording.id} proxyUri={recording.proxy_uri} fallback={rawVideo} />
      ) : legacyHls ? (
        <video id="match-video" controls playsInline className="w-full rounded-2xl border border-line bg-black" />
      ) : rawVideo}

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
          <StatValue label="Buts" value={goals.length} confidence={1} />
          <StatValue label="Joueurs alignés" value={lineups.length || null} confidence={1} hint="Compose les équipes pour les suivre individuellement" />
          <StatValue
            label="Possession A"
            value={null}
            unit="%"
            hint="Disponible après l'analyse vidéo"
          />
          <StatValue label="Distance totale" value={null} unit="km" hint="Disponible après l'analyse vidéo" />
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
