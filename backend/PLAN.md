# « Mon Arène » : état et suite du projet

Document de reprise pour une session Claude Code dans ce dépôt. Mise en place des services : `backend/README.md`.
Le dépôt est public : pas de pseudos de membres ni de secrets ici.

## Pour reprendre

1. Lire ce fichier, `backend/README.md`, `backend/firestore.rules` et `masters/js/guild/`.
2. Vérifier les fichiers copiés avec `git diff` (header.js, build-slim-data.js et common.json ont été modifiés à partir de la version du 26/12/2026).
3. **À faire en premier** : tester `firestore.rules` avec l'émulateur officiel, puis activer Discord, Cloudflare et Firebase.
   Le code n'a été testé qu'avec des simulations de Firebase et de Discord.

## Décisions prises

- JavaScript sans framework, pages statiques sur GitHub Pages, services gratuits.
- Discord pour la connexion (Worker Cloudflare, scope `identify`), Firestore pour les données.
- Le chef a tous les droits et les donne membre par membre. Sans droit, chacun ne modifie que sa fiche et ses tickets.
- Français et anglais d'abord, anglais pour les autres langues.
- Le code et les images du Sync Pairs Tracker ne sont pas repris (dépôt sans licence), seulement son format d'échange.

## Étape 1 (codée)

Connexion, Arène, invitations, droits « membres » et « collections », collection avec saisie rapide,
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

## Étape 2 : tickets, plan, dispos (avant le GvG 6, prévu le 3 février 2027 dans le fichier actuel)

Données du jeu déjà dans `masters/data/proto` : `GvG` (dates, tickets), `GvGBoss` (8 boss, circuits), `GvGBossRound`,
`GvGRound` (points), `GvGEnemyOverwrite` (faiblesses), `EnemyOverwriteParameter` (PV), `BattleChampionTheme` (malus).
En créer une copie allégée dans `data-slim/guild/`. `js/gvg-data.js` montre comment les relier.
Le GvG 6 n'était pas encore dans les données fin décembre 2026.

- **Tickets** : 9 au départ, 3 par jour, 30 au maximum. Une attaque = boss, circuit, membre, nombre de tickets.
  Attaquants et supports. Tickets restants par membre, totaux par boss et circuit, circuit terminé à cocher.
- **Plan** : attaquants, supports et tickets prévus par boss et circuit, malus, PV centre et côtés. Écart avec le réel.
- **Dispos** : 7 jours, 4 créneaux (8-12, 12-17, 17-20, 20-24), avec commentaire libre.
- **Recherche** : afficher tickets restants et dispos, bouton pour placer un membre dans le plan.
- Droits `plan` et `tickets` : déjà acceptés par les règles, à ajouter dans l'interface.

Erreurs du fichier actuel à ne pas reproduire : PV repris du GvG 4 (au GvG 5 ils étaient 25 % plus élevés dès le circuit 7),
totaux qui oublient les circuits 16, 15+6 et 15+7, pseudos différents d'un onglet à l'autre.

## Étape 3 : ressources et import du fichier Excel

- Ressources pour améliorer les duos : bonbons, médailles, roulés, épingles et objets d'échange. Titres de colonnes = images à identifier.
- Import des duos : `3REX200` = capacités 3, 6★ EX, rôle EX, niveau 200. `T5` ou `10` = transcendance 5.
  Case vide, `0` et `/` = non possédé. Un quart des cases ne suit pas ce format et quelques-unes sont devenues des dates.
  Les noms abrégés des duos (« Red anniv », « Cynthia U 2 ») sont à relier aux `trainerId`, et à faire valider.

## Étape 4 : bibliothèque

Vidéos et patterns, filtrables par type, circuit et malus. Droit `library`.
