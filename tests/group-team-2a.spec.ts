import { describe, expect, it } from 'vitest'
import { FORMAT_PRESETS, presetFor } from '../src/lib/formats'
import {
  canManageTeamLocally,
  parseGoogleMapsCoords,
  teamKindLabel,
} from '../src/services/groupTeamService'

describe('Lot 2A — Format 10v10, gouvernance Groupe/Équipe et Google Maps', () => {
  it('inclut 5v5, 6v6, 7v7, 8v8, 9v9, 10v10 et 11v11 dans les formats', () => {
    const formats = FORMAT_PRESETS.map((f) => f.format)
    for (const expected of ['5v5', '6v6', '7v7', '8v8', '9v9', '10v10', '11v11']) {
      expect(formats).toContain(expected)
    }
    const p10 = presetFor('10v10')
    expect(p10.format).toBe('10v10')
    expect(p10.playersPerSide).toBe(10)
    expect(p10.length_m).toBeGreaterThan(80)
  })

  it('applique la règle Manager ou Capitaine en l’absence de Manager', () => {
    expect(canManageTeamLocally(['manager'], true, false)).toBe(true)
    expect(canManageTeamLocally(['captain'], true, false)).toBe(false)
    expect(canManageTeamLocally(['captain'], false, false)).toBe(true)
    expect(canManageTeamLocally([], false, false)).toBe(false)
    expect(canManageTeamLocally([], true, true)).toBe(true)
  })

  it('distingue clairement Groupe (adhoc) et Équipe fixe (fixed)', () => {
    expect(teamKindLabel('adhoc')).toContain('Groupe')
    expect(teamKindLabel('fixed')).toContain('Équipe fixe')
  })

  it('extrait les coordonnées GPS depuis les liens Google Maps ou la saisie directe', () => {
    expect(
      parseGoogleMapsCoords(
        'https://www.google.com/maps/place/DSC/@14.713312,-17.4647663,1028m/data=!8m2!3d14.7133068!4d-17.462186',
      ),
    ).toEqual({ lat: 14.7133068, lon: -17.462186 })
    expect(parseGoogleMapsCoords('https://maps.google.com/?q=14.7133,-17.4622')).toEqual({
      lat: 14.7133,
      lon: -17.4622,
    })
    expect(parseGoogleMapsCoords('14.7133, -17.4622')).toEqual({ lat: 14.7133, lon: -17.4622 })
    expect(parseGoogleMapsCoords('https://maps.app.goo.gl/sCnHQyQSTKfaHitMA')).toBeNull()
  })
})
