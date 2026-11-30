# Fafe Trip

Plateforme collaborative pour préparer et vivre le voyage de 13 personnes de Paris à Fafe (Minho, Portugal) :
budget, plan d'épargne, cagnotte, dépenses partagées, comparateur de transport, checklists, planning, menus et guide.

- **Frontend** : HTML/CSS/JavaScript vanilla (modules ES), Chart.js, Lucide — mobile-first, thème clair/sombre.
- **Backend** : Supabase (PostgreSQL, Auth, Row Level Security, Realtime).
- **Hébergement** : GitHub Pages (aucun serveur personnel).
- **Excel** : classeur automatisé généré en Python (openpyxl), formules réelles.

➡️ Déploiement pas à pas : [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)

---

## Ce que chaque page répond

| Page | Question | Contenu |
|---|---|---|
| Dashboard | Où en sommes-nous ? | Jauge collective, confirmé / prévu / reste, dépensé, disponible, J-xx, alertes calculées, graphiques |
| Mon budget | Combien me reste-t-il à économiser ? | Objectif, fonds (confirmé / prévu / hypothétique), épargne par mois / semaine / jour, calendrier mensuel, scénarios, rythme choisi, simulateur |
| Cagnotte | Combien avons-nous réellement ? | Argent confirmé du groupe, cagnotte commune (confirmé / prévisionnel / à collecter), historique, confirmation par un admin |
| Dépenses | Qui a payé quoi ? | Dépenses collectives ou personnelles, répartition équitable / partielle / personnalisée, soldes, remboursements minimisés, CSV |
| Transport | Quelle solution est la moins chère ? | Voitures (3 × Peugeot 807, carburant FR/ES/PT, pleins en Espagne, péages, passagers) vs avion + location ; recommandation |
| Organisation | Qu'est-ce qu'il reste à faire ? | 3 checklists synchronisées, planning jour par jour, menus et liste de courses pour le groupe |
| Guide | Que peut-on faire sur place ? | Fafe, Guimarães, Braga, Porto, Esposende, Póvoa de Varzim ; bons plans |
| Paramètres | — | Dates et budget, participants et rôles, code d'invitation, export / import, thème, compte |

## Structure

```
fafe-trip/
├── index.html              Coquille HTML, chargement des bibliothèques
├── style.css               Design system (tokens clair/sombre, composants, responsive)
├── app.js                  Démarrage, navigation, rendu, indicateur de synchronisation
├── config.js               URL + clé anon Supabase (à renseigner)
├── supabase.js             Adaptateur Supabase : requêtes, Realtime, reconnexion
├── auth.js                 Connexion, inscription, lien magique, création / adhésion au groupe
├── database.sql            Tables, index, triggers, RLS, RPC, Realtime
├── sw.js                   Service worker (consultation hors ligne)
├── manifest.webmanifest    Installation sur l'écran d'accueil
├── data/defaults.json      Source UNIQUE des valeurs par défaut (app + Excel)
├── js/
│   ├── money.js            Arithmétique en centimes, répartitions exactes
│   ├── finance.js          Dates, épargne, objectifs, simulateur, alertes
│   ├── transport.js        Comparateur voiture / avion
│   ├── ledger.js           Dépenses partagées, soldes, équilibrage
│   ├── menus.js            Menus et liste de courses
│   ├── snapshot.js         Export / import JSON, CSV
│   ├── store.js            État central, permissions, actions, docs partagés
│   ├── local.js            Adaptateur « mode local » (même interface que Supabase)
│   ├── derive.js           Calculs dérivés communs aux vues
│   ├── ui.js, charts.js    Composants d'interface et graphiques
│   └── views/              Une vue par page
├── excel/
│   ├── generate_excel.py   Génère FAFE_TRIP_BUDGET.xlsx
│   ├── test_excel.py       Vérifie que l'Excel calcule comme l'application
│   ├── requirements.txt    openpyxl
│   └── FAFE_TRIP_BUDGET.xlsx
├── tests/                  Tests Node (node:test) des fonctions financières
├── assets/                 Icône, illustration
└── docs/DEPLOYMENT.md
```

## Démarrage rapide (local)

```bash
cd fafe-trip
python -m http.server 8765      # puis http://localhost:8765
```

Sans configuration Supabase, choisissez **Utiliser sur cet appareil** : l'application fonctionne entièrement
en **mode local** (données dans le navigateur, clairement signalées comme non synchronisées). Pratique pour
essayer ou préparer avant de déployer. Le sélecteur « Agir en tant que » (Paramètres) permet de saisir pour
chaque participant sur un appareil partagé.

## Synchronisation et droits

Chaque participant se connecte avec son propre compte et **réclame une place** dans le groupe grâce au code
d'invitation (10 caractères aléatoires, tentatives limitées). Les règles RLS de `database.sql` garantissent :

| Donnée | Lecture | Modification |
|---|---|---|
| Profil (prénom, objectif, rythme) | groupe | soi-même (un admin peut nommer une place libre) |
| Fonds personnels | groupe | soi-même uniquement |
| Versements cagnotte | groupe | soi-même tant que non confirmé ; confirmation par un admin |
| Dépenses | groupe | auteur ; admins pour les dépenses collectives ; une dépense personnelle = son payeur |
| Checklists, planning, menus, guide | groupe | tout membre (suppression d'un élément de checklist : auteur ou admin) |
| Paramètres, transport, simulateur de référence | groupe | admins (les autres gardent un brouillon personnel) |
| Rôles, places, restauration, suppression du groupe | — | propriétaire / admins via fonctions sécurisées |

- **Temps réel** : chaque modification déclenche Supabase Realtime ; les autres appareils rechargent la table
  concernée et les graphiques se recalculent.
- **Modifications simultanées** : les documents partagés sont versionnés (`save_doc`) ; en cas de conflit,
  la version du groupe est rechargée et l'utilisateur est prévenu.
- **Hors ligne** : la dernière version est conservée en cache ; l'application passe en **lecture seule** avec
  la date des données affichée, puis se reconnecte automatiquement (backoff exponentiel).
- La clé `service_role` n'est jamais utilisée par le frontend.

## Règles de calcul

- **Montants en centimes entiers** partout ; les répartitions (`splitEqual`, `allocate`) garantissent que la
  somme des parts est exactement égale au total.
- **Seul l'argent « confirmé » est disponible.** Le « prévu » est affiché à part, l'« hypothétique » n'est
  jamais compté. Une somme n'est saisie qu'une fois (pas de double comptage).
- **Reste à économiser** = max(0, objectif − confirmé). La progression collective plafonne chaque participant
  à son objectif (le surplus de l'un ne comble pas le manque d'un autre).
- **Épargne mensuelle** : la fenêtre [aujourd'hui ; départ[ est découpée en mois calendaires réels
  (ex. 15 jours de juillet = 15/31 de mois). Montants arrondis au centime supérieur (jamais sous-estimés).
- **Argent personnel, cagnotte et dépenses** sont affichés séparément et ne s'additionnent pas.
- **Imprévus** : la marge de sécurité est calculée (budget − dépenses estimées) et comparée à la réserve
  souhaitée, sans affecter arbitrairement le reste du budget.
- **Remboursements** : paires de montants identiques d'abord, puis plus gros débiteur → plus gros créancier
  (au plus n − 1 virements).
- **Transport** : carburant par pays selon la consommation de chaque véhicule ; stratégie « pleins en Espagne »
  (plein complet à la dernière station espagnole à l'aller et au retour) ou litres saisis par pays.
- **Alertes** : uniquement calculées à partir des données réelles du groupe.

## Tests

```bash
node --test tests/*.test.js                 # 37 tests : argent, dates, épargne, simulateur, transport, dépenses, menus, export/import
pip install -r excel/requirements-dev.txt
python excel/test_excel.py                  # recalcule l'Excel et le compare aux modules JS
```

Une action GitHub (`.github/workflows/tests.yml`) exécute ces tests à chaque push.

## Fichier Excel

```bash
pip install -r excel/requirements.txt
python excel/generate_excel.py                         # valeurs par défaut
python excel/generate_excel.py --from sauvegarde.json  # données exportées depuis l'application
```

Onglets : **DASHBOARD** (indicateurs, prévu / réel, comparateur, graphiques), **TRANSPORT** (3 véhicules,
carburant FR/ES/PT, option Espagne, péages, passagers, avion), **DÉPENSES** (200 lignes, parts par
participant, soldes, remboursements automatiques), **PLANNING & COURSES** (jours, menus, ingrédients, liste
de courses), **ÉPARGNE** (objectifs, confirmé, reste, mensuel / hebdomadaire, calendrier).
Cellules **jaunes** = à saisir ; tout le reste est formulé. Validation des données, mises en forme
conditionnelles, filtres et volets figés inclus.

## Données par défaut

Toutes les hypothèses (budget 600 €/pers., dates 16–30 juillet, 3 038 km, prix des carburants, péages 480 €,
billets 215–270 €, location 1 200–2 100 €, budgets sur place, checklists, planning, menus, guide) sont dans
[`data/defaults.json`](data/defaults.json). Ce sont des **estimations modifiables** dans l'application,
pas des prix garantis ; les fiches du guide sont marquées « À vérifier » tant que le groupe ne les a pas
confirmées.

## Ce qu'il vous reste à fournir

1. Un projet Supabase et ses deux valeurs (URL + clé anon) dans `config.js`.
2. Un dépôt GitHub avec Pages activé.
3. Les URL de redirection dans Supabase.

Tout est détaillé dans [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
