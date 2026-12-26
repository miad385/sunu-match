import { describe, expect, it } from 'vitest'
import { clockOf, parseDetectSummary } from '../src/lib/scoreDisplay'

describe('rapport du mode 2 téléphones', () => {
  it('lit synchro et mouvements depuis summary.stitch', () => {
    const s = parseDetectSummary({
      stitch: {
        sync: { offset_s: 0.73, confidence: 0.95 },
        panorama: { motion: [
          { moves: 0, max_shift: 0, lost: 0, events: [] },
          { moves: 2, max_shift: 0.012, lost: 1, events: [{ t: 2052.4, kind: 'moved' }, { t: 2060, kind: 'settled' }] },
        ] },
      },
    })!
    expect(s.stitch!.syncConfidence).toBe(0.95)
    expect(s.stitch!.motion[1]).toEqual({ moves: 2, maxShift: 0.012, lost: 1, firstAt: 2052.4 })
  })
  it('sans rapport : undefined', () => {
    expect(parseDetectSummary({})!.stitch).toBeUndefined()
  })
  it('format minute', () => {
    expect(clockOf(2052.4)).toBe('34:12')
  })
})
