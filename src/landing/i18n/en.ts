import type { Dict } from "./fr";

// English copy. Typed against the French dictionary so a missing key fails the build.
export const en: Dict = {
  meta: {
    home: {
      title: "SUNU MATCH — Your match. Your stats. Your legend.",
      description:
        "Turn any football match video into stats, highlights, live streaming and reports with AI. Born in Dakar, built for African pitches, open to the world.",
    },
    pricing: {
      title: "Pricing — SUNU MATCH",
      description:
        "SUNU MATCH pricing excluding tax, in FCFA or euros: free Discovery, Match Pass, Team, Club and League / Federation.",
    },
    roadmap: {
      title: "Roadmap — SUNU MATCH",
      description:
        "The SUNU MATCH roadmap: private alpha, beta with live streaming and AI commentary, V1.0 and V2.",
    },
    login: {
      title: "Sign in — SUNU MATCH",
      description: "Signing in to SUNU MATCH will be available soon.",
    },
    access: {
      title: "Request alpha access — SUNU MATCH",
      description: "Requests for the SUNU MATCH private alpha will open soon.",
    },
    legal: {
      title: "Legal notice — SUNU MATCH",
      description: "Legal notice for the SUNU MATCH website, published by eAfrica SARL.",
    },
    privacy: {
      title: "Privacy — SUNU MATCH",
      description: "How SUNU MATCH handles personal data and match videos.",
    },
  },
  common: {
    skip: "Skip to content",
    language: "Language",
    zone: "Pricing zone",
    zoneAfrica: "Africa (FCFA)",
    zoneIntl: "International (EUR)",
    priceNote: "Prices excl. tax",
    ht: "excl. tax",
    perMonth: "/ month",
    perMatch: "/ match",
    soon: "Soon",
    backHome: "Back to home",
    pauseMotion: "Pause animations",
    playMotion: "Resume animations",
    versions: { alpha: "Alpha", beta: "Beta", v1: "V1" },
  },
  nav: {
    main: "Main navigation",
    features: "Features",
    how: "How it works",
    pricing: "Pricing",
    roadmap: "Roadmap",
    login: "Sign in",
    cta: "Analyse my first match",
    menu: "Open menu",
    menuTitle: "Menu",
  },
  hero: {
    badge: "Private alpha — invite list only",
    title: ["Your match.", "Your stats.", "Your legend."],
    subtitle:
      "Film. Upload. The AI detects players, the ball, half-times, goals and fouls, then delivers stats, highlights and live streaming — even on a neighbourhood pitch.",
    ctaPrimary: "Analyse my first match",
    ctaSecondary: "See how it works",
    alt: "Real footage: SN Boys match in Dakar, players and ball tracked by SUNU MATCH",
    scoreboard: "Sample live scoreboard: Dakar 2, Pikine 1",
    live: "Live",
    counters: [
      { value: 22, label: "players tracked" },
      { value: 90, label: "min analysed" },
      { value: 1, label: "full report" },
    ],
  },
  trust: {
    label: "Supported video sources and game formats",
    items: ["Tactical camera", "180° panoramic camera", "Phone", "Any format from 5v5 to 11v11"],
  },
  how: {
    eyebrow: "How it works",
    title: "From video to report in four moves",
    alt: "SUNU MATCH analysis dashboard on a laptop and a phone: player positions, heatmap, statistics and match timeline.",
    steps: [
      {
        title: "Film",
        text: "Set up a fixed tactical camera up high (recommended) or your phone, and film the whole match.",
      },
      {
        title: "Upload",
        text: "Send the video. If the connection drops, the upload resumes automatically where it stopped.",
      },
      {
        title: "The AI analyses",
        text: "Detects players, ball and referee, works out who belongs to the match, splits teams by colour, and finds whistles and half-times.",
      },
      {
        title: "You validate, you share",
        text: "You validate in 2 minutes, then share the report with your team.",
      },
    ],
    chips: {
      rec: "REC",
      upload: "Upload 100% · auto-resume",
      detect: "22 players · ball · referee",
      done: "Validated · report ready",
    },
  },
  features: {
    eyebrow: "Features",
    title: "Everything you need to tell your match's story",
    intro: "Alpha: available today. Coming soon: in the works, see the roadmap.",
    items: [
      {
        title: "Automatic detection",
        text: "Players, ball, goalkeepers and referees tracked with a stable number, no sensors needed. Neighbouring matches and passers-by in the background are ignored.",
      },
      {
        title: "Teams by colour",
        text: "Teams are separated by shirt colour; fix a player in one click and tag your teammates.",
      },
      {
        title: "Key moments, validated by you",
        text: "The AI suggests half-time, goals, shots, corners and throw-ins; nothing is published without your validation.",
      },
      {
        title: "Heatmaps and 2D view",
        text: "Live 2D view and heatmaps as soon as the pitch is calibrated: 4 landmarks are enough, 180° panoramic cameras included.",
      },
      {
        title: "16:9 TV broadcast and downloads",
        text: "A virtual camera follows the ball like on TV; video export, stats and a WhatsApp card to share.",
      },
      {
        title: "Roles and spaces",
        text: "Player and referee profiles, clubs and venues, competitions and a scout directory (player opt-in, never for minors).",
      },
      {
        title: "Live streaming",
        text: "Live with a slight delay so the AI can enrich the picture.",
      },
      {
        title: "AI commentary",
        text: "Your match commentated by AI, in French first; Wolof and more languages will follow.",
      },
      {
        title: "Scoreboard and sponsors",
        text: "Score, clock and sponsor logos overlaid and updated automatically.",
      },
    ],
  },
  live: {
    badge: "Beta 2027",
    live: "LIVE",
    title: "Live streaming and commentary, powered by AI",
    text: "The match is streamed with a slight delay (30 to 90 s): just enough time for the AI to update the score, stats and sponsors live, and to commentate in the language you choose.",
    points: [
      "Automatic scoreboard overlay",
      "Sponsors shown during the stream",
      "Commentary in French, then Wolof and more languages",
    ],
    alt: "Neighbourhood match streamed live at night: 2-1 scoreboard, LIVE badge, cheering supporters and a multilingual AI commentary bar.",
  },
  africa: {
    eyebrow: "Born in Dakar",
    title: "Made for Africa, open to the world",
    alt: "Smiling players in green shirts and their coach look at their match statistics on a tablet at sunset.",
    points: [
      {
        title: "Unmarked or split pitches",
        text: "Works even without lines on the ground and when the pitch is shared between several matches.",
      },
      {
        title: "Light on data",
        text: "Lightweight pages and uploads that resume when the connection drops.",
      },
      {
        title: "Mobile Money planned",
        text: "Payment with Wave and Orange Money is planned.",
      },
      {
        title: "Local languages",
        text: "Interface in French and English; Wolof, Pulaar and Arabic are planned for commentary.",
      },
    ],
  },
  compare: {
    eyebrow: "Comparison",
    title: "SUNU MATCH vs dedicated AI cameras",
    caption: "Comparison between SUNU MATCH and dedicated AI camera platforms",
    criterion: "Criterion",
    us: "SUNU MATCH",
    them: "Dedicated AI cameras",
    yes: "Yes",
    no: "No",
    rows: [
      {
        label: "Hardware",
        us: "€0 required: 1 smartphone or your camera or 2 phones stitched into a panorama",
        them: "Dedicated €1,299+ camera or recent iPhone-only rig",
      },
      { label: "Pricing & payment", us: "FCFA or EUR excl. tax, Wave & Orange Money planned", them: "Base plan + separate Analytics & Live add-ons" },
      {
        label: "Analytics included",
        us: "AI Follow-Cam, 2D radar, speeds (km/h), shots, passes & 9:16 clips",
        them: "Separate paid Analytics add-on",
      },
      {
        label: "Split & local pitches",
        us: "Custom pitch sizes (5v5 to 11v11), synthetic turf & unmarked fields",
        them: "Built around full standard marked pitches",
      },
      {
        label: "Languages & review",
        us: "Nothing is published without your validation; French and English (Wolof, Pulaar, Arabic planned)",
        them: "Limited languages, no local human review workflow",
      },
    ],
  },
  pricing: {
    eyebrow: "Pricing",
    previewTitle: "Prices built for local teams",
    pageTitle: "Pricing",
    pageIntro: "Pick your zone and billing period. All prices are shown excluding tax.",
    seeAll: "See all pricing",
    billing: "Billing",
    monthly: "Monthly",
    annual: "Annual −20%",
    billedYearly: "Billed yearly:",
    perYear: "/ year",
    mostChosen: "Most popular",
    quote: "Custom quote",
    from: "from",
    cta: "Choose",
    ctaFree: "Start for free",
    ctaQuote: "Request a quote",
    plans: {
      decouverte: {
        name: "Discovery",
        tagline: "Try it for free.",
        features: [
          "2 analysed matches / month (≤ 60 min)",
          "720p video",
          "Basic stats",
          "Watermark",
          "30-day retention",
        ],
      },
      pass: {
        name: "Match Pass",
        tagline: "No subscription, one match at a time.",
        features: ["Full report for one match", "No subscription", "Pay with Mobile Money (planned)"],
      },
      equipe: {
        name: "Team",
        tagline: "For a team that plays every week.",
        features: [
          "1 team",
          "10 matches / month",
          "Full stats",
          "Highlights",
          "25 members",
          "6-month retention",
        ],
      },
      club: {
        name: "Club",
        tagline: "For clubs with several teams.",
        features: [
          "Unlimited teams (fair use: 40 matches / month)",
          "Advanced roles",
          "Overlays and sponsors",
          "Delayed streaming (beta)",
          "12-month retention",
        ],
      },
      ligue: {
        name: "League / Federation",
        tagline: "To run whole competitions.",
        features: [
          "Competitions and standings",
          "Multi-pitch",
          "Multilingual AI commentary",
          "White label",
          "API",
        ],
      },
    },
    faqTitle: "Frequently asked questions",
    faq: [
      {
        q: "Are prices shown excluding tax?",
        a: "Yes. All our prices are shown excluding tax. Taxes that apply in your country are added at payment.",
      },
      {
        q: "How will I be able to pay?",
        a: "Payment with Wave, Orange Money and bank card is planned. During the private alpha, access is by invite list.",
      },
      {
        q: "Do I need to buy hardware?",
        a: "No, no hardware is required. A fixed tactical camera is recommended for best results, but a well-placed phone is enough to get started.",
      },
      {
        q: "What happens to my videos and image rights?",
        a: "Your videos and statistics stay attached to your space. Whoever uploads a video commits to having the consent of the people filmed, and anyone filmed can ask for their image to be removed.",
      },
      {
        q: "What about underage players?",
        a: "For an underage player, the consent of a parent or legal guardian is needed before any analysis or publication.",
      },
    ],
  },
  roadmap: {
    eyebrow: "Roadmap",
    previewTitle: "Where we're going, step by step",
    pageTitle: "Roadmap",
    pageIntro: "What is delivered, what is in progress and what is planned.",
    seeAll: "See the full roadmap",
    status: { done: "Delivered", progress: "In progress", planned: "Planned" },
    phases: [
      {
        name: "Alpha",
        period: "Dec 2026 → Feb 2027",
        note: "Invite list only",
        summary: "Capture, online AI analysis, 2D view, human review and sharing.",
        items: [
          "PWA capture from the phone or upload (up to 5 GB, resumes on 4G)",
          "AI analysis on online GPUs, notification when done",
          "Detection and tracking: players, ball, goalkeepers, referee and assistant referees",
          "Match membership (split pitches, neighbouring matches ignored)",
          "Teams by colour, one-click correction",
          "4-landmark calibration, 180° panoramic cameras included",
          "2D view, heatmaps, indicative passes and shots",
          "16:9 TV broadcast and downloads",
          "Human review and referee console",
          "Player and referee profiles, clubs, venues and scouts",
          "Super admin, roles and invite list",
        ],
      },
      {
        name: "Beta",
        period: "Q2 2027",
        note: "Live and competitions",
        summary: "Live streaming, AI commentary, competitions and Mobile Money.",
        items: [
          "Live streaming with AI delay",
          "Automatic scoreboard overlay",
          "Sponsors",
          "Multilingual AI commentary (FR, EN, Wolof, Pulaar, Arabic)",
          "Highlights per player",
          "Shirt numbers",
          "Competitions, leagues, cups and standings",
          "Mobile Money",
        ],
      },
      {
        name: "V1.0",
        period: "Q4 2027",
        note: "Full analysis",
        summary: "Full events, player profiles and coach assistant.",
        items: [
          "Full events: passes, shots, fouls, corners, throw-ins, cards, assisted offside",
          "Full player profiles",
          "Passing network",
          "AI coach assistant",
          "Multi-camera",
          "Low-bandwidth and offline mode",
          "WhatsApp / SMS notifications",
          "API",
        ],
      },
      {
        name: "V2",
        period: "2028",
        note: "Beyond the match",
        summary: "Stadiums, other sports and the SUNU camera kit.",
        items: [
          "Stadium management and bookings",
          "Futsal, basketball, handball",
          "eFootball analysis",
          "SUNU camera kit",
          "Sponsor marketplace",
        ],
      },
    ],
  },
  cta: {
    title: "Join the alpha",
    text: "The alpha is private and invite-only. Request your access and write your team into legend.",
    button: "Analyse my first match",
  },
  footer: {
    tagline: "Your match. Your stats. Your legend.",
    made: "Designed in Dakar, Senegal, for the world",
    product: "Product",
    legalNav: "Legal information",
    legal: "Legal notice",
    privacy: "Privacy",
    rights: "© eAfrica SARL",
  },
  soon: {
    badge: "Coming soon",
    loginTitle: "Sign in",
    loginText: "The sign-in area is coming very soon. Check back in a few days.",
    accessTitle: "Open the alpha",
    accessText: "The private alpha request form is coming very soon. Check back in a few days.",
  },
  legal: {
    title: "Legal notice",
    sections: [
      {
        title: "Publisher",
        text: "SUNU MATCH is published by eAfrica SARL, based in Dakar, Senegal.",
      },
      {
        title: "Hosting",
        text: "Website: Netlify. Database and sign-in: Supabase. Videos: Cloudflare R2. AI processing: RunPod (on-demand GPUs).",
      },
      {
        title: "Intellectual property",
        text: "The SUNU MATCH brand, texts, visuals and software belong to eAfrica SARL. No reproduction without written consent. Videos remain the property of those who film them.",
      },
      {
        title: "Contact",
        text: "During the private alpha, contact the team from the in-app “Help” button.",
      },
    ],
  },
  privacy: {
    title: "Privacy",
    sections: [
      {
        title: "Alpha version",
        text: "This text describes the private alpha. It will be completed before the public launch.",
      },
      {
        title: "What we store",
        text: "Your email, display name and, if you sign in with Google, your photo. What you choose to add: roles, city, position, strong foot, birth year. The videos you upload and the resulting analyses: positions, events, statistics.",
      },
      {
        title: "Why",
        text: "Only to produce the analyses you request and share them with the people you choose. No advertising, no data resale.",
      },
      {
        title: "Where the data lives",
        text: "With our technical providers: Supabase (account and statistics), Cloudflare R2 (videos), RunPod (AI processing), Netlify (website). These services may process data outside Senegal.",
      },
      {
        title: "Videos and image rights",
        text: "No facial recognition: a player is identified by shirt number, then confirmed by a person. Anyone filmed can ask for their image or a match to be removed.",
      },
      {
        title: "Minors",
        text: "Players under 18 keep a private profile that never appears in the recruiter directory. A parent or legal guardian must agree to their being filmed and registered.",
      },
      {
        title: "Your rights",
        text: "You can view, correct or delete your data, and remove a match, by contacting the team via the “Help” button. In Senegal, law no. 2008-12 protects personal data; you can contact the Commission de protection des données personnelles (CDP).",
      },
    ],
  },
  notFound: {
    title: "Page not found",
    text: "This page doesn't exist or has been moved.",
  },
};
