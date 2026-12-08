import { Component, type ErrorInfo, type ReactNode } from 'react'
import { supportUrl } from '../lib/support'

interface State { error: Error | null }

/**
 * Filet de sécurité : une erreur d'affichage montre un écran de reprise au lieu d'une
 * page blanche. Les données déjà envoyées ne sont pas touchées.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[SUNU] écran en erreur', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    // Nouvelle version déployée : l'ancien morceau de code n'existe plus, un rechargement suffit.
    const stale = /dynamically imported module|Failed to fetch|Loading chunk/i.test(this.state.error.message)
    const help = supportUrl(`erreur : ${this.state.error.message.slice(0, 80)}`)
    return (
      <div role="alert" className="mx-auto max-w-md space-y-4 p-6 text-center">
        <h1 className="text-xl font-bold">{stale ? 'Nouvelle version disponible' : 'Oups, cet écran a planté'}</h1>
        <p className="text-white/80">
          {stale
            ? 'SUNU MATCH vient d’être mis à jour. Recharge la page pour continuer.'
            : 'Tes matchs et tes vidéos ne sont pas perdus. Recharge la page ; si ça recommence, préviens-nous.'}
        </p>
        <div className="flex flex-col gap-2">
          <button type="button" className="btn-primary min-h-[48px]" onClick={() => window.location.reload()}>Recharger</button>
          <a href="/" className="btn-ghost min-h-[48px]">Retour à l’accueil</a>
          {help && <a href={help} target="_blank" rel="noreferrer" className="btn-ghost min-h-[48px]">Contacter l’aide</a>}
        </div>
      </div>
    )
  }
}
