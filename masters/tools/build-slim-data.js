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
//     trainer name id, alternative trainer name id, Pokémon name id, Pokémon form id,
//     region (last two digits of its team skill tag), origin (how to get the pair, see originOf)]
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
        regionOf(trainer), originOf(trainer),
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
