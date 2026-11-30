# MODULE 10 — ENGINEERING & INFRASTRUCTURE FRAMEWORK
### Architecture technique, cloud, scalabilité, observabilité et coûts
**Version :** 1.0 · **Dépend de :** `08`, `09`, `11` · **Phase :** P4, revu en P7 · **Cabinet :** Cloud & Infrastructure

---

## 1. Objectif

Concevoir une **architecture technique** et une **infrastructure cloud** fiables, sécurisées, scalables et à coût maîtrisé, adaptées au stade. Éviter à la fois la sur-ingénierie précoce et la dette d'architecture qui bloque la croissance.

## 2. Contexte et hypothèses

- 🟡 **Simplicité d'abord** : en MVP, une architecture simple bien faite bat une architecture « scalable » prématurée.
- ✅ Décisions structurantes tracées en **ADR** (Architecture Decision Records).
- 🔵 Le choix du cloud et des services dépend du contexte (compétences, coûts, conformité, région).

## 3. Architecture applicative

| Décision | Options | Critère |
|----------|---------|---------|
| Style | Monolithe modulaire vs microservices | Taille équipe, complexité → **monolithe modulaire par défaut en early stage** |
| Données | SQL vs NoSQL, par cas d'usage | Cohérence vs flexibilité |
| API | REST / GraphQL / gRPC | Consommateurs, perf |
| Async | Files, événements | Découplage, pics de charge |
| Tenance | Single vs multi-tenant | Modèle SaaS |

## 4. Infrastructure & cloud

- **IaC (Infrastructure as Code)** : environnements reproductibles, versionnés.
- **Compute** : conteneurs/serverless selon charge et coûts.
- **Données** : base managée, sauvegardes, réplication, plan de restauration (RPO/RTO).
- **Réseau & secrets** : segmentation, gestion des secrets, moindre privilège (`11`).
- **Environnements** : dev/staging/prod isolés, parité maximale.

## 5. Scalabilité & résilience

- **Scalabilité** : horizontale (ajouter des instances) privilégiée ; identifier les goulots (BD, I/O).
- **Résilience** : redondance, health checks, dégradation gracieuse, timeouts/retries.
- **Continuité** : sauvegardes testées, plan de reprise (lien BCP `21`).
- **Cache & CDN** : pour la performance et le coût.

## 6. Observabilité

Les 3 piliers : **logs** (événements), **metrics** (tendances), **traces** (parcours d'une requête). Ajouter : alerting (seuils), dashboards, SLO/SLI. « On ne pilote que ce qu'on mesure » — indispensable dès la prod (lien `19`).

## 7. Coûts (FinOps)

- Estimer le coût par environnement et par utilisateur.
- Suivre le **coût unitaire** (par requête/client) → alimente les COGS (`06`).
- Optimiser : instances adaptées, autoscaling, réservations, nettoyage des ressources.
- Alerte budget pour éviter les dérives.

## 8. ADR (modèle de décision d'architecture)

`Titre · Contexte · Options envisagées · Décision · Conséquences (positives/négatives) · Statut`. Une ADR par décision structurante — évite les débats répétés et documente l'historique.

## 9. Livrables du module

1. Schéma d'architecture cible · 2. Choix technos justifiés (ADR) · 3. Plan d'infrastructure (IaC, environnements) · 4. Stratégie de scalabilité & résilience · 5. Dispositif d'observabilité · 6. Estimation et suivi des coûts.

## 10. Checklist de validation (contribue à G4)

- [ ] Architecture adaptée au stade (pas de sur-ingénierie).
- [ ] Décisions structurantes en ADR.
- [ ] IaC + environnements isolés.
- [ ] Sauvegardes et plan de restauration testés.
- [ ] Observabilité (logs/metrics/traces) en place.
- [ ] Coût unitaire estimé et suivi (→ COGS `06`).
- [ ] Sécurité intégrée (`11`).

## 11. Risques et points de vigilance

- 🟡 **Sur-ingénierie** : microservices/kubernetes pour 3 utilisateurs = temps perdu.
- 🟡 **Point de défaillance unique** : identifier et redonder les composants critiques.
- 🟡 **Dérive des coûts cloud** : suivre le coût unitaire, poser des alertes.
- 🟡 **Pas de sauvegardes testées** : une sauvegarde jamais restaurée n'existe pas.

## 12. Prochaines étapes

1. Renforcer la **cybersécurité** (`11`) sur cette base.
2. Injecter le coût unitaire dans le modèle financier (`06`) et les KPI (`19`).
3. Sur projet réel : produire le schéma d'architecture et le plan d'infra.
