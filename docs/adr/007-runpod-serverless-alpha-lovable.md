# ADR 007 — RunPod Serverless et Alpha GPU local pour Lovable

## Contexte

Lovable (`hihhejjzbbjwhwjsyaig`) et le dépôt historique (`vxhxqqcsumbnazxourqe`) ont des schémas séparés. Le navigateur Lovable obtient un ticket HMAC et appelle `POST /analyze/{video_id}`, puis lit la ligne `videos`. Le moteur C12 produit des Parquet et un résumé différents de `result.json` sur Modal. C6 utilise déjà RF-DETR et le GPU Windows a été détecté avec 8 Gio de VRAM. L'audit transmis par Miad cite 1 140 FCFA HT par match et 2 900 FCFA HT en plein découpage. Ces montants sont des références à vérifier.

## Options

- Modal GPU avec le système de paiement actuel.
- RunPod Serverless queue-based et workers Flex, avec un consommateur GPU local pour les premiers essais.
- Pods GPU permanents, avec coût d'inactivité.

## Décision

- Garder Postgres comme source de vérité. Le SQL `worker/runpod/jobs.sql` cible Lovable Cloud. Il crée une file dédiée à l'analyse, avec une révision dérivée des octets et des réglages, une réservation atomique, un bail de cinq minutes, un heartbeat de 30 s et trois tentatives avec délai. La route SQL ne change que les prochaines réservations. Une tentative déjà engagée termine sur son fournisseur.
- Exporter un média finalisé dans le bucket R2 privé d'entrée. Le distributeur signe une lecture et trois écritures dans le bucket privé de sortie. Chaque tentative a son propre préfixe. Un worker expiré peut consommer du calcul jusqu'à la fin de son appel, mais ne peut plus publier son résultat. Après une interruption, la vidéo et les réglages sont repris à partir de R2 et l'analyse redémarre. En cas de réponse RunPod perdue au POST, une tentative de reprise peut également coûter du GPU.
- Réutiliser le pipeline C12, ByteTrack et la calibration par carte. Sur plan fixe avec quatre coins, ajouter une projection en mètres assistée tant que le cadre correspond au repère. La vidéo garde ses coordonnées d'origine. Si le cadre ne correspond plus, le détecteur revient au plein cadre et la projection assistée est suspendue.
- Pour les plans larges, commencer par le rectangle du terrain avec marge de 5,5 %. Faire une première passe en lots et activer les tuiles qui touchent le polygone élargi sur une image échantillonnée sur trois lorsque le ballon manque ou que les joueurs sont petits. Fusionner par classe et image. Mesurer séparément le temps de détection et la facture. La cadence de départ du pilote est 5 i/s pour l'analyse et un lot de 4. AMP CUDA utilise FP16 pour les opérations compatibles du détecteur.
- Enregistrer la version des poids et du conteneur, le type de GPU, la cadence, la surface du ROI, le nombre de tuiles, la durée, la VRAM allouée/réservée, les temps de transfert, de file, d'exécution, d'inférence et le temps facturé. Comparer précision et rappel joueur et ballon à IoU 0,5 sur les mêmes annotations et relever le coût HT du cas large et du cas courant. Le seuil de 2 points de baisse maximale par métrique et par classe est proposé pour validation produit. Demander à Claude de comparer aussi couverture du ballon, suivi et stabilité de projection.
- Valider le Club seulement après des matchs réels complets sous 500 FCFA HT chacun, avec 375 FCFA HT comme cible, la qualité approuvée et un parcours Lovable de bout en bout. À 500 FCFA HT, 40 analyses consomment 20 000 FCFA HT sur les 39 900 FCFA HT de revenu, avant les autres coûts du Club.

## Conséquences

Le GPU local peut analyser les jobs soumis depuis un serveur de confiance avec des poids approuvés, après configuration des deux buckets et de la base de test. Le code local et RunPod partage le même moteur. L'électricité et l'usure restent à la charge du projet. Les tokens R2 et Supabase restent sur le serveur de distribution. Le conteneur reçoit des URLs signées et n'a pas de clé de base.

Le raccordement Lovable reste une étape de mise en service. Le worker actuel assemble la vidéo sur un volume Modal, et son contrat de sortie couvre équipes, événements, vignettes et recalcul. Il faut exporter le fichier assemblé et les réglages validés avant l'enqueue et brancher le retour des Parquet au post-traitement Lovable avant d'émettre `events_review`. Conserver l'autorisation du ticket, déduire l'identité de la vidéo de la route et du ticket vérifié, ignorer toute URL de rappel fournie par le navigateur et signer uniquement vers le callback connu. Le job-id peut être renvoyé comme `call_id` pour préserver la forme de la réponse. Le relais contient la procédure de validation.

Références : [facturation Serverless](https://docs.runpod.io/serverless/pricing), [facturation et crédits RunPod](https://docs.runpod.io/accounts-billing/billing), [URLs présignées R2](https://developers.cloudflare.com/r2/api/s3/presigned-urls/).

## RunPod Serverless — passation Claude Cowork du 04/12/2026

**Base Git** `miad385/sunu-match`, `origin/c12-web` à `7ef1d12`. Branche de livraison `codex/runpod-serverless`. **Projet Lovable** `25fa0abd-8862-4286-b36e-e8172fe04756`, code consulté à `61da1ac`, base `hihhejjzbbjwhwjsyaig`. La base historique `vxhxqqcsumbnazxourqe` conserve son propre schéma.

**Livraison** `worker/runpod/{Dockerfile,engine.py,handler.py,dispatch.py,jobs.sql,test_queue.sql,benchmark.py}`, l'ADR 007, l'état du projet et la passation. `engine.py` réutilise RF-DETR, ByteTrack et la calibration du moteur C12. Le C6 distant utilisait déjà RF-DETR. Le GPU local RTX 4070 Laptop peut exécuter le moteur actuel avec le venv C6/C12 mis à niveau. Aucun crédit Lovable ni paiement RunPod consommé pour cette livraison.

**Vérifié par Codex** : 134 tests worker réussis et 1 test GPU historique désélectionné. Ruff et compilation Python réussis. PGlite sur un schéma minimal : droits, déduplication, bail, reprise et rejet d'une écriture tardive. Transfert R2 simulé, filtrage d'URL, calcul d'IoU et de coût HT exercés. Sur la RTX 4070 Laptop, une vidéo synthétique de 0,6 s a exécuté les deux précisions avec trois images en ROI et six tuiles. Aucun coût ou chiffre de précision utilisable pour le Club n'en découle. Image Linux, services réels et benchmark de 90 min restent à valider.

### 1. Activer RunPod dans Claude Cowork

Dans un terminal :

```sh
claude plugin marketplace add runpod/runpod-plugins-official
claude plugin install runpod@runpod
```

Dans la session Claude, lancer `/reload-plugins`, puis `/mcp` → `runpod` → **Sign in with Runpod**. Miad approuve OAuth. Demander « Liste mes endpoints RunPod » pour vérifier l'appel MCP. Dans Codex, le plugin officiel 2.4.4 est installé, `codex mcp login runpod` a réussi et `codex mcp list` indique **OAuth**. Claude doit établir sa propre connexion. Recharge ponctuelle possible dès 10 $ selon RunPod. La cryptomonnaie est prise en charge sous réserve du contrôle d'identité du prestataire. Confirmations à obtenir dans le checkout du compte de Miad avant paiement : disponibilité USDT, réseau, frais et montant crédité.

### 2. Vérifier Supabase et R2 sur un projet de test

1. Dans l'éditeur SQL du **projet de test Lovable**, vérifier `select current_database(), to_regclass('public.videos'), to_regclass('public.jobs');`. Confirmer la base dans les paramètres du projet et une colonne `public.videos.id` de type UUID. Si `public.jobs` existe, comparer les schémas avant application. Faire appliquer `worker/runpod/jobs.sql` à l'instance de test. Après validation, enregistrer le schéma dans le référentiel Lovable via son processus habituel.
2. Créer une vidéo synthétique via l'interface de test. Dans la même session SQL, exécuter `select set_config('sunu.test_video','UUID_DE_TEST',false);` avant `worker/runpod/test_queue.sql`. Ce script vérifie droits, doublons, bail, reprise et refus de clôture tardive. Lancer ensuite deux consommateurs simultanés, soumettre deux fois la même révision, interrompre le gagnant et vérifier qu'une seule tentative est publiée après expiration. Vérifier avec deux comptes synthétiques que le second ne voit ni la vidéo privée ni les résultats du premier.
3. Créer un bucket R2 privé d'entrée et un autre de sortie. Désactiver l'accès public `r2.dev` et les domaines publics sur les deux. Configurer une clé serveur limitée à ces buckets. Tester sur un objet synthétique le refus d'un GET anonyme, le succès du GET signé, le refus avec une autre clé objet, une méthode différente ou après expiration. Vérifier que les sorties restent sous le préfixe de leur tentative et que seule la référence validée en base est présentée à l'utilisateur. Retirer les objets de test selon le processus de rétention du projet.
4. Garder sur le distributeur uniquement `SUNU_SUPABASE_URL`, `SUNU_SUPABASE_SERVICE_ROLE_KEY`, `SUNU_R2_HOST` (hôte R2 sans protocole), `SUNU_R2_ACCESS_KEY_ID`, `SUNU_R2_SECRET_ACCESS_KEY`, `SUNU_R2_INPUT_BUCKET`, `SUNU_R2_OUTPUT_BUCKET`. Le conteneur distant reçoit `SUNU_R2_HOST` et des URLs signées par tentative. Définir `RUNPOD_API_KEY` et `SUNU_RUNPOD_ENDPOINT` sur le distributeur distant ou l'hôte de benchmark. Les secrets restent dans les outils concernés.

### 3. Alpha GPU local et raccordement Lovable

Depuis la racine de la branche, dans un environnement Python 3.12 et CUDA du Studio qui possède déjà FFmpeg :

```powershell
python -m pip install -e "worker[infer]"
python -m pip install --no-deps "trackers==2.7.0"
$env:SUNU_RFDETR_WEIGHTS = "$env:USERPROFILE/.roboflow/models/rf-detr-base.pth"
python worker/runpod/dispatch.py consume local
```

Dans un second terminal avec les mêmes paramètres serveur :

```powershell
python worker/runpod/dispatch.py enqueue UUID_VIDEO CHEMIN_VIDEO CHEMIN_OPTIONS_JSON
```

Options pour caméra tactique fixe : `{"camera":"fixed","corners":[[0.15,0.22],[0.85,0.22],[0.92,0.82],[0.08,0.82]],"pitch":{"length_m":43,"width_m":24},"reference_ms":0,"sample_fps":5,"batch_size":4,"tiles":true,"tile_every":3}`. Remplacer coins, dimensions et référence par les données réelles. Le résultat pilote est disponible dans la ligne interne `jobs` et le bucket de sortie. Le pilote local évite une dépense GPU cloud. Il requiert la configuration R2 et Supabase avant le premier match.

Sur une prévisualisation Lovable, raccorder le serveur derrière `POST /analyze/{video_id}` à `enqueue` de `dispatch.py`, après validation du ticket HMAC, vérification des droits et lecture du média assemblé par le worker actuel. Utiliser les coins confirmés dans le même repère que le fichier analysé et renvoyer le job-id comme `call_id`. Le serveur doit lire le résultat du job de la révision courante et alimenter le post-traitement Lovable, les vignettes, les équipes et le recalcul avant de mettre la ligne vidéo à `events_review`. Ce raccordement reste à implémenter et à tester avec le worker Lovable de référence. L'API du navigateur garde sa forme. Préparer le consommateur CPU `python worker/runpod/dispatch.py consume runpod`, puis basculer uniquement les nouvelles réservations avec `update public.sunu_worker_route set provider = 'runpod' where singleton;`. Pour revenir au GPU local, remplacer `runpod` par `local`. Prévoir un superviseur pour les consommateurs. Le routage du pilote ne dépend pas d'un déclenchement pg_cron.

### 4. Benchmark après validation du dépôt par Miad

Sur un hôte Docker, préparer un répertoire de build privé en dehors de Git. À partir de la racine du dépôt :

```powershell
$buildDir = Join-Path $env:TEMP ("sunu-runpod-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path "$buildDir/runpod" -Force | Out-Null
Copy-Item worker/pyproject.toml $buildDir
Copy-Item worker/src "$buildDir/src" -Recurse
Copy-Item worker/runpod/Dockerfile,worker/runpod/handler.py,worker/runpod/engine.py "$buildDir/runpod"
Copy-Item "$env:USERPROFILE/.roboflow/models/rf-detr-base.pth" "$buildDir/runpod/rf-detr-base.pth"
$checkpointSha = "d8f70210e425a4a4234d547737f57500bcc4ac24a333b99e33d9d5a371e0b80f"
docker build --platform linux/amd64 -f "$buildDir/runpod/Dockerfile" --build-arg "SUNU_WEIGHTS_SHA256=$checkpointSha" -t sunu-runpod:pilot "$buildDir"
```

Pousser cette image sous un tag immuable dans le registre autorisé, puis créer un **endpoint Serverless queue-based de test**, workers actifs 0, flex max 1, un seul SKU GPU, timeout d'exécution 14 400 000 ms et TTL 18 000 000 ms via la politique de requête, délai d'inactivité court et disque dépassant source + modèles + sorties. Configurer `SUNU_R2_HOST` et `SUNU_BENCHMARK=1` sur cet endpoint. Obtenir l'accord de Miad sur la borne de dépense avant soumission. Faire un smoke test sur un clip autorisé. Consigner le GPU, le digest de l'image, le SHA des poids, les paramètres et l'identifiant de l'endpoint. Isoler chaque passage de facturation jusqu'au retour à zéro des workers ou renseigner uniquement le total agrégé établi par le fournisseur.

Hors Git, préparer le manifeste JSON contenant `source_key`, `match_type` et `options`, puis `annotations` indexées par numéro d'image d'origine échantillonnée. Exemple partiel : `"annotations":{"0":[{"cls":"player","xyxy":[10,20,45,110]}],"5":[{"cls":"ball","xyxy":[67,99,75,107]}],"10":[]}`. Annoter exhaustivement les deux classes sur les images retenues, en incluant les petits ballons distants et des images sans objet. Le pas est `round(fps_video / sample_fps)` avec un minimum de 1. Répéter pour une captation courante et une caméra tactique, puis comparer aussi un passage tactique de référence sans optimisation ROI/cadence de tuiles.

```powershell
python worker/runpod/benchmark.py run CHEMIN_MANIFESTE_JSON CHEMIN_RAPPORT_JSON
python worker/runpod/benchmark.py bill CHEMIN_RAPPORT_JSON CHEMIN_RELEVE_JSON --usd-to-xof TAUX_VERIFIE
```

Le relevé est indexé par ID RunPod et contient `gpu_billed_seconds`, `gpu_usd_ht`, `runpod_storage_usd_ht`, `r2_usd_ht`, `other_usd_ht` et `evidence` (référence, fenêtre UTC et répartition documentée). Relever les données effectives dans Billing Explorer/MCP. Si RunPod ne fournit qu'un coût de calcul isolé sur un GPU à tarif unique, dériver les secondes avec le tarif effectif et noter l'arrondi. Sans ventilation attribuable, garder le total agrégé et classer le coût FP16 par match comme non prouvé. Renseigner le taux USD/XOF daté. Séparer un démarrage à froid d'un passage à chaud dans le rapport. Reporter aussi couverture du ballon, continuité des pistes, confiance et stabilité du recalage. Les horloges CUDA et `executionTime` sont des mesures techniques. La dépense inclut les démarrages, l'inactivité et les reprises selon le relevé. Le seuil Club exige **moins de 500 FCFA HT** par match réel dans les deux profils, **375 FCFA HT** comme cible, pas plus de 2 points de baisse sur la précision et le rappel par classe comme critère proposé, et validation du parcours Lovable par Miad.

Références : [installation officielle](https://docs.runpod.io/agent-setup), [crédits et paiements](https://docs.runpod.io/accounts-billing/billing), [prix Serverless](https://docs.runpod.io/serverless/pricing), [requêtes asynchrones](https://docs.runpod.io/serverless/endpoints/send-requests).
