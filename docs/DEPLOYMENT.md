# Déploiement — Supabase + GitHub Pages

Durée : ~20 minutes. Coût : 0 € (offres gratuites Supabase et GitHub).

GitHub Pages héberge uniquement les fichiers statiques (HTML/CSS/JS). Supabase fournit la base PostgreSQL,
l'authentification, les règles d'accès (RLS) et la synchronisation temps réel. Aucun serveur personnel.

---

## 1. Créer le projet Supabase

1. Créez un compte sur <https://supabase.com> puis **New project**.
2. Nom : `fafe-trip` · Région : *West EU (Paris)* ou *Central EU (Frankfurt)* · mot de passe de base : générez-le et gardez-le (il n'est **pas** utilisé par l'application).
3. Attendez la fin de l'initialisation (~2 min).

## 2. Créer les tables, règles et fonctions

1. Menu **SQL Editor** → **New query**.
2. Collez **tout** le contenu de [`database.sql`](../database.sql) → **Run**.
3. Résultat attendu : `Success. No rows returned`.

Le script est **idempotent** : vous pouvez le relancer après une mise à jour (il recrée fonctions et politiques
sans effacer les données).

Vérifications rapides :

- **Table Editor** : tables `groups`, `members`, `funds`, `contributions`, `expenses`, `checklist_items`,
  `checklist_checks`, `plan_items`, `shared_docs`, `join_attempts` (toutes avec le badge *RLS enabled*).
- **Database → Publications → supabase_realtime** : les 9 tables de données sont cochées.

## 3. Configurer l'authentification

**Authentication → Providers → Email** : laissez *Email* activé.

> ⚠️ Le service d'e-mail intégré de Supabase est limité à quelques envois par heure.
> Pour inscrire 13 personnes sans blocage, choisissez **l'une** des options :
> - désactiver **Confirm email** (inscription immédiate par e-mail + mot de passe, sans e-mail de confirmation) ;
> - ou configurer un SMTP (Authentication → Emails → SMTP Settings : Brevo, Resend, Gmail…).
>
> Le « lien magique » envoie toujours un e-mail : avec le SMTP intégré, préférez e-mail + mot de passe.

**Authentication → URL Configuration** :

| Champ | Valeur |
|---|---|
| Site URL | `https://VOTRE-COMPTE.github.io/VOTRE-DEPOT/` |
| Redirect URLs | `https://VOTRE-COMPTE.github.io/VOTRE-DEPOT/` et `http://localhost:8765/` |

## 4. Renseigner la configuration de l'application

**Project Settings → API** : copiez **Project URL** et la clé **anon public**.

Éditez [`config.js`](../config.js) :

```js
export const CONFIG = {
  SUPABASE_URL: 'https://abcdefghijkl.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOi…(clé anon public)…',
  // (le reste inchangé)
};
```

La clé **anon** est publique par conception : la sécurité repose sur les règles RLS de `database.sql`.
**Ne copiez jamais la clé `service_role`** (elle contourne toutes les règles).

## 5. Publier sur GitHub Pages

1. Créez un dépôt GitHub (public, ou privé avec un compte Pro) — par exemple `fafe-trip`.
2. Envoyez **le contenu du dossier `fafe-trip/`** à la racine du dépôt :

   ```bash
   cd fafe-trip
   git init
   git add .
   git commit -m "Fafe Trip"
   git branch -M main
   git remote add origin https://github.com/VOTRE-COMPTE/fafe-trip.git
   git push -u origin main
   ```

3. Sur GitHub : **Settings → Pages → Build and deployment** → Source : *Deploy from a branch* →
   Branche `main`, dossier `/ (root)` → **Save**.
4. Après ~1 minute, l'application est en ligne sur `https://VOTRE-COMPTE.github.io/fafe-trip/`.

Le fichier `.nojekyll` (déjà présent) demande à GitHub de servir les fichiers tels quels.

## 6. Premier lancement

1. L'organisateur ouvre l'URL, crée son compte, puis **Créer le groupe** (nom, prénom, année, 13 participants).
   Il devient *propriétaire* (place 1). Les 12 autres places « Participant N » sont créées.
2. **Paramètres → Copier le lien d'invitation** et partagez-le (WhatsApp, e-mail…).
3. Chaque participant ouvre le lien, crée son compte, choisit **sa** place et saisit son prénom.
4. Le propriétaire peut nommer des **admins** (Paramètres → rôle), qui gèrent paramètres du voyage,
   transport, simulateur de référence et confirmation des versements de cagnotte.

## 7. Mettre à jour l'application

1. Modifiez les fichiers, puis `git commit` et `git push` : GitHub Pages redéploie en ~1 minute.
2. Les fichiers de l'application sont revalidés à chaque ouverture (service worker *réseau d'abord*).
3. Si vous **ajoutez ou renommez** un fichier JS/CSS, ajoutez-le à la liste `SHELL` de `sw.js`
   et incrémentez `CACHE` (`fafe-trip-v2`…) pour le mode hors ligne.
4. Si `database.sql` change, relancez-le dans le SQL Editor.

## 8. Sauvegardes

- **Paramètres → Exporter tout (JSON)** : sauvegarde complète (participants, fonds, cagnotte, dépenses,
  checklists, planning, menus, paramètres).
- **Importer / restaurer** (propriétaire) : le fichier est vérifié, un récapitulatif s'affiche, une sauvegarde
  de l'état actuel est proposée, puis il faut taper `RESTAURER`. La restauration est atomique côté base.
- Excel avec les données réelles : `python excel/generate_excel.py --from sauvegarde.json`.

## 9. Tester en local

```bash
cd fafe-trip
python -m http.server 8765
# puis http://localhost:8765
```

Sans `config.js` renseigné, l'application propose le **mode local** (données sur l'appareil, non synchronisées).

## Dépannage

| Symptôme | Cause probable | Solution |
|---|---|---|
| « Action non autorisée pour votre profil » | Règle RLS (ex. modifier les fonds d'un autre) | Comportement attendu |
| « Trop de tentatives » en rejoignant | 20 essais de code / 15 min | Patienter 15 minutes |
| Lien magique non reçu | Limite e-mail Supabase | SMTP perso ou e-mail + mot de passe |
| Indicateur « Hors ligne » | Réseau coupé / Realtime déconnecté | Lecture seule, reconnexion automatique |
| Redirection vers localhost après e-mail | Site URL mal réglée | Étape 3 |
| Page blanche après mise à jour | Fichier JS manquant | Vérifier la console du navigateur |
