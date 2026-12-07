import { describe, expect, it } from 'vitest'
import type { AnalysisEvent, PlayerStats } from '../src/lib/analysis'
import {
  buildTeammateClaimUrl,
  buildTeammateWhatsAppUrl,
  findPlayerFirstTimestampMs,
  groupPlayersByTeam,
  normalizeTrackTeam,
} from '../src/services/playerTagService'

function makePlayer(track_id: number, team: PlayerStats['team'], seconds: number): PlayerStats {
  return {
    track_id,
    name: `Piste #${track_id}`,
    team,
    team_confidence: 0.85,
    team_source: 'auto',
    seconds,
    distance_m: null,
    top_speed_kmh: null,
    sprints: null,
    passes: 0,
    shots: 0,
    goals: 0,
    confidence: 0.8,
  }
}

describe('playerTagService helpers', () => {
  it('normalise correctement les équipes inconnues ou hors terrain vers autres', () => {
    expect(normalizeTrackTeam('A')).toBe('A')
    expect(normalizeTrackTeam('B')).toBe('B')
    expect(normalizeTrackTeam('hors')).toBe('autres')
    expect(normalizeTrackTeam('inconnu')).toBe('autres')
    expect(normalizeTrackTeam(null)).toBe('autres')
  })

  it('compte, filtre et trie les joueurs selon les overrides en cours', () => {
    const players: PlayerStats[] = [
      makePlayer(374, 'A', 42),
      makePlayer(375, 'A', 80),
      makePlayer(361, 'B', 65),
      makePlayer(999, 'inconnu', 15),
    ]
    const overrides = { '374': 'B' }
    const resB = groupPlayersByTeam(players, overrides, 'B')

    expect(resB.counts).toEqual({ all: 4, A: 1, B: 2, autres: 1 })
    expect(resB.filtered.map((p) => p.track_id)).toEqual([361, 374])
  })

  it('construit un lien WhatsApp propre sans exposer de secret', () => {
    const claim = buildTeammateClaimUrl('https://terrain-alpha--sunu-match.netlify.app/', ' 3a22db90 ', 'lineup-uuid-1')
    expect(claim).toBe('https://terrain-alpha--sunu-match.netlify.app/rejoindre?code=3A22DB90&lineup=lineup-uuid-1')

    const wa = buildTeammateWhatsAppUrl({
      origin: 'https://terrain-alpha--sunu-match.netlify.app',
      joinCode: '3A22DB90',
      lineupId: 'lineup-uuid-1',
      playerName: 'Moussa',
      teamLabel: 'Équipe A',
      shirtNumber: 10,
    })
    expect(wa.startsWith('https://wa.me/?text=')).toBe(true)
    expect(decodeURIComponent(wa)).toContain('Moussa (#10)')
    expect(decodeURIComponent(wa)).toContain('Équipe A')
  })

  it('trouve le premier horodatage connu d une piste dans les événements', () => {
    const events: AnalysisEvent[] = [
      { t_ms: 48_000, type: 'pass', side: 'A', track_id: 375, confidence: 0.8 },
      { t_ms: 19_500, type: 'shot', side: 'B', track_id: 374, confidence: 0.9 },
      { t_ms: 60_000, type: 'pass', side: 'B', track_id: 374, confidence: 0.7 },
    ]
    expect(findPlayerFirstTimestampMs(events, 374)).toBe(19_500)
    expect(findPlayerFirstTimestampMs(events, 123)).toBeNull()
  })
})
