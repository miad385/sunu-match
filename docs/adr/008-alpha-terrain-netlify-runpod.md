# ADR 008 — Alpha terrain sur Netlify, GPU local puis RunPod

## Contexte

Miad a détaché Lovable. Netlify héberge la PWA officielle du dépôt `miad385/sunu-match`. Les matchs de l’Alpha doivent pouvoir être testés depuis le Bureau sans crédit GPU cloud, y compris avec une connexion intermittente. La PR #10 contient le moteur RF-DETR, ByteTrack, homographie et benchmark.

## Options

- Lancer la détection dans le navigateur ou dans Netlify. Écarté pour les exigences GPU, la durée des traitements et les ressources des téléphones.
- Maintenir deux files selon l’hébergeur. Écarté pour le risque de doublons et la divergence des API.
- Conserver le Studio PC autonome et `public.jobs` pour le traitement des médias envoyés. R2 sert aux échanges de l’orchestrateur avec RunPod Serverless.

## Décision

- Studio PC sur `127.0.0.1:48763` pour l’essai sans crédit cloud. La console PC des super administrateurs donne accès au Studio et présente l’état du traitement en ligne. Les séquences déjà capturées restent sur le téléphone tant que leur envoi est en attente. Le brouillon et les segments sont restaurés après fermeture depuis le même profil navigateur.
- Netlify utilise la base C12. `0022_runpod_queue.sql` ajoute une demande distante autorisée par un mode administrateur actif, unique par enregistrement, puis le verrou existant `FOR UPDATE SKIP LOCKED`. Une soumission dont l’identifiant RunPod a été persisté est reprise avec le même identifiant après expiration de son bail. Une réponse ambiguë dépourvue d’identifiant impose un rapprochement manuel RunPod avant toute décision de réessai.
- Le nouveau point d’entrée `worker/runpod/dispatch_c12.py` orchestre depuis un environnement de confiance. Il déplace le proxy privé vers `sunu-match-netlify-input`, signe les échanges vers `sunu-match-netlify-output`, conserve les Parquet dans R2 et rend le résumé et la frise au format C12. Les droits R2 et Supabase restent dans l’orchestrateur. La clé RunPod reste côté serveur. Le conteneur GPU reçoit des liens signés limités aux objets concernés.
- Le worker RunPod utilise RF-DETR FP16 par lots, ByteTrack et le contour C12 pour rogner avant les tuiles. Avec un ancrage stable, une image sur trois peut demander des tuiles selon la taille des joueurs et la détection du ballon. Si l’ancrage décroche, le moteur reprend le cadre entier et suspend les tuiles. L’homographie rectangulaire exige quatre coins fiables. Certaines stratégies de recalage C12, notamment la carte du complexe et la ligne de fond, devront être raccordées et comparées sur des matchs réels. La correction d’équipes est à valider pour une analyse initialement calculée par RunPod.
- Le mode en ligne dépend de `VITE_RUNPOD_QUEUE_ENABLED=true` après recette. Le consommateur exige aussi `SUNU_RUNPOD_ENABLED=1` et `--allow-billed`. Endpoint `Queue`, zéro worker actif, au plus un worker pendant la recette, sans ouverture de l’offre Club avant rapprochement des coûts et validation de précision.

## Conséquences et recette

1. Ouvrir [Alpha terrain Netlify](https://terrain-alpha--sunu-match.netlify.app), se connecter en réseau et installer la PWA. Sur iPhone utiliser Safari → Partager → Ajouter à l’écran d’accueil. Sur Android utiliser le bouton d’installation ou le menu Chrome.
2. Créer un match privé, renseigner format, dimensions, équipes et caméra. Faire un clip de 60 à 90 secondes, activer le mode avion, mettre en pause, fermer, rouvrir et vérifier que le brouillon et les segments reviennent. Sur iPhone, filmer dans la caméra système puis importer l’original. Une fermeture forcée peut interrompre le segment en cours. Les segments déjà enregistrés sont conservés tant que les données de l’application existent.
3. Quand le navigateur ne reconnaît pas le type du réseau, choisir « Envoi manuel » après vérification du Wi-Fi. La captation intégrée garde le combiné au premier plan pour enregistrer. Pour le premier match complet, conserver un original pris avec la caméra native ou tactique et le transférer au PC. Les imports uniques au-delà de la limite Supabase Free restent sur l’appareil et passent au Studio pour le test complet.
4. Double-cliquer sur « SUNU MATCH Studio Alpha » sur le Bureau. Choisir le fichier original, placer les repères si disponibles, lancer l’analyse et relever durée d’aperçu, durée GPU, erreurs et présence du lecteur et du rapport. Consigner tout incident sans envoyer la vidéo à un fournisseur cloud.
5. Après revue des droits, Miad applique `supabase db push --linked --dry-run`, vérifie que la référence est `vxhxqqcsumbnazxourqe`, puis applique `supabase db push --linked`. Exercer `worker/runpod/test_c12_queue.sql` dans une base de recette. Depuis un terminal local, `python worker/runpod/check_r2.py --prompt` vérifie les liens signés et le périmètre des deux buckets avec deux invites masquées. Sur le serveur, exécuter la même commande sans `--prompt` avec les identifiants injectés par le coffre.
6. Depuis la racine, construire `docker build -f worker/runpod/Dockerfile -t sunu-match-netlify-runpod:alpha worker`. Le Dockerfile récupère le checkpoint COCO officiel et vérifie son SHA-256. Publier l’image vérifiée dans un registre autorisé et créer un nouvel endpoint RunPod `sunu-match-netlify-alpha`, CUDA 12.8 minimum. Utiliser un jeton R2 **Object Read & Write** limité aux deux buckets Netlify. Depuis un serveur d’orchestration, renseigner `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUNU_R2_HOST`, `SUNU_R2_INPUT_BUCKET`, `SUNU_R2_OUTPUT_BUCKET`, `SUNU_R2_ACCESS_KEY_ID`, `SUNU_R2_SECRET_ACCESS_KEY`, `SUNU_RUNPOD_ENDPOINT` et `RUNPOD_API_KEY`. Pour la preuve de raccordement après accord budgétaire, utiliser `SUNU_RUNPOD_ENABLED=1` et `python worker/runpod/dispatch_c12.py --allow-billed --once` depuis la racine. Supprimer les données de recette à l’issue de la durée convenue.
7. Après confirmation du dépôt et du budget de deux exécutions, créer un manifeste de benchmark avec `source_key`, `match_type`, `options` et `annotations` de classes `player` et `ball` sur des images communes. Utiliser un endpoint de benchmark avec `SUNU_BENCHMARK=1`. Exécuter `python worker/runpod/benchmark.py run MANIFEST.json RAPPORT.json`, puis `python worker/runpod/benchmark.py bill RAPPORT.json FACTURATION.json --usd-to-xof TAUX_DU_JOUR`. Conserver les preuves de facturation et comparer précision/rappel FP16 et FP32. Seuil sous 500 FCFA HT, cible 375 FCFA HT. Le temps d’exécution API ne vaut pas preuve de facturation.

## Rôles après stabilisation

- Recruteur en bêta privée. D’abord revue vidéo, dossard validé et extraits privés. Ajouter la caméra de suivi et ses interruptions après mesure des erreurs de réattribution.
- Arbitre en pilote fédération. D’abord annotations horodatées et extraits privés pour la formation, avec validation humaine et contrôle des droits.
- Supporter après validation de la diffusion. D’abord accès mobile léger aux extraits autorisés par le club. Étudier le direct avec un budget de diffusion dédié.
