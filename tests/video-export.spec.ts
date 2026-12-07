import { describe, expect, it } from 'vitest'
import type { TimelineRow } from '../src/lib/analysis'
import { clampSyncOffsetMs, computeBroadcastCrop, selectLookaheadTarget } from '../src/lib/videoExport'

describe('videoExport helpers', () => {
  it('borne le décalage de synchro entre -2500 et +2500 ms', () => {
    expect(clampSyncOffsetMs(-3200)).toBe(-2500)
    expect(clampSyncOffsetMs(2900)).toBe(2500)
    expect(clampSyncOffsetMs(-950.4)).toBe(-950)
    expect(clampSyncOffsetMs(Number.NaN)).toBe(0)
  })

  it('recadre en 16:9 autour du ballon sur une source panoramique large', () => {
    const row: TimelineRow = {
      t: 7000,
      c: 1,
      o: [2800, 320, 2820, 340],
      b: [[1, 400, 300, 440, 380, 'A']],
    }
    const crop = computeBroadcastCrop({
      srcW: 3840,
      srcH: 960,
      outW: 1280,
      outH: 720,
      row,
      prevCenter: null,
      smoothing: 1,
    })

    expect(crop.sw / crop.sh).toBeCloseTo(16 / 9, 2)
    expect(crop.sw).toBeLessThan(3840)
    expect(crop.sx).toBeGreaterThanOrEqual(0)
    expect(crop.sx + crop.sw).toBeLessThanOrEqual(3840)
    expect(2810).toBeGreaterThanOrEqual(crop.sx)
    expect(2810).toBeLessThanOrEqual(crop.sx + crop.sw)
  })

  it('maintient la caméra fixe dans la zone morte centrale et filtre les faux positifs ballon isolés', () => {
    const center = { x: 1920, y: 480 }
    const smallMove = computeBroadcastCrop({
      srcW: 3840,
      srcH: 960,
      row: { t: 5000, c: 1, o: [1970, 480, 1990, 500] },
      prevCenter: center,
      dtSec: 0.04,
    })
    expect(smallMove.center.x).toBe(center.x)

    const target = selectLookaheadTarget({
      tMs: 5000,
      srcW: 3840,
      srcH: 960,
      rows: [
        { t: 4800, c: 1, o: [1500, 400, 1520, 420] },
        { t: 5000, c: 1, o: [3600, 400, 3620, 420] }, // faux positif loin du jeu
        { t: 5200, c: 1, o: [1540, 400, 1560, 420] },
      ],
    })
    expect(target.x).toBeLessThan(1700)
  })
})
