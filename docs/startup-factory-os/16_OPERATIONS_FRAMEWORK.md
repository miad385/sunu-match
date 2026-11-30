# MODULE 16 — OPERATIONS FRAMEWORK
### Operating model, SOP, automatisations et gouvernance interne
**Version :** 1.0 · **Dépend de :** `01`, `17`, `19` · **Phase :** P4, P7 · **Cabinet :** Operations

---

## 1. Objectif

Faire tourner l'entreprise de façon **fluide, répétable et scalable** : modèle opérationnel clair, procédures documentées (SOP), tâches automatisées et gouvernance qui aligne décisions et exécution.

## 2. Contexte et hypothèses

- 🟡 En early stage : le minimum de process pour ne pas casser ; au scaling : industrialisation.
- ✅ Principe : **documenter → standardiser → automatiser** (dans cet ordre). On n'automatise pas un process qu'on ne maîtrise pas.

## 3. Operating model

- **Chaîne de valeur** : les processus cœur de l'entreprise (de la demande à la livraison).
- **Rôles & responsabilités** : qui fait quoi (RACI), interfaces entre équipes.
- **Rituels** : cadence de réunions utiles (daily/weekly/monthly), objectifs (OKR).
- **Système de décision** : qui décide quoi, à quel niveau (éviter les goulots).

## 4. SOP (Standard Operating Procedures)

Gabarit d'une SOP : `Objet · Déclencheur · Étapes numérotées · Responsable · Outils · Résultat attendu · Cas d'erreur · Contrôle qualité`. Prioriser les process : fréquents, à risque, ou dépendants d'une personne (bus factor). Ranger dans un système documentaire unique (§6).

## 5. Automatisation

- **Cibles** : tâches répétitives, à faible valeur ajoutée, ssource d'erreurs.
- **Approche** : cartographier → simplifier → automatiser (workflows, intégrations, scripts).
- **Garde-fous** : garder un contrôle humain sur les étapes critiques ; documenter l'automatisation.
- **ROI** : automatiser d'abord ce qui fait gagner le plus de temps/fiabilité.

## 6. Système documentaire & connaissance

Base de connaissance unique (source de vérité) : SOP, politiques, décisions (ADR `10`), onboarding (`17`). Principes : trouvable, à jour, versionné, avec un propriétaire par document. Une info introuvable = une info perdue.

## 7. Gouvernance interne

- **OKR** : objectifs trimestriels mesurables, cascadés et alignés.
- **Cadence de pilotage** : revue hebdo (exécution), mensuelle (KPI `19`), trimestrielle (stratégie, gates `01`).
- **Prise de décision** : matrice de délégation ; décisions réversibles = rapides, irréversibles = plus prudentes.
- **Fournisseurs & outils** : inventaire, coûts, contrats (`07`), dépendances (`21`).

## 8. Livrables du module

1. Description de l'operating model + RACI · 2. Bibliothèque de SOP prioritaires · 3. Plan d'automatisation (cibles, ROI) · 4. Système documentaire structuré · 5. Cadre de gouvernance (OKR, rituels, délégation) · 6. Inventaire outils/fournisseurs.

## 9. Checklist de validation (contribue à G4/G7)

- [ ] Processus cœur cartographiés avec responsables (RACI).
- [ ] SOP pour les process critiques/fréquents.
- [ ] Automatisations identifiées et priorisées par ROI.
- [ ] Base de connaissance unique, à jour, avec propriétaires.
- [ ] OKR + cadence de rituels en place.
- [ ] Matrice de délégation des décisions.

## 10. Risques et points de vigilance

- 🟡 **Bureaucratie prématurée** : trop de process tue la vitesse en early stage.
- 🟡 **Process fantômes** : SOP écrites mais non suivies → les rendre utiles et vivantes.
- 🟡 **Dépendance à une personne** : documenter pour réduire le bus factor.
- 🟡 **Automatiser le chaos** : standardiser avant d'automatiser.

## 11. Prochaines étapes

1. Aligner l'org et les talents avec `17_HR_AND_ORGANIZATION`.
2. Brancher les OKR sur les KPI de `19`.
3. Sur projet réel : `/sop` pour produire les procédures prioritaires.
