# MODULE 19 — KPI DASHBOARD & AUDIT FRAMEWORK
### Piloter par la donnée : North Star, arbre de KPI, dashboards et audits
**Version :** 1.0 · **Dépend de :** tous les modules · **Phase :** P4→P9 · **Cabinet :** Customer Success & Audit/QA

---

## 1. Objectif

Donner à l'entreprise un **système de pilotage** : une métrique nord (North Star), un arbre de KPI cohérent, des dashboards par fonction, et une cadence d'audit qui transforme les écarts en actions. « On ne pilote que ce qu'on mesure. »

## 2. Contexte et hypothèses

- ✅ Peu de métriques, mais les bonnes : une North Star + les drivers qui la déplacent.
- 🟡 Un KPI sans propriétaire ni cible ni action n'est pas un KPI, c'est de la décoration.

## 3. North Star Metric

La métrique unique qui capture la valeur délivrée au client et corrèle avec la croissance durable (ex. usage actif générant de la valeur). Elle aligne toute l'organisation. Se décompose en **drivers** actionnables.

## 4. Arbre de KPI (des drivers à la North Star)

```
North Star
├── Acquisition : trafic, leads, CAC, taux de conversion (12/13)
├── Activation : time-to-value, taux d'activation (08/18)
├── Rétention : churn, NRR/GRR, health score (18)
├── Revenu : MRR/ARR, ARPU, expansion (04/06)
└── Efficience : burn, runway, marge, LTV/CAC (06)
```

## 5. Dashboards par fonction

| Dashboard | KPI clés | Cadence |
|-----------|----------|---------|
| Direction | North Star, MRR/ARR, burn, runway, croissance | Mensuel |
| Produit | Activation, rétention, usage features | Hebdo |
| Sales/Growth | Pipeline, conversion, CAC, win rate | Hebdo |
| Customer Success | Churn, NRR, health, NPS | Hebdo |
| Finance | Cash, burn, marge, DSO/BFR | Mensuel |
| Tech/Ops | Uptime, incidents, coût unitaire, vélocité | Continu |

Chaque KPI : définition, source, propriétaire, cible, seuil d'alerte.

## 6. Cadence d'audit

| Rythme | Périmètre | Sortie |
|--------|-----------|--------|
| Hebdo | KPI opérationnels + risques critiques (`21`) | Actions |
| Mensuel | Audit ciblé en rotation (produit / marketing / finance / commercial) | Correctifs priorisés |
| Trimestriel | Audit global + revue de gate (`01`) + reporting board (`15`) | Décisions stratégiques |

## 7. Grille d'audit (générique)

Pour chaque domaine audité : **problèmes détectés · causes probables · impact business · niveau d'urgence · actions correctives · responsable · délai · KPI de suivi**. C'est la trame utilisée par le Mode Audit et le Mode Amélioration continue (`00`).

## 8. Scoring d'audit /100

Noter le domaine sur des critères pondérés (ex. pour un business plan : clarté, cohérence, crédibilité, solidité financière, marché, différenciation, faisabilité, risques, narratif, attractivité investisseur, préparation opérationnelle). Sortir : score global, forces, faiblesses, incohérences, corrections prioritaires.

## 9. Reporting

- **Interne** : dashboards en libre accès + revue en rituel (`16`).
- **Board/investisseurs** : pack mensuel/trimestriel (`15`) — mêmes chiffres partout.
- **Principe** : une seule source de vérité pour éviter les divergences.

## 10. Livrables du module

1. Définition de la North Star · 2. Arbre de KPI · 3. Dashboards par fonction (avec cibles/seuils) · 4. Calendrier d'audit · 5. Grille et scoring d'audit /100 · 6. Format de reporting board.

## 11. Checklist de validation (contribue à G4→G9)

- [ ] North Star définie et corrélée à la valeur client.
- [ ] Arbre de KPI reliant drivers et North Star.
- [ ] Chaque KPI a propriétaire, cible, seuil d'alerte.
- [ ] Dashboards par fonction opérationnels.
- [ ] Cadence d'audit tenue (hebdo/mensuel/trimestriel).
- [ ] Reporting board cohérent avec la source de vérité.

## 12. Risques et points de vigilance

- 🟡 **Vanity metrics** : suivre des chiffres flatteurs sans lien avec la valeur.
- 🟡 **Trop de KPI** : dilue le focus ; garder l'essentiel.
- 🟡 **Mesure sans action** : un audit sans plan d'action ne sert à rien.
- 🟡 **Chiffres divergents** : plusieurs sources de vérité détruisent la confiance.

## 13. Prochaines étapes

1. **Lot 6 — Machine terminé** (`16`, `17`, `19`) : ops, RH, pilotage.
2. Enchaîner sur **Lot 7 — Échelle** (`20`, `22`).
3. Sur projet réel : `/kpi` pour instancier le dashboard.
