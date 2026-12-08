import { useEffect, useState } from 'react'
import { detectPlatform } from '../lib/capture'

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

/** Propose l’installation native et explique l’ajout manuel sur iPhone. */
export default function InstallPwa({ light = false, compact = false }: { light?: boolean; compact?: boolean }) {
  const [event, setEvent] = useState<InstallEvent | null>(null)
  const [installed, setInstalled] = useState(() => detectPlatform().isStandalone)
  const [help, setHelp] = useState(false)
  useEffect(() => {
    const onOffer = (e: Event) => { e.preventDefault(); setEvent(e as InstallEvent) }
    const onInstalled = () => { setInstalled(true); setEvent(null) }
    window.addEventListener('beforeinstallprompt', onOffer)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onOffer)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (installed) return null
  const { isIOS, isAndroid } = detectPlatform()
  return <section className={compact ? 'text-left text-sm' : light ? 'pt-3 text-left text-sm' : 'px-4 pt-3 text-left text-sm'}>
    <button
      type="button"
      className={compact
        ? 'inline-flex min-h-[44px] items-center gap-2 text-left text-slate-700 underline underline-offset-4 hover:text-slate-950'
        : light ? 'btn w-full border border-slate-200 bg-slate-50 text-slate-900 hover:bg-slate-100' : 'btn-ghost w-full'}
      onClick={async () => {
        if (!event) { setHelp((open) => !open); return }
        await event.prompt()
        const choice = await event.userChoice
        setEvent(null)
        if (choice.outcome === 'accepted') setInstalled(true)
      }}
    >
      {compact ? 'Installer l’app : filme et envoie ton match même quand le réseau coupe' : 'Installer SUNU MATCH'}
    </button>
    {help && <p className={light ? 'mt-2 text-slate-600' : 'mt-2 text-white/75'}>
      {isIOS ? 'Dans Safari, touche Partager puis Sur l’écran d’accueil.'
        : isAndroid ? 'Dans Chrome, ouvre le menu ⋮ puis Installer l’application ou Ajouter à l’écran d’accueil.'
          : 'Dans Chrome ou Edge, ouvre le menu et choisis Installer SUNU MATCH.'}
    </p>}
  </section>
}
