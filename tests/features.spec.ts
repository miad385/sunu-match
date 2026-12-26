import { describe, expect, it } from 'vitest'
import { resolveFeatureFlags, sanitizeNextPath } from '../src/lib/features'

describe('feature flags Alpha', () => {
  it('désactive admin local et modules post-Alpha par défaut', () => {
    const flags = resolveFeatureFlags({})
    expect(flags.localAdmin).toBe(false)
    expect(flags.tournamentsUi).toBe(false)
    expect(flags.recruiting).toBe(false)
    expect(flags.supportersLive).toBe(false)
    expect(flags.billingMomo).toBe(false)
    expect(flags.r2Multipart).toBe(true)
    expect(flags.pitch2dHeatmap).toBe(false)
  })

  it("n'active la console admin locale que sur drapeau explicite", () => {
    expect(resolveFeatureFlags({ VITE_ENABLE_LOCAL_ADMIN: 'false' }).localAdmin).toBe(false)
    expect(resolveFeatureFlags({ VITE_ENABLE_LOCAL_ADMIN: 'true' }).localAdmin).toBe(true)
    expect(resolveFeatureFlags({ VITE_ENABLE_R2_MULTIPART: 'false' }).r2Multipart).toBe(false)
    expect(resolveFeatureFlags({ VITE_ENABLE_2D_HEATMAP: 'true' }).pitch2dHeatmap).toBe(true)
  })
})

describe('validation redirection ?next=', () => {
  it('accepte les routes internes valides', () => {
    expect(sanitizeNextPath('/match/123')).toBe('/match/123')
    expect(sanitizeNextPath('/espaces?tab=club')).toBe('/espaces?tab=club')
  })

  it('rejette toute redirection ouverte ou schéma externe', () => {
    expect(sanitizeNextPath('https://evil.example/phish')).toBe('/')
    expect(sanitizeNextPath('//evil.example/phish')).toBe('/')
    expect(sanitizeNextPath('/\\evil.example')).toBe('/')
    expect(sanitizeNextPath('javascript:alert(1)')).toBe('/')
    expect(sanitizeNextPath(null)).toBe('/')
  })
})
