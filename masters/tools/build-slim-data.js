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
 *   - programme/<Proto>.json, skill-gears/<Proto>.json, lucky-skills/<Proto>.json, superawakening/<Proto>.json, gems/<Proto>.json
 *       The proto files of the schedule, skill gears, lucky skills, superawakening and gems count pages, with only the fields its scripts use
 *       (and only the referenced rows of ItemSet). See PAGES below.
 *   - item-names.json
 *       What getItemName() needs to build the names that are not directly in the lsd files (see step 5).
 *   - guild/pairs.json
 *       The list of the sync pairs used by the guild page (see step 6).
 *   - guild/gvg.json
 *       The GvG used by the guild page: dates, tickets, bosses, HP and rules of each round (see step 7).
 *   - guild/resources.json
 *       The items of the resources tab of the guild page, with their names (see step 8).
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
        // Columns without a known name (u2, u4...) exist in many protos: kept only where they are read
        unnamedFields: { TicketScout: ["u2", "u4"] },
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
    "lucky-skills": {
        scripts: ["header.js", "utils.js", "moves-passive-skills.js", "lucky-skills.js"],
        rowFilters: {
            // lucky-skills.js only looks for the item sets given by the progress events
            ItemSet: {
                key: "itemSetId",
                referencedBy: [["ProgressEventRewardGroup", "itemSetId"]],
            },
        },
    },
    "superawakening": {
        scripts: ["header.js", "utils.js", "moves-passive-skills.js", "superawakening.js"],
        rowFilters: {},
    },
    "skill-gears": {
        scripts: ["header.js", "utils.js", "moves-passive-skills.js", "skill-gears.js"],
        rowFilters: {
            // skill-gears.js only looks for the item sets given by the progress events
            ItemSet: {
                key: "itemSetId",
                referencedBy: [["ProgressEventRewardGroup", "itemSetId"]],
            },
        },
    },
    bingo: {
        scripts: ["header.js", "utils.js", "mission-texts.js", "bingo.js"],
        rowFilters: {
            // bingo.js only looks for the missions of the cards, and for the item sets given as rewards
            Mission: {
                key: "missionId",
                referencedBy: [["BingoMissionCard", "missionId"]],
            },
            ItemSet: {
                key: "itemSetId",
                referencedBy: [
                    ["Mission", "itemSetIds"],
                    ["BingoMissionReward", "itemSetId"],
                ],
            },
        },
    },
    "item-exchange": {
        scripts: ["header.js", "utils.js", "item-exchange.js"],
        // Picture of the clothes (see getItemImageInfo)
        unnamedFields: { HeroCustomizeItem: ["u2"] },
        rowFilters: {
            // item-exchange.js only looks for the item sets given as a price
            ItemSet: {
                key: "itemSetId",
                referencedBy: [["ItemExchange", "itemSetId"]],
            },
        },
    },
    lodge: {
        scripts: ["header.js", "utils.js", "lodge.js"],
        rowFilters: {
            // lodge.js only looks for the dates of the areas
            Schedule: {
                key: "scheduleId",
                referencedBy: [["SalonInteractSpot", "scheduleId"]],
            },
        },
    },
    missions: {
        scripts: ["header.js", "utils.js", "skill-lists.js", "mission-texts.js", "missions.js"],
        // Picture of the clothes (see getItemImageInfo)
        unnamedFields: { HeroCustomizeItem: ["u2"] },
        rowFilters: {
            // missions.js only looks for the item sets given as rewards
            ItemSet: {
                key: "itemSetId",
                referencedBy: [
                    ["Mission", "itemSetIds"],
                    ["MissionGroup", "itemSetId"],
                ],
            },
        },
    },
    "tower-rewards": {
        scripts: ["header.js", "utils.js", "tower-rewards.js"],
        rowFilters: {
            // tower-rewards.js only looks for the start dates of the rewards
            Schedule: {
                key: "scheduleId",
                referencedBy: [["PassioTowerRandomBox", "scheduleId"]],
            },
        },
    },
    "progress-events": {
        scripts: ["header.js", "utils.js", "progress-events.js"],
        // Main rewards of an event (isGrandPrix)
        unnamedFields: { ProgressEventRewardGroup: ["u1"] },
        rowFilters: {
            // progress-events.js only looks for the item sets given by the progress events
            ItemSet: {
                key: "itemSetId",
                referencedBy: [["ProgressEventRewardGroup", "itemSetId"]],
            },
        },
    },
    gems: {
        scripts: ["header.js", "utils.js", "gems-count.js"],
        // Group of ranks of a season (GymSeason.u3 = GymRank.u1), and item set of the group log-in bonus
        unnamedFields: { GymLoginBonusReward: ["u4"], GymRank: ["u1"], GymSeason: ["u3"] },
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
                    ["GymRank", "itemSetId"],
                    ["GymLoginBonusReward", "u4"],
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
    const keepField = (proto, field) => /^u\d+$/.test(field)
        ? Boolean(config.unnamedFields?.[proto]?.includes(field))
        : names.has(field) || [...prefixes].some(p => field.startsWith(p));
    const protos = [...new Set([...source.matchAll(/preloadProto\(\s*["'`](\w+)["'`]/g)].map(m => m[1]))].sort();

    let before = 0, after = 0;
    for (const proto of protos) {
        const file = path.join(PROTO_DIR, `${proto}.json`);
        if (!fs.existsSync(file)) continue;
        const raw = fs.readFileSync(file, "utf8");
        let rows = JSON.parse(raw).entries;

        const filter = config.rowFilters[proto];
        if (filter) {
            const referenced = new Set(); // as text: the same id can be a number in a table and a text in another
            for (const [table, column] of filter.referencedBy) {
                for (const row of readEntries(table)) {
                    const value = row[column];
                    if (Array.isArray(value)) value.forEach(v => referenced.add(String(v)));
                    else referenced.add(String(value));
                }
            }
            rows = rows.filter(row => referenced.has(String(row[filter.key])));
        }

        rows = rows.map(row => Object.fromEntries(Object.entries(row).filter(([field]) => keepField(proto, field))));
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
//     trainer name id, alternative trainer name id, Pokémon name id, Pokémon form id,
//     region (last two digits of its team skill tag), origin (how to get the pair, see originOf),
//     battle effects (codes, see effectsOf), trainer themes (team skill tags)]
//    Dates are timestamps in seconds, 0 when the content has always been available.
const EGG_SCOUT_METHOD = 3;
const ALCREMIE_OTHER_FORMS = ["18000020871", "18000020881", "18000020891", "18000020901", "18000020911", "18000020921"];
const GIVEN_TWICE = "18000020981"; // the game gave two copies of this Alcremie: the second one is "<trainerId>-2"
const indexBy = (proto, key) => new Map(readEntries(proto).map(row => [String(row[key]), row]));
const trainerBases = indexBy("TrainerBase", "id"), monsters = indexBy("Monster", "monsterId");
const monsterBases = indexBy("MonsterBase", "monsterBaseId"), schedules = indexBy("Schedule", "scheduleId");
const exRoles = indexBy("TrainerExRole", "trainerId"), superawakenings = indexBy("TrainerSpecialAwaking", "trainerId");
const startDate = scheduleId => {
    if (!scheduleId || scheduleId.startsWith("NEVER")) return -1;
    return parseInt(schedules.get(scheduleId)?.startDate) || 0;
};

const REGION_TAG = 20020000;
const skillRegions = new Map(); // a team skill has several rows, one of them holds its tag
for (const { teamSkillId, teamSkillPropValue } of readEntries("TeamSkill")) {
    const region = teamSkillPropValue - REGION_TAG;
    if (region > 0 && region < 100) skillRegions.set(String(teamSkillId), region);
}
const regionOf = trainer => [1, 2, 3, 4, 5].map(i => skillRegions.get(String(trainer[`teamSkill${i}Id`]))).find(Boolean) || 0;

// Origin of a sync pair. Scouts: field exclusivity, and first passive skill for the master pairs.
// Other pairs: what they are exchanged for, or the table that gives them; "event" when nothing else fits.
const itemSets = indexBy("ItemSet", "itemSetId");
const CURRENCIES = { 1360001: "lodge", 750000000598: "training", 450000000052: "bp", 450000000053: "bp" };
const exchangeOrigins = new Map();
for (const exchange of readEntries("ItemExchange")) {
    const origin = CURRENCIES[itemSets.get(String(exchange.itemSetId))?.item1];
    if (origin) exchangeOrigins.set(String(exchange.itemId), origin);
}
for (const reward of readEntries("BattlePointMonthlyChallengeRewardSet")) {
    const item = itemSets.get(String(reward.itemSetId))?.item1;
    if (item && !exchangeOrigins.has(String(item))) exchangeOrigins.set(String(item), "bp");
}
const legendaryPairs = new Set(readEntries("MonsterEnhancement").map(row => String(row.trainerId)));
const storyPairs = new Set(readEntries("PotentialItem").map(row => String(row.trainerId)));
["10137000000", "10118510000"].forEach(id => storyPairs.delete(id)); // Professor Oak, Lillie (Anniversary 2024): events
const SCOUTS = { 1: "general", 3: "season", 4: "costume", 5: "variety", 6: "mix" };
const originOf = trainer => {
    const id = trainer.trainerId, passive = String(trainer.passive1Id);
    if (trainer.scoutMethod === 4) return "gym";
    if (trainer.scoutMethod === 5) return "academy";
    if (trainer.scoutMethod === 1) {
        if (SCOUTS[trainer.exclusivity]) return SCOUTS[trainer.exclusivity];
        if (String(trainer.exclusivity) === "7") return passive.startsWith("2804") ? "exmaster" : "ex";
        return trainer.role === 6 ? "arc" : /^280[12]/.test(passive) ? "master" : "poke";
    }
    if (legendaryPairs.has(id)) return "legendary";
    return exchangeOrigins.get(id) || (storyPairs.has(id) ? "story" : "event");
};

// Trainer themes (tags of the team skills), without the types and the regions, which have their own filters.
const skillThemes = new Map();
for (const { teamSkillId, teamSkillPropNum, teamSkillPropValue } of readEntries("TeamSkill")) {
    if (teamSkillPropNum === 1 && teamSkillPropValue >= 20030000 && teamSkillPropValue < 30000000)
        skillThemes.set(String(teamSkillId), teamSkillPropValue);
}
const themesOf = trainer => [...new Set([1, 2, 3, 4, 5].map(i => skillThemes.get(String(trainer[`teamSkill${i}Id`]))).filter(Boolean))].sort((a, b) => a - b);

// Battle effects of a sync pair: moves, passive skills, superawakening and sync grid.
// Codes: those of the effect filters of the game (MoveEffectFilterButton.u5), plus:
//   510 to 539: EX weather, terrain and zones (keys of abnormal_state); 901 to 903: physical, special and defensive circles;
//   1000 + type: lowers the Rebuff of this type;
//   1100, 1200, 1300 + stat: raises a stat of the user, of an ally, of the whole team;
//   1400, 1500 + stat: lowers a stat of one opponent, of all opponents. Lowering its own stats does not count.
// The game gives the codes of the moves. It has none for the passive skills: they are read in the English descriptions,
// whose sentences are standardised.
const effectTexts = (() => {
    const lsd = {};
    for (const name of ["move_name", "move_description", "move_description_parts", "passive_skill_name", "passive_skill_name_parts",
        "passive_skill_description", "passive_skill_description_parts", "passive_skill_and_move_number", "tag_name_with_prepositions"])
        lsd[name.replace(/_(\w)/g, (_, c) => c.toUpperCase())] = JSON.parse(fs.readFileSync(path.join(MASTERS_DIR, "data", "lsd", `${name}_en.json`), "utf8"));
    const context = require("vm").createContext({ jData: { lsd, slim: { moveAndPassiveSkillDigit: digits }, proto: {} } });
    require("vm").runInContext(fs.readFileSync(path.join(MASTERS_DIR, "js", "moves-passive-skills.js"), "utf8"), context);
    const clean = (texts, id, describe) => texts[id] === undefined ? "" : describe(id).replace(/<[^>]+>|\n/g, " ").replace(/\s+/g, " ");
    return {
        move: id => clean(lsd.moveDescription, id, context.getMoveDescr),
        passive: id => clean(lsd.passiveSkillDescription, id, context.getPassiveSkillDescr),
    };
})();

const TYPE_NAMES = ["Normal", "Fire", "Water", "Electric", "Grass", "Ice", "Fighting", "Poison", "Ground", "Flying", "Psychic", "Bug",
    "Rock", "Ghost", "Dragon", "Dark", "Steel", "Fairy"];
const STATS = ["Attack", "Defense", "Sp\\. Atk", "Sp\\. Def", "Speed", "accuracy", "evasiveness", "critical-hit rate"];
const TERRAIN_CODES = { Electric: 604, Psychic: 605, Grassy: 650 };
const ZONE_CODES = { Normal: 614, Ice: 619, Fighting: 620, Poison: 621, Ground: 622, Flying: 623, Bug: 625, Rock: 626, Ghost: 627, Dragon: 628, Dark: 629, Steel: 630, Fairy: 631 };
const EX_CODES = { 600: 510, 601: 511, 604: 522, 650: 523, 605: 524 }; // normal field effect: EX one
Object.values(ZONE_CODES).forEach((code, i) => { EX_CODES[code] = i === 0 ? 525 : 527 + i; }); // Normal, then Ice to Fairy
const WEATHER_TEXTS = [[/\b(?:mak|turn)\w* the weather (EX )?sunny/i, 600], [/\bmak\w* the weather (EX )?rainy/i, 601], [/\bcaus\w* a hailstorm/i, 602], [/\bcaus\w* a sandstorm/i, 603]];
const CIRCLE_TEXTS = [["Physical", 901], ["Special", 902], ["Defensive", 903]];
const STATUS_TEXTS = [[/(?<!badly )poisoned/, 300], [/badly poisoned/, 301], [/paralyzed/, 302], [/asleep|to sleep/, 303], [/burned/, 304],
    [/frozen/, 305], [/flinch/, 400], [/confused/, 401], [/trapped/, 402]];
// syncMoveFieldEffect of the Field pairs: their sync move sets this weather, terrain (22 to 24) or zone (25 + type)
const SYNC_FIELD_CODES = { 10: 600, 11: 601, 12: 602, 13: 603, 22: 604, 23: 650, 24: 605 };
TYPE_NAMES.forEach((type, i) => { if (ZONE_CODES[type]) SYNC_FIELD_CODES[26 + i] = ZONE_CODES[type]; });

// Who gets the change of a stat: first digits of its code, or 0 when it does not count. target: Move.target
function statScope(raised, text, target = "") {
    if (raised) {
        if (/all allied|all allies/i.test(text)) return 1300;
        if (/the user\b|\bits |this sync pair/i.test(text)) return 1100;
        if (/\bally\b|allied sync pair/i.test(text)) return 1200;
        return { AllyAll: 1300, AllySingle: 1200, Self: 1100 }[target] || 0;
    }
    if (/all oppos|all opponents/i.test(text)) return 1500;
    if (/target|opponent|attacker/i.test(text)) return /^(?:Ally|Self)/.test(target) ? 0 : target === "OpponentAll" ? 1500 : 1400;
    return 0;
}

// Effects of a description. The conditions ("when the target is burned", "while the weather is sunny") are ignored.
function effectsOfText(text, target) {
    const codes = new Set();
    for (const sentence of text.split(/(?<=(?<!Sp)\.)\s|Condition: /)) {
        const main = sentence.replace(/^(?:when|while|if|whenever)\b[^:]*?,(?! (?:badly|paralyzed|confused|or|and)\b)/i, "").replace(/\b(?:when|while|if|whenever|the more|each time)\b[^:]*/i, "");
        for (const [regexp, code] of WEATHER_TEXTS) {
            const found = regexp.exec(main);
            if (found) codes.add(found[1] ? EX_CODES[code] : code);
        }
        const field = /turn\w* the field of play’s (?:terrain|zone) into (?:an? )?(EX )?(\w+) (Terrain|Zone)/i.exec(main);
        if (field) {
            const code = (field[3] === "Terrain" ? TERRAIN_CODES : ZONE_CODES)[field[2]];
            codes.add(field[1] ? EX_CODES[code] : code);
        }
        for (const [kind, code] of CIRCLE_TEXTS) if (new RegExp(`appl\\w+ .*Circle \\(${kind}\\)`, "i").test(main)) codes.add(code);

        for (const [, verb, rest] of main.matchAll(/\b(rais(?:es?|ing)|lower(?:s|ing)?) ((?:(?!\b(?:rais(?:es?|ing)|lower(?:s|ing)?)\b).)*)/gi)) {
            if (/Rebuff/.test(rest) || /^(?:the chance|the rate|damage)/i.test(rest)) continue;
            const scope = statScope(/^r/i.test(verb), rest, target);
            if (scope) STATS.forEach((stat, i) => { if (new RegExp(`\\b${stat}`).test(rest)) codes.add(scope + i); });
        }

        const rebuff = /\blower\w* ([^.]*?)Type Rebuff(.*)/i.exec(sentence);
        if (rebuff) {
            const types = /following $/.test(rebuff[1]) ? rebuff[2] : /of that type/.test(rebuff[2])
                ? sentence.slice(0, rebuff.index) : rebuff[1];
            TYPE_NAMES.forEach((type, i) => { if (new RegExp(`\\b${type}\\b`).test(types)) codes.add(1001 + i); });
        }

        if (/\bleav\w+\b/i.test(main) || (/\b(?:inflict|mak|caus|put|appl)\w*\b.*\b(?:target|opponents?|opposing|attacker)/i.test(main) && !/target’s passive/.test(main))) {
            if (!/condition with the additional effects/.test(main))
                for (const [regexp, code] of STATUS_TEXTS) if (regexp.test(main)) codes.add(code);
        }
    }
    codes.delete(undefined);
    return codes;
}

const KEPT_CODES = new Set([...STATUS_TEXTS.map(([, code]) => code),
    ...WEATHER_TEXTS.map(([, code]) => code), ...Object.values(TERRAIN_CODES), ...Object.values(ZONE_CODES)]);
const moveCodes = new Map(readEntries("MoveEffectFilter").map(row => [String(row.moveEffectFilterId), row.u2]));
const moveTargets = new Map(readEntries("Move").map(row => [String(row.moveId), row.target]));
const passiveChildren = new Map(readEntries("PassiveSkillChild").map(row => [String(row.passiveSkillId), row.passiveSkillChildIds]));
const memo = compute => { const known = new Map(); return id => { id = String(id); if (!known.has(id)) known.set(id, compute(id)); return known.get(id); }; };
const moveEffects = memo(id => {
    // 10600 and more: sync move of a Field pair (or of a pair with the Field EX role), which sets a field effect
    const codes = (moveCodes.get(id) || []).map(code => code >= 10600 ? code - 10000 : code).filter(code => KEPT_CODES.has(code));
    const text = effectTexts.move(id);
    CIRCLE_TEXTS.forEach(([kind, code]) => { if (text.includes(`Circle (${kind}`)) codes.push(code); });
    const fromText = [...effectsOfText(text, moveTargets.get(id))].filter(code => code > 1000 || (code >= 510 && code < 600));
    return [...codes, ...fromText];
});
const passiveEffects = memo(id => [...effectsOfText(effectTexts.passive(id)), ...(passiveChildren.get(id) || []).flatMap(child => passiveEffects(child))]);

const groupBy = (proto, key) => Map.groupBy ? Map.groupBy(readEntries(proto), row => String(row[key]))
    : readEntries(proto).reduce((map, row) => map.set(String(row[key]), [...(map.get(String(row[key])) || []), row]), new Map());
const variationsOf = groupBy("MonsterVariation", "monsterId"), evolutionsOf = groupBy("MonsterEvolution", "trainerId");
const panelsOf = groupBy("AbilityPanel", "trainerId"), awakeningsOf = groupBy("TrainerSpecialAwaking", "trainerId");
const abilities = indexBy("Ability", "abilityId"), allMonsters = indexBy("Monster", "monsterId");
const valuesOf = (row, regexp) => Object.entries(row || {}).filter(([key, value]) => regexp.test(key) && Number(value) > 0).map(([, value]) => value);

function effectsOf(trainer) {
    const id = String(trainer.trainerId);
    const monsterIds = [trainer.monsterId, ...(evolutionsOf.get(id) || []).map(row => row.monsterIdNext)].map(String);
    const forms = monsterIds.flatMap(monsterId => variationsOf.get(monsterId) || []);
    const gridAbilities = (panelsOf.get(id) || []).map(panel => abilities.get(String(panel.abilityId))).filter(Boolean);
    const moves = [trainer, ...monsterIds.map(monsterId => allMonsters.get(monsterId)), ...forms]
        .flatMap(row => valuesOf(row, /^(?:move\w*|syncMove|terastalMove)Id$/));
    const passives = [trainer, ...forms].flatMap(row => valuesOf(row, /^passive\dId$/));
    gridAbilities.forEach(ability => {
        if (ability.type === 11) moves.push(ability.moveId);
        if ((ability.type === 7 || ability.type === 8) && ability.passiveId > 0) passives.push(ability.passiveId);
    });
    (awakeningsOf.get(id) || []).forEach(row => passives.push(row.passiveSkillId));
    const codes = new Set([...moves.flatMap(moveEffects), ...passives.flatMap(passiveEffects)]);
    const syncField = SYNC_FIELD_CODES[trainer.syncMoveFieldEffect];
    if (syncField) codes.add(syncField);
    // only the best version of a field effect counts (the game gives the same code to a move that sets the EX one)
    for (const [normal, ex] of Object.entries(EX_CODES)) if (codes.has(ex)) codes.delete(Number(normal));
    return [...codes].sort((a, b) => a - b);
}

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
        regionOf(trainer), originOf(trainer), effectsOf(trainer), themesOf(trainer),
    ]);
    if (trainer.trainerId === GIVEN_TWICE) guildPairs.push([`${GIVEN_TWICE}-2`, ...guildPairs.at(-1).slice(1)]);
}
const GUILD_DIR = path.join(OUT_DIR, "guild");
fs.mkdirSync(GUILD_DIR, { recursive: true });
writeJson(path.join(GUILD_DIR, "pairs.json"), { entries: guildPairs });
console.log(`data-slim/guild: ${guildPairs.length} sync pairs.`);

// 7. GvG of the guild page: guild/gvg.json
//    - gvgs: { num, start, end, startTickets, dailyTickets, maxTickets, points: [per round], bosses: [boss] };
//    - boss: { name: [trainer name id, alternative name id], type, rounds: [round], loop: [rules, ...] };
//    - round: [rules, center HP, sides HP, center weakness, sides weakness].
//    The last round is the repeated one: beyond it, the rules follow "loop", in turn.
//    - rules: { rule id: [short name (champion_battle_theme), description (champion_battle_rule)] }.
const bosses = indexBy("GvGBoss", "gvgBossId"), bossRounds = indexBy("GvGBossRound", "gvgBossRoundId");
const enemyOverwrites = indexBy("GvGEnemyOverwrite", "gvgEnemyOverwriteId");
const enemyParameters = indexBy("EnemyOverwriteParameter", "enemyOverwriteParameterId");
const themes = indexBy("BattleChampionTheme", "battleChampionThemeId"), championRules = indexBy("BattleChampionRule", "battleChampionRuleId");
const trainerBaseByActor = new Map();
for (const tb of trainerBases.values()) if (!trainerBaseByActor.has(tb.actorId)) trainerBaseByActor.set(tb.actorId, tb);

const themeRules = id => (themes.get(String(id))?.battleChampionRuleIds || []).filter(rule => rule !== 0);
const gvgRules = {};
const gvgs = readEntries("GvG").map(gvg => {
    const schedule = schedules.get(gvg.battleScheduleId);
    const points = readEntries("GvGRound").filter(round => String(round.gvgEventId) === String(gvg.gvgEventId))
        .sort((a, b) => a.roundNum - b.roundNum).map(round => round.pointsAwarded);
    return {
        num: gvg.gvgNum, start: parseInt(schedule.startDate), end: parseInt(schedule.endDate),
        startTickets: gvg.startTicketCount, dailyTickets: gvg.dailyGiftedTickets, maxTickets: gvg.maxTickets,
        points,
        bosses: gvg.gvgBossIds.map(bossId => {
            const boss = bosses.get(String(bossId)), tb = trainerBaseByActor.get(boss.actorId) || {};
            const loop = boss.repeatedRoundBattleChampionThemeIds.map(themeRules);
            // gvgBossRoundRepeatedId: a list, or a single id in older data
            const rounds = boss.gvgBossRoundIds.concat(boss.gvgBossRoundRepeatedId).map((roundId, i) => {
                const [center, side] = bossRounds.get(String(roundId)).gvgEnemyOverwriteIds.map(id => enemyOverwrites.get(String(id)));
                const hp = enemy => enemyParameters.get(String(enemy.enemyOverwriteParameterId)).hp;
                const rules = i < boss.gvgBossRoundIds.length ? themeRules(boss.roundsBattleChampionThemeIds[i]) : loop[0];
                return [rules, hp(center), hp(side), center.weakness, side.weakness];
            });
            rounds.concat(loop.map(rules => [rules])).forEach(([rules]) => rules.forEach(rule => { gvgRules[rule] = null; }));
            return { name: [tb.trainerNameId, tb.altTrainerNameId], type: parseInt(boss.type), rounds, loop };
        }),
    };
});
for (const rule of Object.keys(gvgRules)) {
    // The theme made of this single rule gives its short name (the most recent one)
    const theme = [...themes.values()].findLast(row => {
        const ids = row.battleChampionRuleIds.filter(id => id !== 0);
        return ids.length === 1 && String(ids[0]) === rule;
    });
    gvgRules[rule] = [theme?.championBattleThemeName || "", championRules.get(rule).championBattleRuleName];
}
writeJson(path.join(GUILD_DIR, "gvg.json"), { gvgs, rules: gvgRules });
console.log(`data-slim/guild: ${gvgs.length} GvG.`);

// 8. Resources of the guild page: guild/resources.json, [{ id, image, name: { lang: name } }]
//    The page shows them in this order.
//    Each item: [item id, image, lsd file of the name, id of the name].
const OTHER = "other_item_name", FEATHER = "skill_deck_item_skill_feather_item_name";
const candy = (item, image, nameId) => [item, image, "move_levelup_item_name", nameId];
const roleItems = (color, candyItem) => [ // candy, candy coin, role cake, role cake coin
    candyItem,
    [`58000000000${color}`, `i058_000${{ 1: 2, 2: 3, 3: 0, 4: 4, 5: 5 }[color]}_00`, OTHER, `58000000000${color}`],
    [`59000000000${color}`, `i059_000${color}_00`, "exrole_release_item_name", `59000000000${color}`],
    [`60000000000${color}`, `i060_000${color}_00`, OTHER, `60000000000${color}`],
];
const RESOURCES = [
    ["930000101000", "i093_001_01", FEATHER, "930000101000"],
    ["930000102000", "i093_001_07", FEATHER, "930000102000"],
    ["940000000001", "i094_001_01", "skill_deck_item_unchanged_pin_item_name", "940000000001"],
    ["19280100001", "i192_0010_00", OTHER, "19280100001"],
    ["18000000000000", "i180_00001_00", OTHER, "18000000000000"],
    candy("570000000002", "i057_0001_02", "3"),
    ["580000000000", "i058_0001_00", OTHER, "580000000000"],
    ...roleItems(1, candy("570000000005", "i057_0002_02", "6")),
    ...roleItems(2, candy("570000000008", "i057_0003_02", "9")),
    ...roleItems(3, candy("570000000011", "i057_0004_02", "12")),
    ...roleItems(4, candy("570000000045", "i057_0006_02", "45")),
    ...roleItems(5, candy("570000000055", "i057_0007_02", "55")),
    ["450000000064", "i045_0014_00", OTHER, "450000000064"],
    ["450000000063", "i045_0013_00", OTHER, "450000000063"],
];
const itemNameFiles = {};
const itemName = (file, lang, id) => {
    const lsdFile = path.join(MASTERS_DIR, "data", "lsd", `${file}_${lang}.json`);
    itemNameFiles[lsdFile] ??= JSON.parse(fs.readFileSync(lsdFile, "utf8"));
    const name = itemNameFiles[lsdFile][id];
    if (!name) throw new Error(`Resource name not found: ${file}_${lang}, ${id}`);
    return name.replace(/\s+/g, " ");
};
writeJson(path.join(GUILD_DIR, "resources.json"), {
    entries: RESOURCES.map(([id, image, file, nameId]) => ({
        id, image,
        name: Object.fromEntries(["de", "en", "es", "fr", "it", "ja", "ko", "zh-TW"].map(lang => [lang, itemName(file, lang, nameId)])),
    })),
});

console.log(`data-slim: ${written} file(s) written, ${unchanged} unchanged, ${removed} removed ` +
    `(${Object.keys(digits).length} digit ids, ${panelsByTrainer.size} sync pairs).`);
