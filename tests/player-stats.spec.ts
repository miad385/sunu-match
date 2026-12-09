import { describe, expect, it } from 'vitest'
import { aggregate, reliability, type StatRow } from '../src/lib/playerStats'

const row = (o: Partial<StatRow>): StatRow => ({
  match_id: 'm', minutes: null, distance_m: null, sprints: null, top_speed_kmh: null, passes: null, passes_ok: null,
  shots: null, shots_on: null, goals: null, assists: null, duels: null, duels_won: null, confidence: null, ...o,
})

describe('mes statistiques', () => {
  it('additionne, calcule les ratios et la distance par 90 minutes', () => {
    const t = aggregate([
      row({ match_id: 'a', minutes: 90, goals: 1, passes: 30, passes_ok: 24, distance_m: 9000, top_speed_kmh: 28.4, confidence: 0.9 }),
      row({ match_id: 'b', minutes: 45, assists: 2, passes: 10, passes_ok: 6, distance_m: 4500, top_speed_kmh: 30.1, confidence: 0.6 }),
    ])
    expect(t.matches).toBe(2)
    expect(t.goals).toBe(1)
    expect(t.assists).toBe(2)
    expect(t.passAccuracy).toBeCloseTo(0.75)
    expect(t.distanceKmPer90).toBeCloseTo(9)
    expect(t.topSpeed).toBe(30.1)
    expect(t.confidence).toBeCloseTo(0.8)
  })
  it('donnée absente : null, pas zéro', () => {
    const t = aggregate([row({ match_id: 'a', minutes: 20 })])
    expect(t.passAccuracy).toBeNull()
    expect(t.distanceKmPer90).toBeNull()
    expect(t.confidence).toBeNull()
  })
  it('fiabilité', () => {
    expect(reliability(0.8).tone).toBe('ok')
    expect(reliability(0.5).label).toBe('Indicatif (50 %)')
  })
})

import { sortSquad, squadCsv, squadLines } from '../src/lib/playerStats'

describe('effectif du coach', () => {
  const members = [
    { profile_id: 'p1', name: 'Awa', position: 'MIL', shirt: 8 },
    { profile_id: 'p2', name: 'Moussa', position: 'ATT', shirt: 9 },
  ]
  const lineups = [
    { id: 'l1', profile_id: 'p1', guest_name: null },
    { id: 'l2', profile_id: 'p2', guest_name: null },
    { id: 'l3', profile_id: null, guest_name: 'Ibou' },
  ]
  const stats = [
    { ...row({ match_id: 'm1', minutes: 90, goals: 2, passes: 10, passes_ok: 9 }), lineup_id: 'l2' },
    { ...row({ match_id: 'm1', minutes: 90, assists: 1 }), lineup_id: 'l1' },
    { ...row({ match_id: 'm1', minutes: 20, goals: 1 }), lineup_id: 'l3' },
  ]
  it('regroupe membres et invités', () => {
    const lines = squadLines(members, lineups, stats)
    expect(lines.map((l) => l.name)).toEqual(['Awa', 'Moussa', 'Ibou (invité)'])
    expect(lines[1].totals.goals).toBe(2)
  })
  it('trie par buts, absents en dernier', () => {
    const lines = sortSquad(squadLines(members, lineups, stats), 'goals')
    expect(lines[0].name).toBe('Moussa')
    expect(sortSquad(squadLines(members, lineups, stats), 'passAccuracy')[0].name).toBe('Moussa')
  })
  it('CSV au format Excel français', () => {
    const csv = squadCsv(squadLines(members, lineups, stats))
    expect(csv.split('\n')[0].startsWith('Joueur;Poste;Matchs')).toBe(true)
    expect(csv).toContain('"Moussa";ATT;1;90;2;0;90')
  })
})
