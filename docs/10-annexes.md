<!-- eAfrica Vision — extrait du dossier de déploiement v1.0 -->

# PARTIE 10 — ANNEXES

## 10.1 Bibliothèque de prompts courts réutilisables (à garder sous la main)

**Débloquer un bug sans brûler des crédits**
```
Bug : [une phrase]. Fichier suspect : [chemin]. Erreur (30 lignes max) :
[coller]
Ne lis que ce fichier et ses imports directs. Donne-moi 3 hypothèses classées par
probabilité, puis le test minimal qui discrimine entre elles. Pas de correctif pour l'instant.
```

**Faire écrire une ADR**
```
Décision à trancher : [sujet]. Contraintes : [budget, équipe de 1, marché africain, mobile].
Écris docs/adr/NNN-[slug].md : Contexte, 3 options avec avantages/inconvénients chiffrés,
Décision recommandée, Conséquences négatives acceptées. 400 mots maximum. Pas de code.
```

**Optimiser un coût mesuré**
```
Voici les coûts réels des 20 derniers jobs (jobs.cost_cents, extraits SQL ci-dessous) :
[coller]
Identifie les 3 postes les plus coûteux et propose, pour chacun, une optimisation avec le gain
estimé en pourcentage et le risque de perte de qualité. Ne modifie rien.
```

**Revue de sécurité avant mise en ligne**
```
Relis uniquement supabase/migrations/*.sql et supabase/functions/**. Cherche :
politique RLS manquante, fonction security definer trop permissive, secret journalisé,
URL signée de durée excessive, endpoint sans authentification. Liste les failles classées
par gravité, avec le correctif SQL exact. N'applique rien.
```

**Préparer un sprint**
```
Lis docs/02-prd.md et docs/03-architecture.md. Pour le Sprint [N], donne-moi :
la liste des fichiers à créer/modifier, l'ordre d'écriture, les 5 pièges probables sur ce
périmètre, et le découpage en 3 lots pour que chaque lot soit testable seul. Pas de code.
```

**Faire le point sur les crédits**
```
/usage
Puis ajoute une ligne à docs/credits.md : date, sprint, tokens entrée/sortie, coût estimé HT,
et une phrase sur ce qui a coûté le plus cher.
```

## 10.2 Aide-mémoire des commandes

```bash
# Développement
npm run dev                         # front + supabase local
supabase start | stop | db reset    # base locale
supabase gen types typescript --local > packages/shared/src/db.types.ts
supabase db push                    # applique les migrations distantes
supabase functions deploy job-dispatch

# Worker
cd worker && pip install -e ".[dev]"
python -m eav.cli --video data/clips/m01_extrait.mp4 --profile 105x68 --stage all
modal deploy modal_app.py           # déploiement GPU
modal app logs eav-worker           # journaux

# Mesure
python -m eav.truth --pred data/out/events.parquet --truth data/truth/match01.csv

# Données et sauvegardes
rclone copy gdrive:eAfricaVision/datasets/ ./data/raw/ --progress
./scripts/sync-drive.sh
pg_dump "$SUPABASE_DB_URL" | gzip > backup-$(date +%F).sql.gz

# Déploiement
git push                            # déclenche la CI puis Netlify
netlify deploy --prod               # si besoin manuel
```

## 10.3 Requêtes SQL d'exploitation à garder

```sql
-- Santé de la file de travaux
select type, status, count(*), round(avg(extract(epoch from finished_at-started_at))) as sec_moy
from jobs where queued_at > now() - interval '24 hours' group by 1,2 order by 1,2;

-- Coût réel par match (alimente les COGS du module 06)
select m.id, m.kickoff_at, round(sum(j.cost_cents)/100.0, 4) as cout_usd_ht,
       round(sum(j.gpu_seconds)) as gpu_s, m.confidence
from matches m join jobs j on j.match_id = m.id
group by m.id, m.kickoff_at, m.confidence order by 3 desc limit 20;

-- Qualité : matchs où le score automatique a été corrigé à la main
select count(*) filter (where score_source = 'validated')::float
       / nullif(count(*),0) as taux_correction
from matches where created_at > now() - interval '30 days';

-- Stockage consommé par offre (surveillance de la dette qui grossit)
select coalesce(s.plan,'free') as offre, round(sum(r.bytes)/1e9, 1) as go
from recordings r join matches m on m.id = r.match_id
left join subscriptions s on s.owner_id = m.owner_id
group by 1 order by 2 desc;
```

## 10.4 Liste de contrôle « Definition of Done » (module `09` §5, à coller dans chaque PR)

- [ ] Les critères d'acceptation du sprint sont satisfaits
- [ ] Tests écrits et passants (unitaires + intégration pertinents)
- [ ] Aucun secret, aucune clé, aucune URL signée dans le code ni dans les journaux
- [ ] RLS vérifiée si le périmètre touche la base
- [ ] Journalisation structurée et coût mesuré si le périmètre touche le worker
- [ ] Toute statistique affichée porte `confidence` et `source`
- [ ] Tous les prix affichés sont libellés **HT**
- [ ] Documentation à jour (README ou ADR)
- [ ] Déployable sans intervention manuelle
- [ ] `docs/credits.md` mis à jour

## 10.5 Glossaire

| Terme | Explication simple |
|-------|--------------------|
| **Homographie** | Matrice 3×3 qui traduit un point de l'image en un point du terrain. C'est ce qui permet de dire « ce joueur est à 32 mètres du but » au lieu de « à 480 pixels du bord ». |
| **Points-clés du terrain** | Repères reconnaissables (coins, rond central, surfaces) qui servent à calculer l'homographie. |
| **Suivi (tracking)** | Donner un numéro stable à chaque joueur d'une image à l'autre. |
| **ReID** | Retrouver le même joueur après qu'il a été caché derrière un autre. |
| **Action spotting** | Dire à quelle seconde exacte s'est produite une passe, un tir, un but. |
| **Parquet** | Format de fichier compressé pour les gros tableaux de données. Cent fois plus efficace qu'une base pour des trajectoires. |
| **TUS** | Protocole d'upload reprenable : si la connexion coupe, on redémarre où on en était. |
| **WHIP / WHEP** | Façons modernes d'envoyer (WHIP) et de recevoir (WHEP) de la vidéo en direct avec très peu de latence. |
| **HLS** | Découpage de la vidéo en petits morceaux pour la lecture sur n'importe quel réseau. |
| **Egress** | Le trafic sortant. C'est ce que la plupart des hébergeurs facturent très cher — et que Cloudflare R2 ne facture pas. |
| **RLS** | Sécurité au niveau des lignes de la base : chaque utilisateur ne voit que ce qui lui est autorisé, directement en base. |
| **COGS** | Coût direct de production d'une unité vendue. Ici : le coût cloud d'un match analysé. |
| **AGPL-3.0** | Licence qui oblige à publier son propre code source si on l'utilise dans un service en ligne. À éviter absolument dans un SaaS propriétaire. |
| **BYOK** | « Apporte ta propre clé » : l'utilisateur branche son compte chez un fournisseur d'IA et paie sa consommation. |

## 10.6 Tes 7 prochaines actions, dans l'ordre

1. **Aujourd'hui, 10 minutes** : activer l'authentification à deux facteurs sur GitHub, Supabase, Netlify, Cloudflare, Moonshot/Kimi.
2. **Aujourd'hui, 30 minutes** : ouvrir les comptes du tableau §0.2, remplir `.env`, créer le dépôt privé `eafrica-vision`.
3. **Aujourd'hui, 10 minutes** : coller `AGENTS.md` (§5.1) à la racine, découper ce document en `docs/01` à `docs/08` (§5.5), commit, push.
4. **Demain, 2 heures** : lancer le **Sprint 0**, puis le **Sprint 1**. Noter le coût réel dans `docs/credits.md`.
5. **Cette semaine** : uploader ta vidéo de match sur Drive dans `eAfricaVision/datasets/`, en extraire un clip de 3 minutes contenant un but, et **annoter la vérité terrain** (§7.2). C'est 90 minutes de ton temps qui déterminent la qualité de tout le reste.
6. **Cette semaine** : prendre contact avec **un** organisateur de compétition (ODCAV, navétanes, ou dans le réseau FESSEDA) pour un engagement de pilote en mars. Pas de produit à montrer : juste la promesse et la date. Son « oui » oriente toutes tes priorités produit.
7. **Avant le lancement public** : 🔴 rendez-vous avec un juriste sénégalais sur le droit à l'image, les mineurs et la conformité CDP. Ne pas lancer sans.

---

## 10.7 Réserves et limites de ce document

- 🟡 Tous les chiffres de marché, de prix et de performance marqués d'un losange jaune sont des **hypothèses de travail** à confirmer sur le terrain. Les plus critiques : le consentement à payer des segments S1 et S2, et les taux de détection atteignables sur vidéo de téléphone.
- 🔵 Les tarifs, limites de plateformes et noms de modèles ont été relevés fin novembre 2026 et **bougent vite** (les tarifs des modèles ont changé plusieurs fois en 2026). Vérifie chaque prix sur la page officielle du fournisseur avant tout engagement budgétaire.
- 🔴 Rien de ce qui touche au juridique, au fiscal, au droit à l'image, aux mineurs ou à la protection des données ne constitue un avis professionnel. Ce sont des modèles de travail : **fais-les valider par un avocat et un expert-comptable au Sénégal avant de signer, de publier ou d'encaisser.**
- Les performances du pipeline IA dépendront fortement de la qualité réelle de tes vidéos. L'architecture est conçue pour que cela se traduise par une **confiance plus basse affichée honnêtement**, jamais par un échec. C'est cette discipline, plus que la performance des modèles, qui fera la différence entre un produit utilisé et une démonstration abandonnée.

---

## Sources des données externes utilisées

- **Kimi / Moonshot** : Kimi Code (CLI, bureau, VS Code, intégrations tierces), modèles et tarifs par million de tokens (K3.1 Pro, K3, K2.7 Code, K2.6, K2.5), fonctionnement des quotas et de la fenêtre glissante de 5 h — pages officielles Kimi (aide, tarification API) et relevés de tarifs tiers, novembre 2026.
- **Détection d'objets** : comparatif RF-DETR (Apache 2.0 pour les tailles Nano à Large) / YOLO26 (AGPL-3.0, janvier 2026), Roboflow et Ultralytics.
- **Vision football open source** : dépôt `roboflow/sports` (détection joueurs/ballon, 32 points-clés de terrain, ByteTrack, classification d'équipes par SigLIP+UMAP+KMeans, radar par homographie), tutoriel Roboflow sur la calibration par points-clés, bibliothèque `soccer-cv`, projet Eagle.
- **Recherche** : SoccerNet — Game State Reconstruction (dataset et métrique GS-HOTA, CVPR 2024), solution lauréate 2024 (détection + estimation des paramètres caméra + suivi avec ReID, orientation et lecture de dossards), Ball/Team Action Spotting (12 classes : passe, conduite, tête, centre, tir, tacle, etc.), défis 2025-2026 incluant l'estimation de profondeur monoculaire.
- **Plateformes** : limites des fonctions Netlify (10 s en synchrone, 26 s sur Pro, 15 min en arrière-plan avec charge utile d'entrée réduite) ; Supabase Storage (50 Mo par fichier en offre gratuite, limite globale configurable jusqu'à 500 Go sur offre payante, uploads reprenables TUS par morceaux de 6 Mo, ~0,021 $/Go/mois au-delà du quota) ; Cloudflare Stream (5 $/1 000 min stockées, 1 $/1 000 min livrées, WebRTC WHIP/WHEP en disponibilité générale depuis le 15 octobre 2026, latence annoncée sous 500 ms).
- **GPU serverless** : relevés de tarifs Modal (H100 ~0,001097 $/s soit ~3,95 $/h ; A100 80 Go ~2,50 $/h ; L4 ~0,80 $/h), RunPod (L4 à partir de ~0,48 $/h, H100 selon tier), Replicate — août à novembre 2026.
- **Navigateurs mobiles** : limitations documentées de `MediaRecorder` sur iOS pour les enregistrements longs (plantages, fichiers tronqués, régressions signalées sur WebKit), support MP4 natif sur Safari, inférence navigateur via ONNX Runtime Web et WebGPU (Chrome/Edge 113+, Safari 18+, support mobile limité), LiteRT.js.
- **Concurrence** : Veo Cam 3 et Veo Cam 3 5G (panorama 180° recadré en suivi 1080p, ~1,25 kg, 4,5 à 6,5 h d'autonomie, abonnement obligatoire par caméra, caméra ~999 € et abonnement ~45 à 165 €/mois selon la taille du programme), comparatif Veo/Pixellot/Hudl Focus/Trace/Spiideo/XBotGo, Spiideo à partir de ~3 125 $/an, tarifs club Hudl publiés (500 / 1 000 / 2 500 $ par équipe et par an).
- **Génératif vidéo** : état du marché fin 2026 (Veo 3.1, Kling 3.0, Seedance, WAN, Hailuo ; Sora 2 et son API arrêtés en septembre 2026), suite Higgsfield comme agrégateur multi-modèles.

**Fin du document.** Version 1.0 — à amender au fil des sprints. Les sections à faire évoluer en priorité : la Partie 7 (mesures réelles) et la Partie 1.6 (prix, après le premier test terrain).
