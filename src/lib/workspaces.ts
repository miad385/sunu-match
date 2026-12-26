/**
 * Espaces par rôle (lot 6C). Un compte peut cumuler plusieurs rôles : il travaille
 * dans un espace à la fois, choisi dans le sélecteur, et ne voit que les rubriques
 * de cet espace. L'URL porte l'espace (/e/coach) ; le dernier utilisé est mémorisé.
 */
import type { Persona } from './onboarding'

export type WorkspaceId = Persona | 'general' | 'admin'

export interface NavItem {
  to: string
  label: string
  /** Libellé court pour la barre du bas (téléphone). */
  short?: string
  /** Nom d'icône Lucide (résolu par le composant de navigation). */
  icon: NavIcon
  /** Afficher la pastille de la boîte de réception. */
  inbox?: boolean
}

export type NavIcon =
  | 'home' | 'matches' | 'plus' | 'users' | 'inbox' | 'search' | 'trophy' | 'flag'
  | 'video' | 'building' | 'heart' | 'user' | 'shield' | 'share' | 'clipboard' | 'ruler' | 'cpu' | 'usercog' | 'chart'

export interface Workspace {
  id: WorkspaceId
  label: string
  /** Phrase courte sous le nom, dans le sélecteur. */
  hint: string
  nav: NavItem[]
}

const HOME = (id: WorkspaceId): NavItem => ({ to: `/e/${id}`, label: 'Accueil', icon: 'home' })
const INBOX: NavItem = { to: '/demandes', label: 'Demandes', icon: 'inbox', inbox: true }
const PROFILE: NavItem = { to: '/profil', label: 'Profil', icon: 'user' }
const KIT: NavItem = { to: '/materiel', label: 'Matériel et placement', short: 'Matériel', icon: 'ruler' }

export const WORKSPACES: Record<WorkspaceId, Workspace> = {
  general: {
    id: 'general', label: 'Mon espace', hint: 'Matchs, équipes et profil',
    nav: [HOME('general'), { to: '/matchs', label: 'Mes matchs', short: 'Matchs', icon: 'matches' },
      { to: '/match/nouveau', label: 'Nouveau match', short: 'Nouveau', icon: 'plus' }, { to: '/espaces', label: 'Équipes et compétitions', short: 'Équipes', icon: 'users' }, INBOX, PROFILE],
  },
  player: {
    id: 'player', label: 'Joueur', hint: 'Mes matchs, mes stats, mon équipe',
    nav: [HOME('player'), { to: '/mes-stats', label: 'Mes stats', short: 'Stats', icon: 'chart' }, { to: '/matchs', label: 'Mes matchs', short: 'Matchs', icon: 'matches' },
      { to: '/demandes?onglet=rejoindre', label: 'Rejoindre une équipe', short: 'Rejoindre', icon: 'search' }, INBOX,
      { to: '/profil', label: 'Ma carte sportive', short: 'Profil', icon: 'user' }],
  },
  fan: {
    id: 'fan', label: 'Parent ou supporter', hint: 'Les matchs de mes proches',
    nav: [HOME('fan'), { to: '/suivi', label: 'Derniers résultats', short: 'Résultats', icon: 'trophy' }, { to: '/matchs', label: 'Matchs', icon: 'matches' },
      { to: '/demandes?onglet=rejoindre', label: 'Suivre une équipe', short: 'Suivre', icon: 'heart' }, INBOX, PROFILE],
  },
  coach: {
    id: 'coach', label: 'Coach', hint: 'Analyses et effectif',
    nav: [HOME('coach'), { to: '/matchs', label: 'Matchs et analyses', short: 'Matchs', icon: 'matches' },
      { to: '/effectif', label: 'Effectif et comparaisons', short: 'Effectif', icon: 'chart' }, { to: '/espaces', label: 'Mes équipes', short: 'Équipes', icon: 'users' },
      INBOX, { to: '/match/nouveau', label: 'Nouveau match', short: 'Nouveau', icon: 'plus' }, PROFILE],
  },
  team_manager: {
    id: 'team_manager', label: 'Responsable d’équipe', hint: 'Calendrier, effectif, filmeurs',
    nav: [HOME('team_manager'), { to: '/matchs', label: 'Matchs', icon: 'matches' },
      { to: '/match/nouveau', label: 'Nouveau match', short: 'Nouveau', icon: 'plus' }, { to: '/espaces', label: 'Équipe et effectif', short: 'Équipe', icon: 'users' },
      INBOX, KIT, PROFILE],
  },
  club: {
    id: 'club', label: 'Dirigeant de club', hint: 'Toutes les équipes du club',
    nav: [HOME('club'), { to: '/club', label: 'Mon club et abonnement', short: 'Club', icon: 'building' }, { to: '/espaces', label: 'Équipes et compétitions', short: 'Équipes', icon: 'users' },
      { to: '/matchs', label: 'Matchs', icon: 'matches' }, INBOX, { to: '/inviter', label: 'Inviter', icon: 'share' }, PROFILE],
  },
  organizer: {
    id: 'organizer', label: 'Organisateur', hint: 'Compétitions, calendrier, arbitres',
    nav: [HOME('organizer'), { to: '/espaces', label: 'Compétitions', short: 'Compét.', icon: 'trophy' },
      { to: '/matchs', label: 'Matchs', icon: 'matches' }, { ...INBOX, label: 'Inscriptions et arbitres', short: 'Demandes' },
      { to: '/inviter', label: 'Inviter', icon: 'share' }, PROFILE],
  },
  referee: {
    id: 'referee', label: 'Arbitre', hint: 'Désignations et console de match',
    nav: [HOME('referee'), { to: '/arbitrage', label: 'Mon arbitrage', short: 'Historique', icon: 'flag' }, { to: '/matchs', label: 'Matchs', icon: 'matches' },
      { to: '/demandes?onglet=rejoindre', label: 'Rejoindre une organisation', short: 'Rejoindre', icon: 'flag' }, INBOX,
      { to: '/profil', label: 'Profil arbitre', short: 'Profil', icon: 'user' }],
  },
  camera: {
    id: 'camera', label: 'Filmeur', hint: 'Filmer, envoyer, installer',
    nav: [HOME('camera'), { to: '/match/nouveau', label: 'Filmer ou importer', short: 'Filmer', icon: 'video' },
      KIT, { to: '/matchs', label: 'Mes matchs', short: 'Matchs', icon: 'matches' }, INBOX, PROFILE],
  },
  recruiter: {
    id: 'recruiter', label: 'Recruteur', hint: 'Joueurs majeurs, avec leur accord',
    nav: [HOME('recruiter'), { to: '/recruteurs', label: 'Recherche de joueurs', short: 'Joueurs', icon: 'search' },
      { to: '/demandes?onglet=contacts', label: 'Demandes de contact', short: 'Contacts', icon: 'share' }, INBOX, PROFILE],
  },
  admin: {
    id: 'admin', label: 'Super admin', hint: 'Console de la plateforme',
    nav: [
      { to: '/admin', label: 'Vue d’ensemble', short: 'Accueil', icon: 'home' },
      { to: '/admin/file-gpu', label: 'File GPU', short: 'GPU', icon: 'cpu' },
      { to: '/admin/matchs', label: 'Matchs et moteur IA', short: 'Matchs', icon: 'matches' },
      { to: '/admin/clients-alpha', label: 'Clients alpha', short: 'Alpha', icon: 'users' },
      { to: '/admin/utilisateurs', label: 'Utilisateurs et crédits', short: 'Comptes', icon: 'usercog' },
      { to: '/admin/roles', label: 'Rôles et espaces', short: 'Rôles', icon: 'shield' },
      { to: '/admin/audit', label: 'Journal d’audit', short: 'Audit', icon: 'clipboard' },
    ],
  },
}

const KEY = 'sunu.workspace'

/** Espaces accessibles : les rôles choisis (ou « Mon espace »), plus la console si super admin. */
export function availableWorkspaces(personas: Persona[], isSuperAdmin: boolean): WorkspaceId[] {
  const base: WorkspaceId[] = personas.length ? [...personas] : ['general']
  return isSuperAdmin ? [...base, 'admin'] : base
}

/** Vrai si la valeur est un identifiant d'espace connu. */
export function isWorkspaceId(v: unknown): v is WorkspaceId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(WORKSPACES, v)
}

/**
 * Espace à ouvrir : celui demandé s'il est permis ; sinon, si la page n'appartient qu'à
 * d'autres espaces (ex. /arbitrage), le premier espace permis qui la contient ; sinon le
 * dernier utilisé, sinon le premier.
 */
export function pickWorkspace(available: WorkspaceId[], wanted?: string | null, pathname?: string): WorkspaceId {
  if (wanted && isWorkspaceId(wanted) && available.includes(wanted)) return wanted
  const last = readLastWorkspace()
  if (pathname) {
    const owns = (id: WorkspaceId) => WORKSPACES[id].nav.some((n) => n.to.split('?')[0] === pathname)
    const current = last && available.includes(last) ? last : available[0]
    if (current && !owns(current)) {
      const other = available.find(owns)
      if (other) return other
    }
  }
  if (last && available.includes(last)) return last
  return available[0] ?? 'general'
}

export function readLastWorkspace(): WorkspaceId | null {
  try {
    const v = localStorage.getItem(KEY)
    return isWorkspaceId(v) ? v : null
  } catch {
    return null
  }
}

export function rememberWorkspace(id: WorkspaceId): void {
  try {
    localStorage.setItem(KEY, id)
  } catch {
    /* stockage indisponible */
  }
}

/**
 * Rubrique active : la plus longue correspondance de chemin. Une rubrique qui porte une
 * requête (?onglet=…) n'est active que si l'URL la contient, et l'emporte alors.
 */
export function activeNavTo(nav: NavItem[], pathname: string, search = ''): string | null {
  let best: string | null = null
  let bestScore = -1
  for (const item of nav) {
    const [path, query] = item.to.split('?')
    if (!(pathname === path || pathname.startsWith(path + '/'))) continue
    if (query && !search.replace(/^\?/, '').split('&').includes(query)) continue
    const score = path.length + (query ? 1000 : 0)
    if (score > bestScore) { best = item.to; bestScore = score }
  }
  return best
}

/** Entrées de la barre du bas sur téléphone : 4 rubriques, le reste dans « Plus ». */
export function bottomNav(nav: NavItem[]): { main: NavItem[]; more: NavItem[] } {
  return { main: nav.slice(0, 4), more: nav.slice(4) }
}
