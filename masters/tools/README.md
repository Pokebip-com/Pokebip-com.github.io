# Données allégées (`masters/data-slim`)

`masters/data-slim/` contient des copies allégées de certains fichiers de `masters/data/proto/`,
pour que les pages lourdes chargent moins de données. Il est **généré** : ne le modifiez pas à la main.
Les fichiers de `masters/data/` ne sont jamais modifiés, seulement lus.

## Générer

```sh
node masters/tools/build-slim-data.js
```

Node.js suffit, sans dépendance. Le script ne réécrit que les fichiers qui ont changé.

La génération est automatique :

- **au commit**, via le hook `.githooks/pre-commit`, quand le commit contient un fichier de
  `masters/data/proto/`, un fichier de noms utilisé par les abréviations (`masters/data/lsd/`),
  un générateur ou un script de page concerné (voir plus bas).
  `data-slim` est alors ajouté **au même commit**. Le hook s'active une fois par clone avec
  `git config core.hooksPath .githooks` ;
- **sur GitHub**, via l'action `.github/workflows/build-slim-data.yml`, en filet de sécurité
  (par exemple pour un commit fait sans Node.js). Elle commite le résultat et relance la publication
  GitHub Pages. Pensez à faire un `git pull` ensuite.

Pour tester en local une modification de code ou de données **avant** de commiter,
lancez le script à la main. Sinon le serveur local sert encore les anciens fichiers allégés.

## Contenu

| Fichier | Utilisé par | Contenu |
|---|---|---|
| `move-and-passive-skill-digit.json` | toutes les pages qui affichent des capacités (`moves-passive-skills.js`) | `MoveAndPassiveSkillDigit` réduit aux valeurs lues par `getParamArray()` |
| `ability-panel/<trainerId>.json` | page duo (`sync-pairs.js`) | les cases de plateau d'un seul duo |
| `ability-panel-summary.json` | page duo | nombre de cases par duo et par planning (liste des « plateaux étendus ») |
| `programme/<Proto>.json` | programme (`schedule.js`) | les fichiers proto de la page, champs utiles seulement |
| `gems/<Proto>.json` | compteur de gemmes (`gems-count.js`) | idem |
| `guild/pairs.json` | page « Mon Arène » (`js/guild/app.mjs`) | la liste des duos : icône, type, rôles, dates de sortie, identifiants des noms, région, mode d'obtention, effets en combat et thèmes (filtres) |
| `guild/gvg.json` | page « Mon Arène » (`js/guild/gvg.mjs`) | les GvG : dates, tickets, boss, PV, faiblesses et malus de chaque circuit |
| `guild/resources.json` | page « Mon Arène » (`js/guild/resources-tab.mjs`) | les objets de l'onglet Ressources, avec leur nom dans chaque langue |
| `abbr/<lang>.json` | page duo (`sync-pairs.js`) | noms abrégés affichés sur les cases du plateau (voir plus bas) |

## Pages programme et gems : comment le tri est fait

Pour chaque page listée dans `PAGES` (dans `build-slim-data.js`) :

- **fichiers** : tous ceux que les scripts de la page chargent avec `jsonCache.preloadProto("...")` ;
- **champs** : seulement ceux dont le nom apparaît dans les scripts de la page,
  plus ceux qui commencent par un préfixe utilisé pour construire un nom
  (`` `item${i}` `` ou `"item" + i` gardent tous les champs `item...`) ;
- **lignes** : toutes, sauf pour les tables de `rowFilters` (aujourd'hui `ItemSet`, dont on ne garde
  que les lignes référencées par les colonnes listées).

La page lit ces fichiers grâce à `jsonCache.protoDir = "data-slim/<page>"` au début de son `getData()`.
Si un fichier allégé manque, elle charge l'original dans `data/proto/` (avec une erreur 404 dans la console).

| Page | Scripts lus par le générateur |
|---|---|
| programme | `header.js`, `utils.js`, `schedule.js` |
| gems | `header.js`, `utils.js`, `gems-count.js` |

## Je veux…

### …utiliser un nouveau champ
Rien à faire, il suffit de l'utiliser dans le code (`objet.nouveauChamp`, `"nouveauChamp"`…).
Le nom doit apparaître en toutes lettres dans un des scripts de la page. S'il est construit d'une
autre façon que `` `prefixe${...}` `` ou `"prefixe" + ...`, écrivez-le dans un commentaire.
Relancez le générateur pour tester en local.

### …charger un nouveau fichier
Ajoutez `jsonCache.preloadProto("NouveauFichier")` (avec le nom écrit en toutes lettres)
dans le script de la page ou dans `preloadUtils()`. La copie allégée est créée automatiquement.

### …lire un `ItemSet` depuis une nouvelle colonne
**C'est le seul cas à faire à la main.** Ajoutez la colonne dans `rowFilters.ItemSet.referencedBy`
de la page concernée, dans `build-slim-data.js` :

```js
["NouvelleTable", "itemSetId"],
```

Une colonne qui contient une liste (comme `Mission.itemSetIds`) est aussi acceptée.
Sans cela, la recherche de l'`ItemSet` renvoie `undefined`.

### …alléger une nouvelle page
1. Ajoutez une entrée dans `PAGES` (`build-slim-data.js`) avec ses scripts et, si besoin, ses `rowFilters`.
2. Ajoutez `jsonCache.protoDir = "data-slim/<page>";` au début du `getData()` de la page.
3. Ajoutez son script dans `SOURCES` (`.githooks/pre-commit`) et dans les `paths`
   de `.github/workflows/build-slim-data.yml`.

### …modifier la page duo
Rien à faire tant que `sync-pairs.js` cherche les cases d'un duo par `trainerId`
(elles sont chargées duo par duo avec `loadPairPanels()`) et les chiffres des capacités
par identifiant. Pour un traitement sur tous les duos à la fois, appelez d'abord `loadAllPanels()`,
qui charge le fichier `AbilityPanel` complet (comme le bouton admin « Télécharger tout »).

## Noms abrégés des cases (plateau duo-gemme)

La page duo affiche en permanence un nom abrégé par-dessus chaque case du plateau.

- **Sources, modifiables à la main :** `masters/tools/abbr/<lang>.json`, une entrée par ligne :
  ```json
  "1101460": {"name": "<nom complet>", "abbr": "<abréviation>", "origin": "agent"}
  ```
  - `name` est le nom complet au moment où l'abréviation a été écrite. S'il change dans le jeu,
    l'abréviation n'est plus utilisée et doit être réécrite.
  - `origin` vaut `agent` (écrite par Claude Code, à relire) ou `manuel` (corrigée à la main,
    jamais réécrite automatiquement). **Pour corriger une abréviation**, changez `abbr` et passez `origin` à `manuel`.
  - `stat` et `template` donnent les libellés des statistiques et la forme des cases
    (« {{move}} : Pui. +{{value}} »…). `template.sync` et `template.trainer` sont les libellés des capacités duo et dresseur.
- **Fichiers servis à la page :** `data-slim/abbr/<lang>.json`, générés par `build-slim-data.js`
  avec seulement les entrées encore à jour.
- **Ce qui reste à écrire :** `node masters/tools/build-abbr.js check` (ajoutez `--agent` pour lister aussi les entrées à relire).
- **Règles :**
  - un nom qui tient dans la limite et n'a pas de mot de plus de 13 lettres n'a pas besoin d'abréviation.
    La limite est de 30 caractères, 15 en japonais, coréen et chinois, et 15 (8) pour les talents des cases « capacité : talent » ;
  - une case de capacité duo affiche « C. Duo » (`template.sync`), une case de capacité dresseur « Capa. Dress. »
    (`template.trainer`), sauf sur les plateaux qui en ont plusieurs ;
  - une capacité Buddy garde sa capacité de base, et sa description est réduite aux initiales
    (« Feu Sacré des cieux vénérés » → « Feu Sacré des CV », « Almighty Skies Sacred Fire » → « AS Sacred Fire ») ;
  - une abréviation ne contient jamais « … » ;
  - chaque nom doit tenir sur sa case (5 lignes au plus, même taille pour tous, sans couper de mot) :
    `check` reproduit la mise en page de la page, avec les largeurs de caractères de
    `tile-label-widths.json`, et signale les noms trop longs (`overflow`) ;
  - sans abréviation, la page affiche le nom complet.
- **Au commit :** quand le jeu ajoute ou renomme des talents ou des capacités, le hook pre-commit appelle
  Claude Code pour écrire les abréviations manquantes (consigne locale `.claude/abbr-agent.md`).
  `ABBR_AGENT=0 git commit …` désactive cet appel.

## Rappel

Après toute modification d'un fichier JS de `masters/js/`, augmentez le numéro de version
dans les pages HTML (`script.js?v=5` → `?v=6`) pour que les navigateurs ne gardent pas l'ancien fichier en cache.
