# MODULE 04 — BUSINESS MODEL FRAMEWORK
### Comment l'entreprise crée, délivre et capte de la valeur
**Version :** 1.0 · **Dépend de :** `00`, `01`, `02`, `03` · **Phase :** P2 · **Gate visé :** G2

---

## 1. Objectif

Définir un modèle économique **cohérent et rentable** : d'où vient l'argent, à quel coût, avec quelles marges, et pourquoi c'est défendable. Sortie exploitable directement par le business plan (`05`) et le modèle financier (`06`).

## 2. Contexte et hypothèses

- 🟡 Le business model doit être cohérent avec la demande et le pricing établis en `03`.
- ✅ Un modèle tient si les **unit economics** sont saines : chaque client rapporte plus qu'il ne coûte, dans un délai acceptable.
- 🟡 Le modèle initial est une hypothèse : on le teste et on l'ajuste (relié au registre d'hypothèses de `02`).

## 3. Business Model Canvas (9 blocs)

| Bloc | Question |
|------|----------|
| 1. Segments de clientèle | Pour qui créons-nous de la valeur ? |
| 2. Proposition de valeur | Quel problème résolu, quel bénéfice ? |
| 3. Canaux | Comment atteindre et livrer les clients ? |
| 4. Relation client | Acquisition, rétention, développement |
| 5. Flux de revenus | Comment et pour quoi paie le client ? |
| 6. Ressources clés | Actifs indispensables (tech, marque, data, équipe) |
| 7. Activités clés | Ce que l'entreprise doit exceller à faire |
| 8. Partenaires clés | Qui nous aide (fournisseurs, alliances) ? |
| 9. Structure de coûts | Coûts fixes/variables, économies d'échelle |

Cohérence à vérifier : blocs 5 (revenus) et 9 (coûts) doivent produire une marge ; blocs 6–7 doivent soutenir la proposition (bloc 2).

## 4. Typologies de modèles de revenus

| Modèle | Principe | Convient à |
|--------|----------|-----------|
| Abonnement (SaaS) | Récurrent, par siège/palier | Logiciel B2B/B2C récurrent |
| Usage / consommation | Paiement à la consommation | Infra, API, cloud |
| Transaction / commission | % sur transaction | Marketplaces, fintech |
| Licence | Droit d'usage ponctuel/annuel | Logiciel, IP, deeptech |
| Freemium | Gratuit + conversion premium | Produits à effet de réseau |
| Publicité | Audience monétisée | Média, plateformes grand public |
| Vente directe | Produit/service unitaire | E-commerce, hardware, services |
| Hybride | Combinaison | Modèles matures |

Choisir en fonction de : fréquence d'usage, valeur perçue, cycle de vente, comportement de paiement observé en `03`.

## 5. Pricing (stratégie de prix)

- **Base de valeur** : prix ancré sur la valeur créée (ROI client), pas seulement sur les coûts.
- **Méthodes** : cost-plus (plancher), value-based (cible), competition-based (repère).
- **Structure** : paliers, métrique de facturation (par siège, usage, résultat), freemium/trial.
- **Psychologie** : ancrage, effet de gamme (bon/mieux/meilleur), seuils.
- **À tester** : willingness-to-pay via pré-ventes ; le prix est une hypothèse critique.

## 6. Unit economics (le cœur de la viabilité)

| Indicateur | Formule | Repère cible* |
|-----------|---------|---------------|
| **ARPU/ARPA** | Revenu moyen par utilisateur/compte | — |
| **CAC** | Coût d'acquisition client | Le plus bas soutenable |
| **LTV** | Valeur vie client = marge brute × durée de vie | — |
| **LTV/CAC** | Ratio de rentabilité de l'acquisition | ≥ 3:1 |
| **Payback CAC** | Mois pour récupérer le CAC | ≤ 12 mois (B2B ≤ 18) |
| **Marge brute** | (Revenu − COGS) / Revenu | SaaS 70–85 % |
| **Churn** | Taux d'attrition périodique | Le plus bas possible |

*Repères de marché 🔵 à ajuster selon secteur/géo. Un modèle avec LTV/CAC < 1 n'est pas viable en l'état.

## 7. Structure de coûts

- **Coûts variables (COGS)** : ce qui varie avec le volume (hébergement, support, paiement, matières).
- **Coûts fixes** : salaires, outils, structure.
- **Économies d'échelle** : quels coûts se diluent avec la croissance ?
- **Point mort** : volume nécessaire pour couvrir les coûts fixes.

## 8. Défendabilité (moat)

Sources d'avantage durable : effets de réseau · coûts de changement · avantage de coût · marque · données propriétaires · échelle · propriété intellectuelle 🔴 · exécution supérieure. Relier au bloc « avantage déloyal » du Lean Canvas (`02`).

## 9. Livrables du module

1. Business Model Canvas complété · 2. Choix et justification du modèle de revenus · 3. Grille de pricing (paliers + métrique) · 4. Tableau d'unit economics (CAC/LTV/payback/marge) · 5. Structure de coûts + point mort · 6. Analyse de défendabilité (moat).

## 10. Checklist de validation (contribue à G2)

- [ ] Les 9 blocs sont cohérents entre eux (valeur ↔ ressources ↔ coûts ↔ revenus).
- [ ] Modèle de revenus justifié par le comportement de paiement observé (`03`).
- [ ] Pricing basé sur la valeur + testé/à tester.
- [ ] LTV/CAC ≥ 3:1 visé, payback calculé, marge brute cohérente.
- [ ] Point mort chiffré.
- [ ] Au moins une source de défendabilité identifiée et crédible.

## 11. Risques et points de vigilance

- 🟡 **Unit economics négatifs masqués** par la croissance : un modèle qui perd de l'argent par client ne se « rattrape pas au volume ».
- 🟡 **Pricing au doigt mouillé** : sans test de willingness-to-pay, le CA est fictif.
- 🟡 **Moat absent** : sans défendabilité, la marge sera érodée par la concurrence.
- 🔴 Défendabilité par la PI = **[VALIDATION EXPERT]** (brevets, marques, droits).

## 12. Prochaines étapes

1. Injecter pricing et unit economics dans `06_FINANCIAL_MODEL`.
2. Résumer le modèle pour le business plan (`05`).
3. Sur projet réel : produire le canvas puis stress-tester les unit economics.
