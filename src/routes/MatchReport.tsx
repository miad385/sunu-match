import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { supabase } from '../lib/supabase'
import {
  calibLabel, EVENT_NAMES, fmtPercent, fmtTime, fmtValue, metaCoverage, teamColor, type AnalysisMeta, type Side,
} from '../lib/analysis'
import { useAnalysis } from '../lib/useAnalysis'
import { drawHeat, drawPitch2D } from '../lib/pitchDraw'
import {
  DERIVED_EVENT_NAMES, buildRefinedTimeline, countableEvents, extraStatsAt, workerHasRestarts,
  type OfficialEvent, type RefinedTimeline,
} from '../lib/analysisRefine'

const OFFICIAL_NAMES: Record<string, string> = {
  foul: 'Faute (arbitre)', penalty: 'Penalty (arbitre)', card_yellow: 'Carton jaune', card_red: 'Carton rouge',
}

const pct = (v: number | null | undefined) => (typeof v === 'number' ? fmtPercent(v) : 'non mesurable')

function Heat({ meta, side, enabled }: { meta: AnalysisMeta; side: Side; enabled: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx || !ref.current) return
    if (drawPitch2D(ctx, meta, ref.current.width, ref.current.height) && enabled) {
      drawHeat(ctx, meta.team_stats[side]?.heatmap, ref.current.width, ref.current.height, teamColor(side))
    }
  }, [meta, side, enabled])
  return <canvas ref={ref} width={640} height={400} className="w-full rounded-xl" />
}

function Report({ matchId, meta, title, refined, official }: {
  matchId: string
  meta: AnalysisMeta
  title: string
  /** Frise complète affinée (Lot 5D) : phases arrêtées et tirs dérivés du ballon. */
  refined: RefinedTimeline | null
  /** Décisions saisies par l'arbitre (fautes, cartons). */
  official: OfficialEvent[]
}) {
  const q = meta.quality
  const cov = metaCoverage(meta)
  const indicative = q.indicative || !cov.ballMetrics
  const A = meta.team_stats.A
  const B = meta.team_stats.B
  const km = (m: number | null | undefined) => (typeof m === 'number' ? Math.round(m / 100) / 10 : null)
  const ballVal = (v: number | null | undefined, unit?: string) => fmtValue(cov.ballMetrics ? v : null, unit)
  const groundVal = (v: number | null | undefined, unit?: string) => fmtValue(cov.groundMetrics ? v : null, unit)
  const line = (label: string, a: string, b: string) => (
    <tr key={label} className="border-t border-line"><td className="py-1">{label}</td>
      <td className="py-1 text-right tabular-nums">{a}</td><td className="py-1 text-right tabular-nums">{b}</td></tr>
  )
  const extra = extraStatsAt(countableEvents(meta, refined), official, Number.POSITIVE_INFINITY)
  const workerShots = (side: Side) =>
    meta.team_stats[side]?.shots ?? meta.events.filter((e) => e.type === 'shot' && e.side === side).length
  const shotsVal = (side: Side) => (cov.ballMetrics || refined ? String(workerShots(side) + extra[side].shots) : 'non mesurable')
  const derivedVal = (n: number) => (refined || workerHasRestarts(meta) ? String(n) : 'non mesurable')
  const timeline = [
    ...meta.events.filter((e) => e.type !== 'pass').map((e) => ({
      t_ms: e.t_ms, name: `${EVENT_NAMES[e.type] ?? e.type}${e.track_id !== null ? ` (piste ${e.track_id})` : ''}`,
      side: e.side, confidence: e.confidence as number | null,
    })),
    ...(refined?.events ?? []).map((e) => ({
      t_ms: e.t_ms, name: `${DERIVED_EVENT_NAMES[e.type] ?? e.type} · trajectoire du ballon`,
      side: e.side, confidence: e.confidence as number | null,
    })),
    ...official.map((e) => ({ t_ms: e.t_ms, name: OFFICIAL_NAMES[e.type] ?? e.type, side: e.side, confidence: null })),
  ].sort((a, b) => a.t_ms - b.t_ms)
  const players = [...meta.players].sort((p, o) => (p.team > o.team ? 1 : p.team < o.team ? -1 : o.seconds - p.seconds))
  return (
    <div className="report space-y-4">
      <div className="print:hidden">
        <PageHeader
          backTo={`/match/${matchId}`}
          backLabel="Fiche du match"
          crumbs={[{ label: 'Matchs', to: '/' }, { label: 'Fiche match', to: `/match/${matchId}` }, { label: 'Rapport' }]}
          actions={<button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => window.print()}>Imprimer / PDF</button>}
        />
      </div>
      <h1 className="text-xl font-extrabold">Rapport de match — {title}</h1>

      <section className="card space-y-2">
        <h2 className="font-semibold">1. Qualité des données (à lire d’abord)</h2>
        <p className={indicative ? 'text-amber-200' : 'text-pitch'}>
          {indicative ? 'Chiffres indicatifs : à confirmer par l’œil.' : 'Données fiables pour ce match.'}
        </p>
        <table className="w-full text-sm"><tbody>
          <tr><td>Images recalées sur le terrain</td><td className="text-right">{pct(cov.terrain)}</td></tr>
          {cov.ball !== null && <tr><td>Ballon détecté dans l’image</td><td className="text-right">{pct(cov.ball)}</td></tr>}
          {cov.ballGround !== null && <tr><td>Ballon projeté au sol</td><td className="text-right">{pct(cov.ballGround)}</td></tr>}
          <tr><td>Méthode de recalage</td><td className="text-right">{calibLabel(q.calibration_method)}</td></tr>
          <tr><td>Longueur médiane des pistes</td><td className="text-right">{q.track_median_frames} images</td></tr>
          <tr><td>Fragments de pistes retenus</td><td className="text-right">{q.tracks_in_match}</td></tr>
          <tr><td>Confiance générale</td><td className="text-right">{pct(q.confidence)}</td></tr>
        </tbody></table>
        {q.notes.length > 0 && <ul className="list-disc pl-5 text-sm text-white/70">{q.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      </section>

      <section className="card">
        <h2 className="font-semibold">2. Résumé</h2>
        <table className="w-full text-sm">
          <thead><tr className="text-white/50"><th /><th className="text-right">Équipe A</th><th className="text-right">Équipe B</th></tr></thead>
          <tbody>
            {line('Buts', ballVal(A?.goals), ballVal(B?.goals))}
            {line('Possession', ballVal(A?.possession, '%'), ballVal(B?.possession, '%'))}
            {line('Passes réussies', ballVal(A?.passes), ballVal(B?.passes))}
            {line('Passes perdues', ballVal(A?.passes_failed), ballVal(B?.passes_failed))}
            {line('Tirs', shotsVal('A'), shotsVal('B'))}
            {line('Tirs cadrés (trajectoire)', derivedVal(extra.A.on_target), derivedVal(extra.B.on_target))}
            {line('xG (estimation)', fmtValue((A?.xg ?? 0) + extra.A.xg), fmtValue((B?.xg ?? 0) + extra.B.xg))}
            {line('Corners', derivedVal(extra.A.corners), derivedVal(extra.B.corners))}
            {line('Touches', derivedVal(extra.A.throw_ins), derivedVal(extra.B.throw_ins))}
            {line('Sorties de but', derivedVal(extra.A.goal_kicks), derivedVal(extra.B.goal_kicks))}
            {line('Buts probables (à valider)', derivedVal(extra.A.goals_probable), derivedVal(extra.B.goals_probable))}
            {line('Fautes (arbitre)', String(extra.A.fouls), String(extra.B.fouls))}
            {line('Cartons (J/R)', `${extra.A.yellow}/${extra.A.red}`, `${extra.B.yellow}/${extra.B.red}`)}
            {line('Distance parcourue', groundVal(km(A?.distance_m), 'km'), groundVal(km(B?.distance_m), 'km'))}
            {line('Confiance', pct(A?.confidence), pct(B?.confidence))}
          </tbody>
        </table>
      </section>

      <section className="card space-y-2">
        <h2 className="font-semibold">3. Cartes de chaleur</h2>
        <div className="grid grid-cols-2 gap-2">
          <div><p className="text-sm">Équipe A</p><Heat meta={meta} side="A" enabled={cov.groundMetrics} /></div>
          <div><p className="text-sm">Équipe B</p><Heat meta={meta} side="B" enabled={cov.groundMetrics} /></div>
        </div>
        <p className="text-xs text-white/50">A attaque vers la droite.</p>
      </section>

      <section className="card space-y-2">
        <h2 className="font-semibold">4. Joueurs (pistes suivies au moins 10 s)</h2>
        <p className="text-xs text-white/55">Sans reconnaissance faciale : un joueur = une piste de suivi, le temps du match.</p>
        <div className="overflow-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-white/50">
              <th className="text-left">Joueur</th><th className="text-left">Équipe</th><th className="text-right">Temps</th>
              <th className="text-right">Distance</th><th className="text-right">Vitesse max</th><th className="text-right">Passes</th>
              <th className="text-right">Tirs</th><th className="text-right">Buts</th><th className="text-right">Confiance</th>
            </tr></thead>
            <tbody>
              {players.map((p) => (
                <tr key={p.track_id} className="border-t border-line">
                  <td className="py-1">{p.name}</td>
                  <td className="py-1"><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: teamColor(p.team) }} />{p.team}{p.team_source === 'validated' ? ' ✓' : ''}</td>
                  <td className="py-1 text-right tabular-nums">{fmtTime(p.seconds * 1000)}</td>
                  <td className="py-1 text-right tabular-nums">{groundVal(p.distance_m, 'm')}</td>
                  <td className="py-1 text-right tabular-nums">{groundVal(p.top_speed_kmh, 'km/h')}</td>
                  <td className="py-1 text-right tabular-nums">{ballVal(p.passes)}</td>
                  <td className="py-1 text-right tabular-nums">{ballVal(p.shots)}</td>
                  <td className="py-1 text-right tabular-nums">{ballVal(p.goals)}</td>
                  <td className="py-1 text-right tabular-nums">{pct(p.confidence)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2 className="font-semibold">5. Événements</h2>
        <table className="w-full text-sm">
          <thead><tr className="text-white/50"><th className="text-left">Instant</th><th className="text-left">Événement</th><th className="text-left">Équipe</th><th className="text-right">Confiance</th></tr></thead>
          <tbody>
            {timeline.map((e, i) => (
              <tr key={i} className="border-t border-line">
                <td className="py-1 tabular-nums">{fmtTime(e.t_ms)}</td>
                <td className="py-1">{e.name}</td>
                <td className="py-1">{e.side ?? '—'}</td>
                <td className="py-1 text-right">{e.confidence === null ? 'arbitre' : pct(e.confidence)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-xs text-white/50">
          {cov.ballMetrics
            ? `Passes réussies : ${meta.events.filter((e) => e.type === 'pass').length}, visibles dans la frise de la fiche.`
            : 'Couverture insuffisante pour mesurer les passes, les tirs et les buts sur l’ensemble du match.'}
        </p>
      </section>

      <section className="card text-xs text-white/55">
        <h2 className="mb-1 text-sm font-semibold text-white">6. Méthode</h2>
        Détection des personnes et du ballon (RF-DETR), suivi (ByteTrack), recalage de l’image sur le terrain
        (repères et lignes), équipes par la couleur du maillot (sans le visage). Passes, tirs et buts sont déduits
        des trajectoires du ballon ; corners, touches, sorties de but et tirs cadrés sont déduits de la
        trajectoire du ballon au sol (indicatif) ; fautes et cartons viennent de la console arbitre.
        Chaque chiffre porte sa confiance.
      </section>
    </div>
  )
}

/** Rapport imprimable du match (/match/:id/rapport), même contenu que le Studio local. */
export default function MatchReport() {
  const { id } = useParams<{ id: string }>()
  const [rec, setRec] = useState<{ id: string } | null | undefined>(undefined)
  const [title, setTitle] = useState('')
  useEffect(() => {
    if (!id) return
    let active = true
    void (async () => {
      const [{ data: m }, { data: r }] = await Promise.all([
        supabase.from('matches').select('format, kickoff_at').eq('id', id).maybeSingle(),
        supabase.from('recordings').select('id').eq('match_id', id)
          .order('created_at', { ascending: false }).limit(1).maybeSingle(),
      ])
      if (!active) return
      setTitle(m ? `${m.format ?? ''}${m.kickoff_at ? ` · ${new Date(m.kickoff_at).toLocaleDateString('fr-FR')}` : ''}` : '')
      setRec(r ?? null)
    })()
    return () => { active = false }
  }, [id])
  if (!id) return null
  if (rec === undefined) return <p className="text-white/50">Chargement…</p>
  if (rec === null) return <p className="text-white/60">Aucune vidéo analysée pour ce match.</p>
  return <ReportLoader matchId={id} recordingId={rec.id} title={title} />
}

function ReportLoader({ matchId, recordingId, title }: { matchId: string; recordingId: string; title: string }) {
  const { state, meta, loadAll, loadedRows, loadedCount } = useAnalysis(matchId, recordingId, 'rapport')
  const [official, setOfficial] = useState<OfficialEvent[]>([])
  useEffect(() => {
    if (meta) void loadAll()
  }, [meta, loadAll])
  useEffect(() => {
    let active = true
    void supabase.from('events').select('t_ms, type, side').eq('match_id', matchId)
      .in('type', ['foul', 'penalty', 'card_yellow', 'card_red']).order('t_ms')
      .then(({ data }) => {
        if (active && data) setOfficial(data.map((e) => ({ t_ms: Number(e.t_ms), type: String(e.type), side: e.side ?? null })))
      })
    return () => { active = false }
  }, [matchId])
  const total = meta?.timeline.files.length ?? 0
  const full = total > 0 && loadedCount >= total
  // Rapport = match entier : on attend la frise complète avant d'affiner.
  const refined = useMemo(
    () => (meta && full ? buildRefinedTimeline(meta, loadedRows()) : null),
    [meta, full, loadedRows],
  )
  if (state === 'loading') return <p className="text-white/50">Chargement du rapport…</p>
  if (!meta) {
    return (
      <p className="text-white/60">
        L’analyse de ce match n’est pas encore disponible. <Link className="underline" to={`/match/${matchId}`}>Retour à la fiche</Link>
      </p>
    )
  }
  return (
    <>
      {total > 0 && !full && (
        <p className="text-xs text-white/50 print:hidden">Lecture de la frise : {loadedCount}/{total} tranches…</p>
      )}
      <Report matchId={matchId} meta={meta} title={title} refined={refined} official={official} />
    </>
  )
}
