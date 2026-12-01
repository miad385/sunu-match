/**
 * components/CaptureProfileQuestion.tsx — « Comment as-tu filmé ? » (D-25).
 *
 * Posée dès qu'une vidéo existe (captation ou import), JAMAIS bloquante :
 * l'envoi et l'analyse démarrent sans réponse. Un seul geste suffit — la
 * réponse aide le moteur à choisir la bonne délimitation (profil A à E).
 */
import { useState } from 'react'
import { CAPTURE_PROFILE_CHOICES, type CaptureProfile } from '../lib/pitchPolygon'

export function CaptureProfileQuestion({ onChoose }: {
  /** Appelé une fois le choix fait ; le parent enregistre sans bloquer. */
  onChoose: (profile: CaptureProfile) => void
}) {
  const [chosen, setChosen] = useState<CaptureProfile | null>(null)

  if (chosen) {
    return (
      <p className="rounded-xl bg-night px-3 py-2 text-sm text-white/60" role="status">
        Merci — le moteur tiendra compte de ta façon de filmer.
      </p>
    )
  }

  return (
    <section className="card space-y-2" aria-label="Comment as-tu filmé ?">
      <p className="text-sm font-semibold">Comment as-tu filmé ? <span className="font-normal text-white/50">(facultatif, un geste)</span></p>
      <div className="flex flex-wrap gap-2">
        {CAPTURE_PROFILE_CHOICES.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            className="rounded-xl border border-line px-3 py-2 text-sm text-white/80 active:bg-white/10"
            onClick={() => { setChosen(value); onChoose(value) }}
          >
            {label}
          </button>
        ))}
      </div>
    </section>
  )
}
