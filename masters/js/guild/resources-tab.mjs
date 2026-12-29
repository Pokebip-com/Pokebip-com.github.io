/*
 * Onglet « Ressources » de la page « Mon Arène » : ce que chacun a pour améliorer ses duos.
 * La liste des objets vient de data-slim/guild/resources.json.
 */
import * as store from "./store.mjs";
import { t, h, button, select, field } from "./ui.mjs";

const SAVE_DELAY_MS = 700;
const MAX_AMOUNT = 999999;

function resourceName(id) {
    const { name } = jData.slim.guildResources.entries.find(resource => resource.id === id);
    return name[lng] || name.en;
}

export function createResourcesTab(ctx) {
    const list = jData.slim.guildResources.entries;
    let all = null, failed = false, stop = null, uid = null;
    let pending = {}, pendingUid = null, timer = null; // quantités tapées, pas encore envoyées

    const icon = id => h("img", {
        class: "g-resource", src: `./data/item/${list.find(item => item.id === id).image}/${list.find(item => item.id === id).image}_128.png`,
        alt: resourceName(id), title: resourceName(id), width: 40, height: 40, loading: "lazy",
    });
    const amount = (member, id) => (member === pendingUid && id in pending ? pending[id] : all.get(member)?.items?.[id]) ?? null;

    function watch() {
        const watched = { active: true };
        const stopWatching = store.watchResources(ctx.gid,
            data => { if (watched.active) { all = data; ctx.render(); } },
            error => { console.error(error); if (watched.active) { failed = true; ctx.render(); } });
        stop = () => { watched.active = false; stopWatching(); };
    }

    function flush() {
        clearTimeout(timer);
        if (!pendingUid || !ctx.gid) return;
        const changes = pending, target = pendingUid;
        pending = {};
        pendingUid = null;
        // Firestore applique la modification localement tout de suite : l'affichage ne revient pas en arrière
        store.saveResources(ctx.gid, target, changes).catch(error => { console.error(error); showToast(t("save_error"), "error"); });
    }

    function edit(member, id, text) {
        if (pendingUid !== member) flush();
        pendingUid = member;
        pending[id] = text === "" ? null : Math.min(MAX_AMOUNT, Math.max(0, Math.trunc(Number(text)) || 0));
        clearTimeout(timer);
        timer = setTimeout(flush, SAVE_DELAY_MS);
    }

    function close() {
        flush();
        stop?.();
        stop = all = uid = null;
        failed = false;
    }

    function tab() {
        if (!stop) watch();
        if (failed) return h("p", { class: "g-error", role: "alert" }, t("gvg_error"));
        if (!all) return h("p", { class: "g-lead" }, t("loading"));
        if (!ctx.members.has(uid)) uid = ctx.user.uid;
        const editable = uid === ctx.user.uid || ctx.can("sheets"), date = all.get(uid)?.updatedAt?.toDate?.().toLocaleDateString(locale);

        return h("section", {},
            h("div", { class: "g-panel" },
                h("div", { class: "g-toolbar" },
                    field(t("resources_of"), select(ctx.sortedMembers().map(id => [id, id === ctx.user.uid ? `${ctx.memberName(id)} (${t("me")})` : ctx.memberName(id)]),
                        uid, value => { flush(); uid = value; ctx.render(); }))),
                h("p", { class: "g-note" }, editable ? t("resources_help") : t("read_only"), date && ` · ${t("updated", { date })}`),
                h("div", { class: "g-resources" }, list.map(({ id }) => h("label", {}, icon(id), h("input", {
                    type: "number", min: 0, max: MAX_AMOUNT, value: amount(uid, id) ?? "", disabled: !editable, "aria-label": resourceName(id), "data-key": `item-${uid}-${id}`,
                    oninput: event => edit(uid, id, event.target.value),
                }))))),
            h("div", { class: "g-panel" },
                h("h3", {}, t("resources_all")),
                h("div", { class: "g-table" }, h("table", { class: "bipcode g-matrix g-resources-all" },
                    h("thead", {}, h("tr", {}, h("th", {}, t("member")), list.map(({ id }) => h("th", {}, icon(id))))),
                    h("tbody", {}, ctx.sortedMembers().map(member => h("tr", {}, h("th", { scope: "row" }, ctx.memberName(member)),
                        list.map(({ id }) => h("td", {}, amount(member, id)?.toLocaleString(locale) ?? "–")))))))));
    }

    addEventListener("pagehide", flush);
    return { tab, close };
}
