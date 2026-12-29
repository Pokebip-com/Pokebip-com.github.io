/*
 * Onglet « Bibliothèque » de la page « Mon Arène » : vidéos et patterns, filtrables par type, circuit et malus.
 * type : faiblesse du boss (1 à 18), round : circuit, rule : règle du malus ; 0 : tous.
 */
import * as store from "./store.mjs";
import { t, h, button, select, field, run, openDialog, confirmDialog, normalize } from "./ui.mjs";
import { modeButton } from "./filters.mjs";

const MAX_LISTED_ROUND = 30;

export function createLibraryTab(ctx) {
    let items = null, failed = false, stop = null;
    const filters = { text: "", type: 0, round: 0, rule: 0 };
    const modes = {}; // { between: "or" } : un seul des filtres suffit

    const ruleName = rule => {
        const [nameKey, descriptionKey] = jData.slim.guildGvg.rules[rule] || [];
        return (jData.lsd.championBattleTheme[nameKey] || jData.lsd.championBattleRule[descriptionKey] || `#${rule}`).replace(/\s+/g, " ");
    };
    const types = first => [[0, first], ...Array.from({ length: 18 }, (_, i) => [i + 1, jData.lsd.motifTypeName[i + 1]])];
    const rounds = first => [[0, first], ...Array.from({ length: MAX_LISTED_ROUND }, (_, i) => [i + 1, t("round_number", { number: i + 1 })])];
    const rules = first => [[0, first], ...Object.keys(jData.slim.guildGvg.rules).map(rule => [Number(rule), ruleName(rule)])];

    /* Les documents ne sont lus qu'à la première ouverture de l'onglet */
    function watch() {
        const watched = { active: true };
        const stopWatching = store.watchLibrary(ctx.gid,
            data => { if (watched.active) { items = data; ctx.render(); } },
            error => { console.error(error); if (watched.active) { failed = true; ctx.render(); } });
        stop = () => { watched.active = false; stopWatching(); };
    }

    function close() {
        stop?.();
        stop = items = null;
        failed = false;
    }

    // Seules les adresses https sont acceptées : un lien « javascript: » serait exécuté au clic
    function readUrl(text) {
        if (!text) return "";
        try {
            const url = new URL(text);
            return url.protocol === "https:" && url.href.length <= 300 ? url.href : null;
        } catch {
            return null;
        }
    }

    function openItem(item = null) {
        const gid = ctx.gid;
        const values = { type: 0, round: 0, rule: 0, ...item };
        const title = h("input", { type: "text", maxlength: 80, value: item?.title || "" });
        const url = h("input", { type: "url", maxlength: 300, placeholder: "https://", value: item?.url || "" });
        const text = h("textarea", { rows: 6, maxlength: 2000 }, item?.text || "");
        const message = h("p", { class: "g-error", role: "alert" });
        const set = key => value => { values[key] = Number(value); };
        openDialog(t(item ? "library_edit" : "library_add"), close => [
            field(t("library_title"), title),
            field(t("library_url"), url),
            field(t("library_text"), text),
            field(t("library_type"), select(types(t("all_types")), values.type, set("type"))),
            field(t("round"), select(rounds(t("all_rounds")), values.round, set("round"))),
            field(t("rule"), select(rules(t("all_rules")), values.rule, set("rule"))),
            message,
            h("div", { class: "g-actions" },
                button(t("cancel"), close),
                button(t("save"), event => {
                    const link = readUrl(url.value.trim());
                    const data = { title: title.value.trim(), url: link, text: text.value.trim(), type: values.type, round: values.round, rule: values.rule };
                    message.textContent = !data.title ? t("library_need_title") : link === null ? t("library_bad_url")
                        : !link && !data.text ? t("library_empty_item") : "";
                    if (message.textContent) return;
                    run(event, async () => {
                        await store.saveLibraryItem(gid, item?.id, data);
                        close();
                    });
                }, "g-primary")),
        ]);
    }

    function itemRow(item) {
        const gid = ctx.gid, link = readUrl(item.url);
        return h("li", { class: "g-panel" },
            h("div", { class: "g-toolbar" },
                h("strong", {}, link ? h("a", { href: link, target: "_blank", rel: "noopener noreferrer" }, item.title) : item.title),
                ctx.can("library") && h("span", { class: "g-member-actions" },
                    button(t("edit"), () => openItem(item), "", { "data-key": `edit-${item.id}` }),
                    button(t("remove"), () => confirmDialog(t("library_remove_confirm", { title: item.title }), () => store.deleteLibraryItem(gid, item.id)), "g-danger"))),
            h("p", { class: "g-rules" },
                item.type > 0 && h("span", { class: "g-badge" }, jData.lsd.motifTypeName[item.type]),
                item.round > 0 && h("span", { class: "g-badge" }, t("round_number", { number: item.round })),
                item.rule > 0 && h("span", { class: "g-badge g-rule" }, ruleName(item.rule))),
            item.text && h("p", { class: "g-user-note" }, item.text),
            h("small", {}, ctx.members.has(item.author) ? ctx.memberName(item.author) : t("former_member"), " · ", item.createdAt?.toDate?.().toLocaleDateString(locale)));
    }

    function results() {
        const words = normalize(filters.text).split(/\s+/).filter(Boolean);
        // Une fiche « tous » convient à chaque valeur du filtre
        const used = ["type", "round", "rule"].filter(key => filters[key]);
        const matches = item => {
            const suits = key => !item[key] || item[key] === filters[key];
            return used.length === 0 || (modes.between === "or" ? used.some(suits) : used.every(suits));
        };
        const shown = items.filter(item => matches(item)
            && words.every(word => normalize(`${item.title} ${item.text}`).includes(word)))
            .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        return shown.length ? shown.map(itemRow) : [h("li", { class: "g-lead" }, t(items.length ? "library_none" : "library_empty"))];
    }

    function tab() {
        if (!stop) watch();
        if (failed) return h("p", { class: "g-error", role: "alert" }, t("gvg_error"));
        if (!items) return h("p", { class: "g-lead" }, t("loading"));
        const container = h("ul", { class: "g-library" }, results());
        const set = key => value => {
            filters[key] = key === "text" ? value : Number(value);
            container.replaceChildren(...results());
        };
        return h("section", {},
            h("div", { class: "g-panel g-filters" },
                h("input", {
                    type: "search", placeholder: t("library_search"), "aria-label": t("library_search"), value: filters.text, "data-key": "library-search",
                    oninput: event => set("text")(event.target.value),
                }),
                select(types(t("all_types")), filters.type, set("type"), { "aria-label": t("library_type") }),
                select(rounds(t("all_rounds")), filters.round, set("round"), { "aria-label": t("round") }),
                select(rules(t("all_rules")), filters.rule, set("rule"), { "aria-label": t("rule") }),
                modeButton(modes, "between", "and", "filters_between", "filters_between", () => container.replaceChildren(...results()))),
            ctx.can("library") && h("div", { class: "g-actions g-start" }, button(t("library_add"), () => openItem(), "g-primary", { "data-key": "library-add" })),
            container);
    }

    return { tab, close };
}
