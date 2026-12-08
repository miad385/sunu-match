import { describe, expect, it } from 'vitest'
import type { TimelineRow } from '../src/lib/analysis'
import { ballPxAt, buildCameraPath, cameraAt, cameraCovers, cleanBallTrack } from '../src/lib/ballTrack'
import { normalizeMediaOrigin, toAnalysisMs, toVideoSeconds } from '../src/lib/mediaOrigin'
import { broadcastCropSize, computeBroadcastCrop } from '../src/lib/videoExport'

type B = NonNullable<TimelineRow['b']>[number]
const player = (id: number, x: number, y = 150): B => [id, x - 5, y - 20, x + 5, y, 'A']

/** Frise 5 Hz : joueurs autour d'un ballon qui va de x0 à x1. */
function rows(seconds: number, ballX: (t: number) => number | null): TimelineRow[] {
  const out: TimelineRow[] = []
  for (let t = 0; t <= seconds * 1000; t += 200) {
    const bx = ballX(t)
    const center = bx ?? 600
    const b: B[] = [player(1, center - 30), player(2, center + 30), player(3, center + 80)]
    out.push({ t, c: 1, b, ...(bx !== null ? { o: [bx - 3, 140, bx + 3, 146] as [number, number, number, number] } : {}) })
  }
  return out
}

describe('Lot 5D — origine des temps de la vidéo', () => {
  it('retranche l’origine mesurée (première image à 1,0 s)', () => {
    expect(normalizeMediaOrigin(1)).toBe(0)
    expect(normalizeMediaOrigin(1000.4)).toBe(1000)
    expect(normalizeMediaOrigin(Number.NaN)).toBe(0)
    expect(toAnalysisMs(31_000, 1000, 0)).toBe(30_000)
    expect(toAnalysisMs(31_000, 1000, 100)).toBe(30_100)
    expect(toVideoSeconds(30_000, 1000, 0)).toBe(31)
    expect(toVideoSeconds(toAnalysisMs(42_000, 1000, -150), 1000, -150)).toBe(42)
  })
})

describe('Lot 5D — ballon nettoyé', () => {
  it('écarte un faux positif isolé loin de tout joueur', () => {
    const r = rows(10, (t) => 400 + t / 50)
    // Faux ballon à l'autre bout de l'image pendant une seule image.
    r[20].o = [1195, 60, 1201, 66]
    const track = cleanBallTrack(r)
    expect(track.rejected).toBe(1)
    expect(track.t).not.toContain(r[20].t)
  })

  it('écarte le ballon de réserve immobile au bord du terrain', () => {
    const r = rows(12, () => null)
    for (const row of r) row.o = [20, 300, 26, 306]
    const track = cleanBallTrack(r)
    expect(track.t.length).toBe(0)
  })

  it('interpole sur un trou court et s’arrête sur un trou long', () => {
    const r = rows(10, (t) => (t >= 2000 && t <= 3000) || t >= 5000 ? null : 400 + t / 50)
    const track = cleanBallTrack(r)
    const mid = ballPxAt(track, 2500)
    expect(mid?.interp).toBe(true)
    expect(mid?.x).toBeGreaterThan(430)
    expect(mid?.x).toBeLessThan(470)
    expect(ballPxAt(track, 8000)).toBeNull()
  })
})

describe('Lot 5D — caméra réalisateur', () => {
  const srcW = 1280
  const srcH = 338
  const { cropW, cropH } = broadcastCropSize(srcW, srcH)

  it('garde le ballon centré et panoramique sans à-coups', () => {
    const r = rows(20, (t) => 300 + t / 30)
    const track = cleanBallTrack(r)
    const path = buildCameraPath(r, track, { srcW, srcH, cropW, cropH })
    // Ballon au centre (à 3 % de la largeur du cadre près) au milieu de la course.
    const c = cameraAt(path, 8000)!
    expect(Math.abs(c.x - (300 + 8000 / 30)) / cropW).toBeLessThan(0.03)
    // Vitesse continue : pas de saut d'une image à l'autre (30 i/s).
    let prevV: number | null = null
    let maxJerk = 0
    for (let t = 1000; t < 19_000; t += 33) {
      const v = (cameraAt(path, t + 33)!.x - cameraAt(path, t)!.x) / 0.033
      if (prevV !== null) maxJerk = Math.max(maxJerk, Math.abs(v - prevV))
      prevV = v
    }
    expect(maxJerk).toBeLessThan(20)
  })

  it('suit le cœur de l’action quand le ballon n’est pas vu', () => {
    const r = rows(10, () => null)
    const path = buildCameraPath(r, cleanBallTrack(r), { srcW, srcH, cropW, cropH })
    expect(Math.abs(cameraAt(path, 5000)!.x - 600)).toBeLessThan(60)
    expect(cameraCovers(path, 5000)).toBe(true)
    expect(cameraCovers(path, 60_000)).toBe(false)
  })

  it('un centre imposé est appliqué tel quel, borné à l’image', () => {
    const crop = computeBroadcastCrop({ srcW, srcH, row: null, fixedCenter: { x: 10, y: 100 } })
    expect(crop.sx).toBe(0)
    expect(crop.sw).toBeCloseTo(cropW)
    const mid = computeBroadcastCrop({ srcW, srcH, row: null, fixedCenter: { x: 640, y: 169 } })
    expect(mid.center.x).toBeCloseTo(640)
  })
})
