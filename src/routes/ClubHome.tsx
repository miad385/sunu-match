/**
 * Dirigeant de club (/club) : toutes les équipes du club (effectif, activité 30 jours,
 * dernier match) et l'abonnement du club, prix HT. Pas de paiement en ligne pendant l'alpha.
 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Building2, CreditCard, Plus, Users } from 'lucide-react'
import { useApp } from '../store'
import { usePageTitle } from '../hooks/usePageTitle'
import { supportUrl } from '../lib/support'
import { PLANS, formatAmount } from '../landing/pricing'
import { clubSubscription, clubTeams, myClubs, planOf, type ClubOrg, type ClubSubscription, type ClubTeam } from '../services/spacesService'
import { InviteForm } from '../components/ecosystem/InviteForm'

const PLAN_LABEL: Record<string, string> = { decouverte: 'Découverte', pass: 'Pass match', equipe: 'Équipe', club: 'Club', ligue: 'Ligue' }
const STATUS_LABEL: Record<string, string> = { active: 'Actif', past_due: 'Paiement en retard', cancelled: 'Résilié' }

export default function ClubHome() {
  usePageTitle('Mon club')
  const { session } = useApp()
  const uid = session?.user.id
  const [clubs, setClubs] = useState<ClubOrg[] | null>(null)
  const [orgId, setOrgId] = useState<string | null>(null)
  const [teams, setTeams] = useState<ClubTeam[] | null>(null)
  const [sub, setSub] = useState<ClubSubscription | null | undefined>(undefined)

  useEffect(() => {
    if (!uid) return
    void myClubs(uid).then((c) => { setClubs(c); setOrgId((cur) => cur ?? c[0]?.id ?? null) })
  }, [uid])

  useEffect(() => {
    if (!orgId) return
    setTeams(null)
    setSub(undefined)
    void clubTeams(orgId).then(setTeams)
    void clubSubscription(orgId).then(setSub)
  }, [orgId])

  if (clubs && !clubs.length) {
    return (
      <div className="card flex flex-col items-center gap-3 py-10 text-center">
        <Building2 className="h-8 w-8 text-pitch" aria-hidden />
        <p className="font-semibold text-ink">Aucun club à diriger pour l’instant</p>
        <p className="max-w-sm text-sm text-ink/65">Crée ton club, puis ajoute ses équipes : seniors, jeunes, féminines.</p>
        <Link to="/espaces" className="btn-primary min-h-[48px]"><Plus className="h-4 w-4" aria-hidden /> Créer mon club</Link>
      </div>
    )
  }

  const club = clubs?.find((c) => c.id === orgId)
  const planId = planOf(sub?.plan)
  const plan = PLANS.find((p) => p.id === planId)
  const help = supportUrl(`abonnement du club ${club?.name ?? ''}`)
  const totalMembers = teams?.reduce((s, t) => s + t.members, 0) ?? 0
  const totalMatches = teams?.reduce((s, t) => s + t.matches30, 0) ?? 0

  return (
    <div className="space-y-7">
      <header className="sm-enter flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-pitch">Dirigeant de club</p>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">{club?.name ?? 'Mon club'}</h1>
          {club?.city && <p className="text-sm text-ink/60">{club.city}</p>}
        </div>
        {clubs && clubs.length > 1 && (
          <>
            <label htmlFor="club" className="sr-only">Club</label>
            <select id="club" value={orgId ?? ''} onChange={(e) => setOrgId(e.target.value)} className="input w-auto">
              {clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </>
        )}
      </header>

      <dl className="sm-enter grid grid-cols-3 gap-3">
        {[['Équipes', teams?.length ?? '…'], ['Licenciés', teams ? totalMembers : '…'], ['Matchs (30 j)', teams ? totalMatches : '…']].map(([k, v]) => (
          <div key={k} className="card">
            <dt className="text-xs text-ink/60">{k}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-ink">{v}</dd>
          </div>
        ))}
      </dl>

      <section className="sm-enter space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink">Équipes du club</h2>
          <Link to="/espaces" className="text-sm text-pitch">Ajouter une équipe</Link>
        </div>
        {teams === null ? <div className="h-32 animate-pulse rounded-2xl bg-ink/5" aria-hidden /> : teams.length === 0 ? (
          <p className="card text-sm text-ink/65">Aucune équipe : ajoute-en une depuis « Équipes et compétitions ».</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {teams.map((t) => (
              <li key={t.id} className="card flex items-center gap-3">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-pitch/10 text-pitch"><Users className="h-5 w-5" aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-ink">{t.name}</span>
                  <span className="block text-xs text-ink/60">
                    {t.members} membre{t.members > 1 ? 's' : ''} · {t.matches30} match{t.matches30 > 1 ? 's' : ''} sur 30 j
                    {t.lastMatch ? ` · dernier le ${new Date(t.lastMatch).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}` : ''}
                  </span>
                </span>
                {t.matches30 === 0 && <span className="rounded-full bg-warn/15 px-2 py-0.5 text-[11px] font-semibold text-warn">Inactive</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {orgId && <InviteForm kind="org" targetId={orgId} title="Inviter un dirigeant, un coach ou un membre" />}

      <section className="sm-enter space-y-3" aria-labelledby="abo">
        <h2 id="abo" className="text-base font-semibold text-ink">Abonnement</h2>
        <div className="card flex flex-wrap items-center gap-4">
          <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teranga/15 text-teranga"><CreditCard className="h-5 w-5" aria-hidden /></span>
          <div className="min-w-0 flex-1">
            {sub === undefined ? <p className="text-sm text-ink/55">Chargement…</p> : (
              <>
                <p className="font-semibold text-ink">
                  Offre {PLAN_LABEL[planId]}
                  {sub && <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${sub.status === 'active' ? 'bg-ok/15 text-ok' : 'bg-warn/15 text-warn'}`}>{STATUS_LABEL[sub.status] ?? sub.status}</span>}
                </p>
                <p className="text-sm text-ink/65">
                  {plan && plan.price.africa > 0 ? `${formatAmount(plan.price.africa, 'africa', 'fr')} HT par mois` : 'Gratuite'}
                  {sub?.renews_at ? ` · renouvellement le ${new Date(sub.renews_at).toLocaleDateString('fr-FR')}` : ''}
                  {sub?.seats && sub.seats > 1 ? ` · ${sub.seats} places` : ''}
                </p>
                {planId !== 'club' && <p className="mt-1 text-xs text-ink/55">L’offre Club ({formatAmount(PLANS.find((p) => p.id === 'club')!.price.africa, 'africa', 'fr')} HT par mois) couvre toutes les équipes du club.</p>}
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/tarifs" className="btn-ghost min-h-[44px] px-4 text-sm">Voir les offres</Link>
            {help && <a href={help} target="_blank" rel="noreferrer" className="btn-primary min-h-[44px] px-4 text-sm">Changer d’offre</a>}
          </div>
        </div>
        <p className="text-xs text-ink/55">Pendant l’alpha, les changements d’offre se font avec l’équipe SUNU MATCH. Tous les prix sont hors taxes.</p>
      </section>
    </div>
  )
}
