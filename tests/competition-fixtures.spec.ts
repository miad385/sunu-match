import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/lib/supabase', () => ({ supabase: {} }))

const { expectedFixtureCount, groupByRound } = await import('../src/services/competitionService')

describe('Lot 5B · calendrier de compétition', () => {
  it('annonce le bon nombre de matchs avant génération (identique à la RPC serveur)', () => {
    // Vérifié en base (transaction annulée) : 5 équipes aller-retour = 20, 6 équipes = 30.
    expect(expectedFixtureCount('navetanes', 5, true)).toBe(20)
    expect(expectedFixtureCount('league', 6, true)).toBe(30)
    expect(expectedFixtureCount('league', 6, false)).toBe(15)
    expect(expectedFixtureCount('cup', 7, false)).toBe(3)
    expect(expectedFixtureCount('league', 1, false)).toBe(0)
  })

  it('regroupe le calendrier par journée, matchs sans journée en dernier', () => {
    const row = (id: string, round: number | null) => ({
      id, round, kickoff_at: null, status: 'draft', home: 'A', away: 'B', score_a: 0, score_b: 0,
    })
    const grouped = groupByRound([row('x', 2), row('y', null), row('z', 1), row('w', 2)])
    expect(grouped.map(([r]) => r)).toEqual([1, 2, null])
    expect(grouped[1][1].map((m) => m.id)).toEqual(['x', 'w'])
  })
})
