/**
 * tests/score-display.spec.ts — affichage honnête du score (E-032), avec et
 * sans source. Logique pure : pas de DOM, pas de base.
 */
import { describe, test, expect } from 'vitest'
import { describeScore, goalsConfidence, parseDetectSummary } from '../src/lib/scoreDisplay'

describe('E-032 · le score n’est affiché que s’il a une source', () => {
  test('sans événement ni saisie : score non mesuré, jamais 100 %', () => {
    const d = describeScore({ score_source: 'auto', confidence: null }, [])
    expect(d.known).toBe(false)
    expect(d.label).toBe('Score non mesuré — saisis-le')
    expect(d.confidence).toBeNull()
    expect(goalsConfidence({ score_source: 'auto', confidence: null }, [])).toBeNull()
  })

  test('score saisi à la main : connu, confiance 1', () => {
    const d = describeScore({ score_source: 'manual', confidence: null }, [])
    expect(d).toEqual({ known: true, label: 'score confirmé par un humain', confidence: 1 })
  })

  test('score validé : connu, confiance 1', () => {
    expect(describeScore({ score_source: 'validated', confidence: 1 }, []).confidence).toBe(1)
  })

  test('buts détectés : confiance = moyenne des événements, pas 1 en dur', () => {
    const goals = [
      { source: 'auto', confidence: 0.8 },
      { source: 'auto', confidence: 0.6 },
    ]
    const d = describeScore({ score_source: 'auto', confidence: null }, goals)
    expect(d.known).toBe(true)
    expect(d.label).toBe('score détecté automatiquement')
    expect(d.confidence).toBeCloseTo(0.7)
  })

  test('buts détectés sans confiance individuelle : repli sur la confiance du match', () => {
    const d = describeScore({ score_source: 'auto', confidence: 0.55 }, [{ source: 'auto', confidence: null }])
    expect(d.confidence).toBe(0.55)
  })

  test('un but « manual » seul ne rend pas le score « confirmé » sans source du match', () => {
    const d = describeScore({ score_source: 'auto', confidence: null }, [{ source: 'manual', confidence: 1 }])
    // La source du match prime : sans auto ni saisie du score, non mesuré.
    expect(d.known).toBe(false)
  })
})

describe('E-032 · résumé de détection (summary.json)', () => {
  test('accepte le résumé produit par le worker', () => {
    const s = parseDetectSummary({
      players_per_frame: { median: 14, p10: 10, p90: 18 },
      ball_visibility: 0.42,
      tracks: 24,
      confidence: 0.61,
      source: 'auto',
      model: 'RF-DETR Base',
      model_license: 'Apache 2.0',
      gpu_seconds: 512.3,
      vram_max_mb: 5100.4,
    })
    expect(s?.players_per_frame?.median).toBe(14)
    expect(s?.ball_visibility).toBe(0.42)
    expect(s?.model_license).toBe('Apache 2.0')
  })

  test('rejette les formes inattendues sans casser l’affichage', () => {
    expect(parseDetectSummary(null)).toBeNull()
    expect(parseDetectSummary('texte')).toBeNull()
    expect(parseDetectSummary(42)).toBeNull()
    const partial = parseDetectSummary({ ball_visibility: 'beaucoup' })
    expect(partial?.ball_visibility).toBeUndefined()
  })
})
