# eAFRICA VISION — DOSSIER DE DÉPLOIEMENT COMPLET
## Plateforme SaaS d'analyse et de diffusion vidéo de matchs de football par IA
### Document de production issu du **IA Startup Factory OS v1.0** — branché sur les modules `00`, `01`, `08`, `09`, `10`, `11`, `04`, `06`, `07`, `19`, `21`
**Version :** 1.0 · **Date :** 30/11/2026 · **Langue :** Français · **Porteur :** Miad (Dakar, Sénégal) · **Cible d'exécution :** Kimi Code (CLI / Desktop / VS Code)

> **Nom de code produit :** `eAfrica Vision` (plateforme) · **Marque publique proposée :** **SUNU MATCH** (« notre match »).
> Tout est paramétré par la variable `{{BRAND}}` : un seul changement dans `AGENTS.md` renomme l'application partout.
>
> **Statuts de vérité utilisés dans ce document** (convention OS §6.4) : ✅ Certain · 🟡 Hypothèse à confirmer · 🔵 Donnée externe à vérifier · 🔴 **[VALIDATION EXPERT]** obligatoire.

---

## Sommaire

| Partie | Contenu | À lire quand |
|--------|---------|--------------|
| **0** | Mode d'emploi, comptes et clés, **économie de crédits Kimi**, où vit le projet | **Maintenant, en entier** |
| **1** | Cadrage : fiche projet, score de maturité, thèse, segments, concurrence, pricing HT, coût unitaire, conformité | Maintenant (décisions business) |
| **2** | PRD : parcours, modèle de domaine, paliers matériels, catalogue de statistiques, périmètre V1/V2/V3, critères d'acceptation | Avant le Sprint 1 |
| **3** | Architecture : 15 ADR, schéma SQL complet, pipeline IA en 10 étapes, live, montage, BYOK, stockage hybride, PWA, sécurité | Référence permanente → `docs/03-architecture.md` |
| **4** | **Les 9 prompts à coller dans Kimi**, un par sprint, avec budget et DoD | À chaque sprint |
| **5** | Fichiers à créer à la main : `AGENTS.md`, `netlify.toml`, CI, scripts, **agents et compétences** | Avant le Sprint 0 |
| **6** | Déploiement : ordre d'opérations, environnements, liste de contrôle de mise en ligne | Sprints 0 et 8 |
| **7** | Protocole de validation sur ta vidéo réelle (vérité terrain, mesures cibles) | Sprints 3 et 4 |
| **8** | **12 innovations**, dont 6 différenciateurs mondiaux | Maintenant (ça change le produit) |
| **9** | KPI, risques, quality gates, feuille de route 12 mois | Revue hebdomadaire |
| **10** | Annexes : bibliothèque de prompts, commandes, SQL d'exploitation, glossaire, **tes 7 prochaines actions** | En continu |

> **Si tu n'as que 15 minutes :** lis la Partie 0.3 (économie de crédits), la Partie 1.7 (coût par match), la Partie 2.3 (paliers matériels), la Partie 8 (idées 1 à 5) et la Partie 10.6 (tes 7 prochaines actions).

# PARTIE 0 — MODE D'EMPLOI DE CE DOCUMENT

## 0.1 Ce que tu as entre les mains

Ce document est **à la fois** :
1. un **dossier de cadrage** (business, produit, risques) conforme aux gates du Startup Factory ;
2. un **cahier des charges technique exécutable** (schéma SQL, architecture, pipeline IA) ;
3. une **suite de 9 prompts à copier-coller** dans Kimi Code, un par sprint, qui construisent et déploient l'application du premier commit jusqu'à la mise en ligne.

**Ordre d'utilisation strict :**

```
Partie 0  → tu lis et tu ouvres les comptes (30 à 60 min)
Partie 5  → tu copies AGENTS.md dans le repo vide (le "cerveau" du projet pour Kimi)
Partie 4  → tu colles le prompt du Sprint 0, puis 1, puis 2... (un sprint = une session Kimi)
Partie 7  → tu valides sur ta vidéo réelle de match
Parties 1-3, 6, 8-10 → référence permanente (Kimi les lit dans docs/ au besoin)
```

❗ **Ne colle jamais ce document entier dans Kimi.** Il ferait exploser ta facture de crédits et diluerait l'attention du modèle. Tu colles : `AGENTS.md` (une fois, dans un fichier) + le prompt du sprint en cours (dans le chat). Le reste vit dans `docs/` du repo, et Kimi le lit **à la demande**.

## 0.2 Comptes, clés et coûts d'entrée (tous prix **HT**)

| # | Service | Rôle dans le projet | Palier conseillé au démarrage | Coût mensuel HT 🔵 |
|---|---------|---------------------|-------------------------------|---------------------|
| 1 | **Kimi** (moonshot) | Agent de développement | Abonnement **Plus ou Pro** (inclut Kimi Code) + petit crédit API en secours | ~19 à 99 $ selon palier |
| 2 | **GitHub** | Source de vérité du code | Free (repo privé) | 0 $ |
| 3 | **Netlify** | Hébergement PWA + fonctions | Free puis **Pro** quand le trafic monte | 0 puis ~19 $ |
| 4 | **Supabase** | Postgres + Auth + Storage + Realtime | **Pro** dès le Sprint 1 (limite de 50 Mo/fichier en Free = bloquant pour la vidéo) ✅ | ~25 $ |
| 5 | **Modal** (ou RunPod) | GPU serverless pour le worker IA | Pay-as-you-go (Modal offre ~30 $/mois de compute sur Starter 🔵) | ~10 à 60 $ selon volume |
| 6 | **Cloudflare** | R2 (stockage/CDN, **egress gratuit**) + Stream (live WebRTC) | Workers Paid + R2 | ~5 à 15 $ |
| 7 | **Google Drive** | Miroir des livrables + vidéos de test | Compte existant | 0 $ |
| 8 | **Serveur SSK 3 To (chez toi)** | Archive froide des masters vidéo | Existant + Cloudflare Tunnel | 0 $ |
| 9 | **Roboflow** (optionnel) | Modèles terrain/joueurs pré-entraînés + annotation | Free puis Starter | 0 puis ~20 $ |
| 10 | **ElevenLabs** (optionnel) | Commentaire IA / voix off | Creator | ~22 $ |
| 11 | **Higgsfield** (optionnel) | Habillage génératif, affiches, teasers | Starter/Plus | ~15 à 49 $ |
| 12 | **Stripe + Wave/Orange Money** 🔴 | Encaissement | — | commissions |

**Budget technique de démarrage réaliste : 60 à 150 $ HT/mois** pour les 3 premiers mois, hors ton abonnement Kimi.

### Fichier `.env` à préparer AVANT de lancer Kimi
```bash
# --- Supabase ---
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=      # jamais côté client, jamais commité
SUPABASE_DB_URL=
# --- Netlify ---
NETLIFY_AUTH_TOKEN=
NETLIFY_SITE_ID=
# --- GPU worker ---
MODAL_TOKEN_ID=
MODAL_TOKEN_SECRET=
# --- Cloudflare ---
CF_ACCOUNT_ID=
CF_API_TOKEN=
CF_R2_ACCESS_KEY_ID=
CF_R2_SECRET_ACCESS_KEY=
CF_R2_BUCKET=eav-media
CF_STREAM_TOKEN=
# --- IA (BYOK : l'utilisateur final pourra mettre les siennes) ---
MOONSHOT_API_KEY=
ROBOFLOW_API_KEY=
ELEVENLABS_API_KEY=
HIGGSFIELD_API_KEY=
# --- Archive froide maison ---
SSK_S3_ENDPOINT=                # ex. https://cold.tondomaine.com
SSK_S3_ACCESS_KEY=
SSK_S3_SECRET_KEY=
```

## 0.3 Économie de crédits Kimi — règles non négociables

Le poste de dépense n°1 d'un projet de cette taille, ce n'est pas le GPU : **c'est l'agent de code qui relit 40 fois les mêmes fichiers**. Applique ces 12 règles.

**Choix du modèle par type de tâche** 🔵 *(tarifs Moonshot lus en novembre 2026, par million de tokens, HT)* :

| Tâche | Modèle | Tarif indicatif in/out | Pourquoi |
|-------|--------|------------------------|----------|
| Architecture, revue de schéma, arbitrage, debug difficile | **kimi-k3.1-pro** (1 M de contexte) | ~2 $ / ~10 $ | Raisonnement long, voit tout le repo |
| Écriture et modification de code (90 % du temps) | **kimi-k2.7-code** / `kimi-for-coding` | ~0,95 $ / ~4 $ | 4× moins cher, taillé pour l'édition multi-fichiers |
| Tâches mécaniques (renommage, tests unitaires, docstrings, i18n) | **kimi-k2.5** | ~0,60 $ / ~3 $ | Le moins cher |
| Lecture de 2 à 8 images (debug visuel du pipeline) | modèle **vision** Kimi | selon palier | Jamais plus de 8 frames |

1. **Un sprint = une session.** Tu ouvres une session Kimi, tu colles le prompt du sprint, tu finis, tu fermes. Pas de session fleuve de 6 heures qui traîne 300 000 tokens d'historique.
2. **Plan d'abord, code ensuite.** Demande toujours : *« Plan uniquement, pas de code. »* Tu valides le plan (10 lignes), puis : *« Exécute le plan. »* Cela évite les réécritures complètes.
3. **`AGENTS.md` doit rester sous 200 lignes.** Il est relu à chaque tour : chaque ligne inutile est payée en boucle.
4. **Jamais de vidéo, d'image de match ou de log brut dans le chat.** Tu donnes un **chemin de fichier** et tu demandes à Kimi d'écrire un script qui lit le fichier. L'IA ne doit jamais « voir » les 135 000 frames d'un match.
5. **Logs : 50 lignes maximum**, ou mieux : `tail -n 30 logs/err.txt > /tmp/x && kimi "lis /tmp/x"`.
6. **Préfixe stable = cache activé.** Garde le même début de prompt entre les tours (le cache coûte ~5 à 10× moins cher que l'entrée normale). Ne réorganise pas `AGENTS.md` sans raison.
7. **Tests exécutés par toi/la CI, pas racontés par le modèle.** `npm test` dans ton terminal, tu ne colles que les lignes d'échec.
8. **Interdiction formelle de générer des données de test volumineuses** avec le modèle (seed SQL de 500 lignes = argent brûlé). Fais générer un **script** `seed.ts` qui boucle.
9. **`/usage` à chaque fin de sprint.** Tu notes le coût réel dans `docs/credits.md`. Si un sprint dépasse 2× l'estimation, tu arrêtes et tu redécoupes.
10. **Fenêtre glissante de 5 h** : sur les offres Kimi Code récentes il n'y a plus de limite hebdomadaire mais une limite glissante sur 5 heures 🔵. Planifie les gros sprints en début de fenêtre.
11. **Pas de refactor esthétique.** Tant que la V1 n'est pas en ligne, chaque « améliore le style » est un crédit volé au produit.
12. **Deux dépôts de contexte, pas trois.** `AGENTS.md` (règles) + `docs/` (spécs). Pas de duplication : si une info est dans le PRD, on n'y revient pas dans le chat.

**Estimation du budget agent pour la V1 complète : 25 à 60 $ HT** si les règles sont tenues ; **200 $ et plus** si elles ne le sont pas. 🟡

## 0.4 Où vit le projet (ta contrainte « continuer partout »)

```
GitHub (source de vérité, privé)
   ├── push automatique à chaque fin de sprint
   ├── GitHub Actions → déploie Netlify + Modal
   └── miroir → Google Drive  (dossier /eAfricaVision/)
          ├── docs/        (ce dossier, PRD, ADR, exports PDF)
          ├── datasets/    (vidéos de test, vérités terrain)
          └── releases/    (archives .zip des versions)
Serveur SSK 3 To (chez toi)
   └── /masters/           (vidéos brutes des matchs, archive froide)
```

Trois commandes, une fois configurées, suffisent pour reprendre le travail depuis n'importe quelle machine :
```bash
git clone git@github.com:<toncompte>/eafrica-vision.git && cd eafrica-vision
rclone sync gdrive:eAfricaVision/datasets ./data --progress   # récupère les vidéos de test
cp .env.example .env && nano .env                              # tes clés
```

---
