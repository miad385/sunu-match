import { beforeEach, describe, expect, it } from 'vitest'

// Environnement Node : petit stockage en mémoire à la place de localStorage.
const store = new Map<string, string>()
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, String(v)) },
  removeItem: (k: string) => { store.delete(k) },
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage
import {
  WORKSPACES, activeNavTo, availableWorkspaces, bottomNav, isWorkspaceId, pickWorkspace, rememberWorkspace,
} from '../src/lib/workspaces'
import { inboxBadge, normalizeInbox } from '../src/services/ecosystemService'
import { teamInviteText } from '../src/services/dashboardService'

describe('espaces par rôle', () => {
  beforeEach(() => localStorage.clear())

  it('propose « Mon espace » sans rôle, la console en plus pour le super admin', () => {
    expect(availableWorkspaces([], false)).toEqual(['general'])
    expect(availableWorkspaces(['coach', 'referee'], true)).toEqual(['coach', 'referee', 'admin'])
  })

  it('choisit l’espace demandé s’il est permis, sinon le dernier, sinon le premier', () => {
    const av = availableWorkspaces(['coach', 'referee'], false)
    expect(pickWorkspace(av, 'referee')).toBe('referee')
    expect(pickWorkspace(av, 'admin')).toBe('coach')
    rememberWorkspace('referee')
    expect(pickWorkspace(av, null)).toBe('referee')
    expect(pickWorkspace(av, 'inconnu')).toBe('referee')
  })

  it('une page propre à un autre espace ouvre cet espace (ex. /arbitrage)', () => {
    rememberWorkspace('club')
    const av = availableWorkspaces(['club', 'referee'], false)
    expect(pickWorkspace(av, null, '/arbitrage')).toBe('referee')
    expect(pickWorkspace(av, null, '/club')).toBe('club')
    expect(pickWorkspace(av, null, '/matchs')).toBe('club')
  })

  it('reconnaît les identifiants d’espace', () => {
    expect(isWorkspaceId('organizer')).toBe(true)
    expect(isWorkspaceId('toString')).toBe(false)
    expect(isWorkspaceId(42)).toBe(false)
  })

  it('chaque espace métier a la boîte de réception ; au plus 7 rubriques partout', () => {
    for (const ws of Object.values(WORKSPACES)) {
      expect(ws.nav.length).toBeLessThanOrEqual(7)
      if (ws.id !== 'admin') expect(ws.nav.some((n) => n.inbox)).toBe(true)
    }
  })

  it('console : une rubrique par section, la plus précise est active', () => {
    expect(activeNavTo(WORKSPACES.admin.nav, '/admin/file-gpu')).toBe('/admin/file-gpu')
    expect(activeNavTo(WORKSPACES.admin.nav, '/admin')).toBe('/admin')
  })

  it('sélectionne la rubrique la plus précise, sans tenir compte de la requête', () => {
    const nav = WORKSPACES.player.nav
    expect(activeNavTo(nav, '/demandes')).toBe('/demandes')
    expect(activeNavTo(nav, '/e/player')).toBe('/e/player')
    expect(activeNavTo(nav, '/demandes', '?onglet=rejoindre')).toBe('/demandes?onglet=rejoindre')
    expect(activeNavTo(nav, '/match/123')).toBeNull()
  })

  it('barre du bas : 4 rubriques, le reste dans « Plus »', () => {
    const { main, more } = bottomNav(WORKSPACES.team_manager.nav)
    expect(main).toHaveLength(4)
    expect(main.length + more.length).toBe(WORKSPACES.team_manager.nav.length)
  })
})

describe('boîte de réception', () => {
  it('normalise une réponse incomplète', () => {
    expect(normalizeInbox(null)).toEqual({ invitations: [], my_requests: [], to_review: [] })
    expect(normalizeInbox({ invitations: 'x' }).invitations).toEqual([])
  })

  it('compte ce qui attend une action (invitations + demandes à valider)', () => {
    const inbox = normalizeInbox({ invitations: [{}, {}], to_review: [{}], my_requests: [{}, {}, {}] })
    expect(inboxBadge(inbox)).toBe(3)
  })

  it('message d’invitation WhatsApp avec le code', () => {
    expect(teamInviteText('ASC Yakaar', 'AB12CD', 'https://x.app')).toContain('AB12CD')
  })
})

import { pickNextAction } from '../src/services/dashboardService'

describe('« À faire maintenant »', () => {
  const base = { invitations: [], toReview: 0, designations: [], next: null, noReferee: [] }
  const d = () => 'sam. 14 déc.'
  const m = { id: 'm1', status: 'draft', kickoff_at: '2026-12-14T16:00:00Z', created_at: '', score_a: 0, score_b: 0, home: 'Jaraaf', away: 'Gorée' }
  it('une invitation passe avant tout', () => {
    expect(pickNextAction('coach', { ...base, invitations: [{ scope_name: 'ASC Yakaar' }], next: m }, d)!.kind).toBe('invitation')
  })
  it('arbitre : désignation proposée', () => {
    const a = pickNextAction('referee', { ...base, designations: [{ match_id: 'x', status: 'proposed', home: 'A', away: 'B', kickoff_at: null }] }, d)!
    expect(a.kind).toBe('designation')
  })
  it('organisateur : matchs sans arbitre avant le prochain match', () => {
    expect(pickNextAction('organizer', { ...base, noReferee: [m], next: m }, d)!.title).toBe('1 match sans arbitre')
  })
  it('filmeur : lien direct vers l’écran Filmer', () => {
    expect(pickNextAction('camera', { ...base, next: m }, d)!.to).toBe('/match/m1/filmer')
  })
  it('rien à faire : null', () => {
    expect(pickNextAction('player', base, d)).toBeNull()
  })
})

import { convocationText } from '../src/services/dashboardService'

describe('convocation', () => {
  it('contient les équipes, l’heure et le lien du match', () => {
    const t = convocationText({ home: 'Yakaar', away: 'Gorée', kickoff_at: '2026-12-13T16:30:00Z' }, 'https://x.app', 'm9')
    expect(t).toContain('Yakaar – Gorée')
    expect(t).toContain('https://x.app/match/m9')
    expect(convocationText({ home: 'A', away: 'B', kickoff_at: null }, 'o', 'm')).toContain('date à confirmer')
  })
})
