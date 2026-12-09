import { describe, expect, it } from 'vitest'
import { estimateOverlap, overlapAdvice, type Gray } from '../src/lib/duoOverlap'

/** Décor pseudo-aléatoire (blocs) de largeur W, hauteur H. */
function scene(W: number, H: number, seed = 7): Float32Array {
  let s = seed
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
  const d = new Float32Array(W * H).fill(90)
  for (let k = 0; k < 220; k++) {
    const x0 = Math.floor(rnd() * W), y0 = Math.floor(rnd() * H)
    const bw = 3 + Math.floor(rnd() * 14), bh = 3 + Math.floor(rnd() * 10), v = rnd() * 255
    for (let y = y0; y < Math.min(H, y0 + bh); y++) for (let x = x0; x < Math.min(W, x0 + bw); x++) d[y * W + x] = v
  }
  return d
}

function crop(src: Float32Array, W: number, H: number, x0: number, w: number, dy = 0, gain = 1): Gray {
  const data = new Float32Array(w * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) {
    const sy = Math.min(H - 1, Math.max(0, y + dy))
    data[y * w + x] = src[sy * W + x0 + x] * gain
  }
  return { w, h: H, data }
}

describe('zone commune entre les deux téléphones', () => {
  const W = 300, H = 90
  const s = scene(W, H)

  it('retrouve 25 % de recouvrement, même avec une exposition différente', () => {
    const left = crop(s, W, H, 0, 160)
    const right = crop(s, W, H, 120, 160, 0, 0.7)
    const e = estimateOverlap(left, right)
    expect(e.overlap).toBeCloseTo(0.25, 1)
    expect(e.score).toBeGreaterThan(0.6)
    expect(overlapAdvice(e)).toBe('ok')
  })

  it('signale un recouvrement trop faible', () => {
    const e = estimateOverlap(crop(s, W, H, 0, 160), crop(s, W, H, 150, 150))
    expect(e.overlap).toBeLessThan(0.1)
    expect(overlapAdvice(e)).toBe('more')
  })

  it('décalage vertical mesuré', () => {
    const e = estimateOverlap(crop(s, W, H, 0, 160), crop(s, W, H, 120, 160, 4))
    expect(Math.abs(e.dy)).toBe(4)
  })

  it('images sans rapport : conseil inconnu', () => {
    const other = scene(W, H, 99)
    const e = estimateOverlap(crop(s, W, H, 0, 160), crop(other, W, H, 0, 160))
    expect(overlapAdvice(e)).toBe('unknown')
  })
})
