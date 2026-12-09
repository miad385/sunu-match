/**
 * Boîte de réception de l'écosystème (lot 6D) : invitations reçues, demandes à traiter
 * (responsables, dirigeants, organisateurs), suivi de ses propres demandes, et rejoindre
 * une équipe par code ou via l'annuaire. Une seule page, quatre onglets, URL ?onglet=.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Check, Heart, Inbox, KeyRound, Loader2, Search, Send, Trophy, Users, X } from 'lucide-react'
import { useApp } from '../store'
import { usePageTitle } from '../hooks/usePageTitle'
import {
  JOIN_KIND_LABEL, REQUEST_STATUS_LABEL, cancelJoinRequest, decideJoinRequest, fetchInbox, followTeam,
  requestJoin, requestJoinByCode, respondInvitation, searchCompetitions, searchTeams,
  type DirectoryCompetition, type DirectoryTeam, type Inbox as InboxData,
  fetchContacts, fetchGuardianReviews, guardianDecide, respondContact, type ContactsBox, type GuardianReview,
} from '../services/ecosystemService'
import { listMyTeams } from '../services/competitionService'

type Tab = 'traiter' | 'invitations' | 'mes-demandes' | 'contacts' | 'rejoindre'

const TABS: { id: Tab; label: string }[] = [
  { id: 'traiter', label: 'À traiter' },
  { id: 'invitations', label: 'Invitations' },
  { id: 'mes-demandes', label: 'Mes demandes' },
  { id: 'contacts', label: 'Contacts' },
  { id: 'rejoindre', label: 'Rejoindre' },
]

function when(iso: string): string {
  return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
}

function Empty({ icon: Icon, title, text }: { icon: typeof Inbox; title: string; text: string }) {
  return (
    <div className="card flex flex-col items-center gap-2 py-10 text-center">
      <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-ink/5 text-ink/50"><Icon className="h-5 w-5" aria-hidden /></span>
      <p className="font-semibold text-ink">{title}</p>
      <p className="max-w-sm text-sm text-ink/65">{text}</p>
    </div>
  )
}

export default function Requests() {
  usePageTitle('Demandes')
  const { session } = useApp()
  const [params, setParams] = useSearchParams()
  const [inbox, setInbox] = useState<InboxData | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null)

  const [guardian, setGuardian] = useState<GuardianReview[]>([])
  const [contacts, setContacts] = useState<ContactsBox>({ received: [], sent: [] })
  const load = useCallback(async () => {
    const [i, g, c] = await Promise.all([fetchInbox(), fetchGuardianReviews(), fetchContacts()])
    setInbox(i)
    setGuardian(g)
    setContacts(c)
  }, [])
  useEffect(() => { void load() }, [load])

  // Onglet par défaut : ce qui attend une action, sinon « Rejoindre ».
  const wanted = params.get('onglet') as Tab | null
  const tab: Tab = useMemo(() => {
    if (wanted && TABS.some((t) => t.id === wanted)) return wanted
    if (!inbox) return 'invitations'
    if (inbox.to_review.length || guardian.length) return 'traiter'
    if (inbox.invitations.length) return 'invitations'
    if (inbox.my_requests.length) return 'mes-demandes'
    return 'rejoindre'
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, inbox])

  const counts: Record<Tab, number> = {
    traiter: (inbox?.to_review.length ?? 0) + guardian.length,
    invitations: inbox?.invitations.length ?? 0,
    'mes-demandes': inbox?.my_requests.filter((r) => r.status === 'pending').length ?? 0,
    contacts: contacts.received.filter((c) => c.status === 'pending').length,
    rejoindre: 0,
  }

  /** Exécute une action, affiche son résultat puis recharge la boîte. */
  async function act(key: string, fn: () => Promise<string | null>, ok: string) {
    setBusy(key)
    setNotice(null)
    const err = await fn()
    setBusy(null)
    setNotice(err ? { tone: 'bad', text: err } : { tone: 'ok', text: ok })
    if (!err) void load()
  }

  return (
    <div className="sm-enter space-y-5">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Demandes et invitations</h1>
        <p className="mt-1 text-sm text-ink/65">Rejoins une équipe, accepte une invitation, valide les arrivées.</p>
      </header>

      <div role="tablist" aria-label="Rubriques" className="flex gap-1 overflow-x-auto rounded-xl border border-line bg-card p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => { setNotice(null); setParams({ onglet: t.id }, { replace: true }) }}
            className={`flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition ${tab === t.id ? 'bg-pitch text-white' : 'text-ink/70 hover:bg-ink/5'}`}
          >
            {t.label}
            {counts[t.id] > 0 && (
              <span className={`rounded-full px-1.5 text-[11px] font-bold ${tab === t.id ? 'bg-white/25' : 'bg-alert text-white'}`}>{counts[t.id]}</span>
            )}
          </button>
        ))}
      </div>

      {notice && (
        <p role="status" className={`rounded-xl border px-3 py-2 text-sm ${notice.tone === 'ok' ? 'border-ok/30 bg-ok/10 text-ok' : 'border-bad/30 bg-bad/10 text-bad'}`}>
          {notice.text}
        </p>
      )}

      {!inbox && tab !== 'rejoindre' && <p className="flex items-center gap-2 text-sm text-ink/60"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Chargement…</p>}

      {tab === 'traiter' && guardian.length > 0 && (
        <section className="space-y-2" aria-label="Accords parentaux">
          <h2 className="text-sm font-semibold text-ink">Accord de représentant légal</h2>
          <ul className="space-y-2">
            {guardian.map((g) => (
              <li key={g.id} className="card space-y-3">
                <p className="text-sm text-ink"><b>{g.child ?? 'Ton enfant'}</b> demande à rejoindre <b>{g.scope_name}</b>.</p>
                <p className="text-xs text-ink/60">Le responsable ne pourra l’accepter qu’après ton accord. Son profil reste privé (mineur).</p>
                <div className="flex gap-2">
                  <button disabled={busy !== null} onClick={() => void act(g.id, () => guardianDecide(g.id, true), 'Accord donné : le responsable peut maintenant valider.')} className="btn-primary min-h-[44px] flex-1 py-2">
                    <Check className="h-4 w-4" aria-hidden /> Je donne mon accord
                  </button>
                  <button disabled={busy !== null} onClick={() => void act(g.id + 'n', () => guardianDecide(g.id, false), 'Demande refusée.')} className="btn-ghost min-h-[44px] flex-1 py-2">Refuser</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {inbox && tab === 'traiter' && (
        inbox.to_review.length === 0 ? (guardian.length > 0 ? null : (
          <Empty icon={Inbox} title="Rien à valider" text="Les demandes pour rejoindre tes équipes, ton club ou tes compétitions apparaîtront ici." />
        )) : (
          <ul className="space-y-3">
            {inbox.to_review.map((r) => (
              <li key={r.id} className="card sm-enter space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{r.requester.name ?? 'Joueur sans nom'}</p>
                    <p className="text-sm text-ink/65">
                      {[r.requester.position, r.requester.city, r.requester.referee_level && `Arbitre ${r.requester.referee_level}`].filter(Boolean).join(' · ') || 'Profil à compléter'}
                      {r.requester.minor && <span className="ml-2 rounded-full bg-warn/15 px-2 py-0.5 text-xs text-warn">Mineur · accord parental requis</span>}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-ink/50">{when(r.created_at)}</span>
                </div>
                <p className="text-sm text-ink/80">
                  <span className="text-ink/55">{JOIN_KIND_LABEL[r.kind]} · </span>
                  {r.team_name ? `${r.team_name} → ${r.scope_name}` : r.scope_name}
                </p>
                {r.message && <p className="rounded-lg bg-ink/5 px-3 py-2 text-sm text-ink/80">« {r.message} »</p>}
                <div className="flex gap-2">
                  <button disabled={busy !== null} onClick={() => void act(r.id, () => decideJoinRequest(r.id, true), 'Demande acceptée.')} className="btn-primary min-h-[44px] flex-1 py-2">
                    {busy === r.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />} Accepter
                  </button>
                  <button disabled={busy !== null} onClick={() => void act(r.id + 'n', () => decideJoinRequest(r.id, false), 'Demande refusée.')} className="btn-ghost min-h-[44px] flex-1 py-2">
                    <X className="h-4 w-4" aria-hidden /> Refuser
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )
      )}

      {inbox && tab === 'invitations' && (
        inbox.invitations.length === 0 ? (
          <Empty icon={Send} title="Aucune invitation" text="Quand un responsable d’équipe, un club ou un organisateur t’invite, tu réponds ici." />
        ) : (
          <ul className="space-y-3">
            {inbox.invitations.map((i) => (
              <li key={i.id} className="card sm-enter space-y-3">
                <div>
                  <p className="font-semibold text-ink">{i.scope_name ?? 'Invitation'}</p>
                  <p className="text-sm text-ink/65">
                    {i.kind === 'competition_referee' ? 'Arbitrer cette compétition' : i.kind === 'org' ? 'Rejoindre ce club' : 'Rejoindre cette équipe'}
                    {i.invited_by && ` · invité par ${i.invited_by}`}
                  </p>
                </div>
                {i.message && <p className="rounded-lg bg-ink/5 px-3 py-2 text-sm text-ink/80">« {i.message} »</p>}
                <div className="flex gap-2">
                  <button disabled={busy !== null} onClick={() => void act(i.id, () => respondInvitation(i.id, true), 'Bienvenue ! Tu fais maintenant partie de l’espace.')} className="btn-primary min-h-[44px] flex-1 py-2">
                    <Check className="h-4 w-4" aria-hidden /> Accepter
                  </button>
                  <button disabled={busy !== null} onClick={() => void act(i.id + 'n', () => respondInvitation(i.id, false), 'Invitation refusée.')} className="btn-ghost min-h-[44px] flex-1 py-2">
                    Refuser
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )
      )}

      {inbox && tab === 'mes-demandes' && (
        inbox.my_requests.length === 0 ? (
          <Empty icon={Users} title="Aucune demande envoyée" text="Cherche ton équipe dans l’onglet « Rejoindre » ou saisis le code que ton coach t’a donné." />
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
            {inbox.my_requests.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-ink">{r.scope_name}</p>
                  <p className="text-xs text-ink/55">{JOIN_KIND_LABEL[r.kind]} · {when(r.created_at)}{r.reason ? ` · ${r.reason}` : ''}</p>
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  r.status === 'accepted' ? 'bg-ok/15 text-ok' : r.status === 'declined' ? 'bg-bad/15 text-bad' : r.status === 'pending' ? 'bg-warn/15 text-warn' : 'bg-ink/10 text-ink/60'
                }`}>{REQUEST_STATUS_LABEL[r.status]}</span>
                {r.status === 'pending' && (
                  <button disabled={busy !== null} onClick={() => void act(r.id, () => cancelJoinRequest(r.id), 'Demande annulée.')} className="shrink-0 rounded-lg px-2 py-1.5 text-xs text-ink/60 underline-offset-2 hover:underline">
                    Annuler
                  </button>
                )}
              </li>
            ))}
          </ul>
        )
      )}

      {tab === 'contacts' && (
        contacts.received.length === 0 && contacts.sent.length === 0 ? (
          <Empty icon={Send} title="Aucune demande de contact" text="Si tu ouvres ton profil aux recruteurs (Profil), leurs demandes arrivent ici. Ton numéro n’est partagé que si tu acceptes." />
        ) : (
          <div className="space-y-4">
            {contacts.received.length > 0 && (
              <ul className="space-y-2" aria-label="Demandes reçues">
                {contacts.received.map((c) => (
                  <li key={c.id} className="card space-y-2">
                    <p className="text-sm font-semibold text-ink">{c.recruiter ?? 'Recruteur'}{c.recruiter_city ? ` · ${c.recruiter_city}` : ''}</p>
                    <p className="rounded-lg bg-ink/5 px-3 py-2 text-sm text-ink/80">« {c.message} »</p>
                    {c.status === 'pending' ? (
                      <div className="flex gap-2">
                        <button disabled={busy !== null} onClick={() => void act(c.id, () => respondContact(c.id, true), 'Contact accepté : le recruteur voit maintenant ton numéro.')} className="btn-primary min-h-[44px] flex-1 py-2">Partager mon numéro</button>
                        <button disabled={busy !== null} onClick={() => void act(c.id + 'n', () => respondContact(c.id, false), 'Demande refusée.')} className="btn-ghost min-h-[44px] flex-1 py-2">Refuser</button>
                      </div>
                    ) : <p className="text-xs text-ink/55">{c.status === 'accepted' ? 'Numéro partagé' : 'Refusée'}</p>}
                  </li>
                ))}
              </ul>
            )}
            {contacts.sent.length > 0 && (
              <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card" aria-label="Demandes envoyées">
                {contacts.sent.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-ink">{c.player ?? 'Joueur'}</span>
                      <span className="text-xs text-ink/55">{when(c.created_at)}</span>
                    </span>
                    {c.status === 'accepted' && c.phone ? (
                      <a href={`https://wa.me/${c.phone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer" className="btn-ghost min-h-[40px] px-3 py-1.5 text-sm">WhatsApp</a>
                    ) : (
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${c.status === 'declined' ? 'bg-bad/15 text-bad' : 'bg-warn/15 text-warn'}`}>{c.status === 'declined' ? 'Refusée' : 'En attente'}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      )}

      {tab === 'rejoindre' && session && <JoinPanel profileId={session.user.id} onDone={(t) => { setNotice({ tone: 'ok', text: t }); void load() }} />}
    </div>
  )
}

/** Rejoindre : par code d'équipe (le plus simple), ou recherche dans l'annuaire. */
function JoinPanel({ profileId, onDone }: { profileId: string; onDone: (text: string) => void }) {
  const [code, setCode] = useState('')
  const [codeErr, setCodeErr] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<'teams' | 'competitions'>('teams')
  const [teams, setTeams] = useState<DirectoryTeam[] | null>(null)
  const [comps, setComps] = useState<DirectoryCompetition[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [rowErr, setRowErr] = useState<Record<string, string>>({})
  const [sent, setSent] = useState<Record<string, boolean>>({})
  const [myTeams, setMyTeams] = useState<{ id: string; name: string }[]>([])
  const [pick, setPick] = useState<Record<string, string>>({})

  useEffect(() => { void listMyTeams(profileId).then(setMyTeams) }, [profileId])

  /** Demande à l'organisateur : inscrire une de mes équipes, ou arbitrer. */
  async function askComp(compId: string, kind: 'competition_team' | 'competition_referee') {
    setBusy(compId)
    const teamId = kind === 'competition_team' ? (pick[compId] ?? myTeams[0]?.id) : undefined
    const err = await requestJoin(kind, compId, undefined, teamId)
    setBusy(null)
    if (err) setRowErr((m) => ({ ...m, [compId]: err }))
    else setSent((m) => ({ ...m, [compId]: true }))
  }

  // Recherche différée (300 ms) pour ménager la connexion.
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (scope === 'teams') void searchTeams(query).then(setTeams)
      else void searchCompetitions(query).then(setComps)
    }, 300)
    return () => window.clearTimeout(t)
  }, [query, scope])

  async function submitCode(e: React.FormEvent) {
    e.preventDefault()
    if (code.trim().length < 6) { setCodeErr('Le code d’équipe fait 6 caractères.'); return }
    setSending(true)
    const { teamName, error } = await requestJoinByCode(code)
    setSending(false)
    if (error) { setCodeErr(error); return }
    setCode('')
    setCodeErr(null)
    onDone(`Demande envoyée à ${teamName ?? 'l’équipe'}. Le responsable va la valider.`)
  }

  async function ask(team: DirectoryTeam) {
    setBusy(team.id)
    const err = await requestJoin('team', team.id)
    setBusy(null)
    if (err) setRowErr((m) => ({ ...m, [team.id]: err }))
    else setSent((m) => ({ ...m, [team.id]: true }))
  }

  async function toggleFollow(team: DirectoryTeam) {
    const next = !team.follows
    setTeams((list) => list?.map((t) => (t.id === team.id ? { ...t, follows: next } : t)) ?? null)
    const err = await followTeam(profileId, team.id, next)
    if (err) setTeams((list) => list?.map((t) => (t.id === team.id ? { ...t, follows: !next } : t)) ?? null)
  }

  return (
    <div className="space-y-5">
      <form onSubmit={(e) => void submitCode(e)} className="card space-y-3" noValidate>
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-pitch" aria-hidden />
          <h2 className="font-semibold text-ink">J’ai un code d’équipe</h2>
        </div>
        <div className="flex gap-2">
          <label htmlFor="team-code" className="sr-only">Code d’équipe</label>
          <input
            id="team-code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
            autoCapitalize="characters"
            autoComplete="off"
            inputMode="text"
            placeholder="Ex. 4FK9QZ"
            aria-invalid={Boolean(codeErr)}
            aria-describedby={codeErr ? 'team-code-err' : 'team-code-help'}
            className="input flex-1 font-mono text-lg tracking-[0.3em] placeholder:font-sans placeholder:text-base placeholder:tracking-normal"
          />
          <button type="submit" disabled={sending} className="btn-primary min-h-[48px] px-4">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : 'Envoyer'}
          </button>
        </div>
        {codeErr
          ? <p id="team-code-err" className="text-sm text-bad">{codeErr}</p>
          : <p id="team-code-help" className="text-xs text-ink/55">Ton coach ou responsable le trouve dans la page de son équipe.</p>}
      </form>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-ink">Chercher dans l’annuaire</h2>
          <div className="flex rounded-lg border border-line bg-card p-0.5 text-sm" role="radiogroup" aria-label="Type de recherche">
            {([['teams', 'Équipes'], ['competitions', 'Compétitions']] as const).map(([id, label]) => (
              <button key={id} role="radio" aria-checked={scope === id} onClick={() => setScope(id)}
                className={`min-h-[36px] rounded-md px-3 ${scope === id ? 'bg-ink/10 font-medium text-ink' : 'text-ink/60'}`}>{label}</button>
            ))}
          </div>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/45" aria-hidden />
          <label htmlFor="dir-q" className="sr-only">Nom, club ou ville</label>
          <input id="dir-q" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nom, club ou ville" className="input pl-10" />
        </div>

        {scope === 'teams' && (
          teams === null ? <p className="text-sm text-ink/55">Recherche…</p> :
          teams.length === 0 ? <p className="text-sm text-ink/60">Aucune équipe publique ne correspond. Demande le code à ton responsable.</p> : (
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
              {teams.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-ink">{t.name}</p>
                    <p className="text-xs text-ink/55">{[t.club, t.city, `${t.members} membre${t.members > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}</p>
                    {rowErr[t.id] && <p className="mt-1 text-xs text-bad">{rowErr[t.id]}</p>}
                  </div>
                  <button onClick={() => void toggleFollow(t)} aria-pressed={t.follows} aria-label={t.follows ? `Ne plus suivre ${t.name}` : `Suivre ${t.name}`}
                    className={`inline-flex h-10 w-10 items-center justify-center rounded-full border ${t.follows ? 'border-alert/40 bg-alert/10 text-alert' : 'border-line text-ink/55 hover:text-ink'}`}>
                    <Heart className="h-4 w-4" fill={t.follows ? 'currentColor' : 'none'} aria-hidden />
                  </button>
                  {t.is_member ? (
                    <span className="rounded-full bg-ok/15 px-2.5 py-1 text-xs font-medium text-ok">Membre</span>
                  ) : sent[t.id] ? (
                    <span className="rounded-full bg-warn/15 px-2.5 py-1 text-xs font-medium text-warn">Demande envoyée</span>
                  ) : (
                    <button disabled={busy === t.id} onClick={() => void ask(t)} className="btn-ghost min-h-[40px] px-3 py-1.5 text-sm">
                      {busy === t.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : 'Demander à rejoindre'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )
        )}

        {scope === 'competitions' && (
          comps === null ? <p className="text-sm text-ink/55">Recherche…</p> :
          comps.length === 0 ? <p className="text-sm text-ink/60">Aucune compétition publique ne correspond.</p> : (
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
              {comps.map((c) => (
                <li key={c.id} className="space-y-2 px-4 py-3">
                  <div className="flex items-center gap-3">
                    <Trophy className="h-5 w-5 shrink-0 text-teranga" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-ink">{c.name}</p>
                      <p className="text-xs text-ink/55">{[c.organizer, c.season, `${c.teams} équipe${c.teams > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}</p>
                    </div>
                  </div>
                  {sent[c.id] ? (
                    <p className="text-xs font-medium text-warn">Demande envoyée à l’organisateur.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {myTeams.length > 0 && (
                        <>
                          <label htmlFor={`t-${c.id}`} className="sr-only">Équipe à inscrire</label>
                          <select id={`t-${c.id}`} value={pick[c.id] ?? myTeams[0].id} onChange={(e) => setPick((m) => ({ ...m, [c.id]: e.target.value }))}
                            className="input min-h-[40px] w-auto flex-1 py-1.5 text-sm">
                            {myTeams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                          </select>
                          <button disabled={busy === c.id} onClick={() => void askComp(c.id, 'competition_team')} className="btn-ghost min-h-[40px] px-3 py-1.5 text-sm">Inscrire mon équipe</button>
                        </>
                      )}
                      <button disabled={busy === c.id} onClick={() => void askComp(c.id, 'competition_referee')} className="min-h-[40px] rounded-xl px-3 text-sm text-ink/70 hover:bg-ink/5">Proposer d’arbitrer</button>
                    </div>
                  )}
                  {rowErr[c.id] && <p className="text-xs text-bad">{rowErr[c.id]}</p>}
                </li>
              ))}
            </ul>
          )
        )}
      </section>
    </div>
  )
}
