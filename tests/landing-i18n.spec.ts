import { describe, expect, it } from 'vitest'
import { fr } from '../src/landing/i18n/fr'
import { en } from '../src/landing/i18n/en'
import demoJson from '../src/landing/assets/media/demo.json'
import { LANDING_MEDIA } from '../src/landing/media'
import { PLANS, formatAmount, planAmount } from '../src/landing/pricing'

describe('landing i18n and pricing parity', () => {
  it('keeps matching top-level and comparison keys between FR and EN', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(fr).sort())
    expect(en.compare.rows.length).toBe(fr.compare.rows.length)
    expect(en.pricing.plans).toHaveProperty('club')
    expect(fr.pricing.plans).toHaveProperty('club')
  })

  it('keeps HT pricing accurate for Africa FCFA and International EUR', () => {
    const club = PLANS.find((p) => p.id === 'club')!
    expect(formatAmount(planAmount(club, 'africa', 'monthly'), 'africa', 'fr')).toContain('39\u00a0900')
    expect(formatAmount(planAmount(club, 'intl', 'monthly'), 'intl', 'en')).toContain('€79')
  })

  it('exposes real calibrated demo telemetry and valid poster URLs', () => {
    expect(demoJson.quality.calibrated_rate).toBe(1)
    expect(demoJson.quality.indicative).toBe(false)
    expect(demoJson.players.length).toBeGreaterThan(3)
    expect(demoJson.timeline.length).toBeGreaterThan(50)
    expect(LANDING_MEDIA['demo-raw'].img).toBeTruthy()
    expect(LANDING_MEDIA['demo-tracked'].img).toBeTruthy()
  })
})
