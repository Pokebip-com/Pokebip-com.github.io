/*
 * Page « Mon Arène » : connexion, membres et droits, collection de duos, recherche.
 * Les autres onglets sont dans gvg-tabs.mjs (tickets, plan, dispos), resources-tab.mjs (ressources)
 * et library-tab.mjs (bibliothèque).
 * Utilise header.js et utils.js (jData, jsonCache, buildHeader, showToast, removeAccents...).
 */
import * as store from "./store.mjs";
import { t, h, button, select, field, normalize, localGet, localSet, run, copy, openDialog, confirmDialog } from "./ui.mjs";
import { createGvgTabs } from "./gvg-tabs.mjs";
import { createLibraryTab } from "./library-tab.mjs";
import { createResourcesTab } from "./resources-tab.mjs";
import { countSelected, filterPanel, matchesFilters, standardRole, SORTS } from "./filters.mjs";
import { gameText, levelText } from "./game-text.mjs";
import {
    newPair, decodePair, encodePair, importTracker, exportTracker, toTrackerKeys,
    MAX_MOVE, MAX_AWAKENING, MAX_GRID, MAX_LEVEL,
} from "./tracker.mjs";

const TRACKER_URL = "https://pomasters.github.io/SyncPairsTracker/";
const INVITE_KEY = "guild-invite";
const LAST_GUILD_KEY = "guild-last";
const LEVELS = [1, 140, 150, 180, 200]; // niveaux proposés d'un clic
const LONG_PRESS_MS = 600;
const LONG_PRESS_MOVE = 10; // au-delà de ces pixels, le doigt fait défiler la page
const BADGES_DIR = "./data/custom/guild";
const GAME_MAX_MEMBERS = 20;
const PERMS = ["members", "sheets", "plan", "tickets", "library"];
const TYPE_ICONS = ["", "normal", "feu", "eau", "electrik", "plante", "glace", "combat", "poison", "sol", "vol",
    "psy", "insecte", "roche", "spectre", "dragon", "tenebres", "acier", "fee"];
const INVITE_FORMAT = /^[\w-]{10,40}\.[\w-]{16,60}$/;

const app = document.getElementById("guildApp");

let user = null;
let guildIds = [];
let gid = null;
let stopWatching = () => {};
let guild = null, members = null, collections = null;

let gvgTabs, resourcesTab, libraryTab; // créés une fois les données du jeu chargées

let allPairs = [];        // tous les duos, à venir compris, du plus récent au plus ancien
let pairById = new Map();
let trackerKeysPromise = null;

const view = {
    tab: "collection",
    details: false, // un clic sur un duo ouvre sa fiche au lieu de le modifier
    collectionUid: null,
    collection: { text: "", show: "all", sort: "newest", selected: {}, modes: {}, unfolded: {} },
    search: { ids: [], mode: "all", minMove: 1, minLevel: 0, ex: false, role: false, selected: {}, modes: {}, unfolded: {} },
};

/* ---------- Données du jeu ---------- */

function buildPairs() {
    const now = Date.now() / 1000;
    const { trainerName, trainerVerboseName, monsterName, monsterForm } = jData.lsd;
    allPairs = jData.slim.guildPairs.map(row => {
        const [id, icon, type, role, exRole, awakening, rarity, exDate, exRoleDate, weakness, release,
            nameId, altNameId, monsterId, formId, region, origin, effects, themes] = row;
        const trainer = (trainerVerboseName[id.split("-")[0]] || trainerName[altNameId] || trainerName[nameId]
            || jData.locale.common.base_trainer_name).replace(/\s+/g, " ");
        const monster = (monsterName[monsterId] || "") + (formId && monsterForm[formId] ? ` ${monsterForm[formId]}` : "")
            + (id.endsWith("-2") ? " (2)" : ""); // 2e exemplaire du même duo
        // un duo à venir est montré tel qu'il sera le jour de sa sortie
        const available = date => date >= 0 && date <= Math.max(now, release);
        return {
            id, type, role, rarity, weakness, release, region, origin, effects, themes,
            upcoming: release > now,
            exRole: available(exRoleDate) ? exRole : -1,
            hasEx: available(exDate),
            awakening: awakening === 1,
            icon: `./data/icons/trainers/${icon}.png`,
            trainer, monster,
            name: `${trainer} & ${monster}`,
            searchText: normalize(`${trainer} ${monster}`),
        };
    }).sort((a, b) => b.release - a.release || a.name.localeCompare(b.name));
    pairById = new Map(allPairs.map(pair => [pair.id, pair]));
}

/* Liste des identifiants du Tracker : la plus récente sur son site, sinon la copie du dépôt */
function getTrackerKeys() {
    trackerKeysPromise ??= (async () => {
        try {
            const response = await fetch(`${TRACKER_URL}js/syncpairs.json`, { signal: AbortSignal.timeout(8000) });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return { keys: toTrackerKeys(await response.json()), offline: false };
        } catch (error) {
            console.warn("Sync Pairs Tracker:", error);
            const response = await fetch("./data/custom/tracker-keys.json");
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return { keys: (await response.json()).entries, offline: true };
        }
    })();
    trackerKeysPromise.catch(() => { trackerKeysPromise = null; });
    return trackerKeysPromise;
}

const pairIcon = pair => h("img", { class: "g-icon", src: pair.icon, alt: "", loading: "lazy", width: 64, height: 64 });

/* Icône selon les étoiles : celle de base, puis « @4 », « @5 » et « @6 » (6★ EX) */
const starIcon = (pair, star) => star > pair.rarity ? pair.icon.replace(/\.png$/, `@${star}.png`) : pair.icon;

/* Image qui suit les étoiles. S'il manque une icône, celle de l'étoile du dessous la remplace. */
function setStarIcon(img, pair, star) {
    img.onerror = star > pair.rarity ? () => setStarIcon(img, pair, star - 1) : null;
    const src = starIcon(pair, star);
    if (img.getAttribute("src") !== src) img.setAttribute("src", src);
}
const typeIcon = type => TYPE_ICONS[type]
    ? h("img", { class: "g-type", src: `../images/types/${TYPE_ICONS[type]}-mini.png`, alt: jData.lsd.motifTypeName[type], title: jData.lsd.motifTypeName[type] })
    : null;

/* "5/5", ou "T3" pour une transcendance de niveau 3 */
const moveText = move => move > MAX_MOVE ? `T${move - MAX_MOVE}` : `${move}/5`;

/* ---------- Droits ---------- */

const isOwner = (uid = user.uid) => guild.ownerUid === uid;
const can = perm => isOwner() || (members.get(user.uid)?.perms || []).includes(perm);
const memberName = uid => members.get(uid)?.name || "?";
const sortedMembers = () => [...members.keys()].sort((a, b) => memberName(a).localeCompare(memberName(b)));

function avatar(uid) {
    const hash = members.get(uid)?.avatar;
    const discordId = /^discord:(\d+)$/.exec(uid)?.[1];
    const src = discordId && /^\w{1,64}$/.test(hash || "")
        ? `https://cdn.discordapp.com/avatars/${discordId}/${hash}.png?size=64`
        : "https://cdn.discordapp.com/embed/avatars/0.png";
    return h("img", { class: "g-avatar", src, alt: "", width: 36, height: 36, loading: "lazy", referrerpolicy: "no-referrer" });
}

/* Ce que les autres modules lisent de l'Arène ouverte */
const tabContext = {
    get gid() { return gid; },
    get user() { return user; },
    get members() { return members; },
    can, memberName, sortedMembers,
    render: () => {
        if (!app.querySelector(".g-head")) return; // Arène pas encore affichée
        if (view.tab === "search") renderSearchResults();
        else if (["tickets", "plan", "avail", "resources", "library"].includes(view.tab)) renderGuild(true);
    },
};

/* ---------- Écrans sans Arène ---------- */

function show(...children) {
    app.replaceChildren(...children);
}

function showLogin(errorCode) {
    show(h("section", { class: "g-panel g-center" },
        h("p", { class: "g-lead" }, localGet(INVITE_KEY) ? t("login_invited") : t("login_intro")),
        errorCode && h("p", { class: "g-error", role: "alert" }, t(`login_${errorCode}`)),
        button(t("login"), store.login, "g-discord"),
        h("p", { class: "g-note" }, t("login_privacy"))));
}

const logoutButton = () => button(t("logout"), event => run(event, async () => {
    await store.flush();
    await store.logout();
}), "g-link");

/* Accepte un lien complet ou seulement son code */
function readInvite(text) {
    const value = text.trim();
    let invite = value;
    try {
        invite = new URL(value).searchParams.get("join") || "";
    } catch { /* ce n'est pas un lien */ }
    return INVITE_FORMAT.test(invite) ? invite : null;
}

async function join(invite) {
    if (!invite) return showToast(t("join_invalid"), "error");
    try {
        const joined = await store.joinGuild(invite);
        localSet(INVITE_KEY, null);
        if (!guildIds.includes(joined)) guildIds.push(joined);
        showToast(t("joined"));
        openGuild(joined);
    } catch (error) {
        console.error(error);
        localSet(INVITE_KEY, null);
        showToast(t(error.code === "permission-denied" ? "join_invalid" : "error"), "error");
        if (!gid) showNoGuild();
    }
}

function showNoGuild() {
    closeGuild();
    const invite = localGet(INVITE_KEY);
    if (invite) {
        show(h("section", { class: "g-panel g-center" },
            h("p", { class: "g-lead" }, t("join_confirm")),
            h("div", { class: "g-actions" },
                button(t("cancel"), () => { localSet(INVITE_KEY, null); openFirstGuild(); }),
                button(t("join"), event => run(event, () => join(invite)), "g-primary"))));
        return;
    }

    const nameInput = h("input", { type: "text", maxlength: 40, required: true });
    const inviteInput = h("input", { type: "text", required: true, autocomplete: "off" });
    const form = (title, label, input, submitLabel, action) => h("form", {
        class: "g-panel",
        onsubmit: event => {
            event.preventDefault();
            const submit = event.currentTarget.querySelector("button");
            run({ currentTarget: submit }, action);
        },
    }, h("h2", {}, title), field(label, input), h("button", { type: "submit", class: "g-btn g-primary" }, submitLabel));

    show(
        guildIds.length === 0 && h("p", { class: "g-lead" }, t("no_guild")) || "",
        h("div", { class: "g-columns" },
            form(t("join_title"), t("join_label"), inviteInput, t("join"), () => join(readInvite(inviteInput.value))),
            form(t("create_title"), t("guild_name"), nameInput, t("create"), async () => {
                const name = nameInput.value.trim();
                if (!name) return;
                const created = await store.createGuild(name);
                guildIds.push(created);
                openGuild(created);
            })),
        h("div", { class: "g-actions" },
            guildIds.length > 0 && button(t("back"), openFirstGuild),
            guildIds.length === 0 && button(t("delete_data"), () => confirmDialog(t("delete_data_confirm"), async () => {
                await store.deleteMyData();
                showToast(t("deleted"));
            }), "g-link"),
            logoutButton()));
}

function openFirstGuild() {
    const last = localGet(LAST_GUILD_KEY);
    if (guildIds.length === 0 || localGet(INVITE_KEY)) return showNoGuild();
    openGuild(guildIds.includes(last) ? last : guildIds[0]);
}

/* ---------- Arène ouverte ---------- */

function closeGuild() {
    stopWatching();
    stopWatching = () => {};
    gvgTabs.close();
    resourcesTab.close();
    libraryTab.close();
    gid = guild = members = collections = null;
}

function openGuild(id) {
    closeGuild();
    gid = id;
    localSet(LAST_GUILD_KEY, id);
    view.tab = "collection";
    view.collectionUid = user.uid;
    show(h("p", { class: "g-lead" }, t("loading")));

    let ready = false;
    const update = part => {
        if (!guild || !members || !collections) return;
        if (!members.has(user.uid)) return; // cache local pas encore à jour
        if (!members.has(view.collectionUid)) view.collectionUid = user.uid;
        if (!ready) {
            ready = true;
            syncDiscordAvatar();
            gvgTabs.open(); // demande d'être membre
            return renderGuild();
        }
        refresh(part);
    };
    stopWatching = store.watchGuild(id, {
        onGuild: data => { guild = data; update("guild"); },
        onMembers: data => { members = data; update("members"); },
        onCollections: data => { collections = data; update("collections"); },
        onLost: async removed => {
            if (gid !== id) return;
            closeGuild();
            if (!removed) {
                show(h("p", { class: "g-error", role: "alert" }, t("error")));
                return;
            }
            document.querySelectorAll(".g-dialog").forEach(dialog => dialog.close());
            await store.forgetGuild(id).catch(console.error);
            guildIds = guildIds.filter(other => other !== id);
            showToast(t("lost"), "error");
            openFirstGuild();
        },
    });
}

function syncDiscordAvatar() {
    if (members.get(user.uid).avatar !== user.avatar) store.updateMe(gid, { avatar: user.avatar }).catch(console.error);
}

/* Mise à jour en temps réel : ne reconstruit que ce qui change, sans perdre la saisie en cours */
function refresh(part) {
    if (part !== "collections") {
        const editing = app.contains(document.activeElement) && document.activeElement.matches("input[type=text]");
        if (!editing || view.tab !== "members") return renderGuild(true);
        return;
    }
    if (view.tab === "collection") updateCollectionCards();
    else if (view.tab === "search") renderSearchResults();
    else if (view.tab === "members") renderGuild(true);
}

function renderGuild(keepScroll = false) {
    const scroll = window.scrollY;
    const scrollLeft = [...app.querySelectorAll(".g-table")].map(table => table.scrollLeft);
    const active = app.contains(document.activeElement) ? document.activeElement : null;
    if (keepScroll && active && "editing" in active.dataset) return; // date en cours de saisie : redessiné juste après
    const focused = active?.dataset.key, typed = active?.matches("input[type=number], input[type=search]") ? active.value : null;
    const tabs = ["collection", "search", "tickets", "plan", "avail", "resources", "library", "members"].map(id => [id, t(`tab_${id}`)]);
    const content = {
        collection: collectionTab, search: searchTab, members: membersTab,
        tickets: gvgTabs.tickets, plan: gvgTabs.plan, avail: gvgTabs.avail, resources: resourcesTab.tab, library: libraryTab.tab,
    }[view.tab];

    show(
        h("div", { class: "g-head" },
            h("h2", { class: "g-guild-name" }, guild.name),
            h("nav", { class: "g-tabs" }, tabs.map(([id, label]) =>
                h("button", {
                    type: "button", class: "g-tab", "aria-current": view.tab === id ? "page" : null,
                    onclick: () => { view.tab = id; renderGuild(); },
                }, label)))),
        content());
    if (view.tab === "collection") updateCollectionCards(true);
    if (view.tab === "search") renderSearchResults();
    window.scrollTo(0, keepScroll ? scroll : 0);
    if (!keepScroll) return;
    app.querySelectorAll(".g-table").forEach((table, i) => { table.scrollLeft = scrollLeft[i] || 0; });
    // garde le focus sur le même contrôle (navigation au clavier, saisie en cours)
    const next = focused && app.querySelector(`[data-key="${CSS.escape(focused)}"]`);
    if (!next) return;
    if (typed !== null) next.value = typed;
    next.focus({ preventScroll: true });
}

/* ---------- Collection ---------- */

const canEditCollection = uid => uid === user.uid || can("sheets");

function collectionTab() {
    const uid = view.collectionUid;
    const filters = view.collection;
    const setFilter = name => value => { filters[name] = value; updateCollectionCards(true); };
    const editable = canEditCollection(uid);

    return h("section", {},
        h("div", { class: "g-panel g-toolbar" },
            field(t("collection_of"), select(
                sortedMembers().map(id => [id, id === user.uid ? `${memberName(id)} (${t("me")})` : memberName(id)]),
                uid, value => { view.collectionUid = value; renderGuild(true); })),
            h("div", { class: "g-tracker" },
                h("a", { href: TRACKER_URL, target: "_blank", rel: "noopener" }, t("tracker")),
                editable && button(t("tracker_import"), () => openImport(uid)),
                button(t("tracker_export"), event => run(event, () => openExport(uid))))),
        h("div", { class: "g-panel g-filters" },
            h("input", {
                type: "search", placeholder: t("filter_text"), "aria-label": t("filter_text"), value: filters.text,
                oninput: event => setFilter("text")(event.target.value),
            }),
            select([["all", t("show_all")], ["owned", t("show_owned")], ["missing", t("show_missing")]], filters.show, setFilter("show"),
                { "aria-label": t("show_all") }),
            select(Object.keys(SORTS).map(id => [id, t(`sort_${id}`)]), filters.sort, setFilter("sort"), { "aria-label": t("sort") })),
        filterPanel(filters.selected, filters.modes, () => updateCollectionCards(true), { unfolded: filters.unfolded, pairs: allPairs }),
        h("label", { class: "g-check" }, h("input", {
            type: "checkbox", checked: view.details || !editable, disabled: !editable,
            onchange: event => { view.details = event.target.checked; },
        }), t("details_mode")),
        editable && h("p", { class: "g-note" }, t("grid_help")),
        h("p", { class: "g-count", id: "collectionCount", "aria-live": "polite" }),
        gridEvents(h("div", { class: "g-grid", id: "collectionGrid" })));
}

/* ---------- Modification d'un duo ---------- */

/* Enregistre l'état d'un duo (null : non possédé) dans la collection affichée */
function savePair(uid, pair, state) {
    const pairs = collections?.get(uid)?.pairs;
    if (!pairs) return;
    const text = state ? encodePair(state) : null;
    if (state) pairs[pair.id] = text;
    else delete pairs[pair.id];
    store.savePair(gid, uid, pair.id, text);
}

/* Le rôle EX demande le 6★ EX : le choisir donne le 6★ EX, et baisser les étoiles le retire */
function changeState(state, changes) {
    const next = { ...state, ...changes };
    if (changes.role) next.star = 6;
    else if (next.star < 6) next.role = false;
    return next;
}

/* ---------- Grille des duos ---------- */

const removed = new Map(); // dernier état d'un duo retiré, rendu s'il est remis

function cycle(values, value, step) {
    const index = values.indexOf(value);
    // valeur hors liste (niveau 179) : va à la suivante ou à la précédente
    if (index === -1) return (step > 0 ? values.find(v => v > value) : values.findLast(v => v < value)) ?? values[0];
    return values[(index + step + values.length) % values.length];
}

function tileValues(pair, kind) {
    const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
    switch (kind) {
        case "move": return range(1, pair.awakening ? MAX_MOVE + MAX_AWAKENING : MAX_MOVE);
        case "star": return range(pair.rarity, pair.hasEx ? 6 : 5);
        case "role": return [false, true];
        case "level": return [0, ...LEVELS];
    }
}

/* step : 1 (suivant), -1 (précédent) ou 0 (retirer le duo) */
function changeTile(tile, kind, step) {
    const uid = view.collectionUid;
    const pair = pairById.get(tile.dataset.id);
    const text = currentPairs()[pair.id];
    const removedKey = `${gid} ${uid} ${pair.id}`;

    if (text === undefined) {
        if (step !== 1) return;
        savePair(uid, pair, decodePair(removed.get(removedKey) ?? encodePair(newPair(pair.rarity))));
    } else if (step === 0) {
        removed.set(removedKey, text);
        savePair(uid, pair, null);
    } else {
        const state = decodePair(text);
        savePair(uid, pair, changeState(state, { [kind]: cycle(tileValues(pair, kind), state[kind], step) }));
    }
    updateCollectionCards();
}

/* Clic : valeur suivante. Clic droit : valeur précédente. Appui long ou touche Suppr : retire le duo. */
function gridEvents(grid) {
    let timer = null, longPress = false, touch = false, start = null;
    const target = event => {
        const control = event.target.closest("[data-kind]");
        return control && { tile: control.closest(".g-card"), kind: control.dataset.kind };
    };
    const editing = () => !view.details && canEditCollection(view.collectionUid);
    const cancel = () => clearTimeout(timer);

    grid.addEventListener("click", event => {
        const found = target(event);
        const ignored = longPress && event.detail > 0; // clic qui suit un appui long (detail vaut 0 au clavier)
        longPress = false;
        if (!found || ignored) return;
        if (editing()) changeTile(found.tile, found.kind, 1);
        else openPair(pairById.get(found.tile.dataset.id));
    });
    grid.addEventListener("contextmenu", event => {
        const found = target(event);
        if (!found || !editing()) return;
        event.preventDefault();
        if (!touch) changeTile(found.tile, found.kind, -1);
    });
    grid.addEventListener("keydown", event => {
        const found = target(event);
        if (event.key === "Delete" && found && editing()) changeTile(found.tile, found.kind, 0);
    });
    grid.addEventListener("pointerdown", event => {
        cancel();
        touch = event.pointerType !== "mouse";
        longPress = false;
        const found = target(event);
        if (!found || event.button !== 0 || !editing()) return;
        start = event;
        timer = setTimeout(() => {
            longPress = true;
            changeTile(found.tile, found.kind, 0);
        }, LONG_PRESS_MS);
    });
    grid.addEventListener("pointermove", event => {
        if (start && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > LONG_PRESS_MOVE) cancel();
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach(name => grid.addEventListener(name, cancel));
    return grid;
}

const currentPairs = () => collections.get(view.collectionUid)?.pairs || {};

const tileTitle = pair => pair.upcoming
    ? `${pair.name} (${t("release_on", { date: new Date(pair.release * 1000).toLocaleDateString(locale) })})` : pair.name;

/* Un duo : son icône en taille réelle et, s'il est possédé, ses capacités, son rôle EX et son niveau par-dessus */
function pairTile(pair) {
    const icon = h("img", { class: "g-tile-icon", alt: "", loading: "lazy", draggable: "false", width: 128, height: 128 });
    const tile = h("div", { class: "g-card", "data-id": pair.id },
        h("button", { type: "button", class: "g-tile", "data-kind": "star", title: tileTitle(pair) }, icon));
    updateTile(tile, pair);
    return tile;
}

const tileImage = src => h("img", { src, alt: "", draggable: "false" });

/* Ce qui se pose sur l'icône d'un duo possédé. hidden : valeur absente, montrée seulement au survol. */
function tileBadges(pair, state) {
    const awakened = state.move > MAX_MOVE, move = awakened ? state.move - MAX_MOVE : state.move;
    return [
        { kind: "level", label: t("pair_level"), value: state.level || t("unknown"), hidden: !state.level, images: [levelText(state.level, lng)] },
        pair.exRole >= 0 && {
            kind: "role", label: `${t("ex_role")} (${jData.locale.common.role_name_standard[pair.exRole]})`, value: t(state.role ? "unlocked" : "locked"),
            hidden: !state.role, images: [`${BADGES_DIR}/ex-role-${standardRole(pair.exRole)}${state.role ? "-on" : ""}.png`],
        },
        { kind: "move", label: t(awakened ? "awakening" : "move_level"), value: move, images: [`${BADGES_DIR}/${awakened ? "awakening" : "move"}-level.png`, gameText(String(move))] },
    ].filter(Boolean);
}

/* Duo d'un membre dans la recherche : la même tuile, plus petite et sans clic. Les valeurs absentes ne sont pas
   dessinées, sauf le niveau inconnu si showUnknown ; tout le détail, énergie comprise, est dans l'infobulle. */
function stillTile(pair, state, showUnknown) {
    const icon = h("img", { class: "g-tile-icon", alt: "", loading: "lazy", width: 96, height: 96 });
    setStarIcon(icon, pair, state.star);
    const details = tileBadges(pair, state);
    const title = [tileTitle(pair), state.star === 6 ? "6★ EX" : `${state.star}★`, ...details.map(({ label, value }) => `${label} : ${value}`),
        state.grid > 0 && `${t("grid_energy")} : ${60 + state.grid * 2}`].filter(Boolean).join("\n");
    return h("div", { class: "g-card g-owned g-still", role: "img", title, "aria-label": title.replaceAll("\n", ", ") }, icon,
        ...details.filter(({ kind, hidden }) => !hidden || (kind === "level" && showUnknown))
            .map(({ kind, images }) => h("span", { class: `g-tile-badge g-tile-${kind}` },
                images.map(tileImage))));
}

/* Modifie la tuile sur place : l'icône ne clignote pas et le focus est gardé */
function updateTile(tile, pair) {
    const text = currentPairs()[pair.id];
    const state = text === undefined ? null : decodePair(text);
    const main = tile.querySelector(".g-tile");
    const focused = tile.contains(document.activeElement) ? document.activeElement.dataset.kind : null;
    tile._state = text;
    tile.classList.toggle("g-owned", state !== null);
    setStarIcon(main.firstChild, pair, state ? state.star : pair.rarity);
    main.setAttribute("aria-label", `${tileTitle(pair)} : ${!state ? t("not_owned") : state.star === 6 ? "6★ EX" : `${state.star}★`}`);

    while (main.nextSibling) main.nextSibling.remove();
    if (!state) {
        if (focused) main.focus({ preventScroll: true });
        return;
    }
    tile.append(...tileBadges(pair, state).map(({ kind, label, value, hidden, images }) => h("button", {
        type: "button", class: `g-tile-badge g-tile-${kind} ${hidden ? "g-tile-hidden" : ""}`, "data-kind": kind,
        title: `${label} : ${value}`, "aria-label": `${pair.name}, ${label} : ${value}`,
    }, images.map(tileImage))));
    if (focused) (tile.querySelector(`[data-kind="${focused}"]`) || main).focus({ preventScroll: true });
}

function updateCollectionCards(rebuild = false) {
    const grid = document.getElementById("collectionGrid");
    if (!grid) return;
    const owned = currentPairs();
    const { text, show: shown, sort, selected, modes } = view.collection;
    const words = normalize(text).split(/\s+/).filter(Boolean);

    // Un duo modifié reste affiché jusqu'au prochain changement de filtre
    if (rebuild) {
        const pairs = allPairs.map(pair => ({ pair, state: pair.id in owned ? decodePair(owned[pair.id]) : null }))
            .filter(({ pair, state }) => words.every(word => pair.searchText.includes(word))
                && (shown === "all" || Boolean(state) === (shown === "owned"))
                && matchesFilters(selected, modes, pair, state))
            .sort(SORTS[sort]).map(({ pair }) => pair);
        grid.replaceChildren(...(pairs.length ? pairs.map(pairTile) : [h("p", { class: "g-lead" }, t("no_result"))]));
    } else {
        for (const card of grid.querySelectorAll(".g-card")) {
            if (card._state !== owned[card.dataset.id]) updateTile(card, pairById.get(card.dataset.id));
        }
    }

    const count = Object.keys(owned).filter(id => pairById.has(id)).length;
    document.getElementById("collectionCount").textContent =
        `${t("owned_count", { owned: count, total: allPairs.length })} · ${t("shown_count", { count: grid.querySelectorAll(".g-card").length })}`
        + (canEditCollection(view.collectionUid) ? "" : ` · ${t("read_only")}`);
}

/* Fenêtre d'un duo. Chaque changement est enregistré aussitôt. */
function openPair(pair) {
    const uid = view.collectionUid, guildId = gid;
    const editable = canEditCollection(uid);
    if (!editable && currentPairs()[pair.id] === undefined) return;

    openDialog(pair.name, () => {
        const body = h("div", { class: "g-pair" });
        const saved = currentPairs()[pair.id];
        let owned = saved !== undefined;
        let state = owned ? decodePair(saved) : newPair(pair.rarity);

        const save = () => {
            if (gid !== guildId) return;
            savePair(uid, pair, owned ? state : null);
            updateCollectionCards();
        };
        const set = changes => {
            state = changeState(state, changes);
            owned = true;
            save();
            render();
        };
        const choices = (label, options, value, onselect) => h("fieldset", { disabled: !editable }, h("legend", {}, label),
            h("div", { class: "g-choices" }, options.map(([optionValue, text]) => h("button", {
                type: "button", class: "g-choice", "aria-pressed": String(owned && optionValue === value),
                onclick: () => onselect(optionValue),
            }, text))));

        const render = () => {
            const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
            const focused = document.activeElement?.closest(".g-pair") ? document.activeElement.textContent : null;
            const maxStar = pair.hasEx ? 6 : 5;
            const icon = pairIcon(pair);
            setStarIcon(icon, pair, state.star);
            body.replaceChildren(
                h("div", { class: "g-pair-head" }, icon,
                    h("label", { class: "g-check" },
                        h("input", {
                            type: "checkbox", checked: owned, disabled: !editable,
                            onchange: event => { owned = event.target.checked; save(); render(); },
                        }), t("owned"))),
                choices(t("move_level"), range(1, MAX_MOVE).map(n => [n, String(n)]), Math.min(state.move, MAX_MOVE), move => set({ move })),
                ...(pair.awakening ? [choices(t("awakening"),
                    [[MAX_MOVE, "0"], ...range(1, MAX_AWAKENING).map(n => [MAX_MOVE + n, `T${n}`])],
                    state.move >= MAX_MOVE ? state.move : null, move => set({ move }))] : []),
                choices(t("stars"), range(pair.rarity, maxStar).map(n => [n, n === 6 ? "6★ EX" : `${n}★`]), state.star, star => set({ star })),
                ...(pair.exRole >= 0 ? [choices(`${t("ex_role")} (${jData.locale.common.role_name_standard[pair.exRole]})`,
                    [[false, t("locked")], [true, t("unlocked")]], state.role, role => set({ role }))] : []),
                choices(t("grid_energy"), range(0, MAX_GRID).map(n => [n, String(60 + n * 2)]), state.grid, grid => set({ grid })),
                choices(t("pair_level"), [[0, t("unknown")], ...LEVELS.map(n => [n, String(n)])], state.level, level => set({ level })),
                h("input", {
                    type: "number", min: 1, max: MAX_LEVEL, value: state.level || "", disabled: !editable, "aria-label": t("pair_level"),
                    onchange: event => set({ level: Math.min(MAX_LEVEL, Math.max(0, Math.trunc(Number(event.target.value)) || 0)) }),
                }));
            // garde le focus sur le même bouton (navigation au clavier)
            if (focused) [...body.querySelectorAll("button")].find(el => el.textContent === focused)?.focus();
        };
        render();
        return body;
    });
}

/* ---------- Sync Pairs Tracker ---------- */

function openImport(uid) {
    const guildId = gid;
    openDialog(`${t("tracker")} : ${t("tracker_import")}`, close => {
        const input = h("textarea", { rows: 6, spellcheck: "false", "aria-label": t("tracker_code"), placeholder: '{"001|0025":"0|1|0|000|0|0"...' });
        const message = h("p", { class: "g-error", role: "alert" });
        return [
            h("p", {}, t("tracker_import_help")),
            input,
            h("p", { class: "g-note" }, t("tracker_import_warning")),
            message,
            h("div", { class: "g-actions" },
                button(t("cancel"), close),
                button(t("tracker_import"), event => run(event, async () => {
                    message.textContent = "";
                    const { keys } = await getTrackerKeys();
                    const current = Object.fromEntries(Object.entries(collections.get(uid)?.pairs || {}).map(([id, text]) => [id, decodePair(text)]));
                    let result;
                    try {
                        result = importTracker(input.value.trim(), keys, new Set(pairById.keys()), current);
                    } catch (error) {
                        message.textContent = t(`tracker_${error.message}`);
                        return;
                    }
                    const pairs = Object.fromEntries(Object.entries(result.pairs).map(([id, pair]) => [id, encodePair(pair)]));
                    await store.replaceCollection(guildId, uid, pairs, result.extra);
                    close();
                    if (result.newer) openDialog(t("tracker"), () => h("p", {}, t("tracker_newer")));
                    showToast([t("tracker_imported", { count: Object.keys(pairs).length }),
                        result.invalid.length && t("tracker_ignored", { count: result.invalid.length })].filter(Boolean).join(" "));
                }), "g-primary")),
        ];
    });
}

async function openExport(uid) {
    const { keys, offline } = await getTrackerKeys();
    const { pairs = {}, extra = {} } = collections.get(uid) || {};
    const decoded = Object.fromEntries(Object.entries(pairs).map(([id, text]) => [id, decodePair(text)]));
    const { code, missing } = exportTracker(decoded, extra, keys);
    openDialog(`${t("tracker")} : ${t("tracker_export")}`, close => [
        h("p", {}, t("tracker_export_help")),
        h("textarea", { rows: 6, readonly: true, "aria-label": t("tracker_code"), onfocus: event => event.target.select() }, code),
        h("p", { class: "g-note" }, t("tracker_export_level")),
        offline && h("p", { class: "g-note" }, t("tracker_offline")),
        missing.length > 0 && h("p", { class: "g-note" }, t("tracker_missing", { names: missing.map(id => pairById.get(id)?.name || id).join(", ") })),
        h("div", { class: "g-actions" }, button(t("close"), close), button(t("copy"), () => copy(code), "g-primary")),
    ].filter(Boolean));
}

/* ---------- Recherche ---------- */

function searchTab() {
    const search = view.search;
    const update = changes => { Object.assign(search, changes); renderSearchResults(); };

    const suggestions = h("ul", { class: "g-suggestions" });
    const input = h("input", {
        type: "search", "aria-label": t("search_add"), placeholder: t("filter_text"), autocomplete: "off",
        oninput: () => {
            const words = normalize(input.value).split(/\s+/).filter(Boolean);
            const found = words.length === 0 ? [] : allPairs
                .filter(pair => !search.ids.includes(pair.id) && words.every(word => pair.searchText.includes(word))).slice(0, 12);
            suggestions.replaceChildren(...found.map(pair => h("li", {}, h("button", {
                type: "button",
                onclick: () => { search.ids.push(pair.id); renderGuild(true); document.querySelector(".g-search input[type=search]").focus({ preventScroll: true }); },
            }, pairIcon(pair), typeIcon(pair.type), pair.name))));
        },
        onkeydown: event => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            suggestions.querySelector("button")?.click();
        },
    });

    return h("section", { class: "g-search" },
        h("div", { class: "g-panel" },
            h("p", {}, t("search_help")),
            h("div", { class: "g-chips" }, search.ids.map(id => pairById.get(id)).map(pair => h("span", { class: "g-chip" },
                pairIcon(pair), pair.name,
                h("button", {
                    type: "button", "aria-label": `${t("remove")} ${pair.name}`,
                    onclick: () => { search.ids = search.ids.filter(id => id !== pair.id); renderGuild(true); },
                }, "×")))),
            field(t("search_add"), input),
            suggestions,
            h("div", { class: "g-filters" },
                select([["all", t("mode_all")], ["any", t("mode_any")]], search.mode, mode => update({ mode }), { "aria-label": t("tab_search") }),
                field(t("min_move"), select([[1, t("any")], ...[2, 3, 4, 5].map(n => [n, `${n}/5`]), ...[6, 7, 8, 9, 10].map(n => [n, moveText(n)])],
                    search.minMove, value => update({ minMove: Number(value) }))),
                field(t("min_level"), select([[0, t("any")], ...[140, 150, 180, 200].map(n => [n, String(n)])],
                    search.minLevel, value => update({ minLevel: Number(value) }))),
                h("label", { class: "g-check" }, h("input", { type: "checkbox", checked: search.ex, onchange: e => update({ ex: e.target.checked }) }), t("need_ex")),
                h("label", { class: "g-check" }, h("input", { type: "checkbox", checked: search.role, onchange: e => update({ role: e.target.checked }) }), t("need_role")))),
        filterPanel(search.selected, search.modes, renderSearchResults, {
            sections: ["pair", "origin", "effects", "themes"], unfolded: search.unfolded, pairs: allPairs,
        }),
        h("div", { id: "searchResults", "aria-live": "polite" }));
}

function renderSearchResults() {
    const container = document.getElementById("searchResults");
    foundObserver?.disconnect();
    if (!container) return;
    const search = view.search;
    const pairs = search.ids.map(id => pairById.get(id));
    const filtered = countSelected(search.selected) > 0;
    if (pairs.length === 0 && !filtered) return container.replaceChildren();

    // Un niveau inconnu (0) n'écarte pas le membre : le Tracker ne donne pas cette information
    const matches = (state, pair) => state && matchesFilters(search.selected, search.modes, pair, state) && state.move >= search.minMove
        && (state.level === 0 || state.level >= search.minLevel)
        && (!search.ex || state.star === 6) && (!search.role || state.role);
    const score = state => state.move * 1000 + (state.star === 6 ? 500 : 0) + (state.role ? 300 : 0) + state.grid * 20 + state.level;

    if (pairs.length === 0) {
        container.replaceChildren(...filteredResults(matches, score));
        return fillWhenVisible(container);
    }

    const rows = sortedMembers().map(uid => {
        const owned = collections.get(uid)?.pairs || {};
        const states = pairs.map(pair => owned[pair.id] === undefined ? null : decodePair(owned[pair.id]));
        const ok = states.map((state, i) => matches(state, pairs[i]));
        return { uid, states, ok, count: ok.filter(Boolean).length, score: states.reduce((sum, state, i) => sum + (ok[i] ? score(state) : 0), 0) };
    }).filter(row => search.mode === "all" ? row.count === pairs.length : row.count > 0)
        .sort((a, b) => b.count - a.count || b.score - a.score);

    const gvgReady = gvgTabs.ready(), canPlace = gvgReady && can("plan");
    const unknownLevel = search.minLevel > 0 && rows.some(row => row.states.some((state, i) => row.ok[i] && state.level === 0));
    container.replaceChildren(
        h("p", { class: "g-count" }, rows.length ? t("search_count", { count: rows.length, total: members.size }) : t("search_none")),
        rows.length ? h("div", { class: "g-table" }, h("table", { class: "bipcode" },
            h("thead", {}, h("tr", {}, h("th", {}, t("member")), pairs.map(pair => h("th", {}, pair.name)),
                gvgReady && [h("th", {}, t("tickets_left_short")), h("th", {}, t("availability"))], canPlace && h("th", {}, t("tab_plan")))),
            h("tbody", {}, rows.map(row => h("tr", {},
                h("th", { scope: "row" }, h("button", {
                    type: "button", class: "g-member-link", title: t("see_collection"),
                    onclick: () => showCollection(row.uid),
                }, memberName(row.uid))),
                row.states.map((state, i) => h("td", { class: row.ok[i] ? "" : "g-weak" }, state ? stillTile(pairs[i], state, search.minLevel > 0) : "–")),
                gvgReady && [h("td", {}, String(gvgTabs.remaining(row.uid))), h("td", {}, gvgTabs.availText(row.uid))],
                canPlace && h("td", {}, button(t("place"), () => gvgTabs.openPlace(row.uid)))))))) : "",
        unknownLevel ? h("p", { class: "g-note" }, t("search_level_note")) : "");
}

/* Recherche par filtres, sans duo précis : les duos de chaque membre qui conviennent, les plus investis d'abord */
const FOUND_SIZE = 96, FOUND_GAP = 6; // comme .g-found-pairs
const foundPairs = new WeakMap(); // liste vide -> ses duos
let foundObserver = null;

function foundList(found) {
    const list = h("ul", { class: "g-found-pairs" });
    foundPairs.set(list, found);
    return list;
}

/* Toute l'Arène peut donner des milliers de tuiles : celles d'un membre ne sont dessinées qu'à l'approche de l'écran.
   La place est réservée avant, pour que la page ne bouge pas. */
function fillWhenVisible(container) {
    const lists = [...container.querySelectorAll(".g-found-pairs")];
    if (lists.length === 0) return;
    const columns = Math.max(1, Math.floor((lists[0].clientWidth + FOUND_GAP) / (FOUND_SIZE + FOUND_GAP)));
    const showUnknown = view.search.minLevel > 0;
    foundObserver = new IntersectionObserver((entries, observer) => {
        for (const { isIntersecting, target } of entries) {
            if (!isIntersecting) continue;
            observer.unobserve(target);
            target.replaceChildren(...foundPairs.get(target).map(({ pair, state }) => h("li", {}, stillTile(pair, state, showUnknown))));
            target.style.minHeight = "";
        }
    }, { rootMargin: "800px 0px" });
    for (const list of lists) {
        list.style.minHeight = `${Math.ceil(foundPairs.get(list).length / columns) * (FOUND_SIZE + FOUND_GAP) - FOUND_GAP}px`;
        foundObserver.observe(list);
    }
}

function filteredResults(matches, score) {
    const rows = sortedMembers().map(uid => {
        const owned = collections.get(uid)?.pairs || {};
        const found = allPairs.filter(pair => owned[pair.id] !== undefined).map(pair => ({ pair, state: decodePair(owned[pair.id]) }))
            .filter(({ pair, state }) => matches(state, pair)).sort((a, b) => score(b.state) - score(a.state));
        return { uid, found };
    }).filter(row => row.found.length > 0).sort((a, b) => b.found.length - a.found.length);

    const gvgReady = gvgTabs.ready(), canPlace = gvgReady && can("plan");
    const unknownLevel = view.search.minLevel > 0 && rows.some(row => row.found.some(({ state }) => state.level === 0));
    return [
        h("p", { class: "g-count" }, rows.length ? t("search_count", { count: rows.length, total: members.size }) : t("search_none")),
        ...rows.map(({ uid, found }) => h("section", { class: "g-panel g-found" },
            h("h3", {},
                h("button", { type: "button", class: "g-member-link", title: t("see_collection"), onclick: () => showCollection(uid, view.search.selected, view.search.modes) }, memberName(uid)),
                ` (${found.length})`),
            gvgReady && h("p", { class: "g-note" }, `${t("tickets_left_short")} : ${gvgTabs.remaining(uid)} · ${gvgTabs.availText(uid)}`),
            foundList(found),
            canPlace && button(t("place"), () => gvgTabs.openPlace(uid)))),
        unknownLevel ? h("p", { class: "g-note" }, t("search_level_note")) : "",
    ];
}

/* selected et modes : filtres à reprendre dans la collection */
function showCollection(uid, selected = {}, modes = {}) {
    view.collectionUid = uid;
    view.tab = "collection";
    Object.assign(view.collection, { text: "", show: "owned", modes: { ...modes },
        selected: Object.fromEntries(Object.entries(selected).map(([id, values]) => [id, new Set(values)])),
    });
    renderGuild();
}

/* ---------- Membres ---------- */

const inviteLink = () => {
    const url = new URL("./guild.html", location.href);
    url.search = new URLSearchParams({ join: `${gid}.${guild.inviteCode}` });
    url.hash = "";
    return url.href;
};

function membersTab() {
    const owner = isOwner(), manage = can("members");
    const nameForm = (label, value, action) => {
        const input = h("input", { type: "text", maxlength: 40, required: true, value });
        return h("form", {
            class: "g-inline",
            onsubmit: event => {
                event.preventDefault();
                const name = input.value.trim();
                if (name) run({ currentTarget: event.currentTarget.querySelector("button") }, async () => {
                    document.activeElement?.blur();
                    await action(name);
                    showToast(t("saved"));
                });
            },
        }, field(label, input), h("button", { type: "submit", class: "g-btn" }, t("save")));
    };

    return h("section", {},
        h("p", { class: "g-count" }, t("members_count", { count: members.size }),
            members.size > GAME_MAX_MEMBERS && h("span", { class: "g-error" }, ` ${t("members_over")}`)),
        h("ul", { class: "g-members" }, sortedMembers().map(uid => memberRow(uid, owner, manage))),

        manage && h("div", { class: "g-panel" },
            h("h3", {}, t("invite")),
            h("p", {}, t("invite_help")),
            h("input", { type: "url", readonly: true, value: inviteLink(), "aria-label": t("invite"), onfocus: event => event.target.select() }),
            h("div", { class: "g-actions" },
                button(t("invite_renew"), event => run(event, async () => {
                    await store.renewInvite(gid);
                    showToast(t("invite_renewed"));
                })),
                button(t("invite_copy"), () => copy(inviteLink()), "g-primary"))),

        h("div", { class: "g-panel" },
            h("h3", {}, t("settings")),
            nameForm(t("my_name"), memberName(user.uid), name => store.updateMe(gid, { name })),
            owner && nameForm(t("guild_name"), guild.name, name => store.renameGuild(gid, name)),
            guildIds.length > 1 && h("div", { class: "g-field" }, h("span", {}, t("my_guilds")), guildSwitcher()),
            h("div", { class: "g-actions" },
                button(t("other_guild"), showNoGuild),
                owner
                    ? button(t("delete_guild"), () => confirmDialog(t("delete_guild_confirm"), () => quit(store.deleteGuild)), "g-danger")
                    : button(t("leave"), () => confirmDialog(t("leave_confirm"), () => quit(store.leaveGuild)), "g-danger"),
                logoutButton()),
            owner && members.size > 1 && h("p", { class: "g-note" }, t("leave_owner"))));
}

/* Le nom des autres Arènes n'est pas chargé : un simple bouton passe à la suivante */
function guildSwitcher() {
    return h("span", { class: "g-actions g-start" }, guildIds.map((id, i) =>
        button(id === gid ? guild.name : `#${i + 1}`, () => openGuild(id), id === gid ? "g-primary" : "")));
}

async function quit(action) {
    const leaving = gid;
    stopWatching(); // sinon la perte d'accès serait prise pour une exclusion
    try {
        await action(leaving);
    } catch (error) {
        openGuild(leaving);
        throw error;
    }
    closeGuild();
    guildIds = guildIds.filter(id => id !== leaving);
    openFirstGuild();
}

function memberRow(uid, owner, manage) {
    const member = members.get(uid);
    const collection = collections.get(uid);
    const count = Object.keys(collection?.pairs || {}).filter(id => pairById.has(id)).length;
    const date = collection?.updatedAt?.toDate?.().toLocaleDateString(locale);
    const perms = member.perms || [];

    const permBox = perm => h("label", { class: "g-check" }, h("input", {
        type: "checkbox", checked: perms.includes(perm),
        onchange: event => run(event, () => store.setPerms(gid, uid,
            event.target.checked ? [...perms, perm] : perms.filter(other => other !== perm))),
    }), t(`perm_${perm}`));

    return h("li", { class: "g-panel g-member" },
        avatar(uid),
        h("div", { class: "g-member-main" },
            h("strong", {}, member.name), uid === user.uid && ` (${t("me")})`,
            isOwner(uid) && h("span", { class: "g-badge g-ex" }, t("leader")),
            h("small", {}, t("pairs_count", { count }), date && count > 0 && `, ${t("updated", { date })}`),
            owner && !isOwner(uid) && h("div", { class: "g-perms" }, PERMS.map(permBox)),
            !owner && perms.some(perm => PERMS.includes(perm))
                && h("small", {}, `${t("rights")} : ${PERMS.filter(perm => perms.includes(perm)).map(perm => t(`perm_${perm}`)).join(", ")}`)),
        h("div", { class: "g-member-actions" },
            button(t("see_collection"), () => showCollection(uid)),
            owner && !isOwner(uid) && button(t("transfer"), () => confirmDialog(t("transfer_confirm", { name: member.name }), () => store.transferGuild(gid, uid))),
            manage && !isOwner(uid) && uid !== user.uid
                && button(t("kick"), () => confirmDialog(t("kick_confirm", { name: member.name }), () => store.removeMember(gid, uid)), "g-danger")));
}

/* ---------- Démarrage ---------- */

async function loadGameData() {
    const localeFile = lang => `./data/locales/${lang}/guild.json`;
    jsonCache.preloadPromise(localeFile(["fr", "en"].includes(lng) ? lng : "en"), "locale", "guild", false);
    jsonCache.preloadSlim("guild/pairs", "guildPairs", true);
    jsonCache.preloadSlim("guild/gvg", "guildGvg");
    jsonCache.preloadSlim("guild/resources", "guildResources");
    ["abnormal_state", "champion_battle_rule", "champion_battle_theme", "monster_form", "monster_name", "motif_type_name", "team_skill_tag", "trainer_name", "trainer_verbose_name"].forEach(name => jsonCache.preloadLsd(name));
    await buildHeader();
    buildPairs();
    gvgTabs = createGvgTabs(tabContext);
    resourcesTab = createResourcesTab(tabContext);
    libraryTab = createLibraryTab(tabContext);
    document.title = `${t("title")} - Pokémon Masters EX`;
    document.getElementById("pageTitle").textContent = t("title");
}

async function init() {
    // Une invitation est gardée pendant la connexion Discord
    const invite = new URLSearchParams(location.search).get("join");
    if (invite !== null) {
        if (INVITE_FORMAT.test(invite)) localSet(INVITE_KEY, invite);
        const url = new URL(location.href);
        url.searchParams.delete("join");
        history.replaceState(null, "", url);
    }

    await loadGameData();
    if (!store.isConfigured()) return show(h("p", { class: "g-lead" }, t("not_configured")));
    show(h("p", { class: "g-lead" }, t("loading")));
    store.setSaveErrorHandler(() => showToast(t("save_error"), "error"));

    let current;
    const onUser = async (nextUser, loginError) => {
        current = nextUser;
        user = nextUser;
        closeGuild();
        if (!user) return showLogin(loginError);
        guildIds = await store.getGuildIds();
        if (current !== nextUser) return; // une autre connexion a eu lieu entre-temps
        openFirstGuild();
    };
    await store.start((nextUser, loginError) => onUser(nextUser, loginError).catch(fail));
}

function fail(error) {
    console.error(error);
    const text = jData.locale.guild ? t("error") : "Error";
    show(h("p", { class: "g-error", role: "alert" }, text));
}

init().catch(fail);
