# MODULE 06 — FINANCIAL MODEL FRAMEWORK
### Traduire la stratégie en chiffres crédibles et défendables (3–5 ans)
**Version :** 1.0 · **Dépend de :** `00`→`05` · **Phase :** P2–P3, revu en P6 · **Gate visé :** G2/G3

---

## 1. Objectif

Construire un modèle financier **piloté par les hypothèses**, auditable et cohérent avec le business model : P&L, trésorerie, besoin de financement, scénarios et sensibilités. C'est l'outil de décision cash et le socle chiffré de la levée.

## 2. Contexte et hypothèses

- ✅ Règle n°1 : **chaque chiffre découle d'une hypothèse explicite et sourcée** (page « Hypothèses » unique). Pas de nombre « en dur » dans les calculs.
- 🟡 Horizon : 3 ans détaillés au mois pour l'année 1, au trimestre/an ensuite ; 5 ans pour la vision.
- 🔴 Les traitements fiscaux, sociaux et comptables (TVA, charges, amortissements, impôts) sont **[VALIDATION EXPERT-COMPTABLE]** selon le pays.

## 3. Architecture du modèle (onglets)

```
1 Hypothèses (drivers)  2 Revenus  3 Coûts directs (COGS)  4 Masse salariale (headcount)
5 OPEX  6 P&L  7 Cash-flow & trésorerie  8 Besoin de financement & runway
9 Scénarios  10 Sensibilités  11 Synthèse (dashboard investisseur)
```

## 4. Onglet 1 — Hypothèses (le cœur)

Regrouper **tous** les drivers, chacun sourcé (✅/🟡/🔵) :

| Catégorie | Exemples de drivers |
|-----------|---------------------|
| Acquisition | Trafic, taux de conversion, nouveaux clients/mois, CAC |
| Revenus | Prix, paliers, ARPU, expansion, churn |
| Coûts directs | Hébergement, support, paiement, matières (% ou unitaire) |
| Équipe | Plan de recrutement, salaires chargés, calendrier |
| OPEX | Marketing, outils, locaux, G&A |
| Financier | Délais de paiement, TVA 🔴, impôts 🔴, financement |

## 5. Onglet 2 — Revenus

Construction **bottom-up** : `nouveaux clients × prix × (1 − churn) cumulés`. Modéliser : acquisition mensuelle, rétention/churn, expansion (upsell), saisonnalité éventuelle. Sortir : MRR/ARR, CA mensuel et annuel, nombre de clients actifs.

## 6. Onglets 3–5 — Coûts

- **COGS (onglet 3)** : coûts variant avec le volume → détermine la marge brute.
- **Masse salariale (onglet 4)** : par la table de recrutement (`17`), salaires **chargés**, dates d'entrée. Souvent le premier poste de coût.
- **OPEX (onglet 5)** : marketing (cohérent avec le CAC), outils, locaux, frais généraux.

## 7. Onglet 6 — Compte de résultat (P&L)

```
Chiffre d'affaires
− COGS
= Marge brute (%)
− Masse salariale
− OPEX
= EBITDA
− Amortissements 🔴
= Résultat d'exploitation
− Impôts 🔴
= Résultat net
```

## 8. Onglet 7 — Cash-flow & trésorerie

Le P&L n'est pas le cash. Modéliser : encaissements/décaissements réels, délais de paiement (BFR), TVA 🔴, investissements. Sortir la **position de trésorerie mois par mois** — c'est ce qui tue ou sauve une startup.

## 9. Onglet 8 — Besoin de financement & runway

- **Runway** = trésorerie / burn mensuel net → nombre de mois avant rupture.
- **Besoin de financement** = trésorerie minimale requise pour atteindre le prochain jalon + coussin (buffer).
- **Point mort (break-even)** : mois où le cash-flow opérationnel devient positif.

## 10. Onglets 9–10 — Scénarios & sensibilités

- **Scénarios** : Bas (pessimiste) / Base (attendu) / Haut (optimiste) — au minimum. Le scénario **Bas doit être survivable** ou le besoin de financement doit le couvrir.
- **Sensibilités** : impact d'une variation isolée (±20 % sur conversion, prix, churn, CAC) sur le runway et le résultat. Identifie les **drivers critiques** à surveiller.

## 11. Onglet 11 — Synthèse (dashboard investisseur)

Une page : ARR/CA par an, marge brute, EBITDA, burn, runway, LTV/CAC, break-even, besoin de financement. Cohérente **au chiffre près** avec le business plan (`05`) et le deck (`14`).

## 12. Livrables du module

1. Modèle financier 3–5 ans (structure ci-dessus) · 2. Page hypothèses documentée · 3. P&L + cash-flow + trésorerie mensuelle · 4. Runway & besoin de financement · 5. 3 scénarios + table de sensibilités · 6. Dashboard investisseur (1 page).

## 13. Checklist de validation (G2/G3)

- [ ] Zéro chiffre en dur : tout remonte à la page hypothèses.
- [ ] Revenus construits bottom-up et cohérents avec le sizing (`03`).
- [ ] Unit economics du modèle = ceux de `04` (CAC, LTV, marge).
- [ ] Cash-flow distinct du P&L (BFR, délais, TVA modélisés).
- [ ] Runway et besoin de financement calculés, buffer inclus.
- [ ] Scénario Bas survivable ou couvert par la levée.
- [ ] Sensibilités : drivers critiques identifiés.
- [ ] Synthèse alignée au chiffre près avec `05` et `14`.
- [ ] Postes fiscaux/comptables marqués 🔴 [VALIDATION EXPERT].

## 14. Risques et points de vigilance

- 🟡 **Crosse de hockey injustifiée** : une croissance qui explose sans driver crédible détruit la confiance.
- 🟡 **Oubli du BFR** : profitable sur le papier mais à court de cash à cause des délais de paiement.
- 🟡 **Coûts sous-estimés** : masse salariale chargée, pas brute ; prévoir l'imprévu.
- 🔴 TVA, charges sociales, amortissements, impôts, régime fiscal = **[VALIDATION EXPERT-COMPTABLE]** selon la juridiction.

## 15. Prochaines étapes

1. **Lot 2 — Preuve terminé** (`03`+`04`+`05`+`06`) : la colonne « idée → financement » est complète.
2. Options : **Lot 3 — Capital** (`14` fundraising, `15` investor relations, `07` legal) pour préparer la levée, ou **Lot 4 — Construction** (`08`→`11`) pour bâtir le produit.
3. Sur projet réel : produire le modèle chiffré via l'outil tableur, avec vos hypothèses.
