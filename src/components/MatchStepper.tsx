import { Link } from 'react-router-dom'
import { computeMatchProgress, type MatchProgressInput, type ProgressStepState } from '../lib/matchProgress'

interface MatchStepperProps extends MatchProgressInput {
  matchId: string
  retrying?: boolean
  onOpenLandmarks?: () => void
  onRetry?: () => void
  onJumpToReview?: () => void
  onJumpToShare?: () => void
}

function stepBadgeClass(state: ProgressStepState): string {
  switch (state) {
    case 'done':
      return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
    case 'current':
      return 'border-pitch bg-pitch/20 text-white'
    case 'warning':
      return 'border-amber-400/60 bg-amber-500/15 text-amber-200'
    case 'error':
      return 'border-red-400/60 bg-red-500/15 text-red-200'
    default:
      return 'border-line bg-night/40 text-white/45'
  }
}

function stepIcon(state: ProgressStepState, num: number): string {
  if (state === 'done') return '✓'
  if (state === 'warning') return '!'
  if (state === 'error') return '✕'
  return String(num)
}

/**
 * Fil conducteur en 5 étapes pour guider les joueurs et coachs sur le terrain
 * (vidéo → repères → analyse IA → équipes & score → partage WhatsApp).
 */
export function MatchStepper({
  matchId,
  retrying,
  onOpenLandmarks,
  onRetry,
  onJumpToReview,
  onJumpToShare,
  ...progressInput
}: MatchStepperProps) {
  const { steps, currentStepId, blockerHint } = computeMatchProgress(progressInput)

  const handleAction = (id: typeof currentStepId) => {
    if (id === 'calibration') onOpenLandmarks?.()
    else if (id === 'analysis') onRetry?.()
    else if (id === 'review') onJumpToReview?.()
    else if (id === 'share') onJumpToShare?.()
  }

  return (
    <section aria-label="Progression du match" className="card space-y-3 border-pitch/30">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-white">Parcours du match</h2>
        <span className="text-[11px] text-white/55">
          {steps.filter((s) => s.state === 'done').length} / {steps.length} étapes complètes
        </span>
      </div>

      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {steps.map((step) => {
          const isFocus = step.id === currentStepId
          const clickable =
            (step.id === 'calibration' && progressInput.hasVideo && progressInput.canWrite && Boolean(onOpenLandmarks)) ||
            (step.id === 'review' && Boolean(onJumpToReview) && step.state !== 'pending') ||
            (step.id === 'share' && Boolean(onJumpToShare) && step.state !== 'pending')
          const content = (
            <div
              className={`flex h-full flex-col justify-between rounded-xl border px-2.5 py-2 text-left transition ${stepBadgeClass(step.state)} ${
                isFocus ? 'ring-1 ring-pitch/70' : ''
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-black/30 text-[11px]">
                  {stepIcon(step.state, step.number)}
                </span>
                <span className="truncate">{step.title}</span>
              </div>
              <div className="mt-1 truncate text-[11px] opacity-85">{step.detail}</div>
            </div>
          )
          if (step.id === 'video' && progressInput.canWrite) {
            return (
              <li key={step.id}>
                <Link to={`/match/${matchId}/filmer`} className="block h-full">
                  {content}
                </Link>
              </li>
            )
          }
          if (clickable) {
            return (
              <li key={step.id}>
                <button type="button" onClick={() => handleAction(step.id)} className="block h-full w-full">
                  {content}
                </button>
              </li>
            )
          }
          return <li key={step.id}>{content}</li>
        })}
      </ol>

      {blockerHint && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-night/70 px-3 py-2 text-xs text-white/85">
          <span className="flex-1">{blockerHint}</span>
          {currentStepId === 'video' && progressInput.canWrite && (
            <Link to={`/match/${matchId}/filmer`} className="btn-primary min-h-[36px] px-3 py-1.5 text-xs">
              Filmer / Importer
            </Link>
          )}
          {currentStepId === 'calibration' && progressInput.canWrite && onOpenLandmarks && (
            <button type="button" onClick={onOpenLandmarks} className="btn-primary min-h-[36px] px-3 py-1.5 text-xs">
              Poser 4 repères
            </button>
          )}
          {currentStepId === 'analysis' && progressInput.canWrite && (progressInput.detectStatus === 'failed' || progressInput.recordingStatus === 'failed') && onRetry && (
            <button type="button" disabled={retrying} onClick={onRetry} className="btn-primary min-h-[36px] px-3 py-1.5 text-xs">
              {retrying ? 'Relance…' : 'Relancer'}
            </button>
          )}
          {currentStepId === 'review' && progressInput.canWrite && onJumpToReview && (
            <button type="button" onClick={onJumpToReview} className="btn-primary min-h-[36px] px-3 py-1.5 text-xs">
              Valider maintenant
            </button>
          )}
          {currentStepId === 'share' && onJumpToShare && (
            <button type="button" onClick={onJumpToShare} className="btn-primary min-h-[36px] px-3 py-1.5 text-xs">
              Carte WhatsApp
            </button>
          )}
        </div>
      )}
    </section>
  )
}
