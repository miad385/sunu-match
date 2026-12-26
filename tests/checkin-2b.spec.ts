import { describe, expect, it } from 'vitest'
import { PLAYER_POSITIONS, checkinSummary, lineupStatusLabel } from '../src/services/checkinService'

describe('Lot 2B — Convocations et Check-in visuel pré-match', () => {
  it('traduit chaque statut de convocation en français lisible', () => {
    expect(lineupStatusLabel('starter')).toBe('Titulaire')
    expect(lineupStatusLabel('sub')).toBe('Remplaçant')
    expect(lineupStatusLabel('invited')).toBe('Invité')
    expect(lineupStatusLabel('confirmed')).toBe('Confirmé')
    expect(lineupStatusLabel('declined')).toBe('Absent')
    expect(lineupStatusLabel(null)).toBe('Titulaire')
  })

  it('compte séparément les tenues A, B et les ballons photographiés', () => {
    const res = checkinSummary([
      { kind: 'player_kit', side: 'A' },
      { kind: 'player_kit', side: 'A' },
      { kind: 'player_kit', side: 'B' },
      { kind: 'ball', side: null },
      { kind: 'ball', side: null },
    ])
    expect(res).toEqual({ playersA: 2, playersB: 1, balls: 2 })
  })

  it('propose la liste complète des postes standards', () => {
    expect(PLAYER_POSITIONS).toContain('Gardien')
    expect(PLAYER_POSITIONS).toContain('Attaquant')
    expect(PLAYER_POSITIONS.length).toBeGreaterThanOrEqual(8)
  })
})
