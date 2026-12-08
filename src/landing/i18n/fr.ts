// French copy (default locale). en.ts must keep the exact same shape.
export const fr = {
  meta: {
    home: {
      title: "SUNU MATCH — Ton match. Tes stats. Ta légende.",
      description:
        "Transforme n'importe quelle vidéo de match de football en stats, temps forts, direct et rapports grâce à l'IA. Né à Dakar, pensé pour les terrains africains.",
    },
    pricing: {
      title: "Tarifs — SUNU MATCH",
      description:
        "Tarifs SUNU MATCH hors taxes, en FCFA ou en euros : Découverte gratuite, Pass Match, Équipe, Club et Ligue / Fédération.",
    },
    roadmap: {
      title: "Roadmap — SUNU MATCH",
      description:
        "La feuille de route de SUNU MATCH : alpha privée, bêta avec direct et commentaire IA, V1.0 puis V2.",
    },
    login: {
      title: "Connexion — SUNU MATCH",
      description: "La connexion à SUNU MATCH sera bientôt disponible.",
    },
    access: {
      title: "Demander l'accès alpha — SUNU MATCH",
      description: "La demande d'accès à l'alpha privée de SUNU MATCH sera bientôt disponible.",
    },
    legal: {
      title: "Mentions légales — SUNU MATCH",
      description: "Mentions légales du site SUNU MATCH, édité par eAfrica SARL.",
    },
    privacy: {
      title: "Confidentialité — SUNU MATCH",
      description: "Comment SUNU MATCH traite les données personnelles et les vidéos de match.",
    },
  },
  common: {
    skip: "Aller au contenu",
    language: "Langue",
    zone: "Zone de prix",
    zoneAfrica: "Afrique (FCFA)",
    zoneIntl: "International (EUR)",
    priceNote: "Prix HT",
    ht: "HT",
    perMonth: "/ mois",
    perMatch: "/ match",
    soon: "Bientôt",
    backHome: "Retour à l'accueil",
    pauseMotion: "Mettre les animations en pause",
    playMotion: "Relancer les animations",
    versions: { alpha: "Alpha", beta: "Bêta", v1: "V1" },
  },
  nav: {
    main: "Navigation principale",
    features: "Fonctionnalités",
    how: "Comment ça marche",
    pricing: "Tarifs",
    roadmap: "Roadmap",
    login: "Se connecter",
    cta: "Analyser mon premier match",
    menu: "Ouvrir le menu",
    menuTitle: "Menu",
  },
  hero: {
    badge: "Alpha privée — sur liste blanche",
    title: ["Ton match.", "Tes stats.", "Ta légende."],
    subtitle:
      "Filme. Uploade. L'IA détecte les joueurs, le ballon, les mi-temps, les buts et les fautes, puis te livre stats, temps forts et diffusion en direct — même sur un terrain de quartier.",
    ctaPrimary: "Analyser mon premier match",
    ctaSecondary: "Voir comment ça marche",
    alt: "Vraie vidéo : match SN Boys à Dakar, joueurs et ballon suivis par SUNU MATCH",
    scoreboard: "Exemple de scoreboard en direct : Dakar 2, Pikine 1",
    live: "Direct",
    counters: [
      { value: 22, label: "joueurs suivis" },
      { value: 90, label: "min analysées" },
      { value: 1, label: "rapport complet" },
    ],
  },
  trust: {
    label: "Sources vidéo et formats de jeu pris en charge",
    items: ["Caméra tactique", "Caméra panoramique 180°", "Téléphone", "Tout format du 5c5 au 11c11"],
  },
  how: {
    eyebrow: "Comment ça marche",
    title: "De la vidéo au rapport, en quatre gestes",
    alt: "Tableau d'analyse SUNU MATCH sur ordinateur et téléphone : positions des joueurs, heatmap, statistiques et chronologie du match.",
    steps: [
      {
        title: "Filme",
        text: "Pose une caméra tactique fixe en hauteur (conseillé) ou ton téléphone, et filme tout le match.",
      },
      {
        title: "Uploade",
        text: "Envoie la vidéo. Si la connexion coupe, l'envoi reprend automatiquement là où il s'est arrêté.",
      },
      {
        title: "L'IA analyse",
        text: "Détection des joueurs, du ballon et de l'arbitre, tri de qui fait partie du match, équipes par couleurs, coups de sifflet et mi-temps.",
      },
      {
        title: "Tu valides, tu partages",
        text: "Tu valides en 2 minutes, puis tu partages le rapport avec ton équipe.",
      },
    ],
    chips: {
      rec: "REC",
      upload: "Envoi 100 % · reprise auto",
      detect: "22 joueurs · ballon · arbitre",
      done: "Validé · rapport prêt",
    },
  },
  features: {
    eyebrow: "Fonctionnalités",
    title: "Tout ce qu'il faut pour raconter ton match",
    intro:
      "Alpha : disponible aujourd'hui. Bientôt : en préparation, voir la roadmap.",
    items: [
      {
        title: "Détection automatique",
        text: "Joueurs, ballon, gardiens et arbitres suivis avec un numéro stable, sans capteur. Les matchs voisins et les passants en arrière-plan sont ignorés.",
      },
      {
        title: "Équipes par couleurs",
        text: "Les équipes sont séparées par couleur de maillot ; tu corriges un joueur en un clic et tu tagues tes coéquipiers.",
      },
      {
        title: "Moments clés, validés par toi",
        text: "L'IA propose mi-temps, buts, tirs, corners et touches ; rien n'est publié sans ta validation.",
      },
      {
        title: "Heatmaps et vue 2D",
        text: "Vue 2D en direct et heatmaps dès que le terrain est recalé : 4 repères suffisent, caméra panoramique 180° comprise.",
      },
      {
        title: "Diffusion TV 16:9 et téléchargements",
        text: "Une caméra virtuelle suit le ballon comme à la télé ; export vidéo, statistiques et carte WhatsApp à partager.",
      },
      {
        title: "Rôles et espaces",
        text: "Profils joueurs et arbitres, clubs et stades, compétitions et annuaire recruteurs (sur accord du joueur, jamais pour les mineurs).",
      },
      {
        title: "Diffusion en direct",
        text: "Direct avec un léger différé pour laisser l'IA enrichir l'image.",
      },
      {
        title: "Commentaire IA",
        text: "Le match commenté par l'IA, en français d'abord ; le wolof et d'autres langues suivront.",
      },
      {
        title: "Scoreboard et sponsors",
        text: "Score, chrono et logos de sponsors en surimpression, mis à jour automatiquement.",
      },
    ],
  },
  live: {
    badge: "Bêta 2027",
    live: "LIVE",
    title: "Direct et commentaires, portés par l'IA",
    text: "Le match est diffusé en léger différé (30 à 90 s) : juste le temps pour l'IA de mettre le score, les stats et les sponsors à jour en direct, et de commenter dans la langue choisie.",
    points: [
      "Scoreboard automatique en surimpression",
      "Sponsors affichés pendant le direct",
      "Commentaire en français, puis en wolof et d’autres langues",
    ],
    alt: "Match de quartier diffusé en direct de nuit : scoreboard 2-1, badge LIVE, supporters en liesse et bandeau de commentaire IA multilingue.",
  },
  africa: {
    eyebrow: "Né à Dakar",
    title: "Fait pour l'Afrique, ouvert au monde",
    alt: "Des joueurs en maillot vert et leur coach, souriants, regardent les statistiques de leur match sur une tablette au coucher du soleil.",
    points: [
      {
        title: "Terrains non tracés ou découpés",
        text: "Ça marche même sans lignes au sol et quand le terrain est partagé en plusieurs matchs.",
      },
      {
        title: "Léger en données",
        text: "Pages légères et reprise d'upload quand la connexion coupe.",
      },
      {
        title: "Mobile Money prévu",
        text: "Paiement par Wave et Orange Money prévu.",
      },
      {
        title: "Langues locales",
        text: "Interface en français et en anglais ; le wolof, le pulaar et l'arabe sont prévus pour le commentaire.",
      },
    ],
  },
  compare: {
    eyebrow: "Comparatif",
    title: "SUNU MATCH vs caméras IA dédiées",
    caption: "Comparaison entre SUNU MATCH et les solutions caméra IA traditionnelles",
    criterion: "Critère",
    us: "SUNU MATCH",
    them: "Solutions caméra IA dédiées",
    yes: "Oui",
    no: "Non",
    rows: [
      {
        label: "Matériel",
        us: "0 € imposé : 1 téléphone ou ta caméra (plusieurs téléphones synchronisés : bientôt)",
        them: "Caméra dédiée (1 299 €+) ou rig limité aux iPhones récents",
      },
      { label: "Prix & accès", us: "En FCFA ou EUR HT, Wave & Orange Money prévus", them: "Abonnement base + options Analytics/Live facturées en plus" },
      {
        label: "Analytics inclus",
        us: "Follow-Cam IA, radar 2D, vitesses km/h, tirs, passes et clips 9:16",
        them: "Add-on Analytics payant séparé",
      },
      {
        label: "Terrains découpés",
        us: "Dimensions paramétrables (5c5 à 11c11), terrains synthétiques & sable",
        them: "Pensées pour un grand terrain tracé standard",
      },
      {
        label: "Langues & validation",
        us: "Rien n’est publié sans ta validation ; français et anglais (wolof, pulaar, arabe prévus)",
        them: "Anglais/européen uniquement, pas de revue humaine terrain",
      },
    ],
  },
  pricing: {
    eyebrow: "Tarifs",
    previewTitle: "Des prix pensés pour les équipes d'ici",
    pageTitle: "Tarifs",
    pageIntro:
      "Choisis ta zone et ton rythme de facturation. Tous les prix sont affichés hors taxes.",
    seeAll: "Voir tous les tarifs",
    billing: "Facturation",
    monthly: "Mensuel",
    annual: "Annuel −20 %",
    billedYearly: "Facturé à l'année :",
    perYear: "/ an",
    mostChosen: "Le plus choisi",
    quote: "Sur devis",
    from: "à partir de",
    cta: "Choisir",
    ctaFree: "Commencer gratuitement",
    ctaQuote: "Demander un devis",
    plans: {
      decouverte: {
        name: "Découverte",
        tagline: "Pour essayer, sans payer.",
        features: [
          "2 matchs analysés / mois (≤ 60 min)",
          "Vidéo 720p",
          "Stats de base",
          "Filigrane",
          "Conservation 30 jours",
        ],
      },
      pass: {
        name: "Pass Match",
        tagline: "Sans abonnement, un match à la fois.",
        features: [
          "Rapport complet d'un match",
          "Sans abonnement",
          "Payable en Mobile Money (prévu)",
        ],
      },
      equipe: {
        name: "Équipe",
        tagline: "Pour une équipe qui joue chaque semaine.",
        features: [
          "1 équipe",
          "10 matchs / mois",
          "Stats complètes",
          "Temps forts",
          "25 membres",
          "Conservation 6 mois",
        ],
      },
      club: {
        name: "Club",
        tagline: "Pour les clubs avec plusieurs équipes.",
        features: [
          "Équipes illimitées (usage raisonnable : 40 matchs / mois)",
          "Rôles avancés",
          "Overlays et sponsors",
          "Diffusion en différé (bêta)",
          "Conservation 12 mois",
        ],
      },
      ligue: {
        name: "Ligue / Fédération",
        tagline: "Pour organiser des compétitions entières.",
        features: [
          "Compétitions et classements",
          "Multi-terrains",
          "Commentaire IA multilingue",
          "Marque blanche",
          "API",
        ],
      },
    },
    faqTitle: "Questions fréquentes",
    faq: [
      {
        q: "Les prix sont-ils hors taxes ?",
        a: "Oui. Tous nos prix sont affichés hors taxes (HT). Les taxes applicables dans ton pays s'ajoutent au moment du paiement.",
      },
      {
        q: "Comment pourrai-je payer ?",
        a: "Le paiement par Wave, Orange Money et carte bancaire est prévu. Pendant l'alpha privée, l'accès se fait sur liste blanche.",
      },
      {
        q: "Faut-il acheter du matériel ?",
        a: "Non, aucun matériel n'est obligatoire. Une caméra tactique fixe est conseillée pour de meilleurs résultats, mais un téléphone bien placé suffit pour commencer.",
      },
      {
        q: "Que deviennent mes vidéos et le droit à l'image ?",
        a: "Tes vidéos et tes statistiques restent rattachées à ton espace. Celui qui envoie une vidéo s'engage à avoir l'accord des personnes filmées, et toute personne filmée peut demander le retrait de son image.",
      },
      {
        q: "Et pour les joueurs mineurs ?",
        a: "Pour un joueur mineur, le consentement de son parent ou tuteur légal est nécessaire avant toute analyse ou publication.",
      },
    ],
  },
  roadmap: {
    eyebrow: "Roadmap",
    previewTitle: "Où on va, étape par étape",
    pageTitle: "Roadmap",
    pageIntro: "Ce qui est livré, ce qui est en cours et ce qui est prévu.",
    seeAll: "Voir la roadmap complète",
    status: { done: "Livré", progress: "En cours", planned: "Prévu" },
    phases: [
      {
        name: "Alpha",
        period: "déc. 2026 → fév. 2027",
        note: "Sur liste blanche",
        summary: "Captation, analyse IA en ligne, vue 2D, revue humaine et partage.",
        items: [
          "Captation PWA depuis le téléphone ou import (jusqu'à 5 Go, reprise en 4G)",
          "Analyse IA sur GPU en ligne, notification à la fin",
          "Détection et suivi : joueurs, ballon, gardiens, arbitre et arbitres de touche",
          "Appartenance au match (terrains découpés, matchs voisins ignorés)",
          "Équipes par couleurs, correction en un clic",
          "Recalage en 4 repères, caméra panoramique 180° comprise",
          "Vue 2D, heatmaps, passes et tirs indicatifs",
          "Diffusion TV 16:9 et téléchargements",
          "Revue humaine et console arbitre",
          "Profils joueurs et arbitres, clubs, stades et recruteurs",
          "Super admin, rôles et liste blanche",
        ],
      },
      {
        name: "Bêta",
        period: "T2 2027",
        note: "Direct et compétitions",
        summary: "Direct, commentaire IA, compétitions et Mobile Money.",
        items: [
          "Direct avec différé IA",
          "Scoreboard automatique en surimpression",
          "Sponsors",
          "Commentaire IA multilingue (FR, EN, wolof, pulaar, arabe)",
          "Temps forts par joueur",
          "Numéros de maillot",
          "Compétitions, ligues, coupes et classements",
          "Mobile Money",
        ],
      },
      {
        name: "V1.0",
        period: "T4 2027",
        note: "Analyse complète",
        summary: "Événements complets, fiches joueurs et assistant coach.",
        items: [
          "Événements complets : passes, tirs, fautes, corners, touches, cartons, hors-jeu assisté",
          "Fiches joueurs complètes",
          "Réseau de passes",
          "Assistant coach IA",
          "Multi-caméras",
          "Mode faible débit et hors ligne",
          "Notifications WhatsApp / SMS",
          "API",
        ],
      },
      {
        name: "V2",
        period: "2028",
        note: "Au-delà du match",
        summary: "Stades, autres sports et kit caméra SUNU.",
        items: [
          "Gestion des stades et réservations",
          "Futsal, basket, handball",
          "Analyse eFootball",
          "Kit caméra SUNU",
          "Place de marché sponsors",
        ],
      },
    ],
  },
  cta: {
    title: "Rejoins l'alpha",
    text: "L’alpha est ouverte aux équipes invitées. Connecte-toi pour retrouver ton espace.",
    button: "Analyser mon premier match",
  },
  footer: {
    tagline: "Ton match. Tes stats. Ta légende.",
    made: "Conçu à Dakar, Sénégal, pour le monde",
    product: "Produit",
    legalNav: "Informations légales",
    legal: "Mentions légales",
    privacy: "Confidentialité",
    rights: "© eAfrica SARL",
  },
  soon: {
    badge: "Bientôt disponible",
    loginTitle: "Connexion",
    loginText: "L'espace de connexion arrive très bientôt. Reviens dans quelques jours.",
    accessTitle: "Accéder à l’alpha",
    accessText:
      "Le formulaire de demande d'accès à l'alpha privée arrive très bientôt. Reviens dans quelques jours.",
  },
  legal: {
    title: "Mentions légales",
    sections: [
      {
        title: "Éditeur",
        text: "SUNU MATCH est édité par eAfrica SARL, société basée à Dakar, Sénégal.",
      },
      {
        title: "Hébergement",
        text: "Site : Netlify. Base de données et connexion : Supabase. Vidéos : Cloudflare R2. Calcul IA : RunPod (processeurs graphiques à la demande).",
      },
      {
        title: "Propriété intellectuelle",
        text: "La marque SUNU MATCH, les textes, les visuels et le logiciel sont la propriété de eAfrica SARL. Toute reproduction sans accord écrit est interdite. Les vidéos restent la propriété de ceux qui les filment.",
      },
      {
        title: "Contact",
        text: "Pendant l'alpha privée, écris à l'équipe depuis le bouton « Aide » de l'application.",
      },
    ],
  },
  privacy: {
    title: "Confidentialité",
    sections: [
      {
        title: "Version alpha",
        text: "Ce texte décrit le fonctionnement de l'alpha privée. Il sera complété avant l'ouverture publique.",
      },
      {
        title: "Ce que nous enregistrons",
        text: "Ton e-mail, ton nom affiché et, si tu te connectes avec Google, ta photo. Ce que tu choisis d'ajouter : rôles, ville, poste, pied fort, année de naissance. Les vidéos que tu envoies et les analyses produites : positions, événements, statistiques.",
      },
      {
        title: "Pourquoi",
        text: "Uniquement pour produire les analyses que tu demandes et les partager avec les personnes que tu choisis. Pas de publicité, pas de revente de données.",
      },
      {
        title: "Où sont les données",
        text: "Chez nos prestataires techniques : Supabase (compte et statistiques), Cloudflare R2 (vidéos), RunPod (calcul IA), Netlify (site). Ces services peuvent traiter les données hors du Sénégal.",
      },
      {
        title: "Vidéos et droit à l'image",
        text: "Aucune reconnaissance faciale : un joueur est identifié par son dossard puis validé par un humain. Toute personne filmée peut demander le retrait de son image ou d'un match.",
      },
      {
        title: "Mineurs",
        text: "Un joueur de moins de 18 ans garde un profil privé qui n'apparaît jamais dans l'annuaire recruteurs. Son parent ou tuteur légal doit être d'accord pour qu'il soit filmé et inscrit.",
      },
      {
        title: "Tes droits",
        text: "Tu peux consulter, corriger ou supprimer tes données, et retirer un match, en écrivant à l'équipe via le bouton « Aide ». Au Sénégal, la loi n° 2008-12 protège tes données personnelles ; tu peux saisir la Commission de protection des données personnelles (CDP).",
      },
    ],
  },
  notFound: {
    title: "Page introuvable",
    text: "Cette page n'existe pas ou a été déplacée.",
  },
};

export type Dict = typeof fr;
