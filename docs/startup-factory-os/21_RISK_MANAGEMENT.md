# MODULE 21 — RISK MANAGEMENT
### Anticiper, mesurer et contenir les risques à chaque phase
**Version :** 1.0 · **Dépend de :** `00`, `01` · **Portée :** transversale (P0→P9) · **Cabinet pilote :** Risk & Compliance Office

---

## 1. Objectif

Doter le système d'un **radar permanent** : identifier les risques tôt, les mesurer de façon homogène, décider quoi faire (éviter / réduire / transférer / accepter), et suivre l'exécution. Le risque n'est pas un document ponctuel mais une **discipline continue** rythmée par les gates de `01`.

## 2. Contexte et hypothèses

- 🟡 Le profil de risque évolue avec la phase : en P1 domine le risque *marché*, en P4 le risque *technique/exécution*, en P8 le risque *juridique/pays*.
- ✅ Principe : un risque non écrit est un risque non géré. Tout risque a un **propriétaire nommé**.
- ✅ Principe : on gère par la **criticité** (probabilité × impact), pas par l'anxiété.

## 3. Taxonomie des risques (8 familles)

| Famille | Exemples |
|---------|----------|
| Marché | Pas de demande, timing, taille surestimée, dépendance à un canal |
| Produit / Tech | Faisabilité, dette technique, scalabilité, dépendance fournisseur |
| Financier | Runway court, hypothèses fausses, BFR, concentration client |
| Juridique / Compliance 🔴 | Structure, PI, RGPD, réglementation sectorielle, contrats |
| Sécurité | Fuite de données, intrusion, continuité, conformité SSI |
| Exécution / Opérationnel | Recrutement, process, qualité, dépendances, delivery |
| Équipe / Gouvernance | Départ fondateur, désalignement, equity, décision |
| Externe | Macro, concurrent majeur, géopolitique, réputation |

## 4. Échelles de mesure

**Probabilité (1–5) :** 1 rare · 2 peu probable · 3 possible · 4 probable · 5 quasi certain.

**Impact (1–5) :** 1 mineur · 2 modéré · 3 sérieux · 4 majeur · 5 existentiel (menace la survie).

**Criticité = P × I (1–25).**

| Criticité | Niveau | Traitement |
|-----------|--------|------------|
| 1–4 | Faible 🟢 | Surveiller |
| 5–9 | Modéré 🟡 | Plan de réduction |
| 10–14 | Élevé 🟠 | Action rapide + propriétaire |
| 15–25 | Critique 🔴 | Traitement immédiat, remonte au CEO/Board |

> Seuil d'alerte système : **criticité ≥ 15** = bloquant pour le prochain gate tant que non ramené sous le seuil ou explicitement accepté par le décideur.

## 5. Stratégies de réponse (les 4 T)

- **Terminate / Éviter** : supprimer la cause (changer d'approche, retirer une dépendance).
- **Treat / Réduire** : diminuer probabilité et/ou impact (tests, redondance, contrôle).
- **Transfer / Transférer** : assurance, contrat, sous-traitance, garanties.
- **Tolerate / Accepter** : risque résiduel assumé, documenté, sous surveillance.

## 6. Registre des risques (gabarit)

| ID | Risque | Famille | P | I | Criticité | Propriétaire | Stratégie (4T) | Actions de mitigation | Échéance | Risque résiduel | Statut |
|----|--------|---------|---|---|-----------|--------------|----------------|-----------------------|----------|-----------------|--------|
| R-01 | … | … | 4 | 5 | 20 🔴 | … | Treat | … | … | 8 🟡 | En cours |

Champs obligatoires : ID, propriétaire, criticité, action, échéance. Un risque 🔴 sans action datée est une non-conformité de gate.

## 7. Cartographie visuelle (matrice 5×5)

```
Impact
  5 |  5   10   15🔴  20🔴  25🔴
  4 |  4    8   12🟠 16🔴  20🔴
  3 |  3    6    9🟡 12🟠  15🔴
  2 |  2    4    6🟡  8🟡  10🟠
  1 |  1    2    3    4    5🟡
     +----------------------------
        1    2    3    4    5   Probabilité
```

Placer chaque risque du registre sur la matrice pour prioriser d'un coup d'œil.

## 8. Risques par phase (radar dynamique)

| Phase | Risques dominants à surveiller |
|-------|-------------------------------|
| P0–P1 | Problème inexistant, marché mal défini, désalignement fondateurs |
| P2 | Hypothèses financières fausses, TAM surestimé, concurrence sous-estimée |
| P3 | Structure juridique 🔴, dilution, dépendance à un seul investisseur |
| P4 | Faisabilité technique, sécurité, retard de delivery, recrutement clé |
| P5 | Adoption faible, CAC trop élevé, bugs critiques au lancement |
| P6 | Churn, unit economics négatifs, dépendance à un canal |
| P7 | Process non scalables, perte de qualité, gouvernance |
| P8 | Conformité pays 🔴, fiscalité 🔴, localisation, partenaires |
| P9 | Valorisation, passif caché, dépendance homme-clé, DD |

## 9. Plan de continuité (BCP) — l'essentiel

Pour les risques d'impact 4–5 : définir **scénario de crise · déclencheur · responsable · plan de bascule · communication · seuil de reprise**. Couvrir a minima : perte de données/sécurité, indisponibilité produit, départ d'un homme-clé, rupture de trésorerie.

## 10. Cadence de revue

| Rythme | Action |
|--------|--------|
| Hebdo | Revue des risques criticité ≥ 15 (statut, actions) |
| Mensuel | Mise à jour du registre complet, re-scoring |
| À chaque gate | Aucun risque ≥ 15 non traité/accepté avant passage |
| Trimestriel | Revue de la cartographie + BCP + reporting board |

## 11. Livrables du module

1. Registre des risques (vivant) · 2. Matrice de criticité 5×5 · 3. Plans de mitigation par risque prioritaire · 4. Plan de continuité (BCP) · 5. Radar de risques par phase · 6. Synthèse risques pour reporting board.

## 12. Checklist de validation

- [ ] Toutes les familles de risques balayées pour la phase courante.
- [ ] Chaque risque scoré (P × I) et priorisé.
- [ ] Chaque risque ≥ 10 a un propriétaire, une stratégie 4T et une action datée.
- [ ] Aucun risque ≥ 15 non traité/accepté avant le prochain gate.
- [ ] BCP défini pour les risques d'impact 4–5.
- [ ] Points 🔴 juridiques/fiscaux renvoyés à un expert.

## 13. Risques et points de vigilance (méta)

- 🟡 **Registre fantôme** : un registre non revu chaque semaine ne sert à rien → la cadence est le cœur du module.
- 🟡 **Biais d'optimisme** : les fondateurs sous-estiment probabilité et impact → challenger avec des preuves.
- 🔴 Les risques juridiques, fiscaux et de conformité sectorielle exigent **[VALIDATION EXPERT]** ; ce module les *identifie et suit*, il ne les *tranche pas*.

## 14. Prochaines étapes

1. **Lot 1 terminé** (`01` + `02` + `21`). Le socle « penser, cadrer, sécuriser » est posé.
2. Options : passer au **Lot 2 — Preuve** (`03` marché → `04` business model → `05` business plan → `06` modèle financier), ou brancher le tout sur un **projet réel** via `/diagnostic`.
3. « Souhaites-tu que je continue avec le module suivant ? »
