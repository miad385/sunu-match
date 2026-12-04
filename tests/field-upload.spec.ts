import { describe, expect, it } from 'vitest'

import { uploadAllowed } from '../src/lib/uploadPolicy'

describe('Politique réseau de l’Alpha terrain', () => {
  it('attend le Wi-Fi ou Ethernet et respecte le mode économie de données', () => {
    expect(uploadAllowed('wifi', true, 'wifi')).toBe(true)
    expect(uploadAllowed('wifi', true, 'ethernet')).toBe(true)
    expect(uploadAllowed('wifi', true, 'cellular', false, true)).toBe(false)
    expect(uploadAllowed('wifi', true, undefined, false, true)).toBe(false)
    expect(uploadAllowed('wifi', true, 'wifi', true)).toBe(false)
  })

  it('attend un geste en mode manuel et n’envoie jamais hors ligne', () => {
    expect(uploadAllowed('manual', true, 'wifi')).toBe(false)
    expect(uploadAllowed('manual', true, undefined, false, true)).toBe(true)
    expect(uploadAllowed('mobile', true, 'cellular')).toBe(true)
    expect(uploadAllowed('mobile', false, 'wifi', false, true)).toBe(false)
  })
})
