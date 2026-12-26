import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  calibLabel, fmtPercent, fmtTime, fmtValue, frameAt, interpolateTimelineRow, matchPossession, metaCoverage, parseMeta, parseSlice, possessionAt, sliceFile, sliceIndexFor, statsAt, teamColor,
  type AnalysisEvent, type PossessionSegment,
} from '../src/lib/analysis'
import { publishedBall2D } from '../src/lib/analysisRefine'
import { observedHeatmaps } from '../src/lib/pitchDraw'

// PARITÉ (D-38) : la plateforme et le Studio local doivent calculer exactement
// la même chose. On charge le JS du Studio tel qu'il est servi, et on compare.
const src = readFileSync(new URL('../worker/src/eav/studio/static/studio-common.js', import.meta.url), 'utf8')
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- module JS non typé du Studio
const mod: { exports: Record<string, any> } = { exports: {} }
new Function('module', src)(mod)
const studio = mod.exports

const events: AnalysisEvent[] = [
  { t_ms: 1000, type: 'pass', side: 'A', track_id: 1, confidence: 0.6 },
  { t_ms: 2000, type: 'pass_failed', side: 'B', track_id: 4, confidence: 0.5 },
  { t_ms: 3000, type: 'shot', side: 'A', track_id: 2, confidence: 0.4, xg: 0.12 },
  { t_ms: 3100, type: 'goal', side: 'A', track_id: 2, confidence: 0.4 },
  { t_ms: 5000, type: 'pic_sonore', side: null, track_id: null, confidence: 0.3 },
  { t_ms: 9000, type: 'shot', side: 'B', track_id: 5, confidence: 0.4, xg: 0.3 },
  { t_ms: 9500, type: 'shot', side: 'B', track_id: 5, confidence: 0.4, xg: 0.017 },
]
const possession: PossessionSegment[] = [
  { start_ms: 100, end_ms: 3000, side: 'A' },
  { start_ms: 3000, end_ms: 4200, side: 'B' },
  { start_ms: 6000, end_ms: 9000, side: 'B' },
]
const timeline = [0, 100, 200, 300, 10_000, 15_000].map((t_ms) => ({ t_ms }))
const studioData = { meta: {}, events, possession, timeline }

describe('parité plateforme / Studio local', () => {
  it('statistiques cumulées identiques à chaque instant', () => {
    for (let t = 0; t <= 20_000; t += 250) {
      expect(statsAt(events, possession, timeline[0].t_ms, t)).toEqual(studio.statsAt(studioData, t))
    }
  })

  it('même recherche d’image, même format de temps et de valeur', () => {
    const compact = timeline.map((r) => ({ t: r.t_ms }))
    for (const t of [-1, 0, 50, 150, 299, 300, 9999, 99_999]) {
      expect(frameAt(compact, t)).toBe(studio.frameAt(timeline, t))
    }
    for (const ms of [0, 999, 65_400, 3_600_000]) expect(fmtTime(ms)).toBe(studio.fmtTime(ms))
    for (const [v, u] of [[null, '%'], [undefined, ''], [12, 'km'], [0, '']] as const) {
      expect(fmtValue(v, u)).toBe(studio.fmtValue(v, u))
    }
    for (const label of ['A', 'B', 'autres', 'hors', 'zzz', undefined]) {
      expect(teamColor(label)).toBe(studio.teamColor(label))
    }
    for (const m of ['landmarks', 'lines', 'spot', null, 'autre']) expect(calibLabel(m)).toBe(studio.calibLabel(m))
    for (const v of [0, 0.0003, 0.3129, 1]) expect(fmtPercent(v)).toBe(studio.fmtPercent(v))
    const meta = parseMeta({
      schema: 1,
      meta: { width: 1280, height: 720, fps: 25, length_m: 105, width_m: 68 },
      quality: { calibrated_rate: 0.75, ball_visibility: 0.5, ball_ground_rate: 0.35, notes: [] },
      timeline: { slice_ms: 60_000, hz: 5, files: [], first_ms: 0, last_ms: 0 },
    })
    expect(meta).not.toBeNull()
    expect(metaCoverage(meta!)).toMatchObject({ groundMetrics: true, ballMetrics: false })
  })
})

describe('fichiers web (worker → fiche du match)', () => {
  it('neutralise une répartition calculée sur 13,6 % du match et partage le seuil de 40 %', () => {
    const segments: PossessionSegment[] = [
      { start_ms: 0, end_ms: 386_000, side: 'A' },
      { start_ms: 400_000, end_ms: 823_800, side: 'B' },
    ]
    const result = possessionAt(segments, 0, 5_967_000)
    expect(result.share).toEqual({ A: null, B: null })
    expect(result.coverage).toBeCloseTo(0.136, 3)
    expect(possessionAt([{ start_ms: 0, end_ms: 600, side: 'A' }], 200, 1200))
      .toEqual({ share: { A: 100, B: 0 }, coverage: 0.4 })
  })

  it('écarte les anciens pourcentages du résumé et de la carte de partage', () => {
    const meta = parseMeta({
      schema: 1, meta: { width: 1920, height: 1080 }, quality: { calibrated_rate: 0.77 },
      timeline: { slice_ms: 60_000, files: [], first_ms: 0, last_ms: 10_000 },
      team_stats: { A: { possession: 47.7, possession_confidence: 0.9 }, B: { possession: 52.3 } },
      possession: [{ start_ms: 0, end_ms: 1400, side: 'A' }],
    })!
    expect(matchPossession(meta)).toEqual({ share: { A: null, B: null }, coverage: 0.14 })
    expect(matchPossession(meta, 2000)).toEqual({ share: { A: 100, B: 0 }, coverage: 0.7 })
    expect(matchPossession({ ...meta, quality: { ...meta.quality, calibrated_rate: 0.5 } }, 2000).share)
      .toEqual({ A: null, B: null })
  })

  it('conserve la provenance du ballon et exclut les projections hors terrain de la chaleur', () => {
    expect(publishedBall2D({ t: 0, c: 1, om: [5, 5] })?.estimated).toBe(true)
    expect(publishedBall2D({ t: 0, c: 1, om: [5, 5], o: [3, 3, 5, 5] })?.estimated).toBe(false)
    expect(publishedBall2D({ t: 0, c: 1, om: [5, 5], o: [3, 3, 5, 5], oa: 1 })?.estimated).toBe(true)
    expect(publishedBall2D({ t: 0, c: 0, om: [5, 5] })).toBeNull()
    const meta = parseMeta({
      schema: 1, meta: { width: 1280, height: 720, fps: 25, length_m: 50, width_m: 30 }, quality: {},
      timeline: { slice_ms: 60_000, files: [] },
      teams: { 1: { team: 'A', role: 'player' }, 2: { team: 'A', role: 'player' }, 3: { team: 'B', role: 'referee' }, 4: { team: 'B', role: 'player' } },
    })!
    const grid = observedHeatmaps(meta, [
      { t: 0, c: 1, b: [[1, 10, 10, 22, 36, 'A'], [2, 11, 10, 23, 36, 'A'], [3, 30, 10, 40, 40, 'B'], [4, 40, 10, 50, 40, 'B']],
        p: { 1: [5, 5], 2: [5, 5], 3: [15, 15], 4: [31, 31] } },
      { t: 200, c: 1, b: [[1, 10, 10, 22, 36, 'A']], p: { 1: [25, 15] } },
      { t: 400, c: 0, b: [[4, 40, 10, 50, 40, 'B']], p: { 4: [20, 20] } },
    ])
    expect(grid.A?.flat().filter(Boolean)).toEqual([1, 1])
    expect(grid.B).toBeNull()
  })

  it('tranches de 60 s', () => {
    expect(sliceIndexFor(59_999, 60_000)).toBe(0)
    expect(sliceIndexFor(60_000, 60_000)).toBe(1)
    expect(sliceIndexFor(-5, 60_000)).toBe(0)
    expect(sliceFile(7)).toBe('timeline-007.json')
  })

  it('meta.json abîmé ou d’un autre schéma : null, jamais une erreur', () => {
    expect(parseMeta(null)).toBeNull()
    expect(parseMeta({ schema: 2 })).toBeNull()
    expect(parseMeta({ schema: 1, meta: { width: 'x' }, quality: {}, timeline: {} })).toBeNull()
    const ok = parseMeta({
      schema: 1, meta: { width: 1280, height: 720, fps: 25, length_m: 52.75, width_m: 33.75 },
      quality: { notes: 'pas une liste' }, timeline: { slice_ms: 60_000, hz: 5, files: [], first_ms: 0, last_ms: 0 },
      events: [{ t_ms: 'x' }, { t_ms: 5, type: 'pass', side: 'A', track_id: 1, confidence: 1 }],
    })
    expect(ok?.quality.notes).toEqual([])
    expect(ok?.events).toHaveLength(1)
    expect(ok?.players).toEqual([])
  })

  it('tranche abîmée : liste vide', () => {
    expect(parseSlice('x')).toEqual([])
    expect(parseSlice({ frames: [{ t: 1, c: 1 }, { nope: true }] })).toEqual([{ t: 1, c: 1 }])
  })

  it('interpole boîtes joueurs, ballon et positions 2D entre deux frames', () => {
    const rows = [
      {
        t: 0,
        c: 1 as const,
        b: [[7, 100, 200, 120, 240, 'A'] as [number, number, number, number, number, string]],
        o: [300, 400, 320, 420] as [number, number, number, number],
        p: { '7': [10, 20] as [number, number] },
        om: [30, 15] as [number, number],
      },
      {
        t: 200,
        c: 1 as const,
        b: [[7, 140, 220, 160, 260, 'A'] as [number, number, number, number, number, string]],
        o: [340, 440, 360, 460] as [number, number, number, number],
        p: { '7': [14, 24] as [number, number] },
        om: [34, 19] as [number, number],
      },
    ]
    const mid = interpolateTimelineRow(rows, 100)
    expect(mid?.b?.[0]).toEqual([7, 120, 210, 140, 250, 'A'])
    expect(mid?.o).toEqual([320, 420, 340, 440])
    expect(mid?.p?.['7']).toEqual([12, 22])
    expect(mid?.om).toEqual([32, 17])
  })
})
