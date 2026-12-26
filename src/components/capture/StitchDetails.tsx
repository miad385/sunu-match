/**
 * Détails du mode 2 ou 3 téléphones sur la fiche match (lot 7C) : qualité du calage et
 * téléphones qui ont bougé pendant le match (image recalée automatiquement).
 */
import { CheckCircle2, TriangleAlert } from 'lucide-react'
import { clockOf, type StitchSummary } from '../../lib/scoreDisplay'

export function StitchDetails({ stitch }: { stitch: StitchSummary }) {
  const conf = stitch.syncConfidence
  const syncOk = conf !== null && conf >= 0.5
  return (
    <ul className="mt-2 space-y-1.5">
      {conf !== null && (
        <li className="flex items-start gap-2">
          {syncOk ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-ok" aria-hidden /> : <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden />}
          <span>{syncOk
            ? `Vidéos calées (fiabilité ${Math.round(conf * 100)} %).`
            : `Calage incertain (fiabilité ${Math.round(conf * 100)} %) : au prochain match, utilise le « Signal de synchro ».`}</span>
        </li>
      )}
      {stitch.motion.map((m, i) => (m.moves > 0 || m.lost > 0) && (
        <li key={i} className="flex items-start gap-2">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden />
          <span>
            Téléphone {i + 1} a bougé {m.moves > 1 ? `${m.moves} fois` : 'une fois'}
            {m.firstAt !== null ? ` (dès ${clockOf(m.firstAt)})` : ''} : l’image a été recalée automatiquement.
            {m.lost > 0 && ' Repères perdus par moments (objectif masqué ou trop sombre).'}
          </span>
        </li>
      ))}
      {stitch.motion.length > 0 && stitch.motion.every((m) => m.moves === 0 && m.lost === 0) && (
        <li className="flex items-start gap-2">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-ok" aria-hidden />
          <span>Tous les téléphones sont restés immobiles tout le match.</span>
        </li>
      )}
    </ul>
  )
}
