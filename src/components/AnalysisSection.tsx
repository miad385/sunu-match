import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import {
  calibLabel, EVENT_NAMES, fmtPercent, fmtTime, fmtValue, frameAt, interpolateTimelineRow, metaCoverage, parseSlice, sliceFile, statsAt, teamColor,
  type AnalysisMeta, type Side, type TimelineRow,
} from '../lib/analysis'
import { useAnalysis } from '../lib/useAnalysis'
import { resolveRecordingVideoUrl } from '../lib/recordingMedia'
import { drawHeat, drawPitch2D } from '../lib/pitchDraw'
import { PlayerReviewPanel } from './PlayerReviewPanel'
import { findPlayerFirstTimestampMs } from '../services/playerTagService'

/** Bandeau QUALITÉ, toujours en tête (principe n° 1 : dire ce qu'on sait). */
export function QualityBanner({
  meta,
  canWrite,
  onRequestLandmarks,
}: {
  meta: AnalysisMeta
  canWrite?: boolean
  onRequestLandmarks?: () => void
}) {
  const q = meta.quality
  const cov = metaCoverage(meta)
  const indicative = q.indicative || !cov.ballMetrics
  return (
    <div className={indicative
      ? 'rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-100'
      : 'rounded-xl border border-pitch/40 bg-pitch/10 px-3 py-2 text-sm text-white/90'}>
      <b>{indicative ? 'Chiffres indicatifs.' : 'Données fiables.'}</b>{' '}
      Terrain recalé sur {fmtPercent(cov.terrain)} des images ({calibLabel(q.calibration_method)}).
      {cov.ball !== null && ` Ballon détecté sur ${fmtPercent(cov.ball)} des images`}
      {cov.ballGround !== null && `, projeté au sol sur ${fmtPercent(cov.ballGround)}`}.
      {' '}Pistes de {q.track_median_frames} images en médiane. {q.notes.join(' ')}
      {cov.terrain < 0.6 && canWrite && onRequestLandmarks && (
        <button
          type="button"
          onClick={onRequestLandmarks}
          className="ml-2 inline-flex items-center rounded-lg border border-amber-300/60 bg-amber-400/20 px-2 py-0.5 text-xs font-semibold text-amber-100 hover:bg-amber-400/30"
        >
          Poser 4 repères →
        </button>
      )}
    </div>
  )
}

function drawOverlay(
  canvas: HTMLCanvasElement,
  meta: AnalysisMeta,
  row: TimelineRow | null,
  showOut: boolean,
  highlightTrackId?: number | null,
) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  if (canvas.width !== meta.meta.width) canvas.width = meta.meta.width
  if (canvas.height !== meta.meta.height) canvas.height = meta.meta.height
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  if (!row) return
  const z = canvas.width / Math.max(1, canvas.getBoundingClientRect().width)
  for (const [tid, x1, y1, x2, y2, label] of row.b ?? []) {
    const isHighlight = highlightTrackId === tid
    if (label === 'hors' && !showOut && !isHighlight) continue
    const color = isHighlight ? '#facc15' : teamColor(label)
    ctx.save()
    if (!row.c && !isHighlight) ctx.setLineDash([6, 4])
    ctx.strokeStyle = color
    ctx.lineWidth = (isHighlight ? 4 : (label === 'hors' ? 1 : (row.c ? 2.5 : 1.75))) * z
    ctx.strokeRect(x1, y1, x2 - x1, y2 - y1)
    ctx.restore()
    if (label !== 'hors' || isHighlight) {
      ctx.fillStyle = color
      ctx.font = `bold ${Math.round((isHighlight ? 15 : 13) * z)}px system-ui`
      ctx.fillText(`#${tid}`, x1, y1 - 4 * z)
    }
  }
  if (row.o) {
    const [a, b, c, d] = row.o
    ctx.strokeStyle = '#f97316'
    ctx.lineWidth = 3 * z
    ctx.beginPath(); ctx.arc((a + c) / 2, (b + d) / 2, 8 * z, 0, 7); ctx.stroke()
  }
}

type HeatSelection = '' | 'AB' | Side
type TeamFilter = 'all' | Side

function drawRadar(canvas: HTMLCanvasElement, meta: AnalysisMeta, row: TimelineRow | null,
  heat: HeatSelection, team2d: TeamFilter, groundMetrics: boolean, ballTrail: [number, number][] = []) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const xf = drawPitch2D(ctx, meta, canvas.width, canvas.height)
  if (groundMetrics) {
    if (heat === 'AB') {
      if (meta.team_stats.A?.heatmap) drawHeat(ctx, meta.team_stats.A.heatmap, canvas.width, canvas.height, teamColor('A'), true)
      if (meta.team_stats.B?.heatmap) drawHeat(ctx, meta.team_stats.B.heatmap, canvas.width, canvas.height, teamColor('B'), true)
    } else if (heat && meta.team_stats[heat]) {
      drawHeat(ctx, meta.team_stats[heat]?.heatmap, canvas.width, canvas.height, teamColor(heat))
    }
  }
  if (!xf || !row?.c) return
  if (ballTrail.length > 1) {
    for (let i = 0; i < ballTrail.length - 1; i++) {
      ctx.beginPath()
      ctx.moveTo(xf.tx(ballTrail[i][0]), xf.ty(ballTrail[i][1]))
      ctx.lineTo(xf.tx(ballTrail[i + 1][0]), xf.ty(ballTrail[i + 1][1]))
      ctx.strokeStyle = `rgba(249,115,22,${((i + 1) / ballTrail.length) * 0.65})`
      ctx.lineWidth = 2.5
      ctx.stroke()
    }
  }
  for (const [tid, [x, y]] of Object.entries(row.p ?? {})) {
    const team = meta.teams[tid]?.team
    if (team2d !== 'all' && team !== team2d) continue
    ctx.fillStyle = teamColor(team)
    ctx.beginPath(); ctx.arc(xf.tx(x), xf.ty(y), 7, 0, 7); ctx.fill()
    if (row.k === Number(tid)) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke() }
  }
  if (row.om) {
    ctx.fillStyle = '#ffffff'
    ctx.beginPath(); ctx.arc(xf.tx(row.om[0]), xf.ty(row.om[1]), 5.5, 0, 7); ctx.fill()
    ctx.strokeStyle = '#f97316'; ctx.lineWidth = 2.5; ctx.stroke()
  }
}

/**
 * Section « Analyse » de la fiche du match (C12, D-38) : lecteur avec
 * surimpressions, statistiques en direct, radar 2D, frise et correction des
 * équipes. Sans résultats publiés, la fiche garde l'aperçu simple (`fallback`).
 */
export function AnalysisSection({
  matchId,
  recordingId,
  proxyUri,
  rawUri,
  teamLabelA = 'Équipe A',
  teamLabelB = 'Équipe B',
  joinCode,
  canWrite,
  version,
  fallback,
  onMeta,
  onRequestLandmarks,
}: {
  matchId: string
  recordingId: string
  proxyUri: string
  rawUri?: string | null
  teamLabelA?: string
  teamLabelB?: string
  joinCode?: string | null
  canWrite: boolean
  version: unknown
  fallback: ReactNode
  onMeta?: (meta: AnalysisMeta) => void
  onRequestLandmarks?: () => void
}) {
  const [reload, setReload] = useState(0)
  const { state, meta, rowsAt } = useAnalysis(matchId, recordingId, `${String(version)}:${reload}`)
  const stageRef = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const radar = useRef<HTMLCanvasElement>(null)
  const [src, setSrc] = useState<string | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [nowS, setNowS] = useState(0)
  const [showTracking, setShowTracking] = useState(true)
  const [showOut, setShowOut] = useState(false)
  const [activeTrackId, setActiveTrackId] = useState<number | null>(null)
  const [videoError, setVideoError] = useState(false)
  const [heat, setHeat] = useState<HeatSelection>('AB')
  const [team2d, setTeam2d] = useState<TeamFilter>('all')
  const [changes, setChanges] = useState<Record<string, string>>({})
  const [teamMsg, setTeamMsg] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (meta && onMeta) onMeta(meta)
  }, [meta, onMeta])

  useEffect(() => {
    if (state !== 'ready') return
    setSrc(null)
    setVideoError(false)
    let active = true
    void resolveRecordingVideoUrl({ matchId, recordingId, proxyUri, rawUri })
      .then((signedUrl) => {
        if (!active) return
        if (signedUrl) setSrc(signedUrl)
        else setVideoError(true)
      })
      .catch(() => { if (active) setVideoError(true) })
    return () => { active = false }
  }, [state, matchId, recordingId, proxyUri, rawUri])

  useEffect(() => {
    if (!meta) return
    const cov = metaCoverage(meta)
    let raf = 0
    let lastS = -1
    const tick = () => {
      const t = (video.current?.currentTime ?? 0) * 1000
      const rows = rowsAt(t)
      const k = frameAt(rows, t)
      const smoothRow = interpolateTimelineRow(rows, t)
      const trail: [number, number][] = []
      for (let i = Math.max(0, k - 5); i <= k; i++) {
        if (rows[i]?.om) trail.push(rows[i].om as [number, number])
      }
      if (smoothRow?.om) trail.push(smoothRow.om)
      if (overlay.current) drawOverlay(overlay.current, meta, smoothRow, showOut, activeTrackId)
      if (radar.current) drawRadar(radar.current, meta, smoothRow, heat, team2d, cov.groundMetrics, trail)
      const s = Math.floor(t / 1000)
      if (s !== lastS) { lastS = s; setNowS(s) }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [meta, rowsAt, showOut, activeTrackId, heat, team2d])

  useEffect(() => {
    const onFsChange = () => {
      // Si l'utilisateur déclenche le plein écran natif du <video>, on bascule sur le conteneur avec overlay.
      if (document.fullscreenElement && document.fullscreenElement === video.current && stageRef.current) {
        void document.exitFullscreen().then(() => stageRef.current?.requestFullscreen()).catch(() => undefined)
        return
      }
      setIsFullscreen(document.fullscreenElement === stageRef.current)
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement === stageRef.current) {
        await document.exitFullscreen()
      } else if (stageRef.current?.requestFullscreen) {
        await stageRef.current.requestFullscreen()
      }
    } catch {
      // Ignorer si l'API plein écran est bloquée par le navigateur.
    }
  }

  if (state === 'loading') return <p className="text-sm text-white/60">Chargement de l’analyse…</p>
  if (state === 'absent' || !meta) return <>{fallback}</>

  const cov = metaCoverage(meta)
  const live = statsAt(meta.events, meta.possession, meta.timeline.first_ms, nowS * 1000)
  const hasTeamEvents = meta.events.some((e) => e.side === 'A' || e.side === 'B')
  const showBall = cov.ballMetrics || hasTeamEvents || (cov.ball !== null && cov.ball > 0)
  const ballTag = !cov.ballMetrics && showBall ? ' (indicatif)' : ''
  const distA = meta.team_stats.A?.distance_m != null ? `${(meta.team_stats.A.distance_m / 1000).toFixed(2)} km` : 'non mesurable'
  const distB = meta.team_stats.B?.distance_m != null ? `${(meta.team_stats.B.distance_m / 1000).toFixed(2)} km` : 'non mesurable'
  const topSpeed = (side: Side) => {
    const mx = meta.players.filter((p) => p.team === side && p.top_speed_kmh != null)
      .reduce((m, p) => Math.max(m, p.top_speed_kmh ?? 0), 0)
    return mx > 0 ? `${mx.toFixed(1)} km/h` : 'non mesurable'
  }
  const seek = (tMs: number) => {
    if (!video.current) return
    video.current.currentTime = Math.max(0, tMs / 1000 - 2)
    void video.current.play().catch(() => undefined)
  }
  const seekTrack = async (trackId: number) => {
    setActiveTrackId(trackId)
    setShowTracking(true)
    stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    let targetMs = findPlayerFirstTimestampMs(meta.events, trackId)
    if (targetMs === null) {
      const localRows = rowsAt(nowS * 1000)
      const matchRow = localRows.find((r) => r.b?.some((b) => b[0] === trackId))
      if (matchRow) targetMs = matchRow.t
    }
    if (targetMs === null) {
      const prefix = `${matchId}/${recordingId}/analyse`
      for (let i = 0; i < Math.min(3, meta.timeline.files.length); i++) {
        const file = meta.timeline.files[i] || sliceFile(i)
        const { data } = await supabase.storage.from('proxies').download(`${prefix}/${file}`)
        if (!data) continue
        const parsed = parseSlice(JSON.parse(await data.text()))
        const found = parsed.find((r) => r.b?.some((b) => b[0] === trackId))
        if (found) { targetMs = found.t; break }
      }
    }
    if (video.current && targetMs !== null) {
      video.current.currentTime = Math.max(0, targetMs / 1000)
      video.current.pause()
    }
  }

  const saveTeams = async () => {
    if (!Object.keys(changes).length) { setTeamMsg('Aucune correction.'); return }
    setSaving(true)
    setTeamMsg('Enregistrement…')
    const { data: jobId, error } = await supabase.rpc('set_team_overrides', {
      p_recording_id: recordingId, p_overrides: changes,
    })
    if (error || typeof jobId !== 'number') {
      setSaving(false)
      setTeamMsg('Correction refusée. Seuls les responsables du match peuvent corriger les équipes.')
      return
    }
    setTeamMsg('Recalcul des statistiques sur le poste d’analyse…')
    const poll = async (): Promise<void> => {
      const { data } = await supabase.from('jobs').select('status').eq('id', jobId).maybeSingle()
      if (data?.status === 'done') {
        setSaving(false); setChanges({}); setTeamMsg('Statistiques recalculées.'); setReload((n) => n + 1)
        return
      }
      if (data?.status === 'failed') {
        setSaving(false); setTeamMsg('Le recalcul a échoué. Les corrections sont gardées.')
        return
      }
      window.setTimeout(() => { void poll() }, 4_000)
    }
    void poll()
  }

  const row = (label: string, a: string, b: string) => (
    <tr key={label} className="border-t border-line">
      <td className="py-1 text-white/70">{label}</td>
      <td className="py-1 text-right tabular-nums">{a}</td>
      <td className="py-1 text-right tabular-nums">{b}</td>
    </tr>
  )

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Analyse du match</h2>
        <Link to={`/match/${matchId}/rapport`} className="text-sm text-pitch underline underline-offset-2">
          Rapport imprimable
        </Link>
      </div>
      <QualityBanner meta={meta} canWrite={canWrite} onRequestLandmarks={onRequestLandmarks} />

      <div className="lg:grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-start lg:gap-5">
        <div className="space-y-3">
          <div
            ref={stageRef}
            className="relative flex items-center justify-center overflow-hidden rounded-2xl border border-line bg-black"
          >
            {src
              ? <div
                  className="relative w-full max-h-full"
                  style={isFullscreen ? { aspectRatio: `${meta.meta.width} / ${meta.meta.height}`, maxWidth: '100%', maxHeight: '100vh', width: 'auto' } : undefined}
                >
                  <video
                    ref={video}
                    src={src}
                    controls
                    controlsList="nofullscreen"
                    disablePictureInPicture
                    playsInline
                    preload="metadata"
                    className="block h-full w-full"
                    onError={() => setVideoError(true)}
                  />
                  {showTracking && <canvas ref={overlay} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />}
                </div>
              : <p className="grid aspect-video w-full place-items-center px-3 text-center text-sm text-white/70">
                  {videoError ? 'Aperçu vidéo indisponible.' : 'Chargement de l’aperçu vidéo…'}
                </p>}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn-ghost" aria-pressed={showTracking}
              onClick={() => setShowTracking((visible) => !visible)}>Suivi des joueurs</button>
            <button type="button" className="btn-ghost" onClick={() => { void toggleFullscreen() }}>
              {isFullscreen ? 'Quitter plein écran' : 'Plein écran'}
            </button>
            {showTracking && <label className="flex items-center gap-2 text-sm text-white/70">
              <input type="checkbox" checked={showOut} onChange={(e) => setShowOut(e.target.checked)} />
              Personnes hors du match
            </label>}
          </div>
          {src && videoError && <p role="status" className="text-sm text-alert">La vidéo ne répond plus. Recharge la fiche pour renouveler l’accès à l’aperçu.</p>}
        </div>

        <div className="mt-3 space-y-3 lg:mt-0">
          <div className="card">
            <div className="flex items-center justify-between text-sm text-white/60">
              <span>En direct</span><span className="tabular-nums">{fmtTime(nowS * 1000)}</span>
            </div>
            <div className="my-1 flex justify-around text-3xl font-extrabold tabular-nums">
              <span style={{ color: teamColor('A') }}>{showBall ? live.A.goals : '—'}</span>
              <span className="text-white/30">–</span>
              <span style={{ color: teamColor('B') }}>{showBall ? live.B.goals : '—'}</span>
            </div>
            <table className="w-full text-sm">
              <thead><tr className="text-white/50"><th /><th className="text-right">A</th><th className="text-right">B</th></tr></thead>
              <tbody>
                {row(`Possession${ballTag}`, fmtValue(showBall ? live.possession.A : null, '%'), fmtValue(showBall ? live.possession.B : null, '%'))}
                {showBall
                  ? <>
                      {row(`Passes réussies${ballTag}`, String(live.A.passes), String(live.B.passes))}
                      {row(`Passes perdues${ballTag}`, String(live.A.passes_failed), String(live.B.passes_failed))}
                      {row(`Tirs${ballTag}`, String(live.A.shots), String(live.B.shots))}
                      {row('xG (estimation)', String(live.A.xg), String(live.B.xg))}
                    </>
                  : row('Passes, tirs et xG', 'non mesurable', 'non mesurable')}
                {row('Distance équipe', distA, distB)}
                {row('Vitesse pointe max', topSpeed('A'), topSpeed('B'))}
              </tbody>
            </table>
            <p className="mt-1 text-[11px] text-white/45">Chiffres cumulés jusqu’à l’instant lu.</p>
          </div>

          <div className="card space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">Vue 2D</h3>
              <div className="flex flex-wrap gap-2">
                <select aria-label="Filtre joueurs 2D" className="rounded-lg bg-night px-2 py-1 text-sm" value={team2d}
                  onChange={(e) => setTeam2d(e.target.value as TeamFilter)}>
                  <option value="all">Toutes (A + B)</option>
                  <option value="A">Équipe A</option>
                  <option value="B">Équipe B</option>
                </select>
                <select aria-label="Carte de chaleur" className="rounded-lg bg-night px-2 py-1 text-sm" value={heat}
                  onChange={(e) => setHeat(e.target.value as HeatSelection)}>
                  <option value="AB">Chaleur A + B</option>
                  <option value="A">Chaleur équipe A</option>
                  <option value="B">Chaleur équipe B</option>
                  <option value="">Sans carte de chaleur</option>
                </select>
              </div>
            </div>
            <canvas ref={radar} width={900} height={560} className="w-full rounded-xl" />
            {heat && !cov.groundMetrics && (
              <div className="space-y-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-amber-200">
                <p>Carte de chaleur et vue 2D indisponibles : terrain recalé sur moins de 60 % du match.</p>
                {canWrite && onRequestLandmarks && (
                  <button
                    type="button"
                    onClick={onRequestLandmarks}
                    className="rounded-lg bg-amber-400 px-2.5 py-1 text-xs font-semibold text-black hover:brightness-110"
                  >
                    Poser 4 repères sur l’image
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="card space-y-1">
        <h3 className="font-semibold">Frise des événements</h3>
        <div className="max-h-64 overflow-auto text-sm">
          {meta.events.length === 0 && <p className="text-white/50">Aucun événement détecté.</p>}
          {meta.events.map((e, i) => (
            <button key={i} type="button" onClick={() => seek(e.t_ms)}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left hover:bg-white/5">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: e.side ? teamColor(e.side) : '#9ca3af' }} />
              <span className="tabular-nums text-white/60">{fmtTime(e.t_ms)}</span>
              <span>{EVENT_NAMES[e.type] ?? e.type}{e.track_id !== null ? ` (#${e.track_id})` : ''}</span>
              <span className="ml-auto rounded-full bg-white/10 px-2 text-[11px] text-white/60">
                {Math.round(e.confidence * 100)} %
              </span>
            </button>
          ))}
        </div>
      </div>

      {meta.players.length > 0 && (
        <PlayerReviewPanel
          matchId={matchId}
          players={meta.players}
          events={meta.events}
          teamLabelA={teamLabelA}
          teamLabelB={teamLabelB}
          joinCode={joinCode}
          canWrite={canWrite}
          changes={changes}
          onChangesChange={setChanges}
          savingTeams={saving}
          teamMsg={teamMsg}
          onSaveTeams={() => { void saveTeams() }}
          activeTrackId={activeTrackId}
          onSeekTrack={(tid) => { void seekTrack(tid) }}
        />
      )}
    </section>
  )
}
