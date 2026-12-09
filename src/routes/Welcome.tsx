import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useApp } from '../store'
import {
  PERSONAS, cleanPersonas, nextActions, personasOf, profileSections, recommendPlan, type Persona,
} from '../lib/onboarding'
import {
  PLAYER_POSITIONS, REFEREE_LEVEL_OPTIONS, fetchMyProfile, isMinorBirthYear, saveMyProfile,
  type MyProfile, type PreferredFoot, type RefereeLevel,
} from '../services/profileService'
import { PLANS, formatAmount, planAmount } from '../landing/pricing'
import { PersonaIcon } from '../components/ui/PersonaIcon'

const STEPS = ['Bienvenue', 'Tes rôles', 'Ton profil', 'C’est prêt'] as const
const PLAN_NAMES: Record<string, string> = {
  decouverte: 'Découverte', pass: 'Pass Match', equipe: 'Équipe', club: 'Club', ligue: 'Ligue / Fédération',
}

/**
 * Inscription guidée en 4 étapes (premiers clients Alpha) : nom et ville, rôles
 * cumulables, champs utiles selon les rôles (joueur, arbitre, équipe, compétition),
 * puis offre recommandée et premières actions. « Plus tard » est toujours possible.
 */
export default function Welcome() {
  const session = useApp((s) => s.session)
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const editing = params.get('modifier') === '1'
  const [step, setStep] = useState(0)
  const [profile, setProfile] = useState<MyProfile | null>(null)
  const [personas, setPersonas] = useState<Persona[]>(() => personasOf(session))
  const [teamName, setTeamName] = useState('')
  const [compName, setCompName] = useState('')
  const [birthText, setBirthText] = useState('')
  const [birthLocked, setBirthLocked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<string[]>([])
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (!session) return
    void fetchMyProfile(session.user.id).then((p) => {
      const googleName = String(session.user.user_metadata?.full_name ?? session.user.user_metadata?.name ?? '')
      if (p?.birth_year) { setBirthText(String(p.birth_year)); setBirthLocked(true) }
      setProfile(p ?? {
        id: session.user.id, display_name: googleName, handle: null, city: null, country: 'SN', birth_year: null,
        position: null, preferred_foot: null, preferred_shirt_number: null, bio: null, recruiter_opt_in: false,
        is_referee: false, referee_level: null,
      })
    })
  }, [session])

  // Le focus suit l'étape : un lecteur d'écran annonce le nouveau titre.
  useEffect(() => { heading.current?.focus() }, [step])

  const sections = useMemo(() => profileSections(personas), [personas])
  const plan = recommendPlan(personas)
  const actions = nextActions(personas)
  const minor = isMinorBirthYear(profile?.birth_year)

  if (!session) return null
  if (!profile) return <p className="text-ink/70">Chargement…</p>

  const set = <K extends keyof MyProfile>(key: K, value: MyProfile[K]) => setProfile({ ...profile, [key]: value })
  const toggle = (p: Persona) => setPersonas((cur) => cleanPersonas(cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]))

  const canNext = step === 0 ? profile.display_name.trim().length >= 2
    : step === 1 ? personas.length > 0
      : true

  const finishMeta = async (skipped: boolean) => {
    const { error: e } = await supabase.auth.updateUser({
      data: { personas, onboarded_at: new Date().toISOString(), onboarding_skipped: skipped },
    })
    return e?.message ?? null
  }

  const saveAndFinish = async () => {
    setBusy(true)
    setError(null)
    const saved = await saveMyProfile({
      ...profile,
      is_referee: personas.includes('referee') || profile.is_referee,
      referee_level: personas.includes('referee') ? (profile.referee_level ?? 'amateur') : profile.referee_level,
    })
    if (saved.error) { setBusy(false); setError(saved.error); return }
    const done: string[] = []
    if (sections.includes('team') && teamName.trim().length >= 2) {
      const { error: e } = await supabase.rpc('create_space', { p_kind: 'team', p_name: teamName.trim(), p_subkind: 'fixed' })
      if (e) { setBusy(false); setError(`Équipe non créée : ${e.message}`); return }
      done.push(`Équipe « ${teamName.trim()} » créée`)
    }
    if (sections.includes('competition') && compName.trim().length >= 2) {
      const { error: e } = await supabase.rpc('create_space', { p_kind: 'competition', p_name: compName.trim(), p_subkind: 'tournament' })
      if (e) { setBusy(false); setError(`Compétition non créée : ${e.message}`); return }
      done.push(`Compétition « ${compName.trim()} » créée`)
    }
    const metaErr = await finishMeta(false)
    setBusy(false)
    if (metaErr) { setError(metaErr); return }
    setCreated(done)
    setStep(3)
  }

  const skip = async () => {
    setBusy(true)
    const e = await finishMeta(true)
    setBusy(false)
    if (e) setError(e)
    else navigate('/', { replace: true })
  }

  const next = () => {
    if (!canNext) return
    if (step === 2) void saveAndFinish()
    else setStep(step + 1)
  }

  const priceLabel = (() => {
    const p = PLANS.find((x) => x.id === plan.plan)
    if (!p) return ''
    if (p.kind === 'free') return 'Gratuit'
    const amount = formatAmount(planAmount(p, 'africa', 'monthly'), 'africa', 'fr')
    return p.kind === 'quote' ? `Sur devis, à partir de ${amount} HT / mois`
      : p.kind === 'perMatch' ? `${amount} HT / match` : `${amount} HT / mois`
  })()

  return (
    <div className="mx-auto max-w-2xl space-y-6 py-4">
      {/* Progression */}
      <div>
        <div className="mb-2 flex items-center justify-between text-sm text-ink/70">
          <span>Étape {step + 1} sur {STEPS.length} · {STEPS[step]}</span>
          {step < 3 && !editing && (
            <button type="button" onClick={() => void skip()} disabled={busy}
              className="min-h-[44px] px-2 underline underline-offset-4 hover:text-ink">
              Plus tard
            </button>
          )}
        </div>
        <div className="flex gap-1.5" aria-hidden="true">
          {STEPS.map((s, i) => (
            <span key={s} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-pitch' : 'bg-white/15'}`} />
          ))}
        </div>
      </div>

      {step === 0 && (
        <section className="space-y-4">
          <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold outline-none">Bienvenue sur SUNU MATCH</h1>
          <p className="text-ink/80">En 1 minute, on prépare ton espace : tes rôles, ton profil, et ton premier match.</p>
          <label className="block">
            <span className="text-sm font-medium">Ton nom affiché</span>
            <input className="input mt-1 min-h-[44px]" value={profile.display_name} autoComplete="name"
              onChange={(e) => set('display_name', e.target.value)} placeholder="Ex. Moussa Diop" />
            {profile.display_name.trim().length < 2 && <span className="mt-1 block text-sm text-ink/70">2 caractères minimum.</span>}
          </label>
          <label className="block">
            <span className="text-sm font-medium">Ta ville <span className="text-ink/70">(facultatif)</span></span>
            <input className="input mt-1 min-h-[44px]" value={profile.city ?? ''} autoComplete="address-level2"
              onChange={(e) => set('city', e.target.value)} placeholder="Ex. Dakar, Pikine, Thiès" />
          </label>
        </section>
      )}

      {step === 1 && (
        <section className="space-y-4">
          <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold outline-none">Tu es…</h1>
          <p className="text-ink/80">Choisis un ou plusieurs rôles. Ils sont gratuits et modifiables à tout moment dans ton profil.</p>
          <div role="group" aria-label="Rôles" className="grid gap-2 sm:grid-cols-2">
            {PERSONAS.map((p) => {
              const on = personas.includes(p.id)
              return (
                <button key={p.id} type="button" aria-pressed={on} onClick={() => toggle(p.id)}
                  className={`flex min-h-[64px] items-center gap-3 rounded-xl border p-3 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pitch ${
                    on ? 'border-pitch bg-pitch/15' : 'border-line bg-card hover:border-pitch/60'
                  }`}>
                  <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${on ? 'bg-pitch text-white' : 'bg-night text-ink/80'}`}>
                    <PersonaIcon persona={p.id} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-ink">{p.label}</span>
                    <span className="block text-sm text-ink/70">{p.hint}</span>
                  </span>
                  <span aria-hidden="true" className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border text-sm ${on ? 'border-pitch bg-pitch text-white' : 'border-white/30'}`}>
                    {on ? '✓' : ''}
                  </span>
                </button>
              )
            })}
          </div>
          <p role="status" className="text-sm text-ink/70">
            {personas.length === 0 ? 'Choisis au moins un rôle pour continuer.' : `${personas.length} rôle${personas.length > 1 ? 's' : ''} choisi${personas.length > 1 ? 's' : ''}.`}
          </p>
        </section>
      )}

      {step === 2 && (
        <section className="space-y-5">
          <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold outline-none">Ton profil</h1>
          {sections.length === 0 && <p className="text-ink/80">Rien de plus à remplir pour tes rôles. Tu peux continuer.</p>}

          {sections.includes('player') && (
            <fieldset className="card space-y-3">
              <legend className="px-1 font-semibold">Joueur</legend>
              <label className="block">
                <span className="text-sm font-medium">Poste</span>
                <select className="input mt-1 min-h-[44px]" value={profile.position ?? ''} onChange={(e) => set('position', e.target.value || null)}>
                  <option value="">Je ne sais pas encore</option>
                  {PLAYER_POSITIONS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </label>
              <div role="group" aria-label="Pied fort" className="space-y-1">
                <span className="text-sm font-medium">Pied fort</span>
                <div className="flex gap-2">
                  {([['right', 'Droit'], ['left', 'Gauche'], ['both', 'Les deux']] as const).map(([v, l]) => (
                    <button key={v} type="button" aria-pressed={profile.preferred_foot === v}
                      onClick={() => set('preferred_foot', v as PreferredFoot)}
                      className={`min-h-[44px] flex-1 rounded-lg border text-sm ${profile.preferred_foot === v ? 'border-pitch bg-pitch/20 text-ink' : 'border-line text-ink/80'}`}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>
              <label className="block">
                <span className="text-sm font-medium">Année de naissance <span className="text-ink/70">(facultatif)</span></span>
                <input className="input mt-1 min-h-[44px]" inputMode="numeric" value={birthText}
                  readOnly={birthLocked}
                  onChange={(e) => {
                    const v = e.target.value.replace(/\D/g, '').slice(0, 4)
                    setBirthText(v)
                    set('birth_year', v.length === 4 ? Number(v) : null)
                  }}
                  placeholder="Ex. 2004" maxLength={4} />
                <span className="mt-1 block text-xs text-ink/65">
                  {birthLocked ? 'Déjà enregistrée : elle ne se modifie plus.' : 'Une fois enregistrée, elle ne se modifie plus.'}
                </span>
                {minor && <span className="mt-1 block text-sm text-teranga">Moins de 18 ans : ton profil reste privé et n’apparaît jamais dans l’annuaire recruteurs.</span>}
              </label>
            </fieldset>
          )}

          {sections.includes('referee') && (
            <fieldset className="card space-y-3">
              <legend className="px-1 font-semibold">Arbitre</legend>
              <label className="block">
                <span className="text-sm font-medium">Niveau</span>
                <select className="input mt-1 min-h-[44px]" value={profile.referee_level ?? 'amateur'}
                  onChange={(e) => set('referee_level', e.target.value as RefereeLevel)}>
                  {REFEREE_LEVEL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <p className="text-sm text-ink/70">Les organisateurs pourront t’inviter : tu saisiras fautes et cartons depuis ton téléphone.</p>
            </fieldset>
          )}

          {sections.includes('team') && (
            <fieldset className="card space-y-3">
              <legend className="px-1 font-semibold">Ton équipe</legend>
              <label className="block">
                <span className="text-sm font-medium">Nom de l’équipe <span className="text-ink/70">(facultatif)</span></span>
                <input className="input mt-1 min-h-[44px]" value={teamName} onChange={(e) => setTeamName(e.target.value)}
                  placeholder="Ex. ASC Jaraaf U17" />
              </label>
              <p className="text-sm text-ink/70">On la crée pour toi ; tu pourras inviter tes joueurs ensuite.</p>
            </fieldset>
          )}

          {sections.includes('competition') && (
            <fieldset className="card space-y-3">
              <legend className="px-1 font-semibold">Ta compétition</legend>
              <label className="block">
                <span className="text-sm font-medium">Nom du tournoi ou de la ligue <span className="text-ink/70">(facultatif)</span></span>
                <input className="input mt-1 min-h-[44px]" value={compName} onChange={(e) => setCompName(e.target.value)}
                  placeholder="Ex. Navétanes Pikine 2027" />
              </label>
              <p className="text-sm text-ink/70">Ensuite : inscris les équipes, le calendrier se génère tout seul.</p>
            </fieldset>
          )}
        </section>
      )}

      {step === 3 && (
        <section className="space-y-5">
          <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold outline-none">C’est prêt, {profile.display_name.split(' ')[0]} !</h1>
          {created.length > 0 && (
            <ul className="space-y-1 text-ok">{created.map((c) => <li key={c}>✓ {c}</li>)}</ul>
          )}
          <div className="card space-y-2 border-pitch/40">
            <p className="text-sm text-ink/70">Offre conseillée pour toi</p>
            <p className="text-xl font-bold">{PLAN_NAMES[plan.plan]} <span className="text-base font-semibold text-ink/80">· {priceLabel}</span></p>
            <p className="text-ink/80">{plan.why}</p>
            <p className="text-sm text-ink/70">Pendant l’alpha privée, aucun paiement n’est demandé. Tes rôles sont gratuits et cumulables.</p>
            <Link to="/tarifs" className="inline-flex min-h-[44px] items-center text-sm underline underline-offset-4">Voir toutes les offres</Link>
          </div>
          <div className="space-y-2">
            {actions.map((a) => (
              <Link key={a.to} to={a.to} className={`${a.primary ? 'btn-primary' : 'btn-ghost'} min-h-[48px] w-full`}>{a.label}</Link>
            ))}
          </div>
        </section>
      )}

      {error && <p role="alert" className="text-alert">{error}</p>}

      {step < 3 && (
        <div className="flex gap-3">
          {step > 0 && (
            <button type="button" className="btn-ghost min-h-[48px] flex-1" onClick={() => setStep(step - 1)} disabled={busy}>Retour</button>
          )}
          <button type="button" className="btn-primary min-h-[48px] flex-[2]" onClick={next} disabled={!canNext || busy}>
            {busy ? 'Enregistrement…' : step === 2 ? 'Terminer' : 'Continuer'}
          </button>
        </div>
      )}
    </div>
  )
}
