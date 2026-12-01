import { describe, expect, it, vi } from 'vitest'
import { supabase } from '../src/lib/supabase'
import { loadMySpaces } from '../src/lib/roles'

vi.mock('../src/lib/supabase', () => ({
  supabase: { auth: { getSession: vi.fn() }, from: vi.fn() },
}))

describe('loadMySpaces', () => {
  it('garde seulement mes appartenances, même si la session voit celles des autres', async () => {
    const team = { id: 'team-own', name: 'SN Boys A' }
    const ownTeam = { profile_id: 'miad', roles: ['captain'], teams: team }
    const rows: Record<string, Array<Record<string, unknown>>> = {
      org_members: [
        { profile_id: 'miad', role: 'owner', organizations: { id: 'org-own', name: 'SN Boys' } },
        { profile_id: 'other', role: 'owner', organizations: { id: 'org-other', name: 'Autre club' } },
      ],
      competition_staff: [
        { profile_id: 'miad', role: 'organizer', competitions: { id: 'cup', name: 'Coupe SN Boys' } },
        { profile_id: 'other', role: 'referee', competitions: { id: 'cup', name: 'Coupe SN Boys' } },
      ],
      competitions: [
        { id: 'league', name: 'Ligue SN Boys', org_id: 'org-own' },
        { id: 'other-league', name: 'Autre ligue', org_id: 'org-other' },
      ],
      team_members: [
        ownTeam,
        { profile_id: 'other', roles: ['manager'], teams: team },
        { profile_id: 'other', roles: [], teams: { id: 'team-other', name: 'Autre équipe' } },
        ownTeam,
      ],
    }
    vi.mocked(supabase.auth.getSession).mockResolvedValue({
      data: { session: { user: { id: 'miad' } } },
      error: null,
    } as Awaited<ReturnType<typeof supabase.auth.getSession>>)
    vi.mocked(supabase.from).mockImplementation((table: string) => ({
      select: () => Object.assign(Promise.resolve({ data: rows[table] }), {
        eq: (column: string, value: unknown) =>
          Promise.resolve({ data: rows[table].filter((row) => row[column] === value) }),
        in: (column: string, values: unknown[]) =>
          Promise.resolve({ data: rows[table].filter((row) => values.includes(row[column])) }),
      }),
    }) as ReturnType<typeof supabase.from>)

    const spaces = await loadMySpaces()

    expect(spaces.map(({ key, detail }) => [key, detail])).toEqual([
      ['personal', 'espace joueur'],
      ['org:org-own', 'owner'],
      ['competition:cup', 'organizer'],
      ['competition:league', 'organizer (hérité)'],
      ['team:team-own', 'captain'],
    ])
  })
})
