# MODULE 08 — PRODUCT FRAMEWORK
### Le bon produit pour le bon problème : discovery, PRD, roadmap, priorisation
**Version :** 1.0 · **Dépend de :** `00`→`04` · **Phase :** P1, P4 · **Cabinet :** Product Studio + UX Research Lab

---

## 1. Objectif

Transformer le problème validé (`02`) en **produit désirable, faisable et viable**, piloté par la valeur utilisateur et les métriques. Sortir un PRD clair, une roadmap priorisée et un dispositif de discovery continu.

## 2. Contexte et hypothèses

- ✅ Trois filtres de toute décision produit : **désirabilité** (les utilisateurs le veulent), **faisabilité** (on peut le construire), **viabilité** (ça sert le business).
- 🟡 Discovery (comprendre) et delivery (construire) tournent en parallèle, en continu.
- 🟡 Un produit se pilote par **outcomes** (résultats) plus que par **outputs** (fonctionnalités livrées).

## 3. Discovery produit

- **Sources** : entretiens utilisateurs, tickets support, analytics, tests d'usage, retours ventes.
- **Cadence** : continue ; ≥ quelques entretiens/semaine en early stage.
- **Opportunity Solution Tree** : Outcome visé → opportunités (besoins) → solutions → expériences.
- **Anti-pattern** : construire sans preuve de désirabilité.

## 4. PRD — Product Requirements Document (gabarit)

| Section | Contenu |
|---------|---------|
| Contexte & problème | Pourquoi, pour qui, preuves |
| Objectifs & outcomes | Résultat mesurable visé (pas la feature) |
| Utilisateurs & cas d'usage | Personas (`02`), scénarios |
| Périmètre | Inclus / exclu (anti feature-creep) |
| Exigences fonctionnelles | User stories + critères d'acceptation |
| Exigences non fonctionnelles | Perf, sécurité (`11`), accessibilité |
| Parcours & UX | Wireframes, flux |
| Métriques de succès | Activation, usage, rétention |
| Risques & dépendances | Techniques, délais (`21`) |
| Jalons | Livraison par incréments |

## 5. User stories & critères d'acceptation

Format : « En tant que [persona], je veux [action] afin de [bénéfice]. » Critères d'acceptation en **Given/When/Then** (testables). Une story = petite, indépendante, démontrable.

## 6. Priorisation

| Méthode | Principe | Usage |
|---------|----------|-------|
| **RICE** | (Reach × Impact × Confidence) / Effort | Arbitrer un backlog |
| **MoSCoW** | Must / Should / Could / Won't | Cadrer un périmètre de release |
| **Valeur × Effort** | Quadrant rapide | Décisions rapides (`02 §10`) |
| **Kano** | Basique / Performance / Enchantement | Équilibrer le mix de features |

## 7. Roadmap produit

- **Format par outcomes** (Now / Next / Later) plutôt que dates rigides en early stage.
- Chaque item : outcome visé, hypothèse, métrique, taille indicative.
- Reliée aux jalons du business plan (`05`) et aux gates (`01`).
- Communiquée aux parties prenantes (éviter les promesses de dates non tenables).

## 8. Métriques produit

Acquisition → **Activation** (aha moment) → Rétention → Référence → Revenu (AARRR). North Star Metric à définir (`19`). Suivre l'activation et la rétention en priorité en early stage : sans rétention, l'acquisition fuit.

## 9. UX Research & Design

- **UX Research** : tests d'utilisabilité, entretiens, cartes d'expérience.
- **UX/UI Design** : wireframes → maquettes → design system.
- **Boucle** : prototyper, tester avec de vrais utilisateurs, itérer avant de coder.

## 10. Livrables du module

1. Plan de discovery + insights · 2. PRD par initiative · 3. Backlog priorisé (RICE/MoSCoW) · 4. Roadmap (Now/Next/Later) · 5. Arbre de métriques produit · 6. Wireframes/prototypes + design system (v0).

## 11. Checklist de validation (contribue à G1/G4)

- [ ] Problème et outcome mesurable définis (pas juste des features).
- [ ] Périmètre inclus/exclu explicite.
- [ ] User stories avec critères d'acceptation testables.
- [ ] Backlog priorisé avec méthode explicite.
- [ ] Métriques d'activation et rétention définies.
- [ ] Prototypes testés avec de vrais utilisateurs avant build.

## 12. Risques et points de vigilance

- 🟡 **Feature factory** : livrer des features sans bouger les outcomes.
- 🟡 **Discovery zéro** : construire sur des suppositions.
- 🟡 **Roadmap = liste de dates** : sur-promesse, perte de confiance.
- 🟡 **Ignorer la rétention** : le trou dans le seau annule l'acquisition.

## 13. Prochaines étapes

1. Alimenter la **Software Factory** (`09`) avec le PRD et le backlog priorisé.
2. Définir la North Star et les métriques dans `19`.
3. Sur projet réel : produire le PRD de la première initiative via `/prd`.
