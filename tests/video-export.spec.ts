import { describe, expect, it } from 'vitest'
import type { TimelineRow } from '../src/lib/analysis'
import { clampSyncOffsetMs, computeBroadcastCrop } from '../src/lib/videoExport'

describe('videoExport helpers', () => {
  it('borne le décalage de synchro entre -800 et +800 ms', () => {
    expect(clampSyncOffsetMs(-1500)).toBe(-800)
    expect(clampSyncOffsetMs(1200)).toBe(800)
    expect(clampSyncOffsetMs(-240.4)).toBe(-240)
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
    // Le ballon (x=2810) doit être dans la fenêtre recadrée.
    expect(2810).toBeGreaterThanOrEqual(crop.sx)
    expect(2810).toBeLessThanOrEqual(crop.sx + crop.sw)
  })

  it('se replie sur la médiane des joueurs quand le ballon est absent et lisse le mouvement', () => {
    const row: TimelineRow = {
      t: 10000,
      c: 1,
      b: [
        [1, 300, 300, 340, 380, 'A'],
        [2, 900, 300, 940, 380, 'B'],
        [3, 980, 320, 1020, 400, 'B'],
      ],
    }
    const crop = computeBroadcastCrop({
      srcW: 1920,
      srcH: 1080,
      row,
      prevCenter: { x: 500, y: 400 },
      smoothing: 0.5,
    })
    // Médiane des joueurs : x = 920 -> avec lissage 0.5 depuis 500 => 710
    expect(crop.center.x).toBeCloseTo(710, 1)
  })
})
