<!-- eAfrica Vision — extrait du dossier de déploiement v1.0 -->

# PARTIE 9 — PILOTAGE (modules `19`, `21`, `01`)

## 9.1 Arbre de KPI

**Indicateur du Nord : nombre de matchs analysés par semaine.** C'est le seul chiffre qui agrège réellement la valeur créée (un match = une captation + une analyse + des clips + des joueurs touchés).

| Niveau | Indicateur | Cible M+3 🟡 | Cible M+12 🟡 |
|--------|-----------|---------------|----------------|
| Acquisition | Nouveaux comptes/semaine | 60 | 600 |
| Acquisition | Coefficient viral (joueurs rattachés par match) | 6 | 12 |
| Activation | % de comptes ayant vu un match analysé en 7 jours | 40 % | 60 % |
| Cœur | **Matchs analysés/semaine** | **25** | **300** |
| Cœur | Minutes analysées/semaine | 2 250 | 27 000 |
| Qualité | Confiance moyenne par match | 0,72 | 0,85 |
| Qualité | % de matchs avec correction humaine du score | < 25 % | < 8 % |
| Rétention | Équipes actives à 30 jours | 50 % | 65 % |
| Revenu | MRR HT (FCFA) | 300 000 | 4 500 000 |
| Revenu | Revenu par match HT | 1 200 FCFA | 2 000 FCFA |
| Coût | COGS par match HT | < 0,30 $ | < 0,18 $ |
| Coût | Marge brute | > 85 % | > 90 % |
| Produit | Délai upload → page prête (p95) | < 60 min | < 20 min |

## 9.2 Cadence (module `00` §6.6)

- **Hebdomadaire** : KPI du Nord + file d'attente + coûts + 3 risques critiques. 30 minutes, tous les lundis.
- **Mensuel** : audit ciblé (un mois produit, un mois coûts, un mois sécurité) + revue du `docs/bench.md`.
- **Trimestriel** : audit global, révision de la cartographie des risques, décision go/no-go sur la version suivante.

## 9.3 Cartographie des risques (module `21`) — criticité = probabilité × impact, seuil d'alerte à 15

| Risque | P | I | C | Mitigation |
|--------|---|---|---|------------|
| **La qualité IA sur vidéo de téléphone déçoit** et les utilisateurs se détournent | 4 | 5 | **20** | Le score de confiance affiché *protège la confiance* : on ne promet pas, on mesure. Paliers matériels explicites. Le VAR de quartier et les clips apportent de la valeur même avec une analyse médiocre. |
| **Droit à l'image / mineurs** : un incident public | 3 | 5 | **15** | Consentement dans le produit, visibilité privée par défaut, floutage, 🔴 validation juridique avant lancement. |
| **Dérive des coûts cloud** (un tournoi viral fait exploser la diffusion) | 3 | 4 | 12 | R2 (egress gratuit) pour la VOD, Stream limité au live, plafonds par offre, alertes de budget. |
| **Volonté de payer plus faible que prévu** | 4 | 4 | **16** | Prévoir dès maintenant le modèle **sponsor-payé** et la licence par compétition : le payeur n'est pas forcément le joueur. |
| **Dépendance à une seule personne (bus factor = 1)** | 5 | 4 | **20** | Documentation (ADR, ce dossier), code lisible, `git bundle` sur Drive, et recrutement d'un relais technique dès que le MRR le permet. |
| Panne du serveur froid maison | 3 | 2 | 6 | Mode dégradé automatique vers R2, déplacement nocturne différé. |
| Changement de licence ou de tarif d'un fournisseur de modèle | 2 | 3 | 6 | RF-DETR Apache 2.0, poids stockés localement, abstraction BYOK. |
| Un concurrent (Veo) lance une offre mobile à bas prix | 2 | 5 | 10 | Les fossés : graphe social local, données locales, distribution par les fédérations. |
| Facture Kimi/agent non maîtrisée | 3 | 2 | 6 | Les 12 règles de la Partie 0.3, `/usage` par sprint. |

## 9.4 Quality gates (convention module `01`)

| Gate | Nom | Conditions de franchissement |
|------|-----|------------------------------|
| **G1** | Cadrage validé | Ce dossier lu et amendé · comptes ouverts · AGENTS.md commité |
| **G2** | Socle technique | Sprints 0-2 livrés · une vidéo réelle arrive intacte en base |
| **G3** | Preuve IA | Sprints 3-4 livrés · mesures de la Partie 7.3 atteintes sur 1 match réel |
| **G4** | Produit complet | Sprints 5-6 livrés · les 10 critères d'acceptation de la Partie 2.6 remplis |
| **G5** | Prêt pour le marché | 🔴 juridique validé · 5 matchs réels de 3 utilisateurs différents · coûts mesurés · sauvegarde restaurée |
| **G6** | Prêt à l'échelle | 1 compétition complète couverte de bout en bout · MRR > 0 · SLO tenus 4 semaines |

## 9.5 Feuille de route 12 mois

| Période | Objectif | Jalon vérifiable |
|---------|----------|------------------|
| **S1-S2** (déc. 2026) | Sprints 0-2 | Une vidéo de match réel uploadée et stockée |
| **S3-S5** (janv. 2027) | Sprints 3-4 | Un match analysé de bout en bout, mesuré contre la vérité terrain |
| **S6-S8** (févr. 2027) | Sprints 5-6 + G4 | **V1 utilisable** : 5 matchs réels, 3 utilisateurs tests |
| **S9-S10** | Sprints 7-8 + G5 | Direct fonctionnel, site en ligne, juridique validé |
| **M4** (mars 2027) | Pilote | **1 compétition réelle couverte** (ODCAV / navétanes / FESSEDA) de A à Z |
| **M5-M6** | Monétisation | Premiers abonnements payants + 1 sponsor de compétition |
| **M7-M9** | V2 | Caméra collective, action spotting, live enrichi, commentaire wolof |
| **M10-M12** | Échelle | 2ᵉ pays (Mali, Côte d'Ivoire ou Guinée) · pont esport · dossier de financement (module `14`) |

## 9.6 Ce qui n'est PAS dans ce dossier et qu'il faudra produire

Modules du Factory OS à activer ensuite, dans cet ordre de priorité :
1. **`07` Legal & Compliance** 🔴 — statuts, CGU, droit à l'image, conformité CDP. **Avant le lancement public, pas après.**
2. **`06` Financial Model** — modèle 3 ans avec les COGS réels mesurés au Sprint 4 (tu auras enfin de vrais chiffres).
3. **`12`/`13` Branding & GTM** — identité SUNU MATCH, plan de lancement par les groupes WhatsApp et le groupe Facebook eFootball, playbook de conversion des compétitions.
4. **`18` Customer Success** — accueil des capitaines, modèles de messages, animation communautaire.
5. **`14` Fundraising** — seulement après G6 : avec une compétition couverte et des chiffres mesurés, le dossier se défend tout seul.

---
