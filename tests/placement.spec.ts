import { describe, expect, it } from 'vitest'
import { LENSES, PITCHES, minSetback, recommendHeight, verdict , coverPlan, coverVerdict } from '../src/lib/placement'

const pitch = (id: string) => PITCHES.find((p) => p.id === id)!
const uw4k = LENSES.find((l) => l.id === 'uw4k')!
const w4k = LENSES.find((l) => l.id === 'w4k')!

describe('calculateur de placement (référence : docs/etudes/placement_2_telephones.json)', () => {
  it('11 contre 11, 4 m, 0,5× 4K : recul 6,5 m, ~35° vers sa moitié, 1,28 m/px au coin', () => {
    const pl = minSetback(pitch('11'), 4, uw4k)!
    expect(pl.setback).toBe(6.5)
    expect(pl.yaw).toBe(-34)
    expect(pl.tilt).toBe(9)
    expect(pl.depthFarCorner).toBeCloseTo(1.28, 1)
  })

  it('11 contre 11 à 6 m : précision 0,79 m/px au coin opposé', () => {
    expect(minSetback(pitch('11'), 6, uw4k)!.depthFarCorner).toBeCloseTo(0.79, 1)
  })

  it('8 contre 8 à 2,6 m : recul 4,5 m', () => {
    expect(minSetback(pitch('8'), 2.6, uw4k)!.setback).toBe(4.5)
  })

  it('plus haut = plus précis', () => {
    const a = minSetback(pitch('11'), 2.6, uw4k)!
    const b = minSetback(pitch('11'), 8, uw4k)!
    expect(b.depthFarCorner).toBeLessThan(a.depthFarCorner)
  })

  it('verdicts gradués et hauteur conseillée', () => {
    expect(verdict(null)).toBe('insuffisant')
    expect(verdict(minSetback(pitch('11'), 2.6, uw4k))).toBe('insuffisant')
    expect(recommendHeight(pitch('11'), uw4k)!.height).toBe(6)
    expect(recommendHeight(pitch('5'), uw4k)!.height).toBe(2.6)
  })

  it('l’objectif 1× ne couvre pas un 11 contre 11 sans recul énorme', () => {
    const pl = minSetback(pitch('11'), 4, w4k)
    expect(pl === null || pl.setback > 15).toBe(true)
  })
})

describe('recul imposé par un grillage (mini-terrain)', () => {
  const lens = (id: string) => LENSES.find((l) => l.id === id)!
  const five = PITCHES.find((p) => p.id === '5')!

  it('à l’objectif 1×, deux téléphones ne suffisent pas et trois couvrent presque tout', () => {
    const two = coverPlan(five, 1, 3, lens('w1080'), 2)!
    const three = coverPlan(five, 1, 3, lens('w1080'), 3)!
    expect(two.share).toBeLessThan(0.8)
    expect(coverVerdict(two)).toBe('insuffisant')
    expect(three.share).toBeGreaterThan(0.9)
    expect(three.common).toBeGreaterThanOrEqual(0.12)
    expect(Math.abs(three.yaw)).toBeGreaterThan(40)
    expect(three.tiltCentre).not.toBeNull()
  })

  it('à l’objectif 0,5×, deux téléphones couvrent le terrain et trois ajoutent de la marge', () => {
    const two = coverPlan(five, 1, 3, lens('uw1080'), 2)!
    const three = coverPlan(five, 1, 3, lens('uw1080'), 3)!
    expect(two.share).toBeGreaterThan(0.95)
    expect(three.share).toBeGreaterThan(0.98)
    expect(three.common).toBeGreaterThan(two.common)
  })
})
