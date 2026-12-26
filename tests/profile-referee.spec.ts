import { describe, expect, it } from 'vitest'
import {
  buildRefereeInviteWhatsAppUrl,
  isMinorBirthYear,
  refereeLevelLabel,
} from '../src/services/profileService'

describe('profileService helpers (Sous-lot 3A)', () => {
  it('protège les mineurs (< 18 ans) pour le opt-in recruteur', () => {
    expect(isMinorBirthYear(2012, 2026)).toBe(true)
    expect(isMinorBirthYear(2009, 2026)).toBe(true)
    expect(isMinorBirthYear(2008, 2026)).toBe(false)
    expect(isMinorBirthYear(2000, 2026)).toBe(false)
    expect(isMinorBirthYear(null, 2026)).toBe(false)
  })

  it('formate les libellés de niveau arbitre et le lien WhatsApp arbitre', () => {
    expect(refereeLevelLabel('national')).toContain('National')
    expect(refereeLevelLabel(null)).toBe('Arbitre officiel')

    const wa = buildRefereeInviteWhatsAppUrl('https://terrain-alpha--sunu-match.netlify.app/', 'tok123', 'Pikine – Guediawaye')
    expect(wa.startsWith('https://wa.me/?text=')).toBe(true)
    expect(decodeURIComponent(wa)).toContain('/inviter/tok123')
    expect(decodeURIComponent(wa)).toContain('arbitre officiel')
  })
})
