import { describe, expect, it } from 'vitest'
import {
  deriveNormalizedPitchPolygon,
  fitCalibrationModel,
  fitHomography, hasCollinearTriple, isFixedWideCamera, landmarkLabel, landmarkPoints, markingSegments, medianError, project,
  projectCalibration, subdivideSegment, validInstants, type Landmark, type Pt, type VenueGeometry,
} from '../src/lib/landmarks'

const SN_BOYS: VenueGeometry = {
  length_m: 105.5, width_m: 67.5, marking_template: 'full_11',
  pitch_polygon_m: [[33.75, 52.75], [67.5, 52.75], [67.5, 105.5], [33.75, 105.5]],
}

describe('repères en ligne (C12 J4)', () => {
  it('mêmes repères nommés que le worker (calibration.landmark_points)', () => {
    // Valeurs recopiées de la sortie Python pour la même carte.
    const worker: Record<string, Pt> = {
      corner_nw: [0, 0], corner_ne: [67.5, 0], corner_se: [67.5, 105.5], corner_sw: [0, 105.5],
      center: [33.75, 52.75], mid_west: [0, 52.75], mid_east: [67.5, 52.75],
      penalty_north: [33.75, 11], penalty_south: [33.75, 94.5], circle_north: [33.75, 43.6],
      circle_south: [33.75, 61.9], circle_west: [24.6, 52.75], circle_east: [42.9, 52.75],
      pitch_corner_1: [33.75, 52.75], pitch_corner_2: [67.5, 52.75], pitch_corner_3: [67.5, 105.5],
      pitch_corner_4: [33.75, 105.5],
    }
    const web = landmarkPoints(SN_BOYS)
    expect(Object.keys(web).sort()).toEqual(Object.keys(worker).sort())
    for (const [k, [x, y]] of Object.entries(worker)) {
      expect(web[k][0]).toBeCloseTo(x, 3)
      expect(web[k][1]).toBeCloseTo(y, 3)
    }
    expect(landmarkLabel('pitch_corner_2')).toBe('coin du terrain loué n° 2')
    expect(markingSegments(SN_BOYS)[4]).toEqual([0, 52.75, 67.5, 52.75])
  })

  it('homographie retrouvée exactement à partir de 4 couples, puis de 6', () => {
    const H: number[] = [8, 1.5, 120, 0.3, 5, 80, 0.0004, 0.002, 1]
    const ground: Pt[] = [[0, 0], [67.5, 0], [67.5, 105.5], [0, 105.5], [33.75, 52.75], [33.75, 11]]
    const image = ground.map((g) => project(H, g)!) as Pt[]
    for (const n of [4, 6]) {
      const fit = fitHomography(ground.slice(0, n), image.slice(0, n))!
      expect(fit).not.toBeNull()
      expect(medianError(fit, ground, image)).toBeLessThan(1e-6)
      const p = project(fit, [20, 30])!
      const q = project(H, [20, 30])!
      expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeLessThan(1e-6)
    }
  })

  it('refuse trop peu de couples ou des points alignés', () => {
    expect(fitHomography([[0, 0], [1, 0], [0, 1]], [[0, 0], [1, 0], [0, 1]])).toBeNull()
    expect(hasCollinearTriple([[0, 0], [1, 1], [2, 2], [5, 0]])).toBe(true)
    expect(hasCollinearTriple([[0, 0], [1, 0], [0, 1], [1, 1]])).toBe(false)
  })

  it('ne garde que les instants valides (règle de la base, D-31)', () => {
    const at = (t: number, pts: Pt[]): Landmark[] => pts.map((g, i) => ({
      name: `p${i}`, ground: g, image: [g[0] * 10 + i, g[1] * 7 + 2 * i] as Pt, t_ms: t,
    }))
    const square: Pt[] = [[0, 0], [60, 0], [60, 40], [0, 40]]
    const { valid, problems } = validInstants([
      ...at(0, square),
      ...at(30_000, square.slice(0, 3)),
      ...at(60_000, [[0, 0], [30, 0], [60, 0], [0, 40]]),
    ])
    expect(valid).toHaveLength(4)
    expect(problems).toHaveLength(2)
    expect(problems[0]).toContain('30 s')
    expect(problems[1]).toContain('alignés')

    // 5+ points dont 3 alignés sur la ligne médiane + 2 coins doivent passer sans erreur.
    const multiWithCollinearMidline: Landmark[] = [
      { name: 'mid_west', image: [600, 100], ground: [0, 52.5], t_ms: 0 },
      { name: 'center', image: [600, 320], ground: [34, 52.5], t_ms: 0 },
      { name: 'mid_east', image: [600, 620], ground: [68, 52.5], t_ms: 0 },
      { name: 'corner_nw', image: [120, 110], ground: [0, 0], t_ms: 0 },
      { name: 'corner_se', image: [1120, 610], ground: [68, 105], t_ms: 0 },
    ]
    const resMulti = validInstants(multiWithCollinearMidline)
    expect(resMulti.problems).toHaveLength(0)
    expect(resMulti.valid).toHaveLength(5)
  })

  it('ajuste une projection panoramique cylindrique courbe sur ratio >= 2.1:1', () => {
    const H: number[] = [18, 0.8, 300, 0.2, 6.5, 140, 0.0002, 0.001, 1]
    const w = 3840
    const h = 960
    const focal = 0.58 * w
    const cy = h / 2
    const cx = w / 2
    const ground: Pt[] = [
      [0, 0], [68, 0], [68, 105], [0, 105],
      [0, 52.5], [68, 52.5], [34, 52.5],
    ]
    const curvedImgs: Pt[] = ground.map((g) => {
      const flat = project(H, g)!
      const theta = Math.atan((flat[0] - cx) / focal)
      return [cx + focal * theta, cy + (flat[1] - cy) * Math.cos(theta)] as Pt
    })

    const model = fitCalibrationModel(ground, curvedImgs, w, h, 'auto')
    expect(model).not.toBeNull()
    expect(model?.kind).toBe('panoramic')
    expect(model?.errorPx).toBeLessThan(2.0)

    const seg = subdivideSegment([0, 0], [0, 105], 8)
    expect(seg).toHaveLength(9)
    const pMid = projectCalibration(model!, seg[4])
    expect(pMid).not.toBeNull()

    const poly = deriveNormalizedPitchPolygon(model!, {
      length_m: 105,
      width_m: 68,
      marking_template: 'full_11',
      pitch_polygon_m: [[0, 0], [68, 0], [68, 105], [0, 105]],
    }, w, h)
    expect(poly).not.toBeNull()
    expect(poly!.length).toBeGreaterThanOrEqual(4)
    expect(poly!.every(([x, y]) => x >= 0 && x <= 1 && y >= 0 && y <= 1)).toBe(true)
    expect(isFixedWideCamera({ width: w, height: h })).toBe(true)
    expect(isFixedWideCamera({ source: 'panoramic' })).toBe(true)
    expect(isFixedWideCamera({ captureProfile: 'handheld', source: 'phone_upload', width: 1920, height: 1080 })).toBe(false)
  })
})
