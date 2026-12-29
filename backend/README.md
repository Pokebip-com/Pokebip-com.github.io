# Mise en place de « Mon Arène »

Page : `masters/guild.html`. Connexion par Discord (Worker Cloudflare), données dans Firestore.
Tout fonctionne avec les offres gratuites. Tant que `config.mjs` est vide, la page affiche qu'elle n'est pas configurée.

**Ne mettez jamais dans le dépôt** : le Client Secret Discord et le fichier JSON du compte de service Firebase.

Les noms des menus peuvent changer légèrement selon la langue et la version des consoles.

## 1. Firebase

1. Sur https://console.firebase.google.com, créez un **nouveau projet** (Google Analytics est inutile).
   N'utilisez pas le projet d'un widget existant : les règles de l'étape 4 remplaceraient les siennes.
2. **Authentication** > Commencer. Aucun fournisseur n'est à activer.
3. **Firestore Database** > Créer une base, en mode **production**, dans une région européenne (choix définitif).
4. Onglet **Règles** : remplacez tout par le contenu de `backend/firestore.rules`, puis **Publier**.
5. Paramètres du projet > Général > Vos applications > **Web** (`</>`) : créez l'application
   et gardez les valeurs de `firebaseConfig` pour l'étape 4 plus bas.
6. Paramètres du projet > **Comptes de service** > Générer une nouvelle clé privée. Un fichier JSON est téléchargé.
   Il donne un accès complet au projet : supprimez-le de l'ordinateur une fois collé dans Cloudflare.

## 2. Cloudflare

1. Sur https://dash.cloudflare.com, **Workers & Pages** > créez un Worker « Hello World », nommé par exemple `guild-login`, et déployez-le.
2. **Edit code** : remplacez tout par le contenu de `backend/discord-login/worker.js`, puis déployez.
3. Notez son adresse, du type `https://guild-login.VOTRE-COMPTE.workers.dev`.

## 3. Discord

1. Sur https://discord.com/developers/applications, **New Application**. Son nom et son icône sont affichés à la connexion.
2. **OAuth2** > Redirects : ajoutez l'adresse du Worker suivie de `/callback`, puis enregistrez.
   Exemple : `https://guild-login.VOTRE-COMPTE.workers.dev/callback`
3. Copiez le **Client ID** et le **Client Secret**.

Dans Cloudflare, sur le Worker : **Settings > Variables and Secrets**, ajoutez puis déployez :

| Nom | Type | Valeur |
|---|---|---|
| `DISCORD_CLIENT_ID` | Text | Client ID |
| `DISCORD_CLIENT_SECRET` | **Secret** | Client Secret |
| `FIREBASE_SERVICE_ACCOUNT` | **Secret** | tout le contenu du fichier JSON |
| `ALLOWED_RETURN_URLS` | Text | `https://pokemon.brybry.ch/masters/guild.html` |

Pour tester en local, ajoutez l'adresse locale après une virgule, exactement comme dans le navigateur mais sans `?...`,
par exemple `http://localhost:63342/pokebip-com.github.io/masters/guild.html`. La page ne marche pas en `file://`.

## 4. Site

Dans `masters/js/guild/config.mjs`, remplissez `FIREBASE_CONFIG` et `LOGIN_URL` (adresse du Worker, sans `/` à la fin).
Ces valeurs sont publiques, elles peuvent être commitées.

## 5. Vérifier avant d'inviter tout le monde

Avec deux comptes Discord (le vôtre et celui d'un ami) :

- [ ] la connexion fonctionne, l'Arène se crée, et un duo modifié est toujours là après rechargement ;
- [ ] le lien d'invitation fonctionne ;
- [ ] l'autre compte voit votre collection sans pouvoir la modifier ;
- [ ] avec le droit « Modifier les collections des autres », il le peut ;
- [ ] une fois retiré de l'Arène, il n'y a plus accès, et l'ancien lien est refusé ;
- [ ] une attaque ajoutée par un compte apparaît dans l'onglet Tickets de l'autre ;
- [ ] sans le droit « Modifier le plan », le plan est en lecture seule ;
- [ ] un code exporté s'importe dans le Sync Pairs Tracker. **Exportez d'abord votre collection du Tracker en sauvegarde.**

En cas d'échec de connexion, la raison est dans les **Logs** du Worker.

## Entretien

- Règles : si `backend/firestore.rules` change, publiez-le à nouveau dans la console Firebase, **avant** de mettre le site en ligne.
- Nouveaux duos : `data-slim/guild/` est régénéré avec le reste de `data-slim`, rien à faire.
- Tracker : la page lit la liste à jour sur son site. `node masters/tools/build-tracker-keys.js` met à jour la copie de secours.
- Le SDK Firebase est chargé depuis Google, version fixée dans `masters/js/guild/store.mjs` (`SDK`).
