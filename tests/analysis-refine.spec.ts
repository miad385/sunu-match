import { describe, expect, it } from 'vitest'
import type { AnalysisMeta, TimelineRow } from '../src/lib/analysis'
import {
  ballAt, buildImageGroundMap, buildRefinedTimeline, countableEvents, deriveEvents, extraStatsAt, imageToGround, positionsAt, stitchTracks,
} from '../src/lib/analysisRefine'

const L = 105
const W = 68
// Caméra fictive : pixel = (10·x, 5·y + 20), donc sol = ((px)/10, (py − 20)/5).
const toImg = (x: number, y: number) => [10 * x, 5 * y + 20]
const box = (id: number, x: number, y: number, team: 'A' | 'B' | 'autres') => {
  const [ix, iy] = toImg(x, y)
  return [id, ix - 4, iy - 30, ix + 4, iy, team] as [number, number, number, number, number, 'A' | 'B' | 'autres']
}

function meta(teams: Record<string, { team: 'A' | 'B' | 'autres'; role?: 'player' | 'goalkeeper' | 'referee' }>): AnalysisMeta {
  return {
    schema: 1,
    meta: { fps: 25, width: 1100, height: 400, length_m: L, width_m: W },
    quality: { calibrated_rate: 1, calibration_method: 'landmarks', track_median_frames: 100, tracks_in_match: 20, indicative: false, confidence: 1, notes: [] },
    teams: Object.fromEntries(Object.entries(teams).map(([k, v]) => [k, { ...v, confidence: 1, source: 'auto' }])),
    team_stats: {}, players: [], events: [], possession: [], template_local: [],
    timeline: { slice_ms: 60000, hz: 5, files: [], first_ms: 0, last_ms: 0 },
  }
}

/** Grille de 30 joueurs couvrant tout le terrain : beaucoup de couples (pied, sol). */
function calibrationRows(): TimelineRow[] {
  const rows: TimelineRow[] = []
  for (let k = 0; k < 40; k++) {
    const b: TimelineRow['b'] = []
    const p: Record<string, [number, number]> = {}
    for (let i = 0; i < 30; i++) {
      const x = ((i * 7 + k * 3) % 21) * 5 + 1
      const y = ((i * 11 + k * 5) % 13) * 5 + 2
      b.push(box(1000 + i, x, y, 'B'))
      p[String(1000 + i)] = [x, y]
    }
    rows.push({ t: k * 200, c: 1, b, p })
  }
  return rows
}

describe('Lot 5C · correspondance image → terrain', () => {
  it('retrouve la position au sol d’un point jamais vu (arbitre) à moins de 0,5 m', () => {
    const map = buildImageGroundMap(calibrationRows())
    const [ix, iy] = toImg(47.3, 30.6)
    const g = imageToGround(map, [ix, iy])
    expect(g).not.toBeNull()
    expect(Math.hypot((g as number[])[0] - 47.3, (g as number[])[1] - 30.6)).toBeLessThan(0.5)
  })

  it('refuse d’inventer une position loin de toute donnée', () => {
    const map = buildImageGroundMap(calibrationRows())
    expect(imageToGround(map, [5000, 5000])).toBeNull()
  })
})

describe('Lot 5C · vue 2D continue', () => {
  it('raccorde une piste coupée par un regroupement (nouveau numéro, même joueur)', () => {
    const tracks = new Map([
      [1, { t: [0, 200, 400], x: [10, 11, 12], y: [20, 20, 20], team: 'A' as const, role: 'player' as const }],
      [2, { t: [3400, 3600], x: [20, 21], y: [21, 21], team: 'A' as const, role: 'player' as const }],
      [3, { t: [3400, 3600], x: [12, 12], y: [50, 50], team: 'B' as const, role: 'player' as const }],
    ])
    expect(stitchTracks(tracks)).toBe(1)
    expect(tracks.has(2)).toBe(false)
    expect(tracks.get(1)?.t).toEqual([0, 200, 400, 3400, 3600])
  })

  it('garde le joueur visible pendant qu’il est masqué, en position interpolée', () => {
    const rows: TimelineRow[] = [...calibrationRows()]
    for (let t = 8000; t <= 14000; t += 200) {
      const visible = t < 9000 || t > 11500
      const x = 30 + (t - 8000) / 1000
      rows.push({ t, c: 1, b: visible ? [box(7, x, 34, 'A')] : [], p: visible ? { 7: [x, 34] } : {} })
    }
    const ref = buildRefinedTimeline(meta({ 7: { team: 'A' } }), rows)
    expect(ref).not.toBeNull()
    const dot = positionsAt(ref!, 10200).find((d) => d.id === 7)
    expect(dot).toBeDefined()
    expect(dot!.ghost).toBe(true)
    expect(dot!.x).toBeGreaterThan(30.8)
    expect(dot!.x).toBeLessThan(33.7)
  })

  it('place l’arbitre sur la 2D à partir de sa boîte vidéo', () => {
    const rows = calibrationRows()
    rows[5] = { ...rows[5], b: [...(rows[5].b ?? []), box(99, 52, 40, 'autres')] }
    const ref = buildRefinedTimeline(meta({ 99: { team: 'autres', role: 'referee' } }), rows)
    const ref99 = positionsAt(ref!, rows[5].t).find((d) => d.id === 99)
    expect(ref99?.role).toBe('referee')
    expect(Math.hypot(ref99!.x - 52, ref99!.y - 40)).toBeLessThan(1)
  })
})

describe('Lot 5C · phases arrêtées et tirs dérivés du ballon', () => {
  const base = (ball: [number, number][], carrier: number, teams: AnalysisMeta['teams']) => {
    const rows: TimelineRow[] = ball.map(([x, y], i) => ({ t: 20000 + i * 200, c: 1, b: [], p: {}, om: [x, y], k: carrier }))
    const ref = buildRefinedTimeline({ ...meta({}), teams }, [...calibrationRows(), ...rows])!
    return ref
  }

  it('touche pour l’adversaire quand A sort le ballon en touche', () => {
    const ref = base([[50, 60], [50, 64], [50, 67], [50, 70], [50, 72]], 5, { 5: { team: 'A', confidence: 1, source: 'auto' } })
    const ev = deriveEvents(ref).filter((e) => e.type === 'throw_in')
    expect(ev).toHaveLength(1)
    expect(ev[0].side).toBe('B')
  })

  it('corner pour A quand B (qui défend x = L) sort le ballon derrière sa ligne', () => {
    const ref = base([[95, 10], [100, 9], [104, 9], [107, 8], [109, 8]], 6, { 6: { team: 'B', confidence: 1, source: 'auto' } })
    const ev = deriveEvents(ref)
    expect(ev.map((e) => [e.type, e.side])).toContainEqual(['corner', 'A'])
  })

  it('tir cadré de A : frappe rapide vers le but adverse depuis 20 m', () => {
    const ref = base([[80, 34], [84, 34], [88, 34.2], [92, 34.3], [96, 34.3]], 5, { 5: { team: 'A', confidence: 1, source: 'auto' } })
    const shots = deriveEvents(ref).filter((e) => e.type === 'shot')
    expect(shots).toHaveLength(1)
    expect(shots[0].side).toBe('A')
    const stats = extraStatsAt(deriveEvents(ref), [{ t_ms: 21000, type: 'foul', side: 'B' }], 60000)
    expect(stats.A.on_target).toBe(1)
    expect(stats.B.fouls).toBe(1)
    expect(ballAt(ref, 20300)).not.toBeNull()
  })

  it('n’invente rien quand le ballon reste en jeu à vitesse normale', () => {
    const ref = base([[40, 30], [41, 30], [42, 31], [43, 31], [44, 32]], 5, { 5: { team: 'A', confidence: 1, source: 'auto' } })
    expect(deriveEvents(ref)).toHaveLength(0)
  })
})

describe('Lot 5C · un seul gardien par équipe', () => {
  it('rétrograde les « gardiens » en trop (défenseurs restés dans la surface)', async () => {
    const { keepOneGoalkeeperPerTeam } = await import('../src/lib/analysisRefine')
    const mk = (n: number, x: number) => ({ t: Array.from({ length: n }, (_, i) => i * 200), x: Array(n).fill(x), y: Array(n).fill(34), team: 'A' as const, role: 'goalkeeper' as 'goalkeeper' | 'player' })
    const tracks = new Map([[1, mk(500, 2)], [2, mk(80, 11)], [3, mk(40, 14)]])
    keepOneGoalkeeperPerTeam(tracks, 105)
    expect([...tracks].filter(([, s]) => s.role === 'goalkeeper').map(([id]) => id)).toEqual([1])
  })
})

describe('Lot 5E · phases arrêtées publiées par le worker', () => {
  it('ne recompte pas une touche quand le worker publie déjà les phases arrêtées', () => {
    const rows: TimelineRow[] = [[50, 60], [50, 64], [50, 67], [50, 70], [50, 72]]
      .map(([x, y], i) => ({ t: 20000 + i * 200, c: 1, b: [], p: {}, om: [x, y] as [number, number], k: 5 }))
    const m = meta({ 5: { team: 'A' } })
    m.meta.events_version = 2
    m.events = [{ t_ms: 20600, type: 'throw_in', side: 'B', track_id: null, confidence: 0.55, source: 'auto' } as AnalysisMeta['events'][number]]
    const ref = buildRefinedTimeline(m, [...calibrationRows(), ...rows])!
    expect(ref.events.filter((e) => e.type === 'throw_in')).toHaveLength(0)
    const stats = extraStatsAt(countableEvents(m, ref), [], 30000)
    expect(stats.B.throw_ins).toBe(1)
  })
})
