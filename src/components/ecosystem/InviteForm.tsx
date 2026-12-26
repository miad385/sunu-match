/**
 * Invitation dans l'app (lot 6D) : par @pseudo, e-mail ou numéro de téléphone.
 * Le compte invité la retrouve dans « Demandes » ; sans compte, elle l'attend à l'inscription.
 * Le formulaire ne s'affiche qu'à ceux qui gèrent l'espace (vérifié aussi côté serveur).
 */
import { useEffect, useState } from 'react'
import { Loader2, UserPlus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { inviteToScope, type InviteKind } from '../../services/ecosystemService'
import { PLAYER_POSITIONS } from '../../services/checkinService'

const ROLES: Record<InviteKind, { value: string; label: string }[]> = {
  team: [
    { value: 'member', label: 'Joueur' },
    { value: 'captain', label: 'Capitaine' },
    { value: 'manager', label: 'Manager / Co-admin' },
    { value: 'coach', label: 'Coach' },
    { value: 'camera', label: 'Filmeur' },
    { value: 'staff', label: 'Staff' },
  ],
  org: [
    { value: 'member', label: 'Membre' },
    { value: 'coach', label: 'Coach' },
    { value: 'analyst', label: 'Analyste' },
    { value: 'admin', label: 'Dirigeant' },
  ],
  competition_referee: [{ value: 'referee', label: 'Arbitre' }],
}

export function InviteForm({ kind, targetId, title = 'Inviter quelqu’un' }: { kind: InviteKind; targetId: string; title?: string }) {
  const [allowed, setAllowed] = useState(false)
  const [ident, setIdent] = useState('')
  const [role, setRole] = useState(ROLES[kind][0].value)
  const [position, setPosition] = useState('')
  const [shirtNumber, setShirtNumber] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    void (async () => {
      const { data: scopeOk } = await supabase.rpc('can_manage_scope', { p_kind: kind, p_target: targetId })
      if (scopeOk) { setAllowed(true); return }
      if (kind === 'team') {
        const rpc = supabase.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: unknown }>
        const { data: teamOk } = await rpc('can_manage_team', { p_team: targetId })
        setAllowed(Boolean(teamOk))
      } else {
        setAllowed(false)
      }
    })()
  }, [kind, targetId])

  if (!allowed) return null

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!ident.trim()) { setMsg({ ok: false, text: 'Indique un @pseudo, un e-mail ou un numéro.' }); return }
    const num = shirtNumber.trim() ? Number(shirtNumber) : null
    if (num !== null && (!Number.isInteger(num) || num < 1 || num > 99)) {
      setMsg({ ok: false, text: 'Numéro de maillot invalide (1 à 99).' })
      return
    }
    setBusy(true)
    const { found, error } = await inviteToScope(kind, targetId, ident, role, undefined, {
      position: kind === 'team' ? position : undefined,
      shirtNumber: kind === 'team' ? num : null,
    })
    setBusy(false)
    if (error) { setMsg({ ok: false, text: error }); return }
    setIdent('')
    setPosition('')
    setShirtNumber('')
    setMsg({ ok: true, text: found ? 'Invitation envoyée : elle apparaît dans ses demandes.' : 'Invitation enregistrée : elle l’attendra à son inscription. Pense à lui envoyer le lien de l’app.' })
  }

  const roles = ROLES[kind]
  return (
    <form onSubmit={(e) => void submit(e)} className="card space-y-3" noValidate>
      <div className="flex items-center gap-2">
        <UserPlus className="h-5 w-5 text-pitch" aria-hidden />
        <h3 className="font-semibold text-ink">{title}</h3>
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <label className="sr-only" htmlFor={`inv-${targetId}`}>Pseudo, e-mail ou numéro</label>
        <input id={`inv-${targetId}`} value={ident} onChange={(e) => setIdent(e.target.value)} placeholder="@pseudo, e-mail ou 77 123 45 67"
          autoComplete="off" className="input" aria-describedby={msg ? `inv-msg-${targetId}` : undefined} />
        {roles.length > 1 && (
          <>
            <label className="sr-only" htmlFor={`inv-role-${targetId}`}>Rôle</label>
            <select id={`inv-role-${targetId}`} value={role} onChange={(e) => setRole(e.target.value)} className="input w-auto">
              {roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </>
        )}
        <button type="submit" disabled={busy} className="btn-primary min-h-[48px] px-4">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : 'Inviter'}
        </button>
      </div>
      {kind === 'team' && (
        <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
          <select aria-label="Poste attribué (optionnel)" value={position} onChange={(e) => setPosition(e.target.value)} className="input text-sm">
            <option value="">Poste (optionnel)</option>
            {PLAYER_POSITIONS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <input
            aria-label="Numéro de maillot (optionnel)"
            type="number"
            min={1}
            max={99}
            placeholder="N° (1-99)"
            value={shirtNumber}
            onChange={(e) => setShirtNumber(e.target.value)}
            className="input text-sm"
          />
        </div>
      )}
      {msg && <p id={`inv-msg-${targetId}`} role="status" className={`text-sm ${msg.ok ? 'text-ok' : 'text-bad'}`}>{msg.text}</p>}
    </form>
  )
}
