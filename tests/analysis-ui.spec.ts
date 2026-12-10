import { describe, expect, it } from 'vitest'
import { reliabilityOf, teamTextColor } from '../src/components/analysis/reliability'
import { currentActionIndex, filterActions, type ActionItem } from '../src/components/analysis/ActionsList'
import { buildStatGroups, shareA, type StatInput } from '../src/components/analysis/StatsPanel'

describe('Fiche Analyse — fiabilité en mots simples', () => {
  it('match de référence (terrain 100 %, ballon 29 %) : fiabilité moyenne', () => {
    const r = reliabilityOf({ terrain: 1, ball: 0.292 })
    expect(r.level).toBe('medium')
    expect(r.label).toBe('Fiabilité : moyenne')
    expect(r.detail).toContain('29 %')
    expect(r.needsLandmarks).toBe(false)
  })
  it('terrain peu repéré : faible + repères proposés ; tout bien suivi : bonne', () => {
    expect(reliabilityOf({ terrain: 0.4, ball: 0.9 })).toMatchObject({ level: 'low', needsLandmarks: true })
    expect(reliabilityOf({ terrain: 0.95, ball: 0.7 }).level).toBe('good')
    expect(reliabilityOf({ terrain: 0.95, ball: 0.7 }, true).level).toBe('medium')
  })
  it('couleur de texte de l’équipe B éclaircie (contraste AA)', () => {
    expect(teamTextColor('B')).toBe('#60a5fa')
  })
})

describe('Fiche Analyse — actions', () => {
  const ev = (t_ms: number, type: string, origin: ActionItem['origin'] = 'auto'): ActionItem =>
    ({ t_ms, type, side: 'A', track_id: null, confidence: origin === 'referee' ? null : 0.5, origin })
  const items = [ev(1000, 'pass'), ev(2000, 'shot'), ev(3000, 'corner', 'derived'), ev(4000, 'card_yellow', 'referee'), ev(5000, 'pass_failed')]
  it('« Toutes » masque les passes ; chaque filtre garde son type', () => {
    expect(filterActions(items, 'all').map((e) => e.type)).toEqual(['shot', 'corner', 'card_yellow'])
    expect(filterActions(items, 'passes')).toHaveLength(2)
    expect(filterActions(items, 'shots').map((e) => e.type)).toEqual(['shot'])
    expect(filterActions(items, 'restarts').map((e) => e.type)).toEqual(['corner'])
    expect(filterActions(items, 'referee').map((e) => e.type)).toEqual(['card_yellow'])
  })
  it('surligne la dernière action passée', () => {
    const all = filterActions(items, 'all')
    expect(currentActionIndex(all, 3500)).toBe(1)
    expect(currentActionIndex(all, 500)).toBe(-1)
  })
})

describe('Fiche Analyse — statistiques groupées', () => {
  const zero = { A: 0, B: 0 }
  const base: StatInput = {
    showBall: true, possession: { A: 58, B: 42 }, passes: { A: 5, B: 2 }, passesFailed: { A: 3, B: 4 },
    shots: { A: 2, B: 1 }, onTarget: { A: 1, B: 0 }, xg: { A: 0.3, B: 0.1 }, goalsProbable: zero,
    corners: { A: 4, B: 2 }, throwIns: zero, goalKicks: zero, fouls: { A: 1, B: 0 }, yellow: zero, red: zero,
    distanceKm: { A: 5.82, B: 5.61 }, topSpeedKmh: { A: 31.2, B: 34.7 },
  }
  it('quatre groupes dans l’ordre de la spécification', () => {
    expect(buildStatGroups(base).map((g) => g.title)).toEqual(['Ballon', 'Phases arrêtées', 'Discipline', 'Physique'])
  })
  it('ballon non suivi : statistiques de ballon non mesurables, discipline conservée', () => {
    const groups = buildStatGroups({ ...base, showBall: false })
    const corners = groups[1].lines.find((l) => l.label === 'Corners')!
    expect(corners.a).toBeNull()
    expect(groups[2].lines[0]).toMatchObject({ a: 1, b: 0 })
  })
  it('ne transforme pas une feuille sans décision en zéro faute', () => {
    const discipline = buildStatGroups({ ...base, disciplineRecorded: false })[2]
    expect(discipline.note).toBe('Arbitrage non renseigné.')
    expect(discipline.lines.every(({ a, b }) => a === null && b === null)).toBe(true)
  })
  it('barre comparée : part de A, rien à comparer à 0 – 0', () => {
    expect(shareA(4, 2)).toBeCloseTo(2 / 3)
    expect(shareA(0, 0)).toBeNull()
    expect(shareA(null, 3)).toBeNull()
  })
})
