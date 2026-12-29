/*
 * Filtres et tri des duos de la page « Mon Arène ».
 * Dans un même groupe, un duo doit avoir l'une des valeurs choisies ; il doit convenir à tous les groupes utilisés.
 * selected : { id du groupe: Set de valeurs }. state : état du duo dans la collection (voir tracker.mjs), ou null.
 */
import { t, h, button } from "./ui.mjs";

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
const starName = star => star === 6 ? "6★ EX" : `${star}★`;

/* value(pair, state) ; owned : ne concerne que les duos possédés ; image : icône à la place du texte */
export const GROUPS = [
    { id: "star", section: "state", owned: true, values: range(3, 6), value: (pair, state) => state.star, label: starName },
    { id: "move", section: "state", owned: true, values: range(1, 10), value: (pair, state) => state.move, label: move => move > 5 ? `T${move - 5}` : String(move) },
    { id: "unlocked", section: "state", owned: true, values: [1, 0], value: (pair, state) => pair.exRole < 0 ? null : Number(state.role), label: value => t(value ? "unlocked" : "locked") },
    { id: "level", section: "state", owned: true, values: LEVEL_STEPS, value: (pair, state) => levelStep(state.level), label: levelLabel },
    { id: "type", section: "pair", values: range(1, 18), value: pair => pair.type, label: typeName, image: typeImage },
    { id: "weakness", section: "pair", values: range(1, 18), value: pair => pair.weakness, label: typeName, image: typeImage },
    { id: "role", section: "pair", values: range(1, 6), value: pair => standardRole(pair.role), label: roleName, image: role => `./data/icons/badges/${role}.png` },
    {
        id: "ex_role", section: "pair", values: [...range(1, 5), -1], value: pair => standardRole(pair.exRole), label: roleName,
        image: role => role < 0 ? null : `./data/custom/guild/ex-role-${role}-on.png`,
    },
    { id: "rarity", section: "pair", values: range(3, 5), value: pair => pair.rarity, label: starName },
    { id: "can_awaken", section: "pair", values: [1, 0], value: pair => Number(pair.awakening), label: yesNo },
    { id: "region", section: "origin", values: [...range(1, 9), 20], value: pair => pair.region, label: region => jData.lsd.teamSkillTag[20020000 + region] },
    {
        id: "origin", section: "origin", value: pair => pair.origin, label: origin => t(`origin_${origin}`),
        values: ["general", "variety", "poke", "master", "ex", "exmaster", "arc", "season", "costume", "mix", "gym",
            "story", "legendary", "event", "academy", "lodge", "bp", "training"],
    },
];

export const countSelected = selected => Object.values(selected).reduce((sum, values) => sum + values.size, 0);

export const matchesFilters = (selected, pair, state) => GROUPS.every(group => {
    const values = selected[group.id];
    if (!values?.size) return true;
    return (!group.owned || Boolean(state)) && values.has(group.value(pair, state));
});

/* Tris. L'ordre de départ (du plus récent au plus ancien) départage les égalités ; les duos non possédés vont à la fin. */
const byState = key => (a, b) => (b.state?.[key] ?? -1) - (a.state?.[key] ?? -1);
export const SORTS = {
    newest: () => 0,
    oldest: (a, b) => a.pair.release - b.pair.release,
    name: (a, b) => a.pair.name.localeCompare(b.pair.name),
    move: byState("move"),
    level: byState("level"),
};

/* Panneau repliable. onchange : appelé après chaque choix. open et ontoggle : ouvert ou non. sections : groupes proposés. */
export function filterPanel(selected, onchange, { open, ontoggle, sections = ["state", "pair", "origin"] }) {
    const count = h("span", { class: "g-filter-count" });
    const reset = button(t("filters_reset"), () => {
        for (const id of Object.keys(selected)) delete selected[id];
        panel.querySelectorAll("[aria-pressed=true]").forEach(option => option.setAttribute("aria-pressed", "false"));
        changed();
    });
    const update = () => {
        const total = countSelected(selected);
        count.textContent = total ? ` (${total})` : "";
        reset.disabled = total === 0;
    };
    const changed = () => { update(); onchange(); };

    const option = (group, value) => {
        const name = group.label(value), image = group.image?.(value);
        return h("button", {
            type: "button", class: `g-choice${image ? " g-choice-icon" : ""}`, title: image ? name : null, "aria-label": image ? name : null,
            "aria-pressed": String(Boolean(selected[group.id]?.has(value))), "data-key": `filter-${group.id}-${value}`,
            onclick: event => {
                const values = selected[group.id] ??= new Set();
                if (!values.delete(value)) values.add(value);
                event.currentTarget.setAttribute("aria-pressed", String(values.has(value)));
                changed();
            },
        }, image ? h("img", { src: image, alt: "", loading: "lazy", height: 26 }) : name);
    };

    const panel = h("details", { class: "g-panel g-filter-panel", open, ontoggle: event => ontoggle(event.currentTarget.open) },
        h("summary", {}, t("filters"), count),
        sections.map(section => h("section", {},
            h("h3", {}, t(`filters_${section}`)),
            GROUPS.filter(group => group.section === section).map(group => h("fieldset", {},
                h("legend", {}, t(`filter_${group.id}`)),
                h("div", { class: "g-choices" }, group.values.map(value => option(group, value))))))),
        h("div", { class: "g-actions" }, reset));
    update();
    return panel;
}
