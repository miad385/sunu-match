import { useEffect, useMemo, useState } from 'react'
import { PageHeader } from '../components/PageHeader'
import { supabase } from '../lib/supabase'
import { useApp } from '../store'
import { loadMySpaces, type SpaceOption } from '../lib/roles'

/**
 * Écran Inviter (docs/09 §4) : émet une invitation à jeton haché.
 * Les deux contrôles (capacité de la matrice + niveau) sont appliqués en base ;
 * cet écran pré-filtre pour ne proposer que des combinaisons plausibles.
 * Le jeton n'est affiché qu'une fois : sous forme de lien à partager,
 * notamment via WhatsApp (wa.me).
 */

const ORG_ROLES = ['member', 'analyst', 'media', 'coach', 'manager', 'admin', 'owner'] as const
const COMP_ROLES = ['media', 'camera_operator', 'scorer', 'referee', 'commissioner', 'admin', 'organizer'] as const

interface CreatedInvite {
  id: string
  token: string
}

export default function Invite() {
  const { session } = useApp()
  const [spaces, setSpaces] = useState<SpaceOption[]>([])
  const [scopeKey, setScopeKey] = useState('')
  const [role, setRole] = useState('')
  const [maxUses, setMaxUses] = useState(1)
  const [ttlDays, setTtlDays] = useState(7)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<CreatedInvite | null>(null)
  const [mine, setMine] = useState<Record<string, unknown>[]>([])

  useEffect(() => {
    if (!session) return
    void loadMySpaces().then(setSpaces)
    void refreshMine()
  }, [session])

  async function refreshMine() {
    const { data } = await supabase
      .from('invitations')
      .select('id, scope_type, role, max_uses, used_count, expires_at, revoked_at, created_at')
      .order('created_at', { ascending: false })
      .limit(10)
    setMine((data ?? []) as Record<string, unknown>[])
  }

  // Portées où la matrice donne la capacité « Inviter » (pré-filtre UX ;
  // la base refait les deux contrôles).
  const invitable = useMemo(
    () =>
      spaces.filter((s) => {
        if (s.type === 'org') return ['owner', 'admin', 'manager', 'coach'].some((r) => s.detail.includes(r))
        if (s.type === 'competition') {
          return ['organizer', 'admin', 'commissioner'].some((r) => s.detail.includes(r))
        }
        if (s.type === 'team') return ['manager', 'captain'].some((r) => s.detail.includes(r))
        return false
      }),
    [spaces]
  )

  const scope = invitable.find((s) => s.key === scopeKey)

  const roleOptions = useMemo(() => {
    if (!scope) return [] as string[]
    if (scope.type === 'team') return ['player'] // matrice : on invite un joueur
    if (scope.type === 'org') {
      return scope.detail.includes('coach') && !/owner|admin|manager/.test(scope.detail)
        ? ['member']
        : [...ORG_ROLES]
    }
    // compétition
    if (scope.detail.includes('commissioner') && !/organizer|admin/.test(scope.detail)) {
      return ['referee', 'scorer']
    }
    return [...COMP_ROLES]
  }, [scope])

  useEffect(() => {
    setRole(roleOptions[0] ?? '')
  }, [roleOptions])

  async function submit() {
    if (!scope) return
    setBusy(true)
    setError(null)
    setCreated(null)
    const { data, error } = await supabase.rpc('create_invitation', {
      p_scope_type: scope.type === 'org' ? 'org' : scope.type,
      p_scope_id: scope.id,
      p_role: role,
      p_max_uses: maxUses,
      p_ttl_hours: ttlDays * 24,
    })
    setBusy(false)
    if (error) { setError(error.message); return }
    const row = (data as CreatedInvite[] | null)?.[0]
    if (row) setCreated(row)
    void refreshMine()
  }

  const link = created ? `${window.location.origin}/inviter/${created.token}` : null
  const waLink = link
    ? `https://wa.me/?text=${encodeURIComponent(`Tu es invité à rejoindre ${scope?.label ?? 'nous'} sur SUNU MATCH : ${link}`)}`
    : null

  if (!session) return <p className="text-white/50">Connecte-toi pour inviter.</p>

  return (
    <div className="space-y-5">
      <PageHeader
        backTo="/espaces"
        backLabel="Espaces"
        title="Inviter des membres"
        crumbs={[{ label: 'Matchs', to: '/' }, { label: 'Espaces', to: '/espaces' }, { label: 'Inviter' }]}
      />

      <div className="card space-y-4">
        <div className="space-y-1">
          <label className="label" htmlFor="scope">Espace concerné</label>
          <select
            id="scope"
            className="input min-h-[44px]"
            value={scopeKey}
            onChange={(e) => setScopeKey(e.target.value)}
          >
            <option value="">Choisir…</option>
            {invitable.map((s) => (
              <option key={s.key} value={s.key}>{s.label} ({s.detail})</option>
            ))}
          </select>
        </div>

        {scope && (
          <>
            <div className="space-y-1">
              <label className="label" htmlFor="role">Rôle attribué</label>
              <select
                id="role"
                className="input min-h-[44px]"
                value={role}
                onChange={(e) => setRole(e.target.value)}
              >
                {roleOptions.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              <p className="text-xs text-white/40">
                On n'invite qu'à un rôle inférieur ou égal au sien, sur la même portée.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="label" htmlFor="uses">Utilisations max</label>
                <input
                  id="uses" type="number" min={1} max={100} className="input min-h-[44px]"
                  value={maxUses} onChange={(e) => setMaxUses(Math.max(1, Number(e.target.value) || 1))}
                />
              </div>
              <div className="space-y-1">
                <label className="label" htmlFor="ttl">Validité (jours)</label>
                <input
                  id="ttl" type="number" min={1} max={90} className="input min-h-[44px]"
                  value={ttlDays} onChange={(e) => setTtlDays(Math.max(1, Number(e.target.value) || 7))}
                />
              </div>
            </div>

            <button className="btn-primary w-full" disabled={busy || !role} onClick={() => void submit()}>
              {busy ? 'Création…' : "Créer l'invitation"}
            </button>
          </>
        )}
      </div>

      {error && <p className="text-sm text-alert">{error}</p>}

      {link && (
        <div className="card space-y-3 border-pitch/50">
          <p className="font-semibold text-pitch">Invitation créée — le lien n'apparaît qu'une fois.</p>
          <p className="break-all rounded bg-night/60 p-3 text-sm">{link}</p>
          <div className="flex gap-2">
            <button
              className="btn-ghost min-h-[44px] flex-1"
              onClick={() => void navigator.clipboard.writeText(link)}
            >
              Copier le lien
            </button>
            <a
              href={waLink ?? '#'}
              target="_blank"
              rel="noreferrer"
              className="btn-primary min-h-[44px] flex-1 text-center"
            >
              Partager sur WhatsApp
            </a>
          </div>
        </div>
      )}

      <section className="card space-y-2">
        <h2 className="font-semibold">Mes invitations récentes</h2>
        {mine.length === 0 ? (
          <p className="text-sm text-white/50">Aucune invitation émise.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {mine.map((i) => {
              const expired = new Date(i.expires_at as string) < new Date()
              const revoked = Boolean(i.revoked_at)
              const used = (i.used_count as number) >= (i.max_uses as number)
              const state = revoked ? 'Révoquée' : expired ? 'Expirée' : used ? 'Épuisée' : 'Active'
              return (
                <li key={i.id as string} className="flex items-center justify-between border-b border-line/50 py-2">
                  <span>
                    {i.scope_type as string} · {i.role as string}{' '}
                    <span className="text-xs text-white/40">
                      ({i.used_count as number}/{i.max_uses as number} utilisation(s))
                    </span>
                  </span>
                  {state === 'Active' ? (
                    <button
                      className="min-h-[36px] rounded border border-alert/50 px-3 text-xs text-alert"
                      onClick={() => void supabase.rpc('revoke_invitation', { p_invitation: i.id }).then(refreshMine)}
                    >
                      Révoquer
                    </button>
                  ) : (
                    <span className="text-xs text-white/40">{state}</span>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
