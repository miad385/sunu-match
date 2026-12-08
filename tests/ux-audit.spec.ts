import { describe, expect, it } from 'vitest'
import { pageTitle, routeTitle } from '../src/hooks/usePageTitle'
import { fr } from '../src/landing/i18n/fr'
import { en } from '../src/landing/i18n/en'

describe('Audit UX — titres d’onglet par page', () => {
  it('la connexion ne s’appelle plus « Tarifs »', () => {
    expect(pageTitle(routeTitle('/login', false))).toBe('Connexion — SUNU MATCH')
    expect(routeTitle('/match/abc', true)).toBe('Match')
    expect(routeTitle('/match/abc/rapport', true)).toBe('Rapport de match')
    expect(routeTitle('/', true)).toBe('Mes matchs')
    expect(routeTitle('/', false)).toBeNull()
  })
})

describe('Audit CRO — accueil honnête et appel à l’action unique', () => {
  for (const [lang, t] of [['fr', fr], ['en', en]] as const) {
    it(`${lang} : un seul libellé d’action principale`, () => {
      expect(t.nav.cta).toBe(t.hero.ctaPrimary)
      expect(t.cta.button).toBe(t.hero.ctaPrimary)
    })
    it(`${lang} : pas de promesse non livrée ni d’emoji drapeau`, () => {
      const text = JSON.stringify(t)
      expect(text).not.toMatch(/zéro erreur|zero published errors/i)
      expect(text).not.toContain('🇸🇳')
      for (const item of t.features.items) {
        expect(`${item.title} ${item.text}`).not.toMatch(/^(Commentaire IA multilingue|Multilingual AI commentary)/)
      }
    })
    it(`${lang} : grille des fonctionnalités complète (3 rangées de 3)`, () => {
      expect(t.features.items).toHaveLength(9)
    })
  }
})
