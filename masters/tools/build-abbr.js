#!/usr/bin/env node
/*
 * Abbreviated names of the sync grid tiles (duo.html).
 *
 *   node masters/tools/build-abbr.js check [lang] [--out <file>] [--agent]
 *       Lists, per language, the entries to write or to review:
 *         - missing: full name longer than the limit and no abbreviation;
 *         - stale:   the full name changed since the abbreviation was written;
 *         - with --agent, also the entries written by the agent (origin "agent").
 *         - overflow: the name of a tile does not fit on the tile (5 lines at the fixed font size)
 *           and would end with "…": its abbreviation must be shorter (the tile text is shown).
 *       Stale or overflowing "manuel" entries are listed apart: they are never rewritten automatically.
 *       Exit code 0 when nothing is left to write, 1 otherwise.
 *
 *   node masters/tools/build-abbr.js seed <pomatools i18n folder>
 *       Imports the pomatools abbreviations (DATA.SKILLS.<family>.ABBR, DATA.MOVES.<id>.ABBR)
 *       when their NAME equals our current full name. Never overwrites an entry.
 *       Only with the agreement of the pomatools authors (see .claude/CLAUDE.md).
 *
 * Sources (edited by hand or by the agent): masters/tools/abbr/<lang>.json
 *   { "stat": {...}, "template": {...},
 *     "passive": { "<key>": { "name", "abbr", "origin" } },
 *     "move":    { "<moveId>": { "name", "abbr", "origin" } } }
 *
 * Passive keys: a passiveId has 8 digits, the last one is the rank. The key is the family
 * (Math.floor(passiveId / 10), 7 digits) and the name holds "{{value}}" in place of the rank.
 * When the ranks of a family do not share one name, each passiveId (8 digits) is its own key.
 *
 * A full name that fits the limit needs no entry: the page shows it as is. Limit: 30 characters
 * (15 for ja, ko, zh-TW), and 15 (8) for the passive skills of "move: passive" tiles, without {{value}}.
 * Buddy moves always get an entry: the base move, and the initials of the description around it
 * ("Almighty Skies Sacred Fire" -> "AS Sacred Fire"). A name with a word longer than 13 characters
 * (Latin scripts) also needs one: such a word forces a tiny font on the tile.
 * The full names are computed with the code of the website (masters/js/moves-passive-skills.js),
 * so they are exactly the ones the page shows.
 *
 * build-slim-data.js uses this module to write masters/data-slim/abbr/<lang>.json.
 * No dependency: Node.js only.
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const MASTERS_DIR = path.resolve(__dirname, "..");
const SRC_DIR = path.join(__dirname, "abbr");
const LANGS = ["de", "en", "es", "fr", "it", "ja", "ko", "zh-TW"];
const CJK = new Set(["ja", "ko", "zh-TW"]);
const VALUE = "{{value}}";

function limitOf(lang) {
    return CJK.has(lang) ? 15 : 30;
}

// Passive skills of "move: passive" tiles (Ability.type 8) share the tile with a move name: shorter limit.
function movePassiveLimitOf(lang) {
    return CJK.has(lang) ? 8 : 15;
}

// Limit of one entry of the sources ("passive" key: family or passiveId).
function entryLimit(lang, type, key) {
    // Buddy moves always get an abbreviation ("AS Sacred Fire"), whatever their length
    if (type === "move" && panelIds().buddyMoves.has(key)) return 0;
    if (type === "passive") {
        const family = key.length > 7 ? key.slice(0, -1) : key;
        if (panelIds().movePassiveFamilies.has(family)) return movePassiveLimitOf(lang);
    }
    return limitOf(lang);
}

// Length without {{value}}, counted in characters (not UTF-16 units).
function textLength(text) {
    return [...text.split(VALUE).join("")].length;
}

// A word longer than this (Latin scripts) forces a tiny font on the tile: the name needs an abbreviation.
const MAX_WORD = 13;

function longestWord(text) {
    return Math.max(0, ...text.split(VALUE).join("").split(/[\s\-\/]+/u).map(w => [...w].length));
}

// True when the text can be shown on a tile as is: short enough, and without a very long word.
function fits(lang, type, key, text) {
    if (textLength(text) > entryLimit(lang, type, key)) return false;
    return CJK.has(lang) || longestWord(text) <= MAX_WORD;
}

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, "utf8"));
}

const camel = s => s.replace(/_(\w)/g, (m, c) => c.toUpperCase());

let panelCache = null;
// Passive ids and move ids used by the sync grids.
// Like pomatools, a sync move tile shows a generic label ("template.sync") instead of the move name,
// and so does a trainer move tile ("template.trainer"). Only the sync moves (or trainer moves) of a grid
// that holds several of them keep their name (to tell them apart), so they are the only ones that need
// an abbreviation. The page applies the same rule.
function panelIds() {
    if (panelCache) return panelCache;
    const abilities = new Map(readJson(path.join(MASTERS_DIR, "data", "proto", "Ability.json")).entries
        .map(a => [a.abilityId, a]));
    const moves = new Map(readJson(path.join(MASTERS_DIR, "data", "proto", "Move.json")).entries
        .map(m => [String(m.moveId), m]));
    const passiveIds = new Set(), moveIds = new Set(), movePassiveFamilies = new Set(), buddyMoves = new Set();
    const genericByTrainer = { sync: new Map(), trainer: new Map() };
    for (const row of readJson(path.join(MASTERS_DIR, "data", "proto", "AbilityPanel.json")).entries) {
        const a = abilities.get(row.abilityId);
        if (!a) continue;
        if (a.passiveId && a.passiveId != 0) passiveIds.add(String(a.passiveId));
        if (a.type === 8 && a.passiveId) movePassiveFamilies.add(String(Math.floor(Number(a.passiveId) / 10)));
        if (!a.moveId || a.moveId == 0) continue;
        const moveId = String(a.moveId);
        const move = moves.get(moveId) || {};
        const kind = move.group === "Sync" ? "sync" : move.user === "Trainer" ? "trainer" : null;
        if (kind) {
            const byTrainer = genericByTrainer[kind];
            if (!byTrainer.has(row.trainerId)) byTrainer.set(row.trainerId, new Set());
            byTrainer.get(row.trainerId).add(moveId);
        } else {
            moveIds.add(moveId);
            if (move.group === "Buddy") buddyMoves.add(moveId);
        }
    }
    for (const byTrainer of Object.values(genericByTrainer)) {
        for (const ids of byTrainer.values()) {
            if (ids.size > 1) ids.forEach(id => moveIds.add(id));
        }
    }
    const num = (x, y) => Number(x) - Number(y);
    panelCache = { passiveIds: [...passiveIds].sort(num), moveIds: [...moveIds].sort(num), movePassiveFamilies, buddyMoves };
    return panelCache;
}

// Runs the website code that builds the passive skill names, with the data of one language.
function siteNameFunctions(lang) {
    const lsd = {};
    for (const name of ["passive_skill_name", "passive_skill_name_parts", "passive_skill_and_move_number",
                        "tag_name_with_prepositions", "move_name"]) {
        lsd[camel(name)] = readJson(path.join(MASTERS_DIR, "data", "lsd", `${name}_${lang}.json`));
    }
    const digits = readJson(path.join(MASTERS_DIR, "data-slim", "move-and-passive-skill-digit.json"));
    const context = { jData: { lsd, slim: { moveAndPassiveSkillDigit: digits }, proto: {} } };
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(path.join(MASTERS_DIR, "js", "moves-passive-skills.js"), "utf8"), context);
    return { passiveName: id => context.getPassiveSkillName(id), moveNames: lsd.moveName };
}

const RANK_RE = /(?:[0-9]|[０-９])$/;

// Current full names of one language: { passive: { key: name }, move: { id: name } }
function currentNames(lang) {
    const { passiveIds, moveIds } = panelIds();
    const site = siteNameFunctions(lang);

    const families = new Map();
    for (const id of passiveIds) {
        const full = site.passiveName(id);
        if (full === undefined || full === null || full === "") continue;
        const rank = Number(id) % 10;
        const ending = full.slice(-1);
        let template = full;
        if (RANK_RE.test(full) && (ending === String(rank) || ending === String.fromCharCode(0xFF10 + rank))
            && !/[0-9０-９]/.test(full.slice(-2, -1))) {
            template = full.slice(0, -1) + VALUE;
        }
        const family = String(Math.floor(Number(id) / 10));
        if (!families.has(family)) families.set(family, []);
        families.get(family).push({ id, template });
    }

    const passive = {};
    for (const [family, members] of families) {
        const templates = new Set(members.map(m => m.template));
        if (templates.size === 1) {
            passive[family] = members[0].template;
        } else {
            // Ranks with different names: one key per passive skill, with its own full name.
            for (const m of members) passive[m.id] = site.passiveName(m.id);
        }
    }

    const move = {};
    for (const id of moveIds) {
        const name = site.moveNames[id];
        if (name) move[id] = name.replace(/\n/g, " ");
    }
    return { passive, move };
}

function sourceFile(lang) {
    return path.join(SRC_DIR, `${lang}.json`);
}

function readSource(lang) {
    const file = sourceFile(lang);
    const source = fs.existsSync(file) ? readJson(file) : {};
    for (const part of ["stat", "template", "passive", "move"]) source[part] = source[part] || {};
    return source;
}

const sortById = obj => Object.fromEntries(Object.keys(obj).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b))
    .map(k => [k, obj[k]]));

// One entry per line, keys sorted by id: easy to read and to diff.
function writeSource(lang, source) {
    const lines = ["{"];
    const parts = ["stat", "template", "passive", "move"];
    parts.forEach((part, i) => {
        const entries = Object.entries(part === "passive" || part === "move" ? sortById(source[part]) : source[part]);
        lines.push(`  ${JSON.stringify(part)}: {`);
        entries.forEach(([k, v], j) => {
            lines.push(`    ${JSON.stringify(k)}: ${JSON.stringify(v)}${j < entries.length - 1 ? "," : ""}`);
        });
        lines.push(`  }${i < parts.length - 1 ? "," : ""}`);
    });
    lines.push("}");
    fs.mkdirSync(SRC_DIR, { recursive: true });
    fs.writeFileSync(sourceFile(lang), lines.join("\n") + "\n");
}

// What the page needs: { stat, template, passive: { key: abbr }, move: { id: abbr } }
// Only valid entries of the keys used by the grids. Missing ones: the page shows the full name.
function servedData(lang) {
    const source = readSource(lang);
    const names = currentNames(lang);
    const out = { stat: source.stat, template: source.template, passive: {}, move: {} };
    for (const part of ["passive", "move"]) {
        for (const [key, name] of Object.entries(names[part])) {
            const entry = source[part][key];
            if (entry && entry.name === name && entry.abbr) out[part][key] = entry.abbr;
        }
        out[part] = sortById(out[part]);
    }
    return out;
}

// ---- Tile layout: same rules as wrapTileLabel in masters/js/sync-pairs.js (keep them in sync) ----
// Character widths of the font of the page (Arial, regular), in em, measured in Chrome
// (masters/tools/tile-label-widths.json). Chinese, Japanese and Korean characters are 1 em wide.
const TILE_LABEL_SIZE = 8.5;
const TILE_LABEL_LINE_HEIGHT = TILE_LABEL_SIZE * 1.08;
const TILE_LABEL_MAX_LINES = 5;
const TILE_LABEL_TOKENS = /[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]|[^\s\-\/\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]+[\-\/]?|[\-\/]|\s+/g;
let charWidths = null;

// Sum of the character widths: slightly wider than the browser (no kerning), so a little safer.
function labelWidth(text) {
    if (!charWidths) charWidths = readJson(path.join(__dirname, "tile-label-widths.json"));
    let width = 0;
    for (const c of text) width += c.codePointAt(0) >= 0x3000 ? 1 : (charWidths[c] ?? 1);
    return width * TILE_LABEL_SIZE;
}

function labelLineWidths(n, wide) {
    const widths = [];
    for (let i = 0; i < n; i++) {
        const offset = Math.abs((i - (n - 1) / 2) * TILE_LABEL_LINE_HEIGHT) + TILE_LABEL_SIZE * 0.45;
        const hexagon = 2 * (34.5 - 17 * offset / 30);
        widths.push(wide ? Math.max(56, Math.min(64, hexagon)) : Math.max(50, Math.min(58, hexagon - 6)));
    }
    return widths;
}

// Number of lines of the greedy layout, or Infinity when a word must be cut and allowCut is false.
function labelLineCount(tokens, widths, allowCut) {
    let lines = 0, current = "";
    const width = () => widths[Math.min(lines, widths.length - 1)];
    for (const token of tokens) {
        if (current.trim() === "" || labelWidth((current + token).trim()) <= width()) {
            current += token;
        } else {
            lines++;
            current = token.trimStart();
        }
        while (labelWidth(current.trim()) > width() && [...current.trim()].length > 1) {
            if (!allowCut) return Infinity;
            const chars = [...current.trim()];
            let n = chars.length - 1;
            while (n > 1 && labelWidth(chars.slice(0, n).join("")) > width()) n--;
            lines++;
            current = chars.slice(n).join("");
        }
    }
    return lines + (current.trim() !== "" ? 1 : 0);
}

// True when the page shows the whole text on the tile: at most 5 lines, no "…",
// and no word cut in the middle (allowed only in Chinese, Japanese and Korean).
function tileLabelFits(lang, text) {
    const tokens = text.match(TILE_LABEL_TOKENS) || [text];
    const passes = [[false, false], [true, false]];
    if (CJK.has(lang)) passes.push([true, true]);
    for (const [wide, allowCut] of passes) {
        for (let n = 1; n <= TILE_LABEL_MAX_LINES; n++) {
            if (labelLineCount(tokens, labelLineWidths(n, wide), allowCut) <= n) return true;
        }
    }
    return false;
}

// Tiles whose name (built like getTileShortName in sync-pairs.js) does not fit.
// Returns the entries to shorten: { type, id, tile }.
function overflowingTiles(lang) {
    const served = servedData(lang);
    const names = currentNames(lang);
    const site = siteNameFunctions(lang);
    const abilities = new Map(readJson(path.join(MASTERS_DIR, "data", "proto", "Ability.json")).entries
        .map(a => [a.abilityId, a]));
    const moves = new Map(readJson(path.join(MASTERS_DIR, "data", "proto", "Move.json")).entries
        .map(m => [String(m.moveId), m]));
    const kindOf = id => { const m = moves.get(String(id)) || {}; return m.group === "Sync" ? "sync" : m.user === "Trainer" ? "trainer" : null; };
    const rows = new Map();
    for (const row of readJson(path.join(MASTERS_DIR, "data", "proto", "AbilityPanel.json")).entries) {
        const a = abilities.get(row.abilityId);
        if (!a) continue;
        if (!rows.has(row.trainerId)) rows.set(row.trainerId, []);
        rows.get(row.trainerId).push(a);
    }
    const t = served.template;
    const fill = (template, values) => template.replace(/\{\{(\w+)\}\}/g, (m, k) => values[k] ?? "");
    const passiveKey = id => names.passive[String(id)] !== undefined ? String(id) : String(Math.floor(Number(id) / 10));
    const passiveShort = id => {
        const full = site.passiveName(id) || "";
        if (served.passive[String(id)] !== undefined) return served.passive[String(id)];
        const family = served.passive[String(Math.floor(Number(id) / 10))];
        if (family === undefined) return full;
        return family.replace(VALUE, (full.match(/[0-9０-９]+$/) || [""])[0]);
    };
    const found = new Map();
    for (const list of rows.values()) {
        const counts = { sync: new Set(), trainer: new Set() };
        for (const a of list) if (a.moveId && kindOf(a.moveId)) counts[kindOf(a.moveId)].add(String(a.moveId));
        const moveShort = id => {
            const kind = kindOf(id);
            if (kind && counts[kind].size <= 1 && t[kind]) return t[kind];
            return served.move[String(id)] ?? (site.moveNames[id] || "").replace(/\n/g, " ");
        };
        for (const a of list) {
            let text = null;
            const entries = [];
            const withMove = () => { if (!(kindOf(a.moveId) && counts[kindOf(a.moveId)].size <= 1)) entries.push(["move", String(a.moveId)]); };
            switch (a.type) {
                case 7: text = passiveShort(a.passiveId); entries.push(["passive", passiveKey(a.passiveId)]); break;
                case 8: text = fill(t.movePassive || "", { move: moveShort(a.moveId), passive: passiveShort(a.passiveId) });
                    entries.push(["passive", passiveKey(a.passiveId)]); withMove(); break;
                case 9: text = fill(t.power || "", { move: moveShort(a.moveId), value: a.value }); withMove(); break;
                case 10: text = fill(t.accuracy || "", { move: moveShort(a.moveId), value: a.value }); withMove(); break;
                case 11: text = fill(t.learn || "", { move: moveShort(a.moveId) }); withMove(); break;
            }
            if (!text || tileLabelFits(lang, text)) continue;
            for (const [type, id] of entries) {
                if (names[type][id] === undefined) continue;
                const k = type + ":" + id;
                if (!found.has(k)) found.set(k, { type, id, tile: text });
            }
        }
    }
    return [...found.values()];
}

const STAT_KEYS = ["1", "2", "3", "4", "5", "6"];
const TEMPLATE_KEYS = ["stat", "power", "accuracy", "learn", "movePassive", "sync", "trainer"];

function check(lang, withAgent) {
    const source = readSource(lang);
    const names = currentNames(lang);
    const result = { lang, todo: [], staleManual: [], overflowManual: [], missingStat: [], missingTemplate: [] };

    for (const k of STAT_KEYS) if (!source.stat[k]) result.missingStat.push(k);
    for (const k of TEMPLATE_KEYS) if (!source.template[k]) result.missingTemplate.push(k);

    for (const part of ["passive", "move"]) {
        for (const [key, name] of Object.entries(names[part])) {
            const entry = source[part][key];
            const short = fits(lang, part, key, name);
            if (!entry) {
                if (!short) result.todo.push({ type: part, id: key, name, reason: "missing" });
            } else if (entry.name !== name) {
                const item = { type: part, id: key, name, oldName: entry.name, oldAbbr: entry.abbr, reason: "stale" };
                if (entry.origin === "manuel") result.staleManual.push(item);
                else if (!short) result.todo.push(item);
                else result.todo.push({ ...item, reason: "stale-short" });
            } else if (withAgent && entry.origin === "agent") {
                result.todo.push({ type: part, id: key, name, abbr: entry.abbr, reason: "agent" });
            }
        }
    }

    // Names that do not fit on their tile
    const listed = new Set(result.todo.map(t => t.type + ":" + t.id));
    for (const o of overflowingTiles(lang)) {
        if (listed.has(o.type + ":" + o.id)) continue;
        const entry = source[o.type][o.id];
        const item = { type: o.type, id: o.id, name: names[o.type][o.id], abbr: entry ? entry.abbr : undefined, tile: o.tile, reason: "overflow" };
        if (entry && entry.origin === "manuel") result.overflowManual.push(item);
        else result.todo.push(item);
    }
    return result;
}

function seed(dir) {
    for (const lang of LANGS) {
        const file = path.join(dir, `${lang === "zh-TW" ? "zh" : lang}.json`);
        if (!fs.existsSync(file)) { console.log(`${lang}: ${file} not found`); continue; }
        const poma = readJson(file).DATA || {};
        const source = readSource(lang);
        const names = currentNames(lang);
        const norm = s => String(s).replace(/\s+/g, " ").trim();
        let added = 0;
        for (const [part, key] of [["passive", "SKILLS"], ["move", "MOVES"]]) {
            for (const [id, name] of Object.entries(names[part])) {
                const p = (poma[key] || {})[id];
                if (source[part][id] || !p || !p.ABBR || norm(p.NAME) !== norm(name)) continue;
                source[part][id] = { name, abbr: p.ABBR, origin: "pomatools" };
                added++;
            }
        }
        writeSource(lang, source);
        console.log(`${lang}: ${added} imported`);
    }
}

function main(argv) {
    const [command, ...rest] = argv;
    const outIdx = rest.indexOf("--out");
    const out = outIdx >= 0 ? rest[outIdx + 1] : null;
    const withAgent = rest.includes("--agent");
    const args = rest.filter((a, i) => !a.startsWith("--") && (outIdx < 0 || i !== outIdx + 1));

    if (command === "check") {
        const langs = args.length ? args : LANGS;
        const results = langs.map(l => check(l, withAgent));
        const lines = [];
        let left = 0;
        for (const r of results) {
            left += r.todo.length + r.missingStat.length + r.missingTemplate.length;
            lines.push(`## ${r.lang}: ${r.todo.length} to write, ${r.staleManual.length} stale "manuel" entries, ${r.overflowManual.length} overflowing "manuel" entries` +
                (r.missingStat.length ? `, missing stat: ${r.missingStat.join(" ")}` : "") +
                (r.missingTemplate.length ? `, missing template: ${r.missingTemplate.join(" ")}` : ""));
            for (const t of r.todo) {
                lines.push(`${t.type}\t${t.id}\t${t.reason}\t${t.name}` +
                    (t.oldAbbr !== undefined ? `\told: ${t.oldName} -> ${t.oldAbbr}` : "") +
                    (t.abbr !== undefined ? `\tabbr: ${t.abbr}` : "") +
                    (t.tile !== undefined ? `\ttile: ${t.tile}` : ""));
            }
            for (const t of r.overflowManual) {
                lines.push(`manuel\t${t.type}\t${t.id}\toverflow\t${t.name}\tabbr: ${t.abbr}\ttile: ${t.tile}`);
            }
            for (const t of r.staleManual) {
                lines.push(`manuel\t${t.type}\t${t.id}\t${t.name}\told: ${t.oldName} -> ${t.oldAbbr}`);
            }
        }
        const text = lines.join("\n") + "\n";
        if (out) {
            fs.writeFileSync(out, JSON.stringify(results, null, 1));
            console.log(results.map(r => `${r.lang}: ${r.todo.length} to write, ${r.staleManual.length} stale manuel`).join("\n"));
        } else {
            process.stdout.write(text);
        }
        process.exitCode = left > 0 ? 1 : 0;
    } else if (command === "seed" && args[0]) {
        seed(args[0]);
    } else {
        console.log("Usage: node masters/tools/build-abbr.js check [lang] [--out <file>] [--agent]\n" +
                    "       node masters/tools/build-abbr.js seed <pomatools i18n folder>");
        process.exitCode = 2;
    }
}

module.exports = { LANGS, limitOf, entryLimit, fits, tileLabelFits, textLength, currentNames, readSource, writeSource, servedData, check };

if (require.main === module) main(process.argv.slice(2));
