/*
 * Filtres et tri des duos de la page « Mon Arène ».
 * Au départ, un duo doit avoir l'une des valeurs choisies dans un groupe, et convenir à tous les groupes utilisés.
 * modes change cela : { between: "or" } pour un seul groupe au moins, { id du groupe: "and" } pour toutes les valeurs du groupe.
 * selected : { id du groupe: Set de valeurs }. state : état du duo dans la collection (voir tracker.mjs), ou null.
 * Les codes des effets viennent de build-slim-data.js (voir effectsOf).
 */
import { t, h, button } from "./ui.mjs";
import { gameText } from "./game-text.mjs";

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
export const standardRole = role => role === 0 ? 1 : role; // attaquant physique ou spécial

/* Tranches de niveau, par leur minimum. 0 : niveau inconnu. */
const LEVEL_STEPS = [0, 1, 140, 150, 180, 200];
const levelStep = level => LEVEL_STEPS.findLast(step => step <= level);
const levelLabel = step => {
    if (step === 0) return t("unknown");
    const next = LEVEL_STEPS[LEVEL_STEPS.indexOf(step) + 1];
    return next ? `${step}–${next - 1}` : String(step);
};

const typeName = type => jData.lsd.motifTypeName[type];
const typeImage = type => `./data/icons/types/${type}.png`;
const roleName = role => role < 0 ? t("none") : jData.locale.common.role_name_standard[role];
const yesNo = value => t(value ? "yes" : "no");
const ICONS_DIR = "./data/custom/guild/", FILTERS_DIR = `${ICONS_DIR}filters/`;
const filterImage = name => `${FILTERS_DIR}${name}.png`;
const starImage = star => filterImage(star === 6 ? "star-ex" : "star");
const starText = star => star === 6 ? null : String(star);
const starName = star => star === 6 ? "6★ EX" : `${star}★`;

/* Noms que le jeu donne à ses propres filtres d'effets (textes abnormal_state) */
const EFFECT_NAMES = {
    ...Object.fromEntries(range(300, 305).map(code => [code, 4725 + code])),
    400: 5032, 401: 5033, 402: 5034, 600: 5045, 601: 5046, 602: 5047, 603: 5048, 604: 5049, 605: 5050, 650: 5082,
    614: 5093, 619: 5090, 620: 5081, 621: 5085, 622: 5080, 623: 5069, 625: 5070, 626: 5087, 627: 5065, 628: 5066, 629: 5067, 630: 5068, 631: 5086,
};
const ZONES = [614, ...range(619, 623), ...range(625, 631)], EX_ZONES = [525, ...range(528, 539)];
const CIRCLES = { 901: "physical", 902: "special", 903: "defensive" };
const effectName = code => {
    const name = jData.lsd.abnormalState[EFFECT_NAMES[code] || code]; // les effets EX ont le même numéro que leur nom
    return name.charAt(0).toUpperCase() + name.slice(1);
};
/* Statistiques : un groupe par cible ; « ↑ » : noms 5009 et suivants, « ↓ » : 5017 et suivants */
const statGroup = (id, first) => {
    const up = first < 1400;
    return effectGroup(id, range(first, first + (up ? 7 : 6)), code => jData.lsd.abnormalState[(up ? 5009 : 5017) + code - first],
        code => filterImage(`stat-${up ? "up" : "down"}-${code - first}`));
};
const effectGroup = (id, values, label = effectName, image = filterImage) => ({ id, section: "effects", multiple: true, values, value: pair => pair.effects, label, image });

const ORIGIN_BADGES = { master: "masterfest", exmaster: "masterfestex", arc: "arcsuit", academy: "academy" };
const ORIGIN_ICONS = new Set(["costume", "gym", "story", "legendary", "event", "lodge", "bp", "training"]);

/* value(pair, state) : une valeur ou un tableau de valeurs ; values : liste, ou fonction des duos ; owned : ne concerne que les duos possédés ;
   multiple : un duo peut avoir plusieurs de ces valeurs, donc « et » a un sens dans le groupe ;
   image : icône ; text : texte affiché avec l'icône, sinon le nom est dans l'infobulle ; overlay : chiffre posé sur l'icône */
export const GROUPS = [
    { id: "star", section: "state", owned: true, values: range(3, 6), value: (pair, state) => state.star, label: starName, image: starImage, text: starText },
    { id: "move", section: "state", owned: true, values: range(1, 10), value: (pair, state) => state.move, label: move => move > 5 ? `T${move - 5}` : String(move),
        image: move => `${ICONS_DIR}${move > 5 ? "awakening" : "move"}-level.png`, overlay: move => gameText(String(move > 5 ? move - 5 : move)) },
    { id: "unlocked", section: "state", owned: true, values: [1, 0], value: (pair, state) => pair.exRole < 0 ? null : Number(state.role), label: value => t(value ? "unlocked" : "locked"),
        image: value => `${ICONS_DIR}ex-role-1${value ? "-on" : ""}.png`, text: value => t(value ? "unlocked" : "locked") },
    { id: "level", section: "state", owned: true, values: LEVEL_STEPS, value: (pair, state) => levelStep(state.level), label: levelLabel },
    { id: "type", section: "pair", values: range(1, 18), value: pair => pair.type, label: typeName, image: typeImage },
    { id: "weakness", section: "pair", values: range(1, 18), value: pair => pair.weakness, label: typeName, image: typeImage },
    { id: "role", section: "pair", values: range(1, 6), value: pair => standardRole(pair.role), label: roleName, image: role => `./data/icons/badges/${role}.png` },
    {
        id: "ex_role", section: "pair", values: [...range(1, 5), -1], value: pair => standardRole(pair.exRole), label: roleName,
        image: role => role < 0 ? null : `./data/custom/guild/ex-role-${role}-on.png`,
    },
    { id: "rarity", section: "pair", values: range(3, 5), value: pair => pair.rarity, label: starName, image: starImage, text: starText },
    { id: "can_awaken", section: "pair", values: [1, 0], value: pair => Number(pair.awakening), label: yesNo,
        image: value => value ? `${ICONS_DIR}awakening-level.png` : null, text: yesNo },
    { id: "region", section: "origin", values: [...range(1, 9), 20], value: pair => pair.region, label: region => jData.lsd.teamSkillTag[20020000 + region] },
    {
        id: "origin", section: "origin", value: pair => pair.origin, label: origin => t(`origin_${origin}`), text: origin => t(`origin_${origin}`),
        image: origin => ORIGIN_BADGES[origin] ? `./data/icons/badges/${ORIGIN_BADGES[origin]}.png` : ORIGIN_ICONS.has(origin) ? filterImage(`origin-${origin}`) : null,
        values: ["general", "variety", "poke", "master", "ex", "exmaster", "arc", "season", "costume", "mix", "gym",
            "story", "legendary", "event", "academy", "lodge", "bp", "training"],
    },
    effectGroup("weather", [...range(600, 603), 510, 511]),
    effectGroup("terrain", [604, 605, 650, 522, 524, 523]),
    effectGroup("zone", ZONES),
    effectGroup("zone_ex", EX_ZONES),
    effectGroup("circle", [901, 902, 903], code => t(`circle_${CIRCLES[code]}`)),
    effectGroup("status", [...range(300, 305), ...range(400, 402)]),
    statGroup("up_self", 1100),
    statGroup("up_ally", 1200),
    statGroup("up_team", 1300),
    statGroup("down_one", 1400),
    statGroup("down_all", 1500),
    effectGroup("rebuff", range(1001, 1018), code => typeName(code - 1000), code => filterImage(`rebuff-${code - 1000}`)),
    {
        id: "theme", section: "themes", multiple: true, value: pair => pair.themes, label: theme => jData.lsd.teamSkillTag[theme],
        values: pairs => [...new Set(pairs.flatMap(pair => pair.themes))].sort((a, b) => a - b),
    },
];

export const countSelected = selected => Object.values(selected).reduce((sum, values) => sum + values.size, 0);

export function matchesFilters(selected, modes, pair, state) {
    const used = GROUPS.filter(group => selected[group.id]?.size);
    const matches = group => {
        if (group.owned && !state) return false;
        const values = selected[group.id], value = group.value(pair, state);
        if (!group.multiple) return values.has(value);
        return modes[group.id] === "and" ? [...values].every(item => value.includes(item)) : value.some(item => values.has(item));
    };
    return used.length === 0 || (modes.between === "or" ? used.some(matches) : used.every(matches));
}

/* Bouton « ET » / « OU ». modes[id] est changé sur place ; start : mode de départ. label et help : clés de texte (help : suivie de _and ou _or). */
export function modeButton(modes, id, start, label, help, onchange) {
    const mode = () => modes[id] || start;
    const update = () => {
        const name = t(`filters_${mode()}`);
        toggle.textContent = label ? t(label, { mode: name }) : name;
        toggle.title = t(`${help}_${mode()}`);
        toggle.setAttribute("aria-label", `${toggle.textContent} (${toggle.title})`);
    };
    const toggle = button("", () => {
        modes[id] = mode() === "and" ? "or" : "and";
        update();
        onchange();
    }, "g-mode");
    toggle.dataset.key = `mode-${id}`;
    update();
    return toggle;
}

/* Tris. L'ordre de départ (du plus récent au plus ancien) départage les égalités ; les duos non possédés vont à la fin. */
const byState = key => (a, b) => (b.state?.[key] ?? -1) - (a.state?.[key] ?? -1);
export const SORTS = {
    newest: () => 0,
    oldest: (a, b) => a.pair.release - b.pair.release,
    name: (a, b) => a.pair.name.localeCompare(b.pair.name),
    move: byState("move"),
    level: byState("level"),
};

/* Panneau des filtres, avec une partie repliable par section. onchange : appelé après chaque choix.
   modes : voir matchesFilters. unfolded : { section: true si dépliée }. Les deux sont tenus à jour par le panneau. */
export function filterPanel(selected, modes, onchange, { sections = ["state", "pair", "origin", "effects", "themes"], unfolded, pairs }) {
    const count = h("span", { class: "g-filter-count" });
    const reset = button(t("filters_reset"), () => {
        for (const id of Object.keys(selected)) delete selected[id];
        panel.querySelectorAll("[aria-pressed=true]").forEach(option => option.setAttribute("aria-pressed", "false"));
        changed();
    });
    // « Tout fermer » dès qu'une section est ouverte, sinon « Tout ouvrir »
    const anyOpen = () => sections.some(section => unfolded[section]);
    const toggleAll = button("", () => {
        const open = !anyOpen();
        panel.querySelectorAll("details").forEach(details => { details.open = open; });
        sections.forEach(section => { unfolded[section] = open; });
        updateToggle();
    });
    const updateToggle = () => { toggleAll.textContent = t(anyOpen() ? "filters_close" : "filters_open"); };
    const sectionCounts = new Map();
    const update = () => {
        for (const [section, counter] of sectionCounts) {
            const used = GROUPS.reduce((sum, group) => sum + (group.section === section ? selected[group.id]?.size || 0 : 0), 0);
            counter.textContent = used ? ` (${used})` : "";
        }
        const total = countSelected(selected);
        count.textContent = total ? ` (${total})` : "";
        reset.disabled = total === 0;
    };
    const changed = () => { update(); onchange(); };

    const option = (group, value) => {
        const name = group.label(value), image = group.image?.(value), overlay = group.overlay?.(value);
        const text = image ? group.text?.(value) : name;
        return h("button", {
            type: "button", class: `g-choice${image ? " g-choice-icon" : ""}`, title: text === name ? null : name, "aria-label": text === name ? null : name,
            "aria-pressed": String(Boolean(selected[group.id]?.has(value))), "data-key": `filter-${group.id}-${value}`,
            onclick: event => {
                const values = selected[group.id] ??= new Set();
                if (!values.delete(value)) values.add(value);
                event.currentTarget.setAttribute("aria-pressed", String(values.has(value)));
                changed();
            },
        }, image && h("span", { class: "g-choice-image" }, h("img", { src: image, alt: "", loading: "lazy", height: 26 }),
            overlay && h("img", { class: "g-choice-overlay", src: overlay, alt: "" })), text);
    };

    const panel = h("div", { class: "g-panel g-filter-panel" },
        h("div", { class: "g-filter-head" }, h("strong", {}, t("filters"), count),
            modeButton(modes, "between", "and", "filters_between", "filters_between", onchange), toggleAll, reset),
        sections.map(section => {
            const groups = GROUPS.filter(group => group.section === section).map(group => h("fieldset", {},
                h("legend", {}, t(`filter_${group.id}`), group.multiple && modeButton(modes, group.id, "or", null, "filters_group", onchange)),
                h("div", { class: `g-choices g-choices-${group.id}` }, (typeof group.values === "function" ? group.values(pairs) : group.values).map(value => option(group, value)))));
            const counter = h("span", {});
            sectionCounts.set(section, counter);
            return h("details", { class: "g-filter-section", open: unfolded[section], ontoggle: event => { unfolded[section] = event.currentTarget.open; updateToggle(); } },
                h("summary", {}, t(`filters_${section}`), counter), groups);
        }));
    update();
    updateToggle();
    return panel;
}
