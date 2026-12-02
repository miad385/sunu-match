/**
 * tests/capture-profile.spec.ts — C8 (D-25, E-041).
 * Question de profil jamais bloquante, statuts de détection honnêtes,
 * proposition de stratégie miroir du worker. Logique pure : pas de DOM.
 */
import { describe, test, expect } from 'vitest'
import {
  CAPTURE_PROFILE_CHOICES, profileUpdateOrNull, type CaptureProfile,
} from '../src/lib/pitchPolygon'
import {
  detectStatusText, proposedStrategyFor, proposedStrategyLabel,
} from '../src/lib/scoreDisplay'

describe('D-25 · « Comment as-tu filmé ? » ne bloque jamais', () => {
  test('aucun choix → aucune mise à jour (null), l’envoi continue', () => {
    expect(profileUpdateOrNull(null)).toBeNull()
  })

  test('les 5 choix produisent chacun une mise à jour enregistrable', () => {
    expect(CAPTURE_PROFILE_CHOICES).toHaveLength(5)
    for (const { value } of CAPTURE_PROFILE_CHOICES) {
      expect(profileUpdateOrNull(value)).toEqual({ capture_profile: value })
    }
    const values = CAPTURE_PROFILE_CHOICES.map((c) => c.value)
    expect(values).toContain('fixed_wide')
    expect(values).toContain('handheld')
    expect(values).toContain('closed')
    expect(values).toContain('multi_cam')
    expect(values).toContain('unknown')
    // « Je ne sais pas » est un choix comme un autre : il lève le doute.
    expect(profileUpdateOrNull('unknown' as CaptureProfile)).toEqual({ capture_profile: 'unknown' })
  })
})

describe('E-041 · un job en file n’est pas « en cours »', () => {
  test('queued : on dit que le moteur doit être lancé, jamais « en cours »', () => {
    const text = detectStatusText('queued')
    expect(text).toBeDefined()
    expect(text).toContain('En attente')
    expect(text).not.toContain('en cours')
  })

  test('running : « Détection en cours »', () => {
    expect(detectStatusText('running')).toContain('en cours')
  })

  test('failed : l’aperçu reste disponible, la relance est proposée', () => {
    const text = detectStatusText('failed')
    expect(text).toContain('interrompue')
    expect(text).toContain('relancer')
  })

  test('done ou inconnu : pas de bandeau', () => {
    expect(detectStatusText('done')).toBeUndefined()
    expect(detectStatusText('')).toBeUndefined()
  })
})

describe('D-25 · proposition de stratégie, miroir du worker', () => {
  test('correspondance exacte avec strategy_for_profile (capture.py)', () => {
    expect(proposedStrategyFor('fixed_wide')).toBe('polygon')
    expect(proposedStrategyFor('handheld')).toBe('far_line')
    expect(proposedStrategyFor('multi_cam')).toBe('far_line')
    expect(proposedStrategyFor('closed')).toBe('none')
    expect(proposedStrategyFor('unknown')).toBeNull()
    expect(proposedStrategyFor(undefined)).toBeNull()
  })

  test('le libellé explique la raison, ou n’existe pas sans proposition', () => {
    expect(proposedStrategyLabel({ profile_proposed: 'handheld' })).toContain('ligne du fond')
    expect(proposedStrategyLabel({ profile_proposed: 'fixed_wide' })).toContain('contour')
    expect(proposedStrategyLabel({ profile_proposed: 'closed' })).toContain('enceinte fermée')
    expect(proposedStrategyLabel({ profile_proposed: 'unknown' })).toBeNull()
    expect(proposedStrategyLabel({})).toBeNull()
  })

  test('« terrain fermé » déclaré fait foi, même si le résumé est antérieur à la réponse', () => {
    // Cas mesuré en C8 (test 3) : la détection a tourné avant la réponse
    // « Terrain fermé » et propose un contour — resolve_profile dit que la
    // réponse fait foi pour une propriété du lieu.
    expect(proposedStrategyFor('fixed_wide', 'closed')).toBe('none')
    expect(proposedStrategyFor('handheld', 'closed')).toBe('none')
    expect(proposedStrategyLabel({ profile_proposed: 'fixed_wide' }, 'closed')).toContain('enceinte fermée')
    // Les autres réponses ne contredisent pas la mesure côté proposition :
    // les contradictions de mouvement sont arbitrées par le worker.
    expect(proposedStrategyFor('fixed_wide', 'handheld')).toBe('polygon')
    expect(proposedStrategyFor('handheld', 'fixed_wide')).toBe('far_line')
    expect(proposedStrategyFor('fixed_wide', null)).toBe('polygon')
  })
})
