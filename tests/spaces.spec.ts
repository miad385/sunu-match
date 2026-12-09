import { describe, expect, it } from 'vitest'
import { outcome, planOf, refereeAverages } from '../src/services/spacesService'

describe('rubriques club, arbitre, parent', () => {
  it('offre de la base vers offre affichée', () => {
    expect(planOf('club')).toBe('club')
    expect(planOf('team')).toBe('equipe')
    expect(planOf(undefined)).toBe('decouverte')
  })
  it('moyennes de cartons par match', () => {
    const r = refereeAverages([
      { match_id: 'a', kickoff_at: null, home: null, away: null, competition: null, yellow: 3, red: 1, fouls: 20 },
      { match_id: 'b', kickoff_at: null, home: null, away: null, competition: null, yellow: 2, red: 0, fouls: 15 },
    ])
    expect(r).toEqual({ matches: 2, yellow: 2.5, red: 0.5, fouls: 17.5 })
    expect(refereeAverages([]).matches).toBe(0)
  })
  it('résultat vu depuis l’équipe suivie', () => {
    expect(outcome({ score_a: 2, score_b: 1, side: 'B' })).toBe('défaite')
    expect(outcome({ score_a: 0, score_b: 3, side: 'B' })).toBe('victoire')
    expect(outcome({ score_a: 1, score_b: 1, side: 'A' })).toBe('nul')
  })
})
