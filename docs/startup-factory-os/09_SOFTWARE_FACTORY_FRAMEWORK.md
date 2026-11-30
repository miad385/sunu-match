# MODULE 09 — SOFTWARE FACTORY FRAMEWORK
### Industrialiser la production logicielle : SDLC, standards, CI/CD, qualité
**Version :** 1.0 · **Dépend de :** `08`, `10`, `11` · **Phase :** P4 · **Cabinet :** Software Factory

---

## 1. Objectif

Mettre en place une **usine logicielle** répétable et fiable : du besoin (`08`) au code en production, avec des standards, de l'automatisation et une qualité mesurable. Livrer vite **sans** sacrifier la fiabilité.

## 2. Contexte et hypothèses

- 🟡 Le niveau d'industrialisation s'adapte au stade : léger mais propre en MVP, renforcé au scaling.
- ✅ Principe : automatiser tout ce qui est répétable (tests, build, déploiement) ; l'humain se concentre sur la conception et la revue.

## 3. SDLC (cycle de vie logiciel)

```
Besoin (PRD 08) → Conception → Développement → Revue de code → Tests
→ Intégration continue → Déploiement continu → Observabilité (10) → Feedback
```

Méthode : itératif (Scrum/Kanban selon l'équipe). Cadence : sprints ou flux continu, avec revue et rétro régulières.

## 4. Standards d'ingénierie

- **Style de code** : linters, formatage automatique, conventions partagées.
- **Structure** : conventions de repo, modularité, séparation des responsabilités.
- **Documentation** : README, ADR (décisions d'architecture), docs d'API.
- **Gestion de version** : Git, branches courtes, convention de commits, PR obligatoires.

## 5. Definition of Done (DoD) — code

- [ ] Critères d'acceptation du PRD satisfaits.
- [ ] Code revu (≥ 1 relecteur) et approuvé.
- [ ] Tests écrits et passants (unitaires + intégration pertinents).
- [ ] Sécurité vérifiée (dépendances, secrets, inputs — `11`).
- [ ] Observabilité en place (logs/metrics — `10`).
- [ ] Documentation à jour.
- [ ] Déployable sans intervention manuelle.

## 6. CI/CD (intégration et déploiement continus)

| Étape | Contenu |
|-------|---------|
| CI | Build, lint, tests, scan sécurité à chaque PR |
| Qualité | Couverture de tests, gates de qualité |
| CD | Déploiement automatisé par environnement |
| Environnements | dev → staging → prod, avec parité |
| Stratégies | Feature flags, blue/green ou canary, rollback |

## 7. Stratégie de tests (résumé, voir aussi test plan)

Pyramide : beaucoup d'unitaires, moins d'intégration, peu d'E2E. Ajouter : tests de non-régression, de charge (avant scaling), de sécurité. Objectif : détecter tôt, déployer avec confiance.

## 8. Qualité & dette technique

- **Revue de code** systématique (sécurité, perf, lisibilité, correction).
- **Registre de dette technique** : items, impact, coût, priorité (lien `21`).
- **Budget de refactoring** : allouer une part de capacité par cycle pour ne pas s'enliser.

## 9. Rôles (agents Software Factory)

CTO (vision tech, arbitrages) · Software Architect (`10`) · Backend · Frontend · Mobile · DevOps (`10`) · QA · Security Engineer (`11`) · Technical Writer (docs).

## 10. Livrables du module

1. Description du SDLC · 2. Guide de standards & conventions · 3. Definition of Done · 4. Pipeline CI/CD documenté · 5. Stratégie de tests · 6. Registre de dette technique · 7. Politique de revue de code.

## 11. Checklist de validation (contribue à G4)

- [ ] SDLC défini et suivi.
- [ ] Standards de code + revue de PR en place.
- [ ] CI (build/tests/scan) automatisée.
- [ ] CD avec environnements séparés et rollback.
- [ ] DoD appliquée avant merge.
- [ ] Dette technique suivie.

## 12. Risques et points de vigilance

- 🟡 **Vitesse sans qualité** : livrer vite en accumulant une dette qui ralentit tout ensuite.
- 🟡 **Pas de CI/CD** : déploiements manuels = erreurs et lenteur.
- 🟡 **Bus factor** : dépendance à une seule personne → documentation et revue obligatoires.
- 🟡 **Sécurité en fin de course** : intégrer `11` dès la CI, pas après.

## 13. Prochaines étapes

1. Poser l'**architecture et l'infra** (`10`) sur laquelle tourne l'usine.
2. Intégrer la **sécurité** (`11`) dans le pipeline.
3. Sur projet réel : `/software_factory` pour instancier le pipeline.
