/*
 * Page Passives Extra List: passive skills with a row in PassiveSkillExtra, and the values of this row
 * (used by passives-list.js).
 */

let passiveExtras;

function preloadExtraList() {
    jsonCache.preloadProto("PassiveSkillExtra");
    jsonCache.preloadLsd("motif_type_name");
}

function getExtraIds() {
    passiveExtras = new Map(jData.proto.passiveSkillExtra.map(extra => [String(extra.passiveId), extra]));
    return [...passiveExtras.keys()];
}

/*
 * Values that are set, with the column names of the data file. What the data of 12/2026 suggests:
 * - type: type given to the Normal-type moves (used by passiveSkillConvertsNormalMoveToType);
 * - moveOverrideParams: change of the move gauge cost and power (used by sync-pairs.js);
 * - u2: the 480 passives of the skill gears (SkillDeckItemEffect), and battle rules (6000....);
 * - u3: mostly effects limited to once per battle, and type or gauge changes. Some limited effects do not have it;
 * - u5: unknown, 12 passives of opponents (513....., 517.....);
 * - u7: effects that grow with the number of allies of a theme, except the passives of Arceus;
 * - u8: sum of flags. 1: made of several passives (same list as PassiveSkillChild), 2: Arceus (2901...., 2902....),
 *   4: superawakening, 16: master passives (2803...., 2804....), 32: "Rush" of a region (2903....), 64: battle rules (6000....) and
 *   passives of opponents (513.....).
 */
function getExtraValues(id) {
    return Object.entries(passiveExtras.get(id))
        .filter(([key, value]) => key !== "passiveId" && value && value !== -1 && value.length !== 0)
        .map(([key, value]) => {
            if(value === true) return key;

            const typeName = key === "type" ? jData.lsd.motifTypeName[value] : null;
            return `${key} = ${Array.isArray(value) ? value.join(", ") : value}${typeName ? ` (${typeName})` : ""}`;
        });
}

function matchesValueFilter(passive) {
    const { value } = document.getElementById("valueSelect");
    return !value || passive.extra.includes(value);
}

// List of the values, with the number of passive skills for each one
function initValueFilter(passives, onChange) {
    const counts = new Map();
    passives.flatMap(passive => passive.extra).forEach(value => counts.set(value, (counts.get(value) ?? 0) + 1));

    const valueSelect = document.getElementById("valueSelect");
    valueSelect.ariaLabel = jData.locale.passivesList.values;
    valueSelect.appendChild(new Option(jData.locale.passivesList.all_values, ""));
    [...counts.entries()]
        .sort(([a], [b]) => a.localeCompare(b, lng, { numeric: true }))
        .forEach(([value, count]) => valueSelect.appendChild(new Option(`${value} – ${count.toLocaleString(lng)}`, value)));

    const urlValue = new URL(window.location).searchParams.get("value");
    if(counts.has(urlValue)) valueSelect.value = urlValue;

    valueSelect.addEventListener("change", () => {
        const url = new URL(window.location);
        if(valueSelect.value) url.searchParams.set("value", valueSelect.value);
        else url.searchParams.delete("value");
        window.history.replaceState(null, "", url.toString());

        onChange();
    });
}
