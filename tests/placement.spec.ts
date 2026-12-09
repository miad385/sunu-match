import { describe, expect, it } from 'vitest'
import { LENSES, PITCHES, minSetback, recommendHeight, verdict } from '../src/lib/placement'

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
