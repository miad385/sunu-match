import { describe, expect, it } from 'vitest'
import type { Session } from '@supabase/supabase-js'
import {
  cleanPersonas, isOnboarded, nextActions, personasOf, profileSections, recommendPlan,
} from '../src/lib/onboarding'

const sess = (meta: Record<string, unknown>) => ({ user: { id: 'u1', user_metadata: meta } }) as unknown as Session

describe('inscription guidée', () => {
  it('garde seulement les rôles connus, sans doublon, dans l’ordre d’affichage', () => {
    expect(cleanPersonas(['referee', 'x', 'player', 'player'])).toEqual(['player', 'referee'])
    expect(cleanPersonas('player')).toEqual([])
  })

  it('lit les rôles et l’état d’inscription depuis la session', () => {
    expect(personasOf(sess({ personas: ['coach'] }))).toEqual(['coach'])
    expect(isOnboarded(sess({}))).toBe(false)
    expect(isOnboarded(sess({ onboarded_at: '2026-12-08T10:00:00Z' }))).toBe(true)
    expect(isOnboarded(null)).toBe(false)
  })

  it('recommande l’offre de l’espace le plus large, jamais une offre par rôle', () => {
    expect(recommendPlan(['player', 'organizer']).plan).toBe('ligue')
    expect(recommendPlan(['coach', 'club']).plan).toBe('club')
    expect(recommendPlan(['team_manager']).plan).toBe('equipe')
    expect(recommendPlan(['player', 'fan']).plan).toBe('pass')
    expect(recommendPlan(['referee']).plan).toBe('decouverte')
    // Ajouter un rôle ne change pas le prix tant que l'espace reste le même.
    expect(recommendPlan(['coach', 'referee', 'player']).plan).toBe(recommendPlan(['coach']).plan)
  })

  it('propose au plus 3 actions, la première mise en avant', () => {
    const a = nextActions(['organizer', 'coach', 'referee', 'recruiter'])
    expect(a).toHaveLength(3)
    expect(a[0]).toMatchObject({ to: '/espaces', primary: true })
    expect(a.filter((x) => x.primary)).toHaveLength(1)
    expect(nextActions(['fan']).map((x) => x.to)).toEqual(['/rejoindre'])
  })

  it('ne demande que les champs utiles aux rôles choisis', () => {
    expect(profileSections(['fan'])).toEqual([])
    expect(profileSections(['player', 'referee', 'coach', 'organizer'])).toEqual(['player', 'referee', 'team', 'competition'])
  })
})
