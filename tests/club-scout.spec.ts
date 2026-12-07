import { describe, expect, it } from 'vitest'
import { normalizeHexColor, scoutFootLabel } from '../src/services/clubScoutService'

describe('clubScoutService helpers (3B)', () => {
  it('formate correctement le pied fort et les couleurs hexadécimales', () => {
    expect(scoutFootLabel('left')).toBe('Gaucher')
    expect(scoutFootLabel('right')).toBe('Droitier')
    expect(scoutFootLabel('both')).toBe('Ambidextre')
    expect(scoutFootLabel(null)).toBe('Non précisé')

    expect(normalizeHexColor('#1d4ed8')).toBe('#1d4ed8')
    expect(normalizeHexColor('invalid', '#16a34a')).toBe('#16a34a')
  })
})
