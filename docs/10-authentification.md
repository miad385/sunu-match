# 10 — Authentification : Google, lien magique, SMS, WhatsApp

**Statut :** procédure d'exécution — sprint 2 phase C.
Migration `0015` appliquée : `handle_new_user` lit désormais `full_name`/`name`
et `avatar_url`/`picture` (métadonnées Google), vérifié sur la vraie base.

---

## 1. Google OAuth — procédure exacte (actions de Mohamed, ~15 min)

### Côté Google Cloud Console
1. Ouvrir <https://console.cloud.google.com> avec le compte `momojuve@gmail.com`.
2. Créer un projet : **« SUNU MATCH »** (sélecteur de projet en haut → Nouveau projet).
3. Menu **APIs & Services → OAuth consent screen** :
   - Type : **External** → Créer.
   - Nom de l'application : **SUNU MATCH** ; e-mail d'assistance : `momojuve@gmail.com`.
   - Logo : optionnel pour l'instant (sans logo, Google affiche juste le nom).
   - Domaines autorisés : ajouter `supabase.co`.
   - Coordonnées du développeur : `momojuve@gmail.com` → Enregistrer.
   - **Scopes** : laisser les 3 par défaut (`openid`, `email`, `profile`) — rien d'autre.
   - **Test users** : ajouter `momojuve@gmail.com` (tant que l'application n'est
     pas publiée, seuls ces comptes peuvent se connecter).
4. Menu **APIs & Services → Credentials → Create credentials → OAuth client ID** :
   - Application type : **Web application** ; nom : `supabase-auth`.
   - **Authorized redirect URIs** — coller EXACTEMENT :
     ```
     https://vxhxqqcsumbnazxourqe.supabase.co/auth/v1/callback
     ```
   - Créer → noter le **Client ID** et le **Client secret** (affichés une fois).

### Côté Supabase (dashboard du projet sunu-match)
5. **Authentication → Sign In / Providers → Google** : activer.
6. Coller le Client ID et le Client secret → **Save**.
7. **Authentication → URL Configuration** :
   - Site URL : l'URL Netlify de prévisualisation (puis le domaine final).
   - Redirect URLs : ajouter `https://*--sunu-match.netlify.app/**` (préviews)
     et `http://localhost:5173/**` (développement).

### Publication (à faire avant le lancement public, pas maintenant)
- OAuth consent screen → **Publish app**. Sans vérification Google, l'écran
  affiche « application non vérifiée » mais fonctionne ; la vérification complète
  (logo + domaine + politique de confidentialité) se fera avec le domaine final.

---

## 2. Lien magique (e-mail) — activable sans effort, dette notée

- **Authentication → Sign In / Providers → Email** : activer *Confirm email* et
  *Magic Link*. Aucune autre action.
- 🔶 **Dette connue** : le SMTP intégré de Supabase est un service de secours à
  débit très limité, non destiné à la production (retards et plafonds bas).
  À remplacer par un SMTP transactionnel avant l'ouverture : **Brevo** (gratuit
  jusqu'à 300 e-mails/jour, serveurs UE, français) ou Resend. Réglage :
  Authentication → SMTP Settings. Coût : 0 € HT au démarrage.

---

## 3. SMS (OTP téléphone) — 🔴 POINT D'ARRÊT, décision requise

Le Sénégal est une destination SMS **chère** chez les agrégateurs supportés
nativement par Supabase Auth (tarifs publics HT, relevés le 30/11/2026) :

| Option | Prix HT par SMS vers le Sénégal | Source |
|---|---|---|
| **Vonage** | **0,41934 € HT** (≈ 275 FCFA HT) | Grille officielle Vonage, en vigueur 11/05/2026 |
| **Twilio** | **0,5506 $ HT** (≈ 0,51 € ≈ 335 FCFA HT) | Page tarifaire Twilio Sénégal |

Pour une vérification OTP complète (envoi + vérification), compter un peu plus
avec les API Verify (~0,05 $/vérification réussie en sus).

**Constat produit :** à ~0,42–0,55 € HT par connexion SMS, l'OTP SMS coûte plus
cher que la valeur d'un compte gratuit. Recommandation : **lancer avec Google +
lien magique (coût nul)** et traiter le SMS plus tard via une passerelle locale
(Orange Sénégal / aggregéteur ouest-africain) branchée sur le *hook* Auth
« Send SMS » de Supabase (développement spécifique, tarifs locaux à négocier).

**Décision attendue de Mohamed :**
- (a) pas de SMS au lancement — Google + lien magique seuls *(recommandé)* ;
- (b) Vonage maintenant (0,42 € HT/SMS, supporté nativement par Supabase) ;
- (c) Twilio maintenant (0,55 $ HT/SMS, supporté nativement).

Aucun numéro de test à code fixe n'a été créé (interdit par le mandat).

---

## 4. Invitations WhatsApp (wa.me) — principe

L'invitation (migration 0009) produit un jeton ; l'interface (phase E) construit
une URL `https://<site>/inviter/<token>` et propose le partage :
```
https://wa.me/?text=Tu%20es%20invit%C3%A9%20%C3%A0%20rejoindre%20...%20https%3A%2F%2F...
```
Aucun compte WhatsApp Business ni API payante : c'est un simple lien de partage,
gratuit, adapté à la pratique réelle (les convocations de match passent déjà par
WhatsApp au Sénégal).

---

## 5. Liaison d'identités (même personne, plusieurs canaux)

Cas visé : un joueur s'inscrit par Google, puis veut aussi le lien magique, ou
inversement — un seul compte, plusieurs identités.

- **Authentication → Sign In / Providers → Advanced** : activer
  **« Allow manual linking »**.
- Côté client : `supabase.auth.linkIdentity({ provider: 'google' })` depuis un
  compte connecté ; les identités restent visibles dans `auth.users.identities`.
- Sans liaison manuelle, deux identités avec le MÊME e-mail restent deux
  comptes distincts : l'écran « Sécurité » du profil proposera la liaison
  (phase E ou ultérieure — non bloquant au lancement).

---

## 6. Rappels sécurité (déjà en base)

- Aucun secret dans le dépôt : le Client secret Google ne se commit jamais.
- `handle_new_user` (0015) : nom et avatar Google correctement repris ; 100
  crédits de bienvenue et abonnement `free` inchangés.
- Protection des mots de passe compromis (HaveIBeenPwned) : à activer dans
  Authentication → Password Protection (réglage manuel, listé dans
  `docs/00-ETAT-DU-PROJET.md` §3).
