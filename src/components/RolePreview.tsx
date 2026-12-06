import { useMemo, useState } from 'react'

export interface PreviewCustomRole {
  slug: string
  label: string
  scope: string
  base_role: string | null
  permissions: string[]
  description: string | null
}

const SCOPE_LABEL: Record<string, string> = {
  platform: 'Plateforme',
  org: 'Organisation / Club',
  competition: 'Compétition',
  team: 'Équipe',
  match: 'Match',
}

const profiles: Record<string, { label: string; title: string; options: string[]; actions: string[]; planned?: boolean }> = {
  joueur: { label: 'Joueur', title: 'Mes matchs', options: ['Matchs', 'Mes actions'], actions: ['Consulter le rapport du match', 'Retrouver une séquence à revoir'] },
  equipe: { label: 'Coach / club', title: 'Mon équipe', options: ['Matchs', 'Effectif', 'Analyse'], actions: ['Préparer la composition', 'Revoir le positionnement de l’équipe'] },
  terrain: { label: 'Cadreur', title: 'Filmer un match', options: ['Configuration', 'Captation', 'Envoi'], actions: ['Configurer le terrain et le cadrage', 'Mettre en pause et conserver la prise'] },
  ligue: { label: 'Organisateur', title: 'Ma compétition', options: ['Rencontres', 'Équipes', 'Invitations'], actions: ['Préparer une rencontre', 'Inviter un responsable terrain'] },
  arbitre: { label: 'Arbitre', title: 'Revue d’arbitrage', options: ['Séquences', 'Notes'], actions: ['Revoir une séquence horodatée', 'Préparer une observation de formation'], planned: true },
  recrutement: { label: 'Recruteur', title: 'Observation de joueurs', options: ['Vidéo', 'Fiche d’observation'], actions: ['Revoir le joueur en plan large', 'Comparer avec une caméra de suivi'], planned: true },
  supporter: { label: 'Supporter', title: 'Temps forts du club', options: ['Clips', 'Matchs'], actions: ['Voir un temps fort autorisé', 'Ouvrir les rencontres du club'], planned: true },
}

/** Présente les parcours avec un match fictif, y compris les rôles personnalisés. */
export default function RolePreview({ customRoles = [] }: { customRoles?: PreviewCustomRole[] }) {
  const [role, setRole] = useState<string>('joueur')
  const [tab, setTab] = useState(0)
  const [message, setMessage] = useState('')

  const allProfiles = useMemo(() => {
    const map: Record<string, { label: string; title: string; options: string[]; actions: string[]; planned?: boolean }> = { ...profiles }
    for (const r of customRoles) {
      if (map[`custom:${r.slug}`]) continue
      const scopeName = SCOPE_LABEL[r.scope] ?? r.scope
      const perms = r.permissions.length ? r.permissions : ['lecture']
      map[`custom:${r.slug}`] = {
        label: `${r.label} (${scopeName})`,
        title: `${r.label} · ${scopeName}`,
        options: perms.slice(0, 4),
        actions: perms.map((p) => `Tester la permission « ${p} »`),
      }
    }
    return map
  }, [customRoles])

  const profile = allProfiles[role] ?? profiles.joueur
  const planned = Boolean(profile.planned)

  return (
    <section className="space-y-4" aria-labelledby="preview-title">
      <div>
        <h2 id="preview-title" className="text-xl font-bold">Aperçu des rôles</h2>
        <p className="mt-1 text-sm text-white/70">Teste la navigation sur un match fictif. Le compte connecté conserve ses droits.</p>
      </div>
      <label className="label max-w-sm">Rôle à afficher
        <select className="input mt-1" value={role} onChange={(event) => {
          setRole(event.target.value)
          setTab(0)
          setMessage('')
        }}>
          {Object.entries(allProfiles).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
        </select>
      </label>
      <div className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold">{profile.title}</h3>
          {planned && <p className="text-sm text-amber-200">Parcours prévu après l’Alpha</p>}
        </div>
        <nav aria-label="Navigation de démonstration" className="flex flex-wrap gap-2">
          {profile.options.map((option, index) => (
            <button type="button" key={option}
              className={index === tab ? 'btn-primary' : 'btn-ghost'} aria-pressed={index === tab}
              onClick={() => { setTab(index); setMessage('') }}>{option}</button>
          ))}
        </nav>
        <div className="rounded-lg border border-line p-4">
          <h4 className="font-semibold">{profile.options[tab] ?? profile.options[0]}</h4>
          <p className="my-2 text-sm text-white/70">Rencontre de démonstration · Équipe A – Équipe B</p>
          <button type="button" className="btn-ghost" onClick={() => setMessage(planned
            ? 'Aperçu du parcours futur. L’action reste en démonstration.'
            : 'Action de démonstration effectuée sur le match fictif.')}>
            {profile.actions[tab % profile.actions.length]}
          </button>
          {message && <p role="status" className="mt-2 text-sm text-white/75">{message}</p>}
        </div>
      </div>
    </section>
  )
}
