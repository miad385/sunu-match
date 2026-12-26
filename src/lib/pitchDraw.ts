/**
 * Dessin du terrain vu de dessus (radar 2D, cartes de chaleur), en canvas.
 * Repère du match (worker, events.py) : x de 0 (but de A) à la longueur,
 * y sur la largeur ; A attaque vers +x. Copie de drawPitch2D / drawHeat du
 * Studio local, pour un rendu identique.
 */
import type { AnalysisMeta, Side, TimelineRow } from './analysis'

export interface PitchTransform { tx: (x: number) => number; ty: (y: number) => number }

const PAD = 8

/** Vérifie que les coordonnées projetées sont dans les limites réelles du terrain. */
export function insidePitch(x: number, y: number, length: number, width: number): boolean {
  return x >= 0 && x <= length && y >= 0 && y <= width
}

/** Agrège les positions observées des joueurs et gardiens, sans interpolation ni double boîte. */
export function observedHeatmaps(meta: AnalysisMeta, rows: TimelineRow[]): Record<Side, number[][] | null> {
  const length = meta.meta.length_m
  const width = meta.meta.width_m
  if (!length || !width) return { A: null, B: null }
  const columns = 16
  const lines = 10
  const grid = () => Array.from({ length: lines }, () => Array<number>(columns).fill(0))
  const heat = { A: grid(), B: grid() }
  for (const row of rows) {
    if (!row.c || !row.b || !row.p) continue
    const accepted: { side: Side; x: number; y: number; box: NonNullable<TimelineRow['b']>[number] }[] = []
    for (const box of row.b) {
      const id = String(box[0])
      const team = meta.teams[id]
      const side = team?.team
      if ((side !== 'A' && side !== 'B') || box[5] !== side || (!team || (team.role && team.role !== 'player' && team.role !== 'goalkeeper'))) continue
      const point = row.p[id]
      if (!point || !insidePitch(point[0], point[1], length, width)) continue
      const [x, y] = point
      const [, x1, y1, x2, y2] = box
      if (accepted.some((p) => {
        if (p.side !== side || Math.hypot(x - p.x, y - p.y) > 0.75) return false
        const [, a1, b1, a2, b2] = p.box
        const intersection = Math.max(0, Math.min(x2, a2) - Math.max(x1, a1)) * Math.max(0, Math.min(y2, b2) - Math.max(y1, b1))
        return intersection > 0.6 * ((x2 - x1) * (y2 - y1) + (a2 - a1) * (b2 - b1) - intersection)
      })) continue
      accepted.push({ side, x, y, box })
      heat[side][Math.min(lines - 1, Math.floor(y / width * lines))][Math.min(columns - 1, Math.floor(x / length * columns))]++
    }
  }
  // Une échelle commune permet de comparer les deux cartes.
  const peak = Math.max(...heat.A.flat(), ...heat.B.flat())
  const normalize = (cells: number[][]) => cells.some((line) => line.some(Boolean))
    ? cells.map((line) => line.map((count) => count / peak)) : null
  return { A: normalize(heat.A), B: normalize(heat.B) }
}

/** Dessine le terrain ; renvoie la transformation mètres → pixels, ou null
 * si le terrain du match n'est pas connu (« vue 2D non mesurable »). */
export function drawPitch2D(ctx: CanvasRenderingContext2D, data: Pick<AnalysisMeta, 'meta' | 'template_local'>,
  w: number, h: number): PitchTransform | null {
  const L = data.meta.length_m
  const W = data.meta.width_m
  ctx.fillStyle = '#14532d'
  ctx.fillRect(0, 0, w, h)
  if (!L || !W) {
    ctx.fillStyle = '#e5e7eb'
    ctx.font = '13px system-ui'
    ctx.fillText('Terrain du match non délimité : vue 2D non mesurable', 10, 20)
    return null
  }
  const sx = (w - 2 * PAD) / L
  const sy = (h - 2 * PAD) / W
  const tx = (x: number) => PAD + x * sx
  const ty = (y: number) => PAD + y * sy
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'
  ctx.lineWidth = 1
  for (const s of data.template_local) {
    if (s.length < 4 || s[0] < -1 || s[0] > L + 1 || s[1] < -1 || s[1] > W + 1) continue
    ctx.beginPath(); ctx.moveTo(tx(s[0]), ty(s[1])); ctx.lineTo(tx(s[2]), ty(s[3])); ctx.stroke()
  }
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 2
  ctx.strokeRect(tx(0), ty(0), L * sx, W * sy)
  return { tx, ty }
}

/** Carte de chaleur douce (thermique, ou teintée par couleur en mode A+B). */
export function drawHeat(ctx: CanvasRenderingContext2D, grid: number[][] | null | undefined,
  w: number, h: number, color: string, tinted = false): void {
  if (!grid?.length || !grid[0]?.length) return
  const rows = grid.length
  const cols = grid[0].length
  const cw = (w - 2 * PAD) / cols
  const ch = (h - 2 * PAD) / rows
  const radius = Math.max(cw, ch) * 1.35
  const tint = color === '#22c55e' ? '34,197,94' : color === '#3b82f6' ? '59,130,246' : '250,204,21'
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = grid[r][c]
      if (!(v > 0)) continue
      const cx = PAD + (c + 0.5) * cw
      const cy = PAD + (r + 0.5) * ch
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius)
      if (tinted) {
        grad.addColorStop(0, `rgba(${tint}, ${Math.min(0.75, 0.22 + 0.52 * v)})`)
        grad.addColorStop(0.65, `rgba(${tint}, ${0.22 * v})`)
        grad.addColorStop(1, `rgba(${tint}, 0)`)
      } else {
        const core = v >= 0.65
          ? `rgba(239, 68, 68, ${Math.min(0.85, 0.3 + 0.55 * v)})`
          : `rgba(249, 115, 22, ${Math.min(0.75, 0.25 + 0.5 * v)})`
        grad.addColorStop(0, core)
        grad.addColorStop(0.55, `rgba(250, 204, 21, ${0.28 * v})`)
        grad.addColorStop(1, 'rgba(250, 204, 21, 0)')
      }
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.arc(cx, cy, radius, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}
