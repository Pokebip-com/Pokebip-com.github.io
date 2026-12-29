/*
 * Connexion et données de la page « Mon Arène » (Firebase).
 * Structure de la base et droits : voir backend/firestore.rules.
 */
import { FIREBASE_CONFIG, LOGIN_URL } from "./config.mjs";

const SDK = "https://www.gstatic.com/firebasejs/13.5.1";
const NONCE_KEY = "guild-login-nonce";
const SAVE_DELAY_MS = 700;
const DELETE_CHUNK = 400;

let auth, db, A, F;
let user = null; // { uid, name, avatar }

export const isConfigured = () => Boolean(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.projectId && LOGIN_URL);

/* ---------- Connexion ---------- */

function randomId(bytes = 18) {
    return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes)))).replace(/\+/g, "-").replace(/\//g, "_");
}

export function login() {
    const nonce = randomId();
    sessionStorage.setItem(NONCE_KEY, nonce);
    const page = new URL("./guild.html", location.href);
    page.search = page.hash = "";
    location.href = `${LOGIN_URL}/login?${new URLSearchParams({ return: page.href, nonce })}`;
}

export const logout = () => A.signOut(auth);

/* Retour du Worker : #token=...&nonce=... (ou login_error). Renvoie un code d'erreur ou null. */
async function finishLogin() {
    const params = new URLSearchParams(location.hash.slice(1));
    if (!params.has("nonce")) return null;
    history.replaceState(null, "", location.pathname + location.search); // le jeton ne reste pas dans l'adresse

    const expected = sessionStorage.getItem(NONCE_KEY);
    sessionStorage.removeItem(NONCE_KEY);
    // Refuse un lien de connexion préparé par quelqu'un d'autre
    if (!expected || params.get("nonce") !== expected) return "failed";
    if (params.has("login_error")) return params.get("login_error") === "cancelled" ? "cancelled" : "failed";
    try {
        await A.signInWithCustomToken(auth, params.get("token"));
        return null;
    } catch (error) {
        console.error(error);
        return "failed";
    }
}

/* onUser(user ou null, code d'erreur ou null) est appelé à chaque connexion ou déconnexion. */
export async function start(onUser) {
    let App;
    [App, A, F] = await Promise.all(["app", "auth", "firestore"].map(name => import(`${SDK}/firebase-${name}.js`)));
    const app = App.initializeApp(FIREBASE_CONFIG);
    auth = A.getAuth(app);
    // Le cache local évite de relire toute la base à chaque visite
    db = F.initializeFirestore(app, {
        localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }),
    });

    let loginError = await finishLogin();
    A.onAuthStateChanged(auth, async account => {
        if (account) {
            const { claims } = await account.getIdTokenResult();
            user = { uid: account.uid, name: claims.discord_name || "?", avatar: claims.discord_avatar || "" };
        } else {
            user = null;
        }
        onUser(user, loginError);
        loginError = null; // l'erreur ne concerne que cette tentative
    });
}

/* ---------- Références ---------- */

const userRef = () => F.doc(db, "users", user.uid);
const backupRef = () => F.doc(db, "users", user.uid, "backup", "collection");
const guildRef = gid => F.doc(db, "guilds", gid);
const memberRef = (gid, uid) => F.doc(db, "guilds", gid, "members", uid);
const collectionRef = (gid, uid) => F.doc(db, "guilds", gid, "collections", uid);

const collectionData = (data = {}) => ({ pairs: data.pairs || {}, extra: data.extra || {}, updatedAt: F.serverTimestamp() });
const newMember = inviteCode => ({
    name: user.name, avatar: user.avatar, perms: [], joinedAt: F.serverTimestamp(), inviteCode,
});

/* ---------- Arènes ---------- */

export async function getGuildIds() {
    const snapshot = await F.getDoc(userRef());
    return snapshot.data()?.guilds || [];
}

/* Collection à reprendre dans une nouvelle Arène : celle d'une autre Arène, ou la copie de secours */
async function findMyCollection(exceptGid) {
    for (const gid of await getGuildIds()) {
        if (gid === exceptGid) continue;
        const data = (await F.getDoc(collectionRef(gid, user.uid)).catch(() => null))?.data();
        if (data) return data;
    }
    return (await F.getDoc(backupRef())).data();
}

export async function createGuild(name) {
    const gid = F.doc(F.collection(db, "guilds")).id;
    const inviteCode = randomId();
    const mine = await findMyCollection(gid);

    const batch = F.writeBatch(db);
    batch.set(guildRef(gid), { name, ownerUid: user.uid, inviteCode, createdAt: F.serverTimestamp() });
    batch.set(memberRef(gid, user.uid), newMember(inviteCode));
    await batch.commit();
    await F.setDoc(collectionRef(gid, user.uid), collectionData(mine));
    await F.setDoc(userRef(), { guilds: F.arrayUnion(gid) }, { merge: true });
    return gid;
}

/* invite : "<id de l'Arène>.<code>" */
export async function joinGuild(invite) {
    const [gid, inviteCode] = invite.split(".");
    if ((await getGuildIds()).includes(gid)) return gid;

    const already = await F.getDoc(memberRef(gid, user.uid));
    if (!already.exists()) await F.setDoc(memberRef(gid, user.uid), newMember(inviteCode));
    if (!(await F.getDoc(collectionRef(gid, user.uid))).exists()) {
        await F.setDoc(collectionRef(gid, user.uid), collectionData(await findMyCollection(gid)));
    }
    await F.setDoc(userRef(), { guilds: F.arrayUnion(gid) }, { merge: true });
    return gid;
}

/* Suit une Arène en temps réel. onLost : l'Arène n'existe plus ou on n'en fait plus partie. */
export function watchGuild(gid, { onGuild, onMembers, onCollections, onLost }) {
    let lost = false;
    const onError = error => {
        if (lost) return;
        lost = true;
        console.warn(error);
        onLost(error.code === "permission-denied");
    };
    const toMap = snapshot => new Map(snapshot.docs.map(doc => [doc.id, doc.data()]));
    const stops = [
        F.onSnapshot(guildRef(gid), snapshot => snapshot.exists()
            ? onGuild(snapshot.data())
            // absent du cache local : attend la réponse du serveur
            : snapshot.metadata.fromCache || onError({ code: "permission-denied" }), onError),
        F.onSnapshot(F.collection(db, "guilds", gid, "members"), snapshot => onMembers(toMap(snapshot)), onError),
        F.onSnapshot(F.collection(db, "guilds", gid, "collections"), snapshot => {
            const collections = toMap(snapshot);
            for (const [uid, changes] of pending.get(gid) || []) {
                if (collections.has(uid)) applyChanges(collections.get(uid).pairs, changes);
            }
            onCollections(collections);
        }, onError),
    ];
    return () => {
        lost = true;
        stops.forEach(stop => stop());
    };
}

/* Ses tickets et ses dispos, tous GvG confondus */
const myEntries = async gid => (await F.getDocs(F.query(
    F.collection(db, "guilds", gid, "entries"), F.where("uid", "==", user.uid)))).docs.map(doc => doc.ref);

/* Après une exclusion : garde sa collection et oublie l'Arène */
export async function forgetGuild(gid) {
    const mine = await F.getDoc(collectionRef(gid, user.uid)).catch(() => null);
    if (mine?.exists()) {
        await F.setDoc(backupRef(), collectionData(mine.data()));
        await F.deleteDoc(collectionRef(gid, user.uid));
    }
    const entries = await myEntries(gid).catch(() => []);
    await Promise.all([...entries, resourcesRef(gid, user.uid)].map(ref => F.deleteDoc(ref)));
    await F.updateDoc(userRef(), { guilds: F.arrayRemove(gid) });
}

export async function leaveGuild(gid) {
    await flush();
    const [mine, entries] = await Promise.all([F.getDoc(collectionRef(gid, user.uid)), myEntries(gid)]);
    const batch = F.writeBatch(db);
    entries.forEach(ref => batch.delete(ref));
    batch.delete(resourcesRef(gid, user.uid));
    if (mine.exists()) {
        batch.set(backupRef(), collectionData(mine.data()));
        batch.delete(collectionRef(gid, user.uid));
    }
    batch.delete(memberRef(gid, user.uid));
    batch.update(userRef(), { guilds: F.arrayRemove(gid) });
    await batch.commit();
}

export async function deleteGuild(gid) {
    await flush();
    // D'abord le reste, par lots (500 écritures au plus chacun) ; l'Arène et ses membres en dernier, ensemble
    const others = (await Promise.all(["gvg", "entries", "resources", "library"].map(name => F.getDocs(F.collection(db, "guilds", gid, name)))))
        .flatMap(snapshot => snapshot.docs);
    for (let i = 0; i < others.length; i += DELETE_CHUNK) {
        const chunk = F.writeBatch(db);
        others.slice(i, i + DELETE_CHUNK).forEach(doc => chunk.delete(doc.ref));
        await chunk.commit();
    }
    const [members, collections, mine] = await Promise.all([
        F.getDocs(F.collection(db, "guilds", gid, "members")),
        F.getDocs(F.collection(db, "guilds", gid, "collections")),
        F.getDoc(collectionRef(gid, user.uid)),
    ]);
    const batch = F.writeBatch(db);
    if (mine.exists()) batch.set(backupRef(), collectionData(mine.data()));
    collections.forEach(doc => batch.delete(doc.ref));
    members.forEach(doc => batch.delete(doc.ref));
    batch.delete(guildRef(gid));
    batch.update(userRef(), { guilds: F.arrayRemove(gid) });
    await batch.commit();
}

/* Supprime toutes ses données. À appeler quand on n'est plus dans aucune Arène. */
export async function deleteMyData() {
    await F.deleteDoc(backupRef());
    await F.deleteDoc(userRef());
    try {
        await A.deleteUser(auth.currentUser);
    } catch { // Firebase demande une connexion récente : le compte vide restant ne contient que l'identifiant Discord
        await logout();
    }
}

export const renameGuild = (gid, name) => F.updateDoc(guildRef(gid), { name });
export const transferGuild = (gid, uid) => F.updateDoc(guildRef(gid), { ownerUid: uid });
export const renewInvite = gid => F.updateDoc(guildRef(gid), { inviteCode: randomId() });
export const updateMe = (gid, changes) => F.updateDoc(memberRef(gid, user.uid), changes);
export const setPerms = (gid, uid, perms) => F.updateDoc(memberRef(gid, uid), { perms });

/* Le lien d'invitation change aussi, sinon la personne pourrait revenir avec l'ancien */
export async function removeMember(gid, uid) {
    const batch = F.writeBatch(db);
    batch.delete(memberRef(gid, uid));
    batch.update(guildRef(gid), { inviteCode: randomId() });
    await batch.commit();
}

/* ---------- Collections ---------- */

const pending = new Map(); // gid -> Map(uid -> { id du duo: texte, ou null pour retirer le duo })
let saveTimer = null;
let onSaveError = () => {};

export const setSaveErrorHandler = handler => { onSaveError = handler; };

function applyChanges(pairs, changes) {
    for (const [id, text] of Object.entries(changes)) {
        if (text === null) delete pairs[id];
        else pairs[id] = text;
    }
}

/* Enregistre un duo. Les modifications rapprochées sont regroupées en une seule écriture. */
export function savePair(gid, uid, id, text) {
    if (!pending.has(gid)) pending.set(gid, new Map());
    const byMember = pending.get(gid);
    if (!byMember.has(uid)) byMember.set(uid, {});
    byMember.get(uid)[id] = text;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, SAVE_DELAY_MS);
}

export async function flush() {
    clearTimeout(saveTimer);
    const writes = [];
    for (const [gid, byMember] of pending) {
        for (const [uid, changes] of byMember) {
            const fields = Object.entries(changes).flatMap(([id, text]) =>
                [new F.FieldPath("pairs", id), text === null ? F.deleteField() : text]);
            // Ne touche que les duos modifiés : deux personnes peuvent éditer la même fiche
            writes.push(F.updateDoc(collectionRef(gid, uid), "updatedAt", F.serverTimestamp(), ...fields));
        }
    }
    pending.clear();
    try {
        await Promise.all(writes);
    } catch (error) {
        console.error(error);
        onSaveError();
    }
}

export async function replaceCollection(gid, uid, pairs, extra) {
    await flush();
    await F.setDoc(collectionRef(gid, uid), collectionData({ pairs, extra }));
}

/* ---------- GvG : plan, tickets et dispos ---------- */

const gvgRef = (gid, num) => F.doc(db, "guilds", gid, "gvg", String(num));
const entryRef = (gid, num, uid) => F.doc(db, "guilds", gid, "entries", `${num}_${uid}`);

/* Suit un GvG en temps réel. onEntries reçoit une Map uid -> { attacks, avail, note }. */
export function watchGvg(gid, num, { onPlan, onEntries, onError }) {
    const stops = [
        F.onSnapshot(gvgRef(gid, num), snapshot => onPlan(snapshot.data() || {}), onError),
        F.onSnapshot(F.query(F.collection(db, "guilds", gid, "entries"), F.where("gvg", "==", num)),
            snapshot => onEntries(new Map(snapshot.docs.map(doc => [doc.data().uid, doc.data()]))), onError),
    ];
    return () => stops.forEach(stop => stop());
}

const mergeGvg = (gid, num, data) => F.setDoc(gvgRef(gid, num), data, { merge: true });
const mergeEntry = (gid, num, uid, data) => F.setDoc(entryRef(gid, num, uid), { gvg: num, uid, ...data }, { merge: true });

/* key : "boss-circuit". cell : { a: attaquants, s: supports, t: tickets prévus }, ou null pour vider. */
export const savePlanCell = (gid, num, key, cell) => mergeGvg(gid, num, { plan: { [key]: cell || F.deleteField() } });
export const placeInPlan = (gid, num, key, role, uid) => mergeGvg(gid, num, {
    plan: { [key]: { a: role === "a" ? F.arrayUnion(uid) : F.arrayRemove(uid), s: role === "s" ? F.arrayUnion(uid) : F.arrayRemove(uid) } },
});
export const saveStart = (gid, num, start) => mergeGvg(gid, num, { start });
export const saveDone = (gid, num, key, done) => mergeGvg(gid, num, { done: { [key]: done || F.deleteField() } });

/* text : attaque encodée (voir gvg.mjs), ou null pour la supprimer */
export const saveAttack = (gid, num, uid, id, text) => mergeEntry(gid, num, uid, { attacks: { [id]: text ?? F.deleteField() } });
export const newAttackId = () => randomId(6);
export const saveAvail = (gid, num, slot, free) => mergeEntry(gid, num, user.uid, { avail: { [slot]: free || F.deleteField() } });
export const saveNote = (gid, num, note) => mergeEntry(gid, num, user.uid, { note });

/* ---------- Ressources ---------- */

const resourcesRef = (gid, uid) => F.doc(db, "guilds", gid, "resources", uid);

/* onData reçoit une Map uid -> { items: { id de l'objet: quantité }, updatedAt } */
export const watchResources = (gid, onData, onError) => F.onSnapshot(F.collection(db, "guilds", gid, "resources"),
    snapshot => onData(new Map(snapshot.docs.map(doc => [doc.id, doc.data({ serverTimestamps: "estimate" })]))), onError);

/* Ne change que les objets donnés ; null efface la quantité */
export const saveResources = (gid, uid, changes) => F.setDoc(resourcesRef(gid, uid), {
    items: Object.fromEntries(Object.entries(changes).map(([id, amount]) => [id, amount ?? F.deleteField()])),
    updatedAt: F.serverTimestamp(),
}, { merge: true });

/* ---------- Bibliothèque ---------- */

export const watchLibrary = (gid, onItems, onError) => F.onSnapshot(F.collection(db, "guilds", gid, "library"),
    snapshot => onItems(snapshot.docs.map(doc => ({ ...doc.data({ serverTimestamps: "estimate" }), id: doc.id }))), onError);

export function saveLibraryItem(gid, id, data) {
    const library = F.collection(db, "guilds", gid, "library");
    return id
        ? F.updateDoc(F.doc(library, id), data)
        : F.setDoc(F.doc(library), { ...data, author: user.uid, createdAt: F.serverTimestamp() });
}
export const deleteLibraryItem = (gid, id) => F.deleteDoc(F.doc(db, "guilds", gid, "library", id));

addEventListener("pagehide", () => { if (pending.size) flush(); });
