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

// Values that are set. The meaning of most columns is unknown: they have the names of the data file
function getExtraValues(id) {
    return Object.entries(passiveExtras.get(id))
        .filter(([key, value]) => key !== "passiveId" && value && value !== -1 && value.length !== 0)
        .map(([key, value]) => {
            if(value === true) return key;

            const typeName = key === "type" ? jData.lsd.motifTypeName[value] : null;
            return `${key} = ${Array.isArray(value) ? value.join(", ") : value}${typeName ? ` (${typeName})` : ""}`;
        });
}
