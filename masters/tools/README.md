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
  `masters/data/proto/`, le générateur ou un script de page concerné (voir plus bas).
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

## Rappel

Après toute modification d'un fichier JS de `masters/js/`, augmentez le numéro de version
dans les pages HTML (`script.js?v=5` → `?v=6`) pour que les navigateurs ne gardent pas l'ancien fichier en cache.
