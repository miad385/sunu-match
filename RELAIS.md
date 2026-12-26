# RELAIS — Protocole de travail multi-IA · SUNU MATCH

> **Toute IA qui ouvre ce dépôt lit ce fichier en premier**, puis
> `docs/relais/PASSATION.md`. Ces deux fichiers suffisent pour reprendre le
> travail exactement où il a été laissé, quelle que soit l'IA précédente.

---

**Relais actif du 07/12/2026.** Alpha terrain sur `codex/alpha-terrain` (PR #12). Retour visuel immédiat de sélection vidéo (`Record.tsx`, `RealMatch.tsx`), orchestration réelle RunPod Serverless (`dispatch-runpod` + `studioLauncher.ts` + diagnostic secrets), lanceur Windows `sunu-studio://` (`installer-studio.ps1`, `app.py`, `home.html`), et refonte complète du calibrage/délimitation terrain IA-d'abord avec zoom `1×–6×`, pan, poignées glissables, pastilles numérotées non superposées et légendes (`setup.html`, `LandmarkEditor.tsx`, `PitchCalibration.tsx`, `calibrationView.ts`) livrés et vérifiés (**67** Vitest locaux, **172** pytest hors GPU). Voir [passation](docs/relais/PASSATION.md), [état du projet](docs/00-ETAT-DU-PROJET.md) et [recette Netlify / Studio / RunPod](docs/adr/008-alpha-terrain-netlify-runpod.md).

## 1. Qui fait quoi

| Rôle | Qui | Responsabilité |
|------|-----|----------------|
| **Architecte-contrôleur** | Claude | Lit les rapports, **vérifie sur GitHub, jamais sur parole**, tient le registre des écarts, écrit le prompt du cycle suivant, arbitre. N'écrit pas le code de production pendant qu'un constructeur détient le bâton. |
| **Constructeur** | Kimi, GPT, OpenCode **ou** Antigravity (interchangeables) | Exécute le prompt du cycle, s'autocontrôle, met à jour la passation, pousse, rend un rapport. |
| **Décideur** | Miad | Transporte les prompts et les rapports, tranche les points d'arrêt. Seul à décider : dépenses, juridique, mise en production, données personnelles, réglages de sécurité. |

## 2. La règle du bâton : un seul constructeur à la fois

Kimi et GPT travaillent dans le **même dossier**. Deux constructeurs actifs en même
temps = deux versions du même fichier = travail perdu.

- Le détenteur du bâton est écrit dans `PASSATION.md` (champ « Détenteur »).
- On prend le bâton au **début** d'un cycle, on le rend à la **fin**, par un commit poussé.
- **On ne change de constructeur qu'entre deux cycles, jamais au milieu.**
- **Deux pistes peuvent avancer en parallèle (D-35)** : la piste locale dans
  `C:\dev\sunu-match` (prompt `PROMPT-SUIVANT.md`) et la piste en ligne dans
  le worktree `C:\dev\sunu-match-web` (prompt `PROMPT-WEB.md`). Un bâton par
  piste, un constructeur par dossier, jamais deux dans le même dossier.
- Si tu ouvres le dossier et que la passation désigne un autre détenteur avec un
  cycle « en cours » : **arrête-toi** et demande à Miad.

## 3. Hiérarchie de vérité

1. **Git poussé sur GitHub** — ce qui n'est pas poussé n'existe pas pour le relais.
2. **Sortie réelle des commandes** — tests, build, `relais-check`.
3. **Les documents** — `docs/`, ADR, passation.
4. **Ce qu'affirme une IA** — y compris Claude. Une affirmation sans preuve est
   notée « déclaré, non vérifié ».

## 4. Le cycle

```
 ┌──────────────────────────────────────────────────────────────────────────┐
 │ 1. Claude écrit docs/relais/PROMPT-SUIVANT.md (point de départ = SHA)    │
 │ 2. Miad le colle au constructeur (Kimi ou GPT)                           │
 │ 3. Constructeur : démarrage standard (§5), prend le bâton, travaille     │
 │ 4. Constructeur : node scripts/relais-check.mjs --full                   │
 │    → corrige tout 🔴 ; met à jour PASSATION, JOURNAL, ECARTS ; pousse     │
 │ 5. Constructeur rend le RAPPORT (gabarit) ; Miad le colle à Claude       │
 │ 6. Claude contrôle sur GitHub, classe les écarts, écrit le prompt suivant │
 └──────────────────────────────────────────────────────────────────────────┘
```

**Le point de départ est toujours un commit précis.** Entre deux cycles, Claude
détient brièvement le bâton : il pousse sur la branche de travail un commit
« relais: contrôle Cn + prompt Cn+1 » qui contient `PROMPT-SUIVANT.md`, son
contrôle dans `JOURNAL.md` et la mise à jour de `ECARTS.md` et `PASSATION.md`.
**Ce commit est le point de départ du cycle suivant.** Le constructeur vérifie
qu'il le trouve bien après un `git fetch`. S'il ne le trouve pas, il s'arrête.

## 5. Démarrage standard (chaque constructeur, chaque cycle)

1. `git fetch origin` puis vérifie la branche et le SHA de départ indiqués dans le prompt.
   - SHA différent : **ne force rien**. Fais `git log --oneline -10`, puis arrête-toi et signale l'écart.
2. **Si l'arbre de travail contient des modifications non commitées qui ne sont pas les tiennes :**
   ne supprime rien et n'utilise ni `git checkout --` ni `git reset`. Lance `npm run build` pour
   voir leur état, puis commit-les telles quelles :
   `wip(relais): sauvegarde du travail non commité trouvé au démarrage`. Pousse, et consigne-les
   dans ECARTS.
3. Lis `docs/relais/PASSATION.md`, puis les écarts **ouverts** de `docs/relais/ECARTS.md`.
4. Lance `node scripts/relais-check.mjs` : tu dois connaître l'état **avant** de toucher à quoi que ce soit.
5. Inscris-toi comme détenteur dans PASSATION (cycle, date, ton nom). Commit, pousse.

## 6. Autocontrôle et réajustement

### Les invariants, vérifiés par `scripts/relais-check.mjs`
| Code | Invariant | Si violé |
|------|-----------|----------|
| G1-G3 | Tout est commité, poussé, à jour avec GitHub | 🟠 |
| M1-M2 | Une migration verrouillée (= appliquée en base) n'est **jamais** modifiée ni supprimée | 🔴 |
| S1-S3 | Aucun `.env`, aucun secret, pas de `service_role` côté client | 🔴 |
| S2 | Aucune vidéo, aucune donnée brute dans Git (personnes réelles) | 🔴 |
| S4 | Aucune dépendance AGPL (Ultralytics) dans le worker | 🔴 |
| S5 | Prix en HT uniquement | 🟠 |
| T1 | Le nombre de tests ne baisse jamais | 🔴 |
| T2 | Pas de `.skip` / `.only` oubliés | 🟠 |
| D1 | La passation est le dernier commit du cycle | 🟠 |
| X1-X4 | Lint, build, tests JS, tests worker verts (`--full`) | 🔴 |

### Verrouillage
`docs/relais/migrations.lock.json` garde l'empreinte de chaque migration appliquée
et le plancher de tests par fichier. `--update-lock` **ajoute** les nouvelles
migrations (une fois appliquées en base) et relève les planchers. Il ne modifie
jamais une empreinte existante : pour cela, il faut l'accord écrit de Claude,
consigné dans ECARTS.

### Quand un écart est détecté (par n'importe qui)
1. **Ne jamais le masquer.** On ne modifie pas un test pour qu'il passe, on n'édite
   pas une migration appliquée, et on ne supprime pas un fichier de verrou Git.
2. **Le consigner** dans `docs/relais/ECARTS.md` : identifiant, niveau, preuve, cause présumée.
3. **Le corriger** s'il est dans le périmètre du prompt. Sinon, le signaler en tête du rapport.
4. **Claude arbitre** au contrôle suivant : correction, report, ou acceptation documentée (ADR).

### Niveaux
- 🔴 **BLOQUANT** : on ne rend pas la main.
- 🟠 **MAJEUR** : on rend la main, mais l'écart apparaît en tête du rapport.
- 🟡 **MINEUR** : consigné, traité quand c'est utile.

### Contrôle croisé
Le constructeur ne valide jamais seul son propre travail. Claude relit le diff
sur GitHub. Sur les sujets sensibles (RLS, mineurs, paiements, suppression),
**le test s'écrit avant le code**, et Claude vérifie que le test est honnête :
qu'il échouerait réellement si la règle était violée.

## 7. Changer de constructeur (Kimi ↔ GPT)

À chaque fin de cycle, et jamais au milieu. Le nouveau constructeur n'a besoin que
de `RELAIS.md`, de `PASSATION.md` et du prompt du cycle. Rien d'autre à transmettre :
c'est tout l'objet du relais.
- **Kimi Code** et **Codex (GPT)** lisent `AGENTS.md` automatiquement à l'ouverture du dépôt.
- Un ChatGPT **sans accès au dossier** ne peut pas être constructeur. Il peut
  seulement relire un extrait collé.

## 8. Les fichiers du relais

| Fichier | Rôle | Qui l'écrit |
|---------|------|-------------|
| `RELAIS.md` | Ce protocole | Claude (modification = décision de Miad) |
| `docs/relais/PASSATION.md` | **Le bâton** : état prouvé, détenteur, prochaine action | Constructeur, à chaque fin de cycle |
| `docs/relais/PROMPT-SUIVANT.md` | Le prompt du prochain cycle, prêt à coller | Claude |
| `docs/relais/MODELE-RAPPORT.md` | Le gabarit du rapport du constructeur | Claude |
| `docs/relais/JOURNAL.md` | Historique des cycles, en ajout seul | Constructeur, puis Claude |
| `docs/relais/ECARTS.md` | Registre des écarts : ouverts, résolus, acceptés | Tous |
| `docs/relais/DECISIONS.md` | Décisions de Miad, acquises : on ne les rediscute pas | Miad, ou Claude par délégation |
| `docs/relais/migrations.lock.json` | Empreintes des migrations et planchers de tests | `relais-check --update-lock` |
| `scripts/relais-check.mjs` | L'autocontrôle | Claude |

## 9. Ce que le relais n'autorise jamais sans Miad

Dépenses ou changement d'offre · mise en production · modification d'un réglage de
sécurité (SSO, RLS, 2FA) · suppression de données réelles · utilisation de données
personnelles réelles (dont la vidéo SN Boys) hors de la machine locale · tout ce
qui touche au juridique.
