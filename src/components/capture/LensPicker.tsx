/** Objectif utilisé par l'application, et moyen d'en changer si ce n'est pas le plus large. */
import { Camera } from 'lucide-react'
import type { OpenedCamera } from '../../lib/cameraLens'

export function LensPicker({ camera, wanted, onChoose }: {
  camera: OpenedCamera | null
  /** Vrai si le grand angle est attendu (plusieurs téléphones). */
  wanted: boolean
  onChoose: (id: string) => void
}) {
  if (!camera) return null
  return (
    <div className="space-y-2 rounded-xl border border-line bg-night/60 p-3">
      <p className="flex items-center gap-2 text-sm font-medium text-ink">
        <Camera className="h-4 w-4 text-pitch" aria-hidden />
        {camera.wide ? 'Grand angle actif (0,5×) ✓' : wanted ? 'Objectif principal (1×)' : 'Objectif de la caméra'}
      </p>
      {wanted && !camera.wide && (
        <p className="text-xs text-warn">
          Le navigateur n’a pas trouvé le grand angle.{camera.cameras.length > 1 ? ' Essaie chaque caméra et garde celle qui montre le plus de terrain.' : ' Avec cet objectif, il faut 3 téléphones ; sinon, filme avec l’app Caméra en 0,5× puis importe.'}
        </p>
      )}
      {camera.cameras.length > 1 && (
        <div role="radiogroup" aria-label="Caméra" className="flex flex-wrap gap-2">
          {camera.cameras.map((c, i) => (
            <button key={c.id} type="button" role="radio" aria-checked={c.id === camera.cameraId} title={c.label} onClick={() => onChoose(c.id)}
              className={`min-h-[44px] rounded-xl border px-3 text-sm font-medium ${c.id === camera.cameraId ? 'border-pitch bg-pitch/20 text-ink' : 'border-line text-ink/75'}`}>
              {c.wide ? 'Grand angle' : `Caméra ${i + 1}`}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
