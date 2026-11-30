<!-- eAfrica Vision — extrait du dossier de déploiement v1.0 -->

# PARTIE 8 — INNOVATIONS : CE QUE PERSONNE NE FAIT ENCORE

Cette partie est le résultat du travail demandé « en tant que PDG aguerri du sport entouré d'experts ». Chaque idée est notée sur l'impact (valeur perçue × capacité à vendre) et la faisabilité, et affectée à une version. **Les six premières sont les véritables différenciateurs mondiaux** : elles ne découlent pas d'un meilleur matériel, mais d'une meilleure idée — c'est exactement ce dont dispose un fondateur qui n'a pas 50 millions à investir en caméras.

| # | Innovation | Impact | Faisabilité | Version |
|---|-----------|--------|-------------|---------|
| 1 | Caméra collective synchronisée | ★★★★★ | ★★★☆☆ | V2 |
| 2 | VAR de quartier (30 secondes) | ★★★★★ | ★★★★★ | **V1** |
| 3 | Temps forts par l'audio de la foule | ★★★★☆ | ★★★★★ | **V1** |
| 4 | Échelle par anthropométrie (terrains sans lignes) | ★★★★☆ | ★★★★☆ | **V1** |
| 5 | Passeport joueur portable | ★★★★★ | ★★★★☆ | **V1** |
| 6 | Commentaire IA en wolof | ★★★★☆ | ★★★☆☆ | V2 |
| 7 | Régie sponsors incrustée | ★★★★★ | ★★★☆☆ | V2 |
| 8 | Pré-analyse sur le téléphone | ★★★☆☆ | ★★★☆☆ | V2 |
| 9 | Coach IA conversationnel | ★★★★☆ | ★★★★☆ | V2 |
| 10 | Marketplace scouting Afrique | ★★★★★ | ★★☆☆☆ | V3 |
| 11 | Pont eFootball / esport | ★★★★☆ | ★★★★☆ | V3 |
| 12 | Rejeu 3D monoculaire | ★★★☆☆ | ★★☆☆☆ | V3 |

---

**1. La caméra collective synchronisée — « cinq téléphones font une réalisation »**
Au bord de n'importe quel terrain de quartier, il y a déjà cinq téléphones qui filment. Personne, dans l'industrie, n'exploite ça : Veo vend une caméra, Pixellot vend une installation, et tous partent du principe qu'il faut *un* dispositif professionnel. Nous partons du principe inverse : **la foule est déjà le dispositif.** On synchronise les flux par empreinte audio (la corrélation croisée des pistes son donne un décalage à 20 ms près, bien plus fiable que les horloges des téléphones), on projette toutes les détections dans le même repère terrain en mètres, et un sélectionneur de plan choisit à chaque instant la meilleure vue. Résultat : une réalisation multi-caméra d'un match de navétanes, produite par cinq téléphones qui ne se connaissent pas. **C'est l'idée la plus défendable du dossier** : elle est culturellement juste pour le marché, techniquement atteignable, et structurellement inaccessible aux fabricants de matériel.

**2. Le VAR de quartier — régler les disputes en 30 secondes**
Le premier problème du football amateur n'est pas tactique, il est **social** : le but était-il hors-jeu, la main était-elle volontaire, qui a marqué ? Chaque week-end, des matchs s'arrêtent sur une dispute. Fonctionnalité : pendant le match, le capitaine appuie sur « Litige », l'application remonte les 20 dernières secondes **déjà enregistrées localement**, les renvoie au ralenti sur son téléphone en moins de 30 secondes, sans attendre le moindre traitement cloud. Coût de développement : faible (la vidéo est déjà là). Valeur perçue : énorme. C'est la fonctionnalité dont on parlera dans les groupes WhatsApp, et donc le moteur d'acquisition numéro un. **À mettre en V1.**

**3. Les temps forts par l'audio de la foule**
Quand la vision échoue — téléphone tremblant, contre-jour, ballon invisible — **le son, lui, ne mente jamais** : un but, c'est un pic d'énergie acoustique sur 3 secondes, suivi d'une accalmie. On calcule une courbe d'énergie audio (coût : quelques secondes de CPU, pas de GPU) et on la fusionne avec les scores visuels. Sur une vidéo de mauvaise qualité, cette seule mesure récupère une bonne partie des temps forts que la vision rate. C'est le genre d'astuce que les acteurs équipés de caméras à 1 000 € n'ont jamais eu besoin d'inventer — et c'est pour ça que nous, nous devons l'inventer. **Quasi gratuit, à mettre en V1.**

**4. L'échelle par anthropométrie — faire des statistiques sur un terrain sans lignes**
Beaucoup de terrains de quartier n'ont ni lignes ni dimensions connues : la calibration classique par points-clés y est aveugle. Mais nous détectons des dizaines d'humains dont la **taille médiane est connue statistiquement** (~1,72 m chez l'adulte sénégalais 🔵). La hauteur en pixels d'un joueur, à une position donnée dans l'image, donne l'échelle locale ; l'ensemble des joueurs sur l'ensemble des frames donne une surface d'échelle qui permet de reconstruire une homographie approximative **sans la moindre ligne au sol**. Précision inférieure à la calibration classique, honnêtement affichée — mais on passe de « impossible » à « indicatif », ce qui est toute la différence entre un produit utilisable en Afrique et un produit qui ne l'est pas. **V1, en repli de la calibration.**

**5. Le passeport joueur portable**
Dans le foot de quartier, un joueur change d'équipe tous les quinze jours. Toutes les plateformes existantes sont construites autour du club ; **nous sommes construits autour du joueur.** Son passeport le suit : matchs joués, quel que soit le maillot, cumuls de carrière, carte de joueur partageable, classement Elo personnel, badges. C'est le premier CV footballistique d'Afrique de l'Ouest vérifié par la vidéo. C'est aussi le moteur de rétention le plus puissant : on quitte un club, on ne quitte pas son historique. **V1.**

**6. Le commentaire IA en wolof**
Un montage avec un commentaire en wolof, ou en français avec les expressions locales, ne se partage pas comme un montage muet : il se partage comme une émission. Le script est généré à partir de la timeline d'événements (le modèle ne « regarde » rien, il lit des données structurées : c'est rapide et peu coûteux), puis synthétisé en voix. À terme : la voix d'un commentateur local connu, sous licence, devient une option payante — et un partenariat marketing. 🔴 contrat de droits voix/image à faire rédiger. **V2.**

**7. La régie sponsors incrustée**
Puisque l'homographie du terrain est déjà calculée, on sait exactement où se trouve la bande de touche dans chaque image. On peut donc y **incruster un panneau publicitaire qui n'existe pas physiquement**, proprement, en respectant la perspective. Pour un tournoi de quartier sponsorisé par un opérateur télécom ou une marque de boisson, cela transforme une couverture vidéo en inventaire publicitaire vendable — et c'est très probablement **le plus gros revenu réel du modèle sur le marché sénégalais**, bien avant les abonnements des joueurs. 🔴 encadrer contractuellement : pas d'incrustation sans accord de l'organisateur. **V2.**

**8. La pré-analyse sur le téléphone**
Le téléphone qui filme ne fait rien de son processeur. Avec ONNX Runtime Web et WebGPU, un petit détecteur tourne en local pendant le match (un YOLO nano en 192×192 atteint ~25 images/seconde sur un iPhone récent 🔵) : positions grossières, détection des temps forts, score en direct. Deux bénéfices : du direct enrichi sans coût serveur, et un cloud qui reçoit des métadonnées au lieu de tout recalculer. **Attention au compromis batterie** : à tester avant de promettre quoi que ce soit. **V2.**

**9. Le coach IA conversationnel**
Une fois les événements en base, un modèle de langage ancré sur ces données (pas sur la vidéo) répond en langage naturel : « pourquoi on a perdu le milieu en seconde période ? » → il lit la possession par tranche de 15 minutes, les positions moyennes, le réseau de passes, et répond avec les clips à l'appui. Peu coûteux (quelques milliers de tokens par question), très impressionnant en démonstration, et c'est la fonctionnalité qui justifie l'offre Club. **V2.**

**10. Le marketplace de scouting**
À 5 000 matchs analysés, tu possèdes la plus grande base de statistiques vérifiées par vidéo du football amateur ouest-africain. Les académies, les clubs de deuxième division européenne et les agents paient pour ça. Modèle : accès par abonnement pour les recruteurs, et **le joueur garde le contrôle de sa visibilité** (c'est à la fois éthique et commercialement plus solide). 🔴 encadrement juridique lourd s'il y a des mineurs. **V3, mais c'est la vraie valorisation de l'entreprise.**

**11. Le pont eFootball / esport**
Tu es Coordonnateur Technique National de la FESSEDA et tu opères déjà eachampionship.com. Le même pipeline, avec un `pipeline_profile = 'efootball_v1'`, lit le HUD d'un match de jeu vidéo (score, chronomètre, statistiques affichées par OCR) et produit la même page de match, les mêmes clips, le même passeport joueur. **Tu as déjà la base d'utilisateurs captive pour cette version** : c'est le marché le plus rapide à convertir, et il valide l'architecture multi-sport. **V3 par la priorité produit, mais peut être avancé si la traction esport est plus rapide que la traction foot.**

**12. Le rejeu 3D monoculaire**
L'estimation de profondeur monoculaire sur des images de football progresse vite (c'est l'une des tâches des challenges SoccerNet 🔵). À terme : un rejeu d'action en 3D navigable, depuis une seule vidéo de téléphone. Impact marketing fort, faisabilité encore incertaine. **V3, à surveiller sans y investir maintenant.**

**Trois dérivées faciles, à glisser dès qu'il y a 10 minutes de libre :** l'indice de fatigue (baisse de la vitesse de pointe par tranche de 15 min) ; le classement Elo des équipes de quartier (un classement crée de la rivalité, donc des matchs, donc des vidéos) ; le prédicteur de viralité qui choisit lequel des 8 clips pousser en premier.

---
