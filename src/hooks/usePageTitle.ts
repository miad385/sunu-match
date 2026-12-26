import { useEffect } from 'react'

/** Suffixe commun des titres d'onglet. */
export const TITLE_SUFFIX = 'SUNU MATCH'

/** Titre d'onglet « {page} — SUNU MATCH » (null = ne rien changer). */
export function pageTitle(page: string | null | undefined): string {
  return page ? `${page} — ${TITLE_SUFFIX}` : TITLE_SUFFIX
}

/**
 * Titre de page par route (audit UX, problème 3 : /login affichait « Tarifs »).
 * `routeTitle` donne le titre par défaut d'un chemin ; une page peut le préciser
 * ensuite avec `usePageTitle` (ex. noms des équipes sur une fiche de match).
 */
export function routeTitle(pathname: string, loggedIn: boolean): string | null {
  if (pathname === '/') return loggedIn ? 'Mes matchs' : null // l'accueil public gère son titre
  if (pathname === '/login') return 'Connexion'
  if (pathname === '/matchs') return 'Mes matchs'
  if (pathname.startsWith('/demandes')) return 'Demandes'
  if (pathname.startsWith('/materiel')) return 'Matériel et placement'
  if (pathname.startsWith('/mes-stats')) return 'Mes stats'
  if (pathname.startsWith('/effectif')) return 'Effectif'
  if (pathname.startsWith('/club')) return 'Mon club'
  if (pathname.startsWith('/arbitrage')) return 'Mon arbitrage'
  if (pathname.startsWith('/suivi')) return 'Derniers résultats'
  if (pathname.startsWith('/e/')) return 'Tableau de bord'
  if (pathname === '/match/nouveau') return 'Nouveau match'
  if (/^\/match\/[^/]+\/rapport$/.test(pathname)) return 'Rapport de match'
  if (/^\/match\/[^/]+\/filmer$/.test(pathname)) return 'Filmer le match'
  if (/^\/match\/[^/]+$/.test(pathname)) return 'Match'
  if (pathname.startsWith('/espaces')) return 'Groupes et espaces'
  if (pathname.startsWith('/groupe/') || pathname.startsWith('/equipe/')) return 'Groupe / Équipe'
  if (pathname.startsWith('/recruteurs')) return 'Recruteurs'
  if (pathname.startsWith('/profil')) return 'Profil'
  if (pathname.startsWith('/inviter')) return 'Inviter'
  if (pathname.startsWith('/rejoindre')) return 'Rejoindre un match'
  if (pathname.startsWith('/admin')) return 'Administration'
  if (pathname.startsWith('/complexes')) return 'Nouveau complexe'
  return null
}

/** Fixe le titre de l'onglet pour la page courante. */
export function usePageTitle(page: string | null | undefined): void {
  useEffect(() => {
    if (page) document.title = pageTitle(page)
  }, [page])
}
