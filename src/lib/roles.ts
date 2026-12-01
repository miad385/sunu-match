/**
 * lib/roles.ts — les « espaces » de l'utilisateur connecté.
 *
 * Un espace = une portée de rôles (docs/09) : espace joueur (personnel),
 * organisations, compétitions, équipes. Le sélecteur d'espace change le
 * tableau de bord affiché. Les droits réels sont toujours appliqués côté
 * base (RLS + has_role) : ces fonctions ne font que LIRE les appartenances.
 */
import { supabase } from './supabase'

export type SpaceType = 'personal' | 'org' | 'competition' | 'team'

export interface SpaceOption {
  /** Identifiant unique du sélecteur : 'personal' | 'org:<uuid>' | ... */
  key: string
  type: SpaceType
  id: string | null
  label: string
  /** Rôle(s) de l'utilisateur dans cet espace, pour l'affichage. */
  detail: string
}

const SPACE_LABEL: Record<SpaceType, string> = {
  personal: 'Espace joueur',
  org: 'Organisation',
  competition: 'Compétition',
  team: 'Équipe',
}

export function spaceLabel(t: SpaceType): string {
  return SPACE_LABEL[t]
}

/**
 * Normalise une jointure PostgREST : selon la cardinalité inférée par les
 * types générés, la relation arrive en objet seul ou en tableau. On prend
 * toujours le premier élément (nos jointures ici sont toutes N→1).
 */
function first<T>(j: T | T[] | null | undefined): T | null {
  if (Array.isArray(j)) return j[0] ?? null
  return j ?? null
}

type OrgRow = { role: string; organizations: { id: string; name: string }[] | null }
type StaffRow = { role: string; competitions: { id: string; name: string }[] | null }
type TeamRow = { roles: string[]; teams: { id: string; name: string }[] | null }

/** Charge tous les espaces où l'utilisateur connecté a une appartenance. */
export async function loadMySpaces(): Promise<SpaceOption[]> {
  const spaces: SpaceOption[] = [
    { key: 'personal', type: 'personal', id: null, label: 'Mes matchs', detail: 'espace joueur' },
  ]
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) return spaces
  const profileId = session.user.id

  // Organisations dont je suis membre.
  const { data: orgRows } = await supabase
    .from('org_members')
    .select('role, organizations(id, name)')
    .eq('profile_id', profileId)
  for (const r of orgRows ?? []) {
    const row = r as unknown as OrgRow
    const org = first(row.organizations)
    if (!org) continue
    spaces.push({ key: `org:${org.id}`, type: 'org', id: org.id, label: org.name, detail: row.role })
  }

  // Compétitions où je suis staff, + celles des organisations que j'administre
  // (héritage org → compétition, décision D).
  const { data: staffRows } = await supabase
    .from('competition_staff')
    .select('role, competitions(id, name)')
    .eq('profile_id', profileId)
  const byCompetition = new Map<string, { name: string; roles: string[] }>()
  for (const r of staffRows ?? []) {
    const row = r as unknown as StaffRow
    const c = first(row.competitions)
    if (!c) continue
    const entry = byCompetition.get(c.id) ?? { name: c.name, roles: [] }
    if (!entry.roles.includes(row.role)) entry.roles.push(row.role)
    byCompetition.set(c.id, entry)
  }
  const adminOrgIds = (orgRows ?? [])
    .filter((r) => ['owner', 'admin'].includes((r as unknown as OrgRow).role))
    .map((r) => first((r as unknown as OrgRow).organizations)?.id)
    .filter((x): x is string => Boolean(x))
  if (adminOrgIds.length) {
    const { data: orgComps } = await supabase
      .from('competitions')
      .select('id, name')
      .in('org_id', adminOrgIds)
    for (const c of orgComps ?? []) {
      if (!byCompetition.has(c.id)) byCompetition.set(c.id, { name: c.name, roles: ['organizer (hérité)'] })
    }
  }
  for (const [id, c] of byCompetition) {
    spaces.push({ key: `competition:${id}`, type: 'competition', id, label: c.name, detail: c.roles.join(' · ') })
  }

  // Équipes dont je suis membre (roles[] vide = joueur simple, ADR-004).
  const { data: teamRows } = await supabase
    .from('team_members')
    .select('roles, teams(id, name)')
    .eq('profile_id', profileId)
  for (const r of teamRows ?? []) {
    const row = r as unknown as TeamRow
    const t = first(row.teams)
    if (!t) continue
    spaces.push({
      key: `team:${t.id}`, type: 'team', id: t.id, label: t.name,
      detail: row.roles.length ? row.roles.join(' · ') : 'joueur',
    })
  }

  return [...new Map(spaces.map((space) => [space.key, space])).values()]
}
