# 🚀 GUIDE DE DÉMARRAGE RAPIDE
## IA Software Factory / Startup Factory — Operating System
### Mode d'emploi pas-à-pas, spécial débutant

> Ce guide t'explique **simplement** ce que tu as entre les mains et **comment t'en servir avec Claude**, même si tu n'y connais rien. Prends 5 minutes pour le lire avant de commencer.

---

## 1. C'est quoi, ce dossier ? (en une phrase)

Tu as **24 fichiers** : un « cerveau » (`00`) qui transforme Claude en usine à startups, et **23 modules métier** (`01` à `22`) qui contiennent les méthodes, gabarits et checklists pour chaque étape de la création d'entreprise (idée, marché, business plan, finance, levée de fonds, produit, juridique, marketing, ventes, RH, scale, revente…).

**Analogie simple :** imagine que tu recrutes un cabinet complet (stratégie + finance + juridique + tech + marketing) qui travaille pour toi. Ces fichiers sont le manuel qui dit à Claude comment jouer tous ces rôles.

---

## 2. Comment ça marche ? (le principe en 3 idées)

1. **Le fichier `00_MASTER_SYSTEM_OS.md` est le chef d'orchestre.** Tu le donnes à Claude comme « instructions ». À partir de là, Claude se comporte comme la Startup Factory.
2. **Les 23 autres fichiers sont la bibliothèque.** Claude va piocher dedans selon ton besoin (ex : tu demandes un business plan → il utilise le module `05`).
3. **Tu pilotes avec des commandes simples** (voir §5), par exemple `/diagnostic` ou `/business_plan`.

---

## 3. Quel outil Claude utiliser ? (choisis ta situation)

Tu peux utiliser ce système dans **4 environnements**. Choisis celui que tu as. Le plus simple pour un débutant est **Cowork** ou **claude.ai (Projects)**.

### 🅰️ Option A — Cowork (application de bureau) — *recommandé pour débuter*

C'est l'outil où tu es probablement en ce moment.

1. Ouvre une conversation dans Cowork.
2. **Glisse-dépose les 24 fichiers** (ou au minimum `00_MASTER_SYSTEM_OS.md`) dans la conversation, OU dézippe l'archive dans un dossier et donne à Claude l'accès à ce dossier.
3. Écris : **« Utilise 00_MASTER_SYSTEM_OS.md comme instructions. Puis lance /diagnostic. »**
4. Réponds aux 12 questions. Claude produit ton diagnostic + le parcours recommandé.
5. Ensuite, demande ce que tu veux : *« Fais mon Lean Canvas »*, *« Génère le business plan »*, etc. Claude créera les vrais fichiers (Word, Excel, PowerPoint) que tu pourras ouvrir.

### 🅱️ Option B — claude.ai (site web) avec un « Project » — *recommandé aussi*

Idéal pour garder le système sous la main en permanence.

1. Va sur **claude.ai** → crée un **Project** (menu Projects → New project). Nomme-le « Startup Factory ».
2. Dans le Project, section **« Project knowledge »** : **ajoute (upload) les 24 fichiers**.
3. Dans **« Custom instructions »** du Project : copie-colle le contenu de `00_MASTER_SYSTEM_OS.md` (ou écris simplement : *« Suis les instructions du fichier 00_MASTER_SYSTEM_OS.md présent dans la connaissance du projet. »*).
4. Ouvre une conversation dans ce Project et écris : **« /diagnostic »**.
5. C'est parti — toutes tes futures conversations dans ce Project connaîtront le système.

### 🅲️ Option C — Claude Code (pour ceux à l'aise avec le terminal / le code)

1. Dézippe l'archive dans un dossier de ton projet (ex. `./startup-factory/`).
2. Ouvre **Claude Code** dans ce dossier (commande `claude` dans le terminal).
3. Écris : **« Lis ./startup-factory/00_MASTER_SYSTEM_OS.md et agis selon ces instructions. Puis lance /diagnostic. »**
4. Astuce : tu peux créer un fichier `CLAUDE.md` à la racine avec la ligne : *« Toujours suivre le système décrit dans startup-factory/00_MASTER_SYSTEM_OS.md. »* → Claude Code le lira automatiquement à chaque session.

### 🅳️ Option D — API / Développeurs

- Mets le contenu de `00_MASTER_SYSTEM_OS.md` dans le **system prompt**.
- Fournis les modules `01`–`22` en contexte (ou via un système de récupération/RAG selon le besoin).
- Envoie les commandes (`/diagnostic`, `/business_plan`…) comme messages utilisateur.

---

## 4. Tes 15 premières minutes (recette pas-à-pas)

1. **Charge le système** (Option A ou B ci-dessus).
2. Tape **`/diagnostic`**.
3. **Réponds aux 12 questions** (nom du projet, pays, problème, cible, stade, budget, etc.). Pas de réponse parfaite attendue — écris ce que tu sais. Si tu ne sais pas, dis-le : Claude fera des hypothèses.
4. Lis ton **diagnostic** : score de maturité /100 + parcours recommandé.
5. Suis la recommandation, par ex. tape **`/lean_canvas`** puis **`/business_plan`**.
6. Demande les vrais documents : *« Génère le pitch deck en PowerPoint »*, *« Fais le modèle financier en Excel »*.
7. À la fin de chaque grande étape, Claude te demandera : *« Souhaites-tu que je continue avec le module suivant ? »* → réponds **oui** ou choisis autre chose.

---

## 5. Les commandes à connaître (copie-colle-les)

| Commande | Ce qu'elle fait |
|----------|-----------------|
| `/diagnostic` | Fait le bilan de ton projet et recommande par où commencer |
| `/lean_canvas` | Crée ton Lean Canvas (vue d'ensemble du projet sur 1 page) |
| `/business_plan` | Rédige ton business plan complet |
| `/financial_model` | Construit la structure de ton modèle financier |
| `/pitch_deck` | Prépare ta présentation investisseurs |
| `/prd` | Rédige le cahier des charges produit |
| `/data_room` | Organise les documents pour une levée de fonds |
| `/fundraising` | Prépare ta levée (deck, memo, cibles, objections) |
| `/roadmap` | Crée ta feuille de route |
| `/sop` | Rédige tes procédures internes |
| `/kpi` | Crée ton tableau de bord d'indicateurs |
| `/software_factory` | Structure ta production logicielle |
| `/audit` | Analyse et note un document existant (business plan, deck…) |
| `/amelioration` | Propose un plan d'amélioration pour une entreprise existante |
| `/mise_en_service` | Produit le plan complet de lancement opérationnel |
| `/agents` | Détaille les « agents » spécialisés (rôles simulés) |
| `/phase_0` … `/phase_9` | Génère une phase précise du parcours |
| `/framework_complet` | Régénère toute l'architecture du système |

> Astuce débutant : tu n'es pas obligé d'utiliser les commandes. Tu peux aussi écrire en langage normal : *« Aide-moi à valider si mon idée a un marché »* — Claude comprendra et activera le bon module.

---

## 6. Comment bien parler à Claude (astuces de débutant)

- **Donne du contexte** : plus tu décris ton projet (pays, cible, budget, stade), meilleurs sont les résultats.
- **Une chose à la fois** : avance étape par étape, dans l'ordre recommandé par le diagnostic.
- **Demande des vrais fichiers** : dis *« crée-le en Word / Excel / PowerPoint »* pour obtenir des documents ouvrables.
- **Corrige et itère** : si un résultat ne te convient pas, dis pourquoi (*« trop long », « change la cible », « ajoute la concurrence »*). Claude ajuste.
- **Fais-toi expliquer** : si un terme est flou (TAM, CAC, cap table…), demande *« explique-moi simplement »*.

---

## 7. L'ordre logique conseillé (le « chemin critique »)

Pour aller de l'idée jusqu'au financement, suis cet ordre :

```
00 (chargement) → /diagnostic → 02 Idéation → 03 Marché → 04 Business Model
→ 05 Business Plan → 06 Modèle financier → 14 Levée de fonds
```

Puis, selon ton projet : produit (`08`→`11`), marché (`12`, `13`, `18`), organisation (`16`, `17`, `19`), et plus tard scale/revente (`20`, `22`). Le module `21` (Risques) t'accompagne en permanence.

---

## 8. ⚠️ Important — à lire absolument

Ce système produit des **modèles de travail** (brouillons professionnels), **pas des conseils officiels**. Tout ce qui touche au **juridique, au fiscal, au comptable et à la conformité** (statuts, pacte d'associés, contrats, equity, RGPD, impôts, revente…) est marqué **🔴 [VALIDATION EXPERT]** dans les fichiers.

👉 **Fais toujours valider ces éléments par un avocat, un expert-comptable ou un professionnel agréé dans ton pays avant de signer ou de t'engager.** Les règles changent selon les pays et les situations.

---

## 9. Contenu de l'archive

| Fichier | Sujet |
|---------|-------|
| `00_MASTER_SYSTEM_OS.md` | 🧠 Le cerveau : à charger en premier |
| `01_STARTUP_FACTORY.md` | Le parcours et les étapes (gates) |
| `02_IDEATION_FRAMEWORK.md` | De l'idée au projet cadré |
| `03_MARKET_RESEARCH_FRAMEWORK.md` | Étude de marché |
| `04_BUSINESS_MODEL_FRAMEWORK.md` | Modèle économique |
| `05_BUSINESS_PLAN_FRAMEWORK.md` | Business plan |
| `06_FINANCIAL_MODEL_FRAMEWORK.md` | Modèle financier |
| `07_LEGAL_AND_COMPLIANCE_FRAMEWORK.md` | Juridique & conformité 🔴 |
| `08_PRODUCT_FRAMEWORK.md` | Produit (PRD, roadmap) |
| `09_SOFTWARE_FACTORY_FRAMEWORK.md` | Production logicielle |
| `10_ENGINEERING_AND_INFRASTRUCTURE_FRAMEWORK.md` | Architecture & cloud |
| `11_CYBERSECURITY_FRAMEWORK.md` | Cybersécurité |
| `12_BRANDING_AND_MARKETING_FRAMEWORK.md` | Marque & marketing |
| `13_SALES_AND_GROWTH_FRAMEWORK.md` | Ventes & croissance |
| `14_FUNDRAISING_FRAMEWORK.md` | Levée de fonds |
| `15_INVESTOR_RELATIONS_FRAMEWORK.md` | Relations investisseurs |
| `16_OPERATIONS_FRAMEWORK.md` | Opérations |
| `17_HR_AND_ORGANIZATION_FRAMEWORK.md` | RH & organisation |
| `18_CUSTOMER_SUCCESS_FRAMEWORK.md` | Satisfaction & rétention clients |
| `19_KPI_DASHBOARD_AND_AUDIT_FRAMEWORK.md` | Tableaux de bord & audit |
| `20_SCALE_AND_INTERNATIONALIZATION_FRAMEWORK.md` | Passage à l'échelle & international |
| `21_RISK_MANAGEMENT.md` | Gestion des risques |
| `22_EXIT_AND_MA_FRAMEWORK.md` | Revente / transmission |
| `GUIDE_DEMARRAGE_RAPIDE.md` | 📖 Ce guide |

---

## 10. En cas de doute

Écris simplement à Claude : **« Je suis débutant, explique-moi par où commencer avec ce système. »** Il te guidera.

**Bon lancement ! 🚀**
          