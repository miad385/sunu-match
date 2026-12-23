/** Contrôle avant le coup d'envoi : place libre et batterie, les deux causes de vidéo coupée. */
import { useEffect, useState } from 'react'
import { CheckCircle2, TriangleAlert } from 'lucide-react'
import type { PhoneCount } from '../../lib/captureSlots'

type Battery = { level: number; charging: boolean }

/** Minutes filmables avec la place libre annoncée par le navigateur. */
export function minutesLeft(freeBytes: number, phones: PhoneCount): number {
  const perMinute = ((phones > 1 ? 6_000_000 : 4_000_000) / 8 + 16_000) * 60
  return Math.floor((freeBytes * 0.9) / perMinute)
}

export function ReadyCheck({ phones }: { phones: PhoneCount }) {
  const [free, setFree] = useState<number | null>(null)
  const [battery, setBattery] = useState<Battery | null>(null)
  useEffect(() => {
    let active = true
    void navigator.storage?.estimate?.().then((e) => {
      if (active && e.quota) setFree(e.quota - (e.usage ?? 0))
    }).catch(() => undefined)
    void (navigator as Navigator & { getBattery?: () => Promise<Battery> }).getBattery?.()
      .then((b) => { if (active) setBattery({ level: b.level, charging: b.charging }) }).catch(() => undefined)
    return () => { active = false }
  }, [])
  const minutes = free === null ? null : minutesLeft(free, phones)
  const rows = [
    minutes === null ? null : { ok: minutes >= 100, text: minutes >= 100 ? 'Place suffisante pour un match entier' : `Place libre pour ${minutes} min environ : supprime des vidéos avant de filmer` },
    battery === null ? null : { ok: battery.charging || battery.level >= 0.7, text: `Batterie ${Math.round(battery.level * 100)} %${battery.charging ? ', en charge' : battery.level >= 0.7 ? '' : ' : branche une batterie externe'}` },
  ].filter((r) => r !== null)
  if (!rows.length) return null
  return (
    <ul className="space-y-1.5 text-sm">
      {rows.map((r) => (
        <li key={r.text} className="flex items-start gap-2 text-ink/80">
          {r.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-ok" aria-hidden /> : <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden />}
          {r.text}
        </li>
      ))}
    </ul>
  )
}
