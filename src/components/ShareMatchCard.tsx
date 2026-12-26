import { useState } from 'react'
import { fmtPercent, matchPossession, metaCoverage, type AnalysisMeta, type Side } from '../lib/analysis'

interface ShareMatchCardProps {
  matchId: string
  format: string
  kickoffAt?: string | null
  joinCode?: string | null
  teamALabel: string
  teamBLabel: string
  scoreKnown: boolean
  scoreA: number
  scoreB: number
  scoreLabel: string
  analysisMeta: AnalysisMeta | null
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

async function buildMatchCardBlob(props: ShareMatchCardProps): Promise<Blob | null> {
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1350
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const grad = ctx.createLinearGradient(0, 0, 0, 1350)
  grad.addColorStop(0, '#07150e')
  grad.addColorStop(1, '#0d1f16')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 1080, 1350)

  // Bande d'en-tête SUNU MATCH
  ctx.fillStyle = '#0b7a3b'
  drawRoundedRect(ctx, 72, 72, 76, 76, 18)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.font = '900 44px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('S', 110, 126)

  ctx.textAlign = 'left'
  ctx.font = '800 38px system-ui, sans-serif'
  ctx.fillText('SUNU MATCH', 170, 118)
  ctx.fillStyle = '#9ca3af'
  ctx.font = '500 24px system-ui, sans-serif'
  const dateLabel = props.kickoffAt ? new Date(props.kickoffAt).toLocaleDateString('fr-FR') : 'Match terrain'
  ctx.fillText(`${props.format} · ${dateLabel}`, 170, 150)

  // Carte Score
  ctx.fillStyle = '#11251b'
  drawRoundedRect(ctx, 72, 220, 936, 360, 32)
  ctx.fill()
  ctx.strokeStyle = 'rgba(16,185,129,0.35)'
  ctx.lineWidth = 3
  ctx.stroke()

  ctx.textAlign = 'center'
  ctx.fillStyle = '#d1d5db'
  ctx.font = '700 36px system-ui, sans-serif'
  ctx.fillText(props.teamALabel.slice(0, 18), 270, 315)
  ctx.fillText(props.teamBLabel.slice(0, 18), 810, 315)

  ctx.fillStyle = '#10b981'
  ctx.font = '900 128px system-ui, sans-serif'
  ctx.fillText(props.scoreKnown ? String(props.scoreA) : '—', 270, 465)
  ctx.fillStyle = '#ffffff'
  ctx.font = '800 64px system-ui, sans-serif'
  ctx.fillText('–', 540, 445)
  ctx.fillStyle = '#60a5fa'
  ctx.font = '900 128px system-ui, sans-serif'
  ctx.fillText(props.scoreKnown ? String(props.scoreB) : '—', 810, 465)

  ctx.fillStyle = '#9ca3af'
  ctx.font = '500 24px system-ui, sans-serif'
  ctx.fillText(props.scoreLabel, 540, 545)

  // Statistiques vérifiées uniquement
  const meta = props.analysisMeta
  const cov = meta ? metaCoverage(meta) : null
  const distA = meta?.team_stats.A?.distance_m != null ? `${(meta.team_stats.A.distance_m / 1000).toFixed(1)} km` : 'non mesurable'
  const distB = meta?.team_stats.B?.distance_m != null ? `${(meta.team_stats.B.distance_m / 1000).toFixed(1)} km` : 'non mesurable'
  const possession = meta ? matchPossession(meta) : null
  const possessionValue = (side: Side) => {
    const value = possession?.share[side]
    return value == null ? 'non mesurable' : fmtPercent(value / 100)
  }
  const shotsA = meta?.events.filter((e) => e.side === 'A' && e.type === 'shot').length ?? 0
  const shotsB = meta?.events.filter((e) => e.side === 'B' && e.type === 'shot').length ?? 0

  const rows: Array<[string, string, string]> = [
    ['Possession', possessionValue('A'), possessionValue('B')],
    ['Tirs détectés', meta ? String(shotsA) : '—', meta ? String(shotsB) : '—'],
    ['Distance totale', distA, distB],
    ['Recalage terrain', cov ? `${Math.round(cov.terrain * 100)} %` : '—', cov ? (cov.groundMetrics ? 'Fiable' : 'Indicatif') : '—'],
  ]

  let y = 650
  for (const [label, a, b] of rows) {
    ctx.fillStyle = '#0f2018'
    drawRoundedRect(ctx, 72, y, 936, 110, 22)
    ctx.fill()
    ctx.textAlign = 'left'
    ctx.fillStyle = '#10b981'
    ctx.font = '800 34px system-ui, sans-serif'
    ctx.fillText(a, 110, y + 66)

    ctx.textAlign = 'center'
    ctx.fillStyle = '#9ca3af'
    ctx.font = '600 28px system-ui, sans-serif'
    ctx.fillText(label, 540, y + 64)

    ctx.textAlign = 'right'
    ctx.fillStyle = '#60a5fa'
    ctx.font = '800 34px system-ui, sans-serif'
    ctx.fillText(b, 970, y + 66)
    y += 130
  }

  ctx.textAlign = 'center'
  ctx.fillStyle = '#6ee7b7'
  ctx.font = '600 26px system-ui, sans-serif'
  ctx.fillText(
    props.joinCode ? `Code match : ${props.joinCode} · sunumatch.app` : 'Analyse vidéo par SUNU MATCH',
    540,
    1255,
  )

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}

/**
 * Génère et partage localement une carte match 4:5 (WhatsApp, Statuts, TikTok)
 * sans consommer de ressources serveur.
 */
export function ShareMatchCard(props: ShareMatchCardProps) {
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)

  const matchUrl = `${window.location.origin}/match/${props.matchId}`
  const summaryText = props.scoreKnown
    ? `${props.teamALabel} ${props.scoreA} – ${props.scoreB} ${props.teamBLabel} (${props.format}) sur SUNU MATCH : ${matchUrl}`
    : `${props.teamALabel} vs ${props.teamBLabel} (${props.format}) sur SUNU MATCH : ${matchUrl}`
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(summaryText)}`

  const onShareImage = async () => {
    setBusy(true)
    setStatus(null)
    try {
      const blob = await buildMatchCardBlob(props)
      if (!blob) throw new Error('Impossible de dessiner la carte.')
      const file = new File([blob], `sunu-match-${props.matchId.slice(0, 8)}.png`, { type: 'image/png' })
      if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: `${props.teamALabel} – ${props.teamBLabel}`, text: summaryText, files: [file] })
        setStatus('Carte partagée.')
        return
      }
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = file.name
      a.click()
      URL.revokeObjectURL(url)
      setStatus('Image PNG téléchargée (prête pour WhatsApp / Statut).')
    } catch (err) {
      if ((err as { name?: string }).name !== 'AbortError') {
        setStatus((err as { message?: string }).message || 'Partage annulé.')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <section id="share-card" className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">Partager la fiche & Carte WhatsApp</h2>
          <p className="text-xs text-ink/60">
            Génère une carte image locale avec les chiffres mesurés (zéro conso data serveur).
          </p>
        </div>
        {props.joinCode && (
          <span className="rounded-full border border-pitch/40 bg-pitch/15 px-3 py-1 font-mono text-xs text-emerald-200">
            Code : {props.joinCode}
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void onShareImage()} disabled={busy} className="btn-primary flex-1 min-h-[44px]">
          {busy ? 'Création de la carte…' : 'Carte image WhatsApp / PNG'}
        </button>
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-ghost flex-1 min-h-[44px] text-center"
        >
          Envoyer le lien sur WhatsApp
        </a>
      </div>

      {status && <p role="status" className="text-xs text-ok">{status}</p>}
    </section>
  )
}
