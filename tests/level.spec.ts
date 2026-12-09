import { describe, expect, it } from 'vitest'
import { levelState, readLevel } from '../src/lib/level'

describe('niveau à bulle', () => {
  it('paysage, téléphone droit et horizontal : horizon 0°, inclinaison 0°', () => {
    expect(readLevel(0, 90, 90)).toEqual({ roll: -0, tilt: 0 })
  })
  it('paysage, objectif incliné de 21° vers le bas', () => {
    expect(readLevel(0, -69, 270).tilt).toBe(21)
  })
  it('horizon penché : signe selon le sens du paysage', () => {
    expect(readLevel(3, 80, 90).roll).toBe(-3)
    expect(readLevel(3, 80, 270).roll).toBe(3)
    expect(readLevel(3, 80, -90).roll).toBe(3)
  })
  it('états : ok à ±1,5° d’horizon et ±4° de la cible', () => {
    expect(levelState({ roll: 1, tilt: 20 }, 21)).toEqual({ roll: 'ok', tilt: 'ok' })
    expect(levelState({ roll: 3, tilt: 29 }, 21)).toEqual({ roll: 'adjust', tilt: 'adjust' })
    expect(levelState({ roll: 9, tilt: 40 }, 21)).toEqual({ roll: 'off', tilt: 'off' })
    expect(levelState({ roll: 0, tilt: 40 }, null).tilt).toBe('ok')
  })
})
