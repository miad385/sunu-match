/**
 * tests/pitch-polygon.spec.ts — logique du tracé de délimitation (D-21).
 * Ajout et retrait de points, validation à 4 points minimum, normalisation.
 * Logique pure : pas de DOM, pas de base.
 */
import { describe, test, expect } from 'vitest'
import {
  addPoint, removeLastPoint, clearPoints, canValidateLine, canValidatePolygon,
  isValidFarLine, isValidPolygon, lateralMatchSide, orderLinePoints, orderPolygonPoints,
  toNormalized, toSvgPoints, MIN_LINE_POINTS, MIN_POLYGON_POINTS,
  type NormPoint,
} from '../src/lib/pitchPolygon'

const P = (x: number, y: number): NormPoint => [x, y]

describe('D-21 · ajout et retrait de points', () => {
  test('ajout immuable : le tableau d’origine n’est pas modifié', () => {
    const start = [P(0.1, 0.1)]
    const grown = addPoint(start, P(0.5, 0.5))
    expect(start).toHaveLength(1)
    expect(grown).toHaveLength(2)
  })

  test('« Annuler le dernier point » retire le dernier posé, pas un autre', () => {
    const points = [P(0.1, 0.1), P(0.9, 0.1), P(0.9, 0.9), P(0.1, 0.9)]
    expect(removeLastPoint(points)).toEqual([P(0.1, 0.1), P(0.9, 0.1), P(0.9, 0.9)])
    expect(removeLastPoint([])).toEqual([])
  })

  test('« Effacer » vide entièrement le contour', () => {
    expect(clearPoints()).toEqual([])
  })
})

describe('D-21 · validation à 4 points minimum', () => {
  test('3 points ne suffisent pas, 4 points oui', () => {
    const three = [P(0, 0), P(1, 0), P(1, 1)]
    const four = [...three, P(0, 1)]
    expect(canValidatePolygon(three)).toBe(false)
    expect(canValidatePolygon(four)).toBe(true)
    expect(MIN_POLYGON_POINTS).toBe(4)
  })

  test('un contour plus grand reste valide (partie de terrain)', () => {
    const six = [P(0, 0), P(0.5, 0), P(1, 0.2), P(1, 1), P(0.4, 0.8), P(0, 1)]
    expect(canValidatePolygon(six)).toBe(true)
  })
})

describe('D-21 · normalisation et chargement', () => {
  test('le pointeur est converti en coordonnées 0-1, borné aux bords', () => {
    const rect = { left: 100, top: 50, width: 400, height: 200 }
    expect(toNormalized(300, 150, rect)).toEqual([0.5, 0.5])
    expect(toNormalized(0, 0, rect)).toEqual([0, 0]) // doigt hors cadre
    expect(toNormalized(600, 400, rect)).toEqual([1, 1])
  })

  test('isValidPolygon refuse les formes invalides chargées de la base', () => {
    expect(isValidPolygon([[0, 0], [1, 0], [1, 1], [0, 1]])).toBe(true)
    expect(isValidPolygon([[0, 0], [1, 0], [1, 1]])).toBe(false) // 3 points
    expect(isValidPolygon([[0, 0], [1.5, 0], [1, 1], [0, 1]])).toBe(false) // hors [0,1]
    expect(isValidPolygon('polygone')).toBe(false)
    expect(isValidPolygon(null)).toBe(false)
  })

  test('toSvgPoints produit une chaîne de points pour le viewBox 0-100', () => {
    expect(toSvgPoints([P(0, 0), P(1, 1)])).toBe('0.00,0.00 100.00,100.00')
  })
})

describe('E-042 · le contour ne peut plus se croiser', () => {
  test('des points touchés dans le désordre sont remis en ordre autour du centre', () => {
    // Ordre de saisie en zigzag : le polygone brut se croiserait.
    const messy = [P(0.1, 0.1), P(0.9, 0.9), P(0.9, 0.1), P(0.1, 0.9)]
    const ordered = orderPolygonPoints(messy)
    expect(ordered).toHaveLength(4)
    // Chaque point consécutif est le suivant angulaire : jamais de diagonale.
    const angles = ordered.map(([x, y]) => Math.atan2(y - 0.5, x - 0.5))
    for (let i = 1; i < angles.length; i++) expect(angles[i]).toBeGreaterThan(angles[i - 1])
  })

  test('le tableau d’origine n’est pas modifié et les points sont conservés', () => {
    const messy = [P(0.9, 0.5), P(0.1, 0.5), P(0.5, 0.1), P(0.5, 0.9), P(0.2, 0.2)]
    const ordered = orderPolygonPoints(messy)
    expect(messy[0]).toEqual([0.9, 0.5])
    expect([...ordered].sort()).toEqual([...messy].sort())
  })

  test('moins de 3 points : rien à ordonner, copie renvoyée', () => {
    const two = [P(0.8, 0.8), P(0.2, 0.2)]
    const out = orderPolygonPoints(two)
    expect(out).toEqual(two)
    expect(out).not.toBe(two)
  })
})

describe('D-23 · ligne de fond', () => {
  test('les points sont ordonnés de gauche à droite', () => {
    expect(orderLinePoints([P(0.8, 0.4), P(0.2, 0.6), P(0.5, 0.5)]))
      .toEqual([P(0.2, 0.6), P(0.5, 0.5), P(0.8, 0.4)])
  })

  test('2 points suffisent pour valider une ligne (4 pour un contour)', () => {
    expect(MIN_LINE_POINTS).toBe(2)
    expect(canValidateLine([P(0.1, 0.5)])).toBe(false)
    expect(canValidateLine([P(0.1, 0.5), P(0.9, 0.5)])).toBe(true)
  })

  test('isValidFarLine accepte une ligne saine, refuse le reste', () => {
    expect(isValidFarLine([P(0.1, 0.5), P(0.9, 0.5)])).toBe(true)
    expect(isValidFarLine([P(0.1, 0.5)])).toBe(false)
    expect(isValidFarLine([P(-0.1, 0.5), P(0.9, 0.5)])).toBe(false)
    expect(isValidFarLine('ligne')).toBe(false)
    expect(isValidFarLine(null)).toBe(false)
  })

  test('le côté du match est déduit de la position de la ligne de fond', () => {
    // Convention partagée avec le worker : 'right' ⟺ produit vectoriel > 0,
    // la ligne étant orientée de son premier vers son dernier point (axe y
    // de l'image vers le bas). Limite à gauche de l'image, match à sa droite
    // à l'image : produit vectoriel négatif → 'left'.
    const far = [P(0.2, 0.2), P(0.8, 0.2)]
    expect(lateralMatchSide([P(0.2, 0.2), P(0.1, 0.9)], far)).toBe('left')
    // Symétrique : limite à droite de l'image → produit vectoriel positif.
    expect(lateralMatchSide([P(0.8, 0.2), P(0.9, 0.9)], far)).toBe('right')
  })
})
