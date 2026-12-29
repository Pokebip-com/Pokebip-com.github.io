#!/usr/bin/env node
/*
 * Generates lighter, derived copies of some data files for the website.
 *
 *   node masters/tools/build-slim-data.js
 *
 * Reads masters/data/proto/*.json (never modified) and writes masters/data-slim/:
 *   - move-and-passive-skill-digit.json
 *       MoveAndPassiveSkillDigit reduced to what getParamArray() uses:
 *       { "<id>": [value or null, ...] } (25 values, trailing nulls removed).
 *   - ability-panel/<trainerId>.json
 *       The AbilityPanel rows of one sync pair, unchanged and in their original order.
 *       One file per trainer of Trainer.json (empty list when the pair has no panel).
 *   - ability-panel-summary.json
 *       [[trainerId, scheduleId, count], ...] in order of first appearance in AbilityPanel,
 *       used by the "extended grids" list of the sync pair page.
 *   - programme/<Proto>.json, gems/<Proto>.json
 *       The proto files of the schedule page and of the gems count page, with only the fields its scripts use
 *       (and only the referenced rows of ItemSet). See PAGES below.
 *   - item-names.json
 *       What getItemName() needs to build the names that are not directly in the lsd files (see step 5).
 *   - guild/pairs.json
 *       The list of the sync pairs used by the guild page (see step 6).
 *   - abbr/<lang>.json
 *       Abbreviated names of the sync grid tiles, from masters/tools/abbr/<lang>.json (see build-abbr.js).
 *
 * Run by the pre-commit hook (.githooks/pre-commit) and by the GitHub workflow
 * .github/workflows/build-slim-data.yml when the data or the page scripts change.
 * Must be run again after any change of the scripts listed in PAGES.
 * No dependency: Node.js only. Output is deterministic (same input -> same files).
 */
const fs = require("fs");
const path = require("path");

const MASTERS_DIR = path.resolve(__dirname, "..");
const PROTO_DIR = path.join(MASTERS_DIR, "data", "proto");
const OUT_DIR = path.join(MASTERS_DIR, "data-slim");
const PANEL_DIR = path.join(OUT_DIR, "ability-panel");
const DIGIT_PAIRS = 25; // getParamArray() reads param1..param49 by pairs (type, value)

function readEntries(name) {
    return JSON.parse(fs.readFileSync(path.join(PROTO_DIR, `${name}.json`), "utf8")).entries;
}

let written = 0, unchanged = 0;
function writeJson(file, data) {
    const content = JSON.stringify(data);
    if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === content) {
        unchanged++;
        return;
    }
    fs.writeFileSync(file, content);
    written++;
}

function checkId(id, what) {
    if (typeof id !== "string" || !/^[\w-]+$/.test(id)) {
        throw new Error(`Unexpected ${what} id: ${JSON.stringify(id)}`);
    }
}

fs.mkdirSync(PANEL_DIR, { recursive: true });

// 1. MoveAndPassiveSkillDigit -> { id: paramArray }
const digits = {};
for (const row of readEntries("MoveAndPassiveSkillDigit")) {
    const id = String(row.id);
    if (Object.prototype.hasOwnProperty.call(digits, id)) continue; // keep the first row, like Array.find
    const params = [];
    for (let i = 1; i < DIGIT_PAIRS * 2; i += 2) {
        params.push(parseInt(row[`param${i}`]) >= 0 ? row[`param${i + 1}`] : null);
    }
    while (params.length && params[params.length - 1] === null) params.pop();
    digits[id] = params;
}
writeJson(path.join(OUT_DIR, "move-and-passive-skill-digit.json"), digits);

// 2. AbilityPanel -> one file per trainer + summary
const panelsByTrainer = new Map();
for (const trainer of readEntries("Trainer")) {
    checkId(trainer.trainerId, "trainer");
    panelsByTrainer.set(trainer.trainerId, []);
}

const summary = [];
const summaryIndex = new Map();
for (const panel of readEntries("AbilityPanel")) {
    checkId(panel.trainerId, "trainer");
    if (!panelsByTrainer.has(panel.trainerId)) panelsByTrainer.set(panel.trainerId, []);
    panelsByTrainer.get(panel.trainerId).push(panel);

    const key = `${panel.trainerId}\u0000${panel.scheduleId}`;
    if (summaryIndex.has(key)) summary[summaryIndex.get(key)][2]++;
    else summaryIndex.set(key, summary.push([panel.trainerId, panel.scheduleId, 1]) - 1);
}

for (const [trainerId, panels] of panelsByTrainer) {
    writeJson(path.join(PANEL_DIR, `${trainerId}.json`), { entries: panels });
}
writeJson(path.join(OUT_DIR, "ability-panel-summary.json"), { entries: summary });

// Remove files of trainers that no longer exist
let removed = 0;
for (const file of fs.readdirSync(PANEL_DIR)) {
    if (file.endsWith(".json") && !panelsByTrainer.has(file.slice(0, -5))) {
        fs.unlinkSync(path.join(PANEL_DIR, file));
        removed++;
    }
}

// 3. Page-specific copies of the proto files: data-slim/<page>/<Proto>.json
//    - files: every proto the page scripts preload (preloadProto("...") calls);
//    - fields: only the fields whose name appears in the page scripts, plus the fields
//      starting with a prefix used to build field names (`item${i}`, "item" + i);
//    - rows: all of them, except for the tables listed in rowFilters.
//    The page falls back on data/proto/ if one of these files is missing.
const JS_DIR = path.join(MASTERS_DIR, "js");
const PAGES = {
    programme: {
        scripts: ["header.js", "utils.js", "schedule.js"],
        rowFilters: {
            // schedule.js only reads the item sets referenced by these columns
            ItemSet: {
                key: "itemSetId",
                referencedBy: [
                    ["ScoutEp", "itemSetId"],
                    ["ShopPurchasableItem", "itemSetId1"],
                    ["TrainerRarityupBonus", "itemSetId"],
                    ["LoginBonusReward", "itemSetId"],
                    ["LoginBonusMonthlyReward", "itemSetId"],
                ],
            },
        },
    },
    gems: {
        scripts: ["header.js", "utils.js", "gems-count.js"],
        rowFilters: {
            // gems-count.js only reads the item sets referenced by these columns
            // (getGemsCountFromItemSet), Mission.itemSetIds being a list
            ItemSet: {
                key: "itemSetId",
                referencedBy: [
                    ["LoginBonusReward", "itemSetId"],
                    ["LoginBonusMonthlyReward", "itemSetId"],
                    ["Mission", "itemSetIds"],
                    ["BingoMissionReward", "itemSetId"],
                    ["MissionGroup", "itemSetId"],
                    ["QuestReward", "itemSetId"],
                ],
            },
        },
    },
};

for (const [page, config] of Object.entries(PAGES)) {
    const pageDir = path.join(OUT_DIR, page);
    fs.mkdirSync(pageDir, { recursive: true });

    const source = config.scripts.map(f => fs.readFileSync(path.join(JS_DIR, f), "utf8")).join("\n");
    const names = new Set(source.match(/[A-Za-z_$][\w$]*/g));
    const prefixes = new Set([
        ...[...source.matchAll(/`([A-Za-z_]\w*)\$\{/g)].map(m => m[1]),
        ...[...source.matchAll(/["']([A-Za-z_]\w*)["']\s*\+/g)].map(m => m[1]),
    ]);
    const keepField = field => names.has(field) || [...prefixes].some(p => field.startsWith(p));
    const protos = [...new Set([...source.matchAll(/preloadProto\(\s*["'`](\w+)["'`]/g)].map(m => m[1]))].sort();

    let before = 0, after = 0;
    for (const proto of protos) {
        const file = path.join(PROTO_DIR, `${proto}.json`);
        if (!fs.existsSync(file)) continue;
        const raw = fs.readFileSync(file, "utf8");
        let rows = JSON.parse(raw).entries;

        const filter = config.rowFilters[proto];
        if (filter) {
            const referenced = new Set();
            for (const [table, column] of filter.referencedBy) {
                for (const row of readEntries(table)) {
                    const value = row[column];
                    if (Array.isArray(value)) value.forEach(v => referenced.add(v));
                    else referenced.add(value);
                }
            }
            rows = rows.filter(row => referenced.has(row[filter.key]));
        }

        rows = rows.map(row => Object.fromEntries(Object.entries(row).filter(([field]) => keepField(field))));
        const output = path.join(pageDir, `${proto}.json`);
        writeJson(output, { entries: rows });
        before += raw.length;
        after += fs.statSync(output).size;
    }

    for (const file of fs.readdirSync(pageDir)) {
        if (file.endsWith(".json") && !protos.includes(file.slice(0, -5))) {
            fs.unlinkSync(path.join(pageDir, file));
            removed++;
        }
    }
    console.log(`data-slim/${page}: ${protos.length} proto files, ${(before / 1048576).toFixed(1)} MB -> ${(after / 1048576).toFixed(1)} MB.`);
}

// 4. Abbreviated tile names of the sync grids: data-slim/abbr/<lang>.json
//    Built from the sources masters/tools/abbr/<lang>.json (see build-abbr.js), with only the
//    entries whose full name is still the current one. Uses move-and-passive-skill-digit.json (step 1).
const abbr = require("./build-abbr.js");
const ABBR_DIR = path.join(OUT_DIR, "abbr");
fs.mkdirSync(ABBR_DIR, { recursive: true });
const abbrLeft = [];
for (const lang of abbr.LANGS) {
    writeJson(path.join(ABBR_DIR, `${lang}.json`), abbr.servedData(lang));
    const left = abbr.check(lang, false);
    const count = left.todo.length + left.missingStat.length + left.missingTemplate.length;
    if (count > 0) abbrLeft.push(`${lang} ${count}`);
}
for (const file of fs.readdirSync(ABBR_DIR)) {
    if (file.endsWith(".json") && !abbr.LANGS.includes(file.slice(0, -5))) {
        fs.unlinkSync(path.join(ABBR_DIR, file));
        removed++;
    }
}
if (abbrLeft.length) {
    console.log(`data-slim/abbr: abbreviations to write or to review (${abbrLeft.join(", ")}). ` +
        "Run: node masters/tools/build-abbr.js check");
}

// 5. References used by getItemName() (utils.js), by item sub-category: item-names.json
//    Avoids loading several MB of proto files for a few fields. Format of each value: see getItemName().
const refs = (proto, key, value) => Object.fromEntries(readEntries(proto).map(row => [row[key], value(row)]));
// Items of OtherItem sharing the name of another one (field u6)
const sharedNames = prefix => Object.fromEntries(readEntries("OtherItem")
    .filter(row => row.u6 && row.otherItemNameId.startsWith(prefix)).map(row => [row.otherItemNameId, row.u6]));
const towerNames = new Map(readEntries("PassioTower").map(row => [row.towerId, row.passioTowerNameId]));
writeJson(path.join(OUT_DIR, "item-names.json"), {
    // Floors of the Pasio Towers: [tower name, floor]
    3: refs("PassioTowerQuest", "storyQuestId", row => [towerNames.get(row.towerId), row.floor]),
    // Number of gems
    42: refs("ChequeManagementItem", "itemId", row => row.u3),
    // [trainer, Pokémon before, Pokémon after]
    61: refs("MonsterEvolution", "evolutionId", row => [row.trainerId, row.monsterIdCurrent, row.monsterIdNext]),
    // Names in battle_rally_item_name and other_item_name
    76: refs("BattleRallyItem", "itemId", row => row.name),
    77: refs("BattleRallyTicketItem", "itemId", row => row.name),
    // Stars of the egg
    85: refs("EggItem", "itemId", row => row.rarity),
    // [type of photo, trainer], and photo that is customized
    132: refs("SalonPhotoItem", "salonPhotoItemId", row => [row.photoType, row.trainerId]),
    133: refs("SalonPhotoCustomItem", "id", row => row.salonPhotoItemId),
    // Number of the artwork
    151: refs("SalonMemorialArtItem", "SalonMemorialArtItemId", row => row.NumberID),
    // Trainer of the plushie
    153: Object.fromEntries(readEntries("SalonGoodsItem").filter(row => row.trainerId !== "-1").map(row => [row.itemId, row.trainerId])),
    // [text, trainer, edition of the ranking]: the honorItemId of a ranking title counts down from 99 (x99xxxx: 1st edition)
    160: refs("HonorItem", "itemId", row => [row.text, row.trainerId, 100 - Math.floor(row.honorItemId / 10000) % 100]),
    // [type of decoration, number]
    170: refs("PhotoMakerDecorationItem", "itemId", row => [row.decorationType, row.decorationId]),
    // [name, trainer]
    190: Object.fromEntries(readEntries("GymStampItem").filter(row => row.gymStampItemName !== "-1")
        .map(row => [row.gymStampItemId, [row.gymStampItemName, row.trainerId]])),
    // Id of the item having the same name
    193: sharedNames("193"),
    250: sharedNames("25"),
});

// 6. Sync pairs of the guild page (js/guild/): guild/pairs.json
//    One row per sync pair, without the eggs and the other forms of the player's Alcremie:
//    [trainerId, icon, type, role, EX role (-1: none), superawakening (0/1), lowest rarity,
//     6★ EX date (-1: none), EX role date (-1: none), weakness, release date,
//     trainer name id, alternative trainer name id, Pokémon name id, Pokémon form id]
//    Dates are timestamps in seconds, 0 when the content has always been available.
const EGG_SCOUT_METHOD = 3;
const ALCREMIE_OTHER_FORMS = ["18000020871", "18000020881", "18000020891", "18000020901", "18000020911", "18000020921"];
const indexBy = (proto, key) => new Map(readEntries(proto).map(row => [String(row[key]), row]));
const trainerBases = indexBy("TrainerBase", "id"), monsters = indexBy("Monster", "monsterId");
const monsterBases = indexBy("MonsterBase", "monsterBaseId"), schedules = indexBy("Schedule", "scheduleId");
const exRoles = indexBy("TrainerExRole", "trainerId"), superawakenings = indexBy("TrainerSpecialAwaking", "trainerId");
const startDate = scheduleId => {
    if (!scheduleId || scheduleId.startsWith("NEVER")) return -1;
    return parseInt(schedules.get(scheduleId)?.startDate) || 0;
};

const guildPairs = [];
for (const trainer of readEntries("Trainer")) {
    const release = startDate(trainer.scheduleId);
    if (release === -1 || trainer.scoutMethod === EGG_SCOUT_METHOD || ALCREMIE_OTHER_FORMS.includes(trainer.trainerId)) continue;

    const tb = trainerBases.get(String(trainer.trainerBaseId));
    const mb = monsterBases.get(String(monsters.get(trainer.monsterId).monsterBaseId));
    const exRole = exRoles.get(trainer.trainerId);
    // Same name as getUID() in utils.js
    const icon = `${tb.actorId === "hero" ? "8000_00" : tb.actorId.substring(2, 9)}-` +
        `${String(mb.dexNumber).padStart(4, "0")}_${String(mb.actorVariant).padStart(2, "0")}${mb.isShiny ? "s" : ""}`;

    guildPairs.push([
        trainer.trainerId, icon, trainer.type, trainer.role, exRole ? exRole.role : -1,
        superawakenings.has(trainer.trainerId) ? 1 : 0, trainer.rarity,
        startDate(trainer.exScheduleId), exRole ? startDate(exRole.scheduleId) : -1, trainer.weakness, release,
        tb.trainerNameId, tb.altTrainerNameId, mb.monsterNameId, mb.formId || 0,
    ]);
}
const GUILD_DIR = path.join(OUT_DIR, "guild");
fs.mkdirSync(GUILD_DIR, { recursive: true });
writeJson(path.join(GUILD_DIR, "pairs.json"), { entries: guildPairs });
console.log(`data-slim/guild: ${guildPairs.length} sync pairs.`);

console.log(`data-slim: ${written} file(s) written, ${unchanged} unchanged, ${removed} removed ` +
    `(${Object.keys(digits).length} digit ids, ${panelsByTrainer.size} sync pairs).`);
