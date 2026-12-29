# « Mon Arène » : état et suite du projet

Document de reprise pour une session Claude Code dans ce dépôt. Mise en place des services : `backend/README.md`.
Le dépôt est public : pas de pseudos de membres ni de secrets ici.

## Pour reprendre

1. Lire ce fichier, `backend/README.md`, `backend/firestore.rules` et `masters/js/guild/`.
2. Vérifier les fichiers copiés avec `git diff` (header.js, build-slim-data.js et common.json ont été modifiés à partir de la version du 26/12/2026).
3. Règles testées avec l'émulateur officiel le 29/12/2026 (le lancer en anglais, il plante en français).
   **À faire** : publier `backend/firestore.rules` dans la console Firebase (elles ont changé avec les étapes 2 à 4),
   puis suivre « Vérifier avant d'inviter tout le monde » du README. Le code n'a pas encore été essayé avec le vrai Firebase.

## Décisions prises

- JavaScript sans framework, pages statiques sur GitHub Pages, services gratuits.
- Discord pour la connexion (Worker Cloudflare, scope `identify`), Firestore pour les données.
- Le chef a tous les droits et les donne membre par membre. Sans droit, chacun ne modifie que sa fiche et ses tickets.
- Français et anglais d'abord, anglais pour les autres langues.
- Le code et les images du Sync Pairs Tracker ne sont pas repris (dépôt sans licence), seulement son format d'échange.

## Étape 1 (codée)

Connexion, Arène, invitations, droits, collection avec saisie rapide,
import et export du Tracker, recherche de duos.

| Fichier | Rôle |
|---|---|
| `masters/js/guild/app.mjs` | interface |
| `masters/js/guild/store.mjs` | connexion, Firestore |
| `masters/js/guild/tracker.mjs` | format d'un duo, import et export (sans dépendance au navigateur) |
| `backend/firestore.rules` | structure de la base et droits |
| `backend/discord-login/worker.js` | connexion Discord |

### Prochaine version du Tracker

Annoncée avant sa v3.0.0 : code réécrit, niveaux des duos, partage. Aujourd'hui un duo est exporté sous la forme
`"niveau|image|étoile|favoris|rôle EX|plateau"`. À la sortie :

- relire son code d'export et d'import, et l'adresse de `syncpairs.json` (`getTrackerKeys()` dans `app.mjs`) ;
- lire et écrire le niveau dans `importTracker()` et `exportTracker()`, en acceptant toujours les anciens codes ;
- mettre à jour les textes `tracker_import_warning`, `tracker_export_level` et `tracker_newer`.

En attendant, un code avec des champs en plus est importé sans eux et la page prévient.

## Étape 2 (codée) : tickets, plan, dispos

| Fichier | Rôle |
|---|---|
| `masters/js/guild/gvg.mjs` | calculs : tickets, totaux, malus d'un circuit (sans dépendance au navigateur) |
| `masters/js/guild/gvg-tabs.mjs` | onglets Tickets, Plan et Dispos, et placement depuis la recherche |
| `masters/js/guild/ui.mjs` | outils communs aux onglets (textes, fenêtres, champs) |
| `masters/data-slim/guild/gvg.json` | données du jeu, générées par `build-slim-data.js` |

- La page propose les GvG du jeu et le suivant. Tant que le jeu ne donne pas ses dates, une personne qui a le droit
  « plan » saisit le premier jour. Boss, PV et malus apparaissent quand `masters/data/proto` est mis à jour.
- Les boss sont enregistrés par numéro (1 à 8, ordre du jeu) : un plan écrit avant l'annonce des boss est à vérifier.
- Au-delà du circuit 15, le circuit 15 se répète et ses trois malus alternent.
- Tickets : jusqu'au GvG 5, 12 le premier jour (9 + 3) puis 3 par jour, soit 30. À partir du GvG 6, les 30 dès le premier jour.
- Quitter l'Arène, ou en être exclu, supprime ses tickets et ses dispos.

Erreurs du fichier actuel à ne pas reproduire : PV repris du GvG 4 (au GvG 5 ils étaient 25 % plus élevés dès le circuit 7),
totaux qui oublient les circuits 16, 15+6 et 15+7, pseudos différents d'un onglet à l'autre.

## Étape 3 (codée) : ressources

- `masters/js/guild/resources-tab.mjs` : onglet Ressources. Chacun tape ses quantités ; le droit « collections » permet de saisir pour les autres.
- `masters/data-slim/guild/resources.json` : les 29 objets, générés par `build-slim-data.js`.
- Quitter l'Arène supprime aussi ses ressources.
- **Pas d'import du fichier Excel** (décision du 29/12/2026) : les collections s'importent par le Sync Pairs Tracker.

## Filtres des duos

`masters/js/guild/filters.mjs`, utilisé par la collection et par la recherche.

- Au départ : « ou » dans un groupe (Feu, Eau), « et » entre les groupes (Eau + Soutien).
- Bouton « Entre les filtres : ET / OU » (aussi dans la bibliothèque), et bouton « ET / OU » dans chaque groupe où un duo peut avoir
  plusieurs valeurs (effets, thèmes). Pas dans les autres : aucun duo n'a deux types. Le texte et les minimums restent toujours obligatoires.
- Toutes les valeurs viennent des données du jeu, jamais du Tracker. La région (étiquette des compétences d'équipe) et le mode
  d'obtention sont calculés par `build-slim-data.js` (`regionOf`, `originOf`).
- Un duo modifié reste affiché jusqu'au prochain changement de filtre.
- Recherche sans duo précis : les duos de chaque membre qui conviennent, sans limite ; ceux d'un membre ne sont dessinés qu'à l'approche de l'écran. L'investissement s'y règle avec les minimums.
- Effets en combat (`effectsOf`) : capacités, talents, transcendance et plateau du duo.
  - Capacités : codes que le jeu donne à ses propres filtres (`MoveEffectFilter`), dont ceux de l'attaque duo des Régisseurs.
  - Talents : aucun code dans le jeu, donc lecture de leur description anglaise (`effectsOfText`). Une nouvelle tournure de phrase peut demander d'y ajouter une règle.
  - Un effet trouvé seulement sur le plateau compte aussi.
  - Versions EX des climats, champs et zones à part. Statistiques séparées par cible (lanceur, allié, équipe ; un adversaire, tous).
  - Icônes tirées du jeu dans `masters/data/custom/guild/filters/`, nommées par code d'effet.
- Thèmes : étiquettes des compétences d'équipe, sans les types ni les régions.

## Grille de la collection

- Seulement les icônes des duos, avec capacités, rôle EX et niveau par-dessus (`pairTile` dans `app.mjs`, images dans `masters/data/custom/guild/`).
- Clic : ajoute, puis monte la valeur. Clic droit : la baisse. Appui long ou Suppr : retire le duo. L'énergie du plateau et les niveaux précis sont dans la fiche.
- `masters/js/guild/game-text.mjs` ne contient que le tracé de quelques caractères : la police du jeu est commerciale et ne doit pas être ajoutée au dépôt.

## Étape 4 (codée) : bibliothèque

`masters/js/guild/library-tab.mjs`. Vidéos (liens https) et patterns, filtrables par type, circuit et malus. Droit `library`.
