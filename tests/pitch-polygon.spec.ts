/**
 * tests/pitch-polygon.spec.ts — logique du tracé de délimitation (D-21).
 * Ajout et retrait de points, validation à 4 points minimum, normalisation.
 * Logique pure : pas de DOM, pas de base.
 */
import { describe, test, expect } from 'vitest'
import {
  addPoint, removeLastPoint, clearPoints, canValidatePolygon,
  isValidPolygon, toNormalized, toSvgPoints, MIN_POLYGON_POINTS,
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
