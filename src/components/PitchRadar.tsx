import { useEffect, useRef } from 'react'

/**
 * Radar tactique 2D. Le terrain est dessiné aux DIMENSIONS RÉELLES fournies par
 * le profil de terrain : un 5v5 sur petit camp ne doit pas être affiché comme un
 * terrain de Ligue 1. Les positions reçues sont déjà en mètres.
 */
export interface RadarPoint {
  x_m: number
  y_m: number
  side: 'A' | 'B' | null
  shirt?: number | null
  isBall?: boolean
}

export interface PitchRadarProps {
  lengthM: number
  widthM: number
  marking?: 'full' | 'half' | 'small' | 'none'
  points: RadarPoint[]
  colorA?: string
  colorB?: string
}

export function PitchRadar({
  lengthM,
  widthM,
  marking = 'full',
  points,
  colorA = '#f2b01e',
  colorB = '#3b82f6',
}: PitchRadarProps) {
  const ref = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const cssW = canvas.clientWidth
    const cssH = Math.round((cssW * widthM) / lengthM)
    canvas.width = cssW * dpr
    canvas.height = cssH * dpr
    canvas.style.height = `${cssH}px`
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.scale(dpr, dpr)
    const sx = cssW / lengthM
    const sy = cssH / widthM
    const X = (m: number) => m * sx
    const Y = (m: number) => m * sy

    ctx.fillStyle = '#0d2a1b'
    ctx.fillRect(0, 0, cssW, cssH)
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'
    ctx.lineWidth = 1.5

    if (marking !== 'none') {
      ctx.strokeRect(X(1), Y(1), X(lengthM - 2), Y(widthM - 2))
      ctx.beginPath()
      ctx.moveTo(X(lengthM / 2), Y(1))
      ctx.lineTo(X(lengthM / 2), Y(widthM - 1))
      ctx.stroke()
      const r = Math.min(9.15, lengthM / 10)
      ctx.beginPath()
      ctx.arc(X(lengthM / 2), Y(widthM / 2), X(r), 0, Math.PI * 2)
      ctx.stroke()
      if (marking === 'full') {
        const boxD = Math.min(16.5, lengthM / 7)
        const boxW = Math.min(40.3, widthM * 0.6)
        ctx.strokeRect(X(1), Y((widthM - boxW) / 2), X(boxD), Y(boxW))
        ctx.strokeRect(X(lengthM - 1 - boxD), Y((widthM - boxW) / 2), X(boxD), Y(boxW))
      }
    }

    for (const p of points) {
      const cx = X(Math.max(0, Math.min(lengthM, p.x_m)))
      const cy = Y(Math.max(0, Math.min(widthM, p.y_m)))
      if (p.isBall) {
        ctx.beginPath()
        ctx.fillStyle = '#ffffff'
        ctx.arc(cx, cy, 3.5, 0, Math.PI * 2)
        ctx.fill()
        continue
      }
      ctx.beginPath()
      ctx.fillStyle = p.side === 'B' ? colorB : colorA
      ctx.arc(cx, cy, 6, 0, Math.PI * 2)
      ctx.fill()
      if (p.shirt) {
        ctx.fillStyle = '#0a0f0d'
        ctx.font = 'bold 8px system-ui'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(String(p.shirt), cx, cy)
      }
    }
  }, [lengthM, widthM, marking, points, colorA, colorB])

  return (
    <div className="overflow-hidden rounded-2xl border border-line">
      <canvas ref={ref} className="block w-full" />
    </div>
  )
}
