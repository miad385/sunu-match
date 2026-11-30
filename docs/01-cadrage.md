<!-- eAfrica Vision — extrait du dossier de déploiement v1.0 -->

# PARTIE 1 — CADRAGE STARTUP FACTORY (modules `00`, `01`, `02`, `03`, `04`, `06`, `07`, `21`)

## 1.1 Fiche d'identité projet (sortie du `/diagnostic`, pré-remplie)

| Champ | Valeur |
|-------|--------|
| **Nom** | eAfrica Vision — marque publique **SUNU MATCH** |
| **Secteur** | SportsTech / Vision par ordinateur / SaaS vidéo B2C+B2B |
| **Pays / juridiction** | Sénégal (Dakar) · marché primaire Afrique de l'Ouest francophone · 🔴 structure juridique et conformité données à valider localement (CDP Sénégal) |
| **Type** | SaaS vertical avec composante IA lourde (traitement vidéo asynchrone) + PWA mobile-first |
| **Stade** | Idée cadrée, actif technologique réutilisable (écosystème eAfrica, FESSEDA, eachampionship), pas encore de MVP |
| **Objectif prioritaire** | **Créer et lancer** une V1 utilisable par un match amateur réel en moins de 8 semaines |
| **Équipe** | Solo fondateur + agents IA (Kimi) ; renfort ponctuel 🟡 |
| **Secteur réglementé** | Oui : données personnelles, **images de mineurs**, biométrie potentielle → 🔴 |
| **Échéance visée** | V1 publique : **février 2027** 🟡 — alignée sur une saison de navétanes/ODCAV |
| **Top-3 risques** | (1) Qualité IA sur vidéo téléphone instable · (2) Coût de stockage/diffusion vidéo · (3) Droit à l'image et consentement des mineurs |

## 1.2 Score de maturité estimé (grille OS §5.3)

| Dimension | Note /10 | Commentaire |
|-----------|----------|-------------|
| Problème / Marché | 8 | Douleur réelle et universelle : le foot amateur n'a aucune trace exploitable de ses matchs. Marché prouvé par Veo/Trace/Pixellot, mais à un prix inaccessible en Afrique. |
| Solution / Produit | 6 | Vision claire, faisabilité technique prouvée par la recherche ouverte (SoccerNet, roboflow/sports), mais exécution exigeante. |
| Business Model | 6 | Freemium + abonnement + à la carte ; à valider sur le pouvoir d'achat local. |
| Traction | 2 | Aucune encore ; mais accès direct à une base captive (FESSEDA, clubs, ODCAV). **C'est l'atout décisif.** |
| Équipe | 5 | Fondateur très bien positionné dans l'écosystème sport/esport ; dépendance forte à une seule personne. |
| Finances | 3 | Autofinancement ; pas de modèle chiffré validé. |
| Juridique / Compliance | 3 | 🔴 Rien n'est posé (CGU, droit à l'image, mineurs, société). |
| Tech / Produit | 5 | Stack choisie et maîtrisable ; la partie vision est le vrai risque. |
| Go-to-market | 7 | Canal communautaire direct (groupes WhatsApp, groupe Facebook eFootball, fédération) = CAC quasi nul au départ. |
| Financement | 3 | Non préparé. |
| **TOTAL** | **48/100** | **Palier : « Validation »** → la séquence recommandée par l'OS est `02 → 08 → 04 → 05 → 06`, mais vu la nature du projet, la preuve se fait **par le produit** : on fonce sur `08 → 09 → 10` avec un business model léger. C'est le choix retenu ici. |

## 1.3 Thèse produit (la phrase qui décide de tout)

> **Le football amateur produit chaque week-end des millions de matchs dont il ne reste rien. Les systèmes qui savent les capter et les analyser coûtent 999 € de matériel plus 45 à 165 € par mois d'abonnement 🔵 — un modèle inaccessible à 99 % des joueurs du monde. eAfrica Vision renverse la contrainte : le matériel, c'est le téléphone qui est déjà dans la poche, et l'intelligence se dégrade proprement au lieu de refuser de fonctionner.**

**Les trois principes d'ingénierie qui en découlent, et qui doivent être tenus partout dans le code :**

1. **Dégradation gracieuse, jamais de refus.** Un téléphone posé sur un sac à dos derrière un but doit produire *quelque chose d'utile* (score, buts, clips, temps de jeu), pas un message d'erreur. Chaque statistique porte un **score de confiance** et un **niveau de source** (`auto`, `assisté`, `validé`). On ne promet jamais une précision qu'on n'a pas ; on ne cache jamais une donnée qu'on peut produire.
2. **Le terrain n'est pas standard.** 11v11 sur gazon homologué, 8v8 sur stabilisé, 5v5 sur béton, demi-terrain, « petit camp », 1v1 : la géométrie est une **donnée d'entrée paramétrable** (`pitch_profile`), pas une constante codée en dur.
3. **L'équipe n'est pas stable.** Le même joueur peut jouer pour l'équipe A ce dimanche et l'équipe B le suivant. Le modèle de données est donc centré sur la **composition par match** (`match_lineups`), pas sur l'appartenance permanente à un club.

## 1.4 Segments et « jobs to be done »

| Segment | Qui c'est | Ce qu'il veut vraiment | Ce qu'il paie |
|---------|-----------|------------------------|---------------|
| **S1 — Le joueur du dimanche** | 18-40 ans, joue 1 à 4 fois/mois | « Voir mon but », « ma vidéo pour WhatsApp et TikTok », « ma fiche de joueur » | Petit montant individuel, ou rien (acquisition virale) |
| **S2 — Le capitaine / organisateur** | Monte l'équipe, le terrain, l'arbitre | « Que le match existe quelque part », « le score officiel », « éviter les disputes » | Abonnement équipe |
| **S3 — Le club amateur / école de foot** | 2 à 10 équipes, un coach bénévole | « Montrer les progrès aux parents », « corriger les erreurs », « recruter » | Abonnement club |
| **S4 — L'organisation de compétition** (ODCAV, navétanes, ligues de quartier, FESSEDA) | Gère un tournoi de 16 à 64 équipes | « Diffuser », « classer », « archiver », « sponsoriser » | Licence par compétition |
| **S5 — Le semi-pro / académie / centre de formation** | Dispose parfois d'une caméra panoramique (type Veo) | « Vraie analyse tactique », « export des données », « scouting » | Abonnement élevé + API |
| **S6 — Le joueur en quête de visibilité** | Veut être vu par un recruteur | « Un CV vidéo crédible, avec des chiffres » | Services à l'acte |

**Priorité V1 : S1 + S2 (viralité) et S4 (revenu et volume, via ton réseau existant).** S5 arrive en V2 avec le multi-caméra et les exports.

## 1.5 Concurrence et positionnement

| Acteur | Modèle | Prix 🔵 | Faille exploitable |
|--------|--------|---------|---------------------|
| **Veo** (Veo Cam 3) | Caméra propriétaire 180° + cloud ; l'IA recadre un suivi 1080p ; détection d'événements auto ; ~1,25 kg, ~4,5 à 6,5 h de batterie | Caméra ~999 € + abonnement ~45 à 165 €/mois, un abonnement **par caméra** | Matériel obligatoire, prix hors de portée du marché africain, rien pour le joueur individuel |
| **Trace** | Caméra grand angle + plateforme orientée recrutement US | Abonnement moyen-élevé | Modèle économique instable 🔵, mono-marché |
| **Pixellot** | Multi-objectifs panoramique, orienté ligues et diffusion | Entreprise, non public | Installation lourde, 10 à 15 min de mise en place |
| **Spiideo** | Caméras fixes installées dans l'enceinte + cloud | À partir de ~3 125 $/an 🔵 | Nécessite une infrastructure de stade |
| **Hudl Focus** | PTZ + écosystème Hudl | Élevé, nécessite abonnement Hudl | Pas de vue plein terrain |
| **XBotGo** | Petit PTZ de suivi, sans abonnement | Bas | Peu/pas d'analyse, pas de plateforme |

**Notre position, en une ligne :** *le seul système qui part du téléphone de l'utilisateur, accepte n'importe quel format de terrain, et monte en précision quand on lui donne du meilleur matériel — y compris une caméra Veo que l'utilisateur possède déjà.*

**Trois fossés défensifs à construire dès la V1 :**
- **Le graphe social du foot de quartier** (joueurs ↔ équipes éphémères ↔ compétitions locales) : personne ne l'a, il se construit par l'usage et il devient très coûteux à répliquer.
- **Le jeu de données local** : vidéos de téléphone, terrains poussiéreux, maillots dépareillés, conditions de lumière africaines. Les modèles entraînés sur des diffusions de Premier League s'y cassent les dents. Chaque match analysé (avec consentement) améliore le modèle.
- **La distribution par la fédération et les compétitions** (FESSEDA, ODCAV) : un accord de compétition verrouille 64 équipes d'un coup.

## 1.6 Business model et pricing (**tous les prix sont HT**)

**Mécanique :** freemium d'acquisition → abonnement de rétention → crédits à l'acte pour l'élasticité.
Unité de consommation interne : **1 crédit = 1 minute de vidéo analysée**. Un match 11v11 standard = 90 à 100 crédits.

| Offre | Cible | Prix mensuel HT (FCFA) | Équivalent € HT 🔵 | Contenu |
|-------|-------|------------------------|---------------------|---------|
| **Découverte** | S1 | 0 | 0 | 1 match/mois en 720p, score + buts + 3 clips, filigrane, conservation 30 jours |
| **Joueur** | S1, S6 | 1 500 | ~2,30 € | Ses clips illimités, fiche joueur + carte stats, historique permanent, export 9:16 |
| **Équipe** | S2 | 15 000 | ~23 € | 4 matchs analysés/mois, 25 joueurs, radar 2D, heatmaps, possession, montage auto 5 min |
| **Club** | S3 | 60 000 | ~91 € | 5 équipes, 16 matchs/mois, comparaisons, 3 comptes coach, live inclus |
| **Compétition** | S4 | 150 000 et + (par saison, sur devis) | — | Branding compétition, classement auto, diffusion, 64 équipes, régie sponsors |
| **Académie / Pro** | S5 | Sur devis | — | Multi-caméra, export CSV/JSON/API, intégration caméra Veo, modèles entraînés sur mesure |
| **À l'acte** | tous | 2 500/match analysé · 1 000/montage · 5 000/live · 10 000/pack compétition journée | — | Sans engagement, via Wave/Orange Money 🔴 |

🟡 **Ces prix sont des hypothèses à tester sur 20 utilisateurs réels avant toute impression de plaquette.** Le test décisif n'est pas « est-ce que c'est cher ? » mais « qui paie : le joueur, le capitaine, ou le sponsor du tournoi ? ». Prévoir explicitement le scénario **sponsor-payé** (un opérateur télécom ou une marque de boisson finance la couverture d'une compétition de quartier), qui est probablement le plus gros revenu réel du marché sénégalais.

## 1.7 Coût unitaire (COGS) par match — le calcul qui décide de la survie

Hypothèses : match de 90 min, capture 1080p30 au téléphone, analyse sur proxy 720p à 5 images/seconde.

| Poste | Détail du calcul | Coût HT par match |
|-------|------------------|-------------------|
| **Transcodage + proxy** | ~3 min de CPU (ffmpeg, sur le worker) | ~0,01 $ |
| **Inférence détection + suivi** | 90 min × 60 × 5 fps = **27 000 frames** · RF-DETR-S sur GPU L4 ≈ 150 fps utiles → ~3 min GPU ; + ballon (fenêtre glissante) ~4 min ; + ReID/dossards ~3 min ; + terrain (2 fps) ~1 min → **~11 à 15 min de L4** à ~0,48-0,80 $/h 🔵 | **0,10 à 0,20 $** |
| **Événements + stats** | CPU, Python/Polars, < 1 min | ~0,005 $ |
| **Rendu montage (ffmpeg)** | 5 min de vidéo rendue, CPU, ~2 min | ~0,01 $ |
| **Stockage chaud** (proxy 720p ~1,2 Go + clips ~0,3 Go) | 1,5 Go × ~0,021 $/Go/mois (Supabase) ou R2 ~0,015 $/Go/mois 🔵 | ~0,03 $/mois |
| **Stockage master 1080p (~9 Go)** | **archivé sur ton serveur SSK 3 To** | **0 $** |
| **Diffusion** | via **Cloudflare R2 + HLS : egress facturé 0 $** 🔵 → c'est le levier décisif. Si on passait par Cloudflare Stream : ~1 $ / 1 000 min livrées, soit ~0,90 $ pour 10 vues d'un match complet — **10× le reste du coût** | **~0 $ (R2)** |
| **TOTAL marginal** | | **≈ 0,15 à 0,25 $ HT par match** |

**Trois conclusions d'architecture, directement issues de ce tableau :**
1. **La diffusion, pas le calcul, est le tueur de marge.** D'où la décision : **R2 + HLS** pour la VOD (egress gratuit), **Cloudflare Stream réservé au live** (où il n'y a pas d'alternative simple à <500 ms).
2. **Les masters ne vont jamais dans le cloud payant.** Ton serveur 3 To devient le **tier froid** officiel de l'architecture, pas un bricolage annexe.
3. Avec une offre Équipe à 15 000 FCFA HT (~23 €) pour 4 matchs, le coût direct est d'environ 1 $ : **la marge brute dépasse 90 %**. Le modèle tient — à condition de surveiller le stockage cumulé, qui est une dette qui grossit chaque week-end.

## 1.8 Conformité — 🔴 **[VALIDATION EXPERT]** obligatoire avant la mise en ligne publique

Ce n'est pas un chapitre décoratif : filmer des matchs amateurs, c'est filmer des personnes identifiables, souvent **mineures**, dans un lieu parfois public. Points à traiter **dans le produit**, pas seulement dans les CGU :

1. **Droit à l'image** : consentement explicite de chaque joueur enregistré (table `consents`), recueilli à l'inscription ou au check-in du match. Un joueur non consentant doit pouvoir être **flouté automatiquement** (on a déjà ses boîtes de détection : le floutage est techniquement gratuit). Prévoir le bouton « Je retire mon image » qui déclenche un re-rendu.
2. **Mineurs** : consentement du représentant légal, pas de visibilité publique par défaut, pas de données biométriques. 🔴
3. **Pas de reconnaissance faciale par défaut.** L'identification des joueurs se fait par **dossard + apparence limitée au match** + validation humaine. Tout embedding visuel est (a) opt-in, (b) à portée du match, (c) supprimable. C'est un choix de conception, pas une option.
4. **Hébergement et transferts** : données hébergées hors Sénégal (Supabase/Netlify) → mentions et base légale à vérifier auprès de la **Commission de protection des données personnelles (CDP)**. 🔴
5. **Propriété du contenu** : qui possède la vidéo d'un match — le filmeur, le club, l'organisation, les joueurs ? À trancher dans les CGU avec une licence d'exploitation claire. 🔴
6. **Diffusion et monétisation** : si une compétition est sponsorisée, les droits de diffusion doivent être cédés par l'organisateur. 🔴
7. **RGPD** si des utilisateurs européens sont visés (diaspora) : registre de traitements, DPO non obligatoire mais droits d'accès/suppression à implémenter techniquement (prévoir l'endpoint `DELETE /me` qui purge réellement, y compris les Parquet de tracking).

---
