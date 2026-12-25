#!/usr/bin/env node
/*
 * Builds the missing sync pair icons of masters/data/icons/trainers/ (Node.js, no dependency).
 * Port of the former Photoshop script MastersIcons.jsx: same file names, same layers, same rules.
 *
 * Inputs:
 *   - masters/data/proto/*.json (Trainer, TrainerBase, Monster...);
 *   - masters/tools/icons/layers/: the layers of masters/data/icons/"Modele Icone.psd", exported
 *     by masters/tools/icons/export-layers.jsx (run it again in Photoshop when the PSD changes);
 *   - the PSD itself, read only for what the export does not give: the masks of the layer groups
 *     and the visibility of each layer;
 *   - the 128 px images of the game: <actor dir>/Trainer/<actorId>/<actorId>_128.png and
 *     <actor dir>/Monster/<actorId>/<actorId>_128.png. Actor dir: $MASTERS_ACTOR_DIR, or the
 *     default below. Without it (another clone, GitHub action), nothing is built.
 *
 * An existing icon is never overwritten: an icon is built only when no file
 * <uid>.png or <uid>@<rarity>.png exists yet.
 *
 * Usage: node masters/tools/build-icons.js [--dry-run] [--only <regexp>] [--out <dir> [--all]]
 *   --dry-run  lists the icons to build, writes nothing;
 *   --only     only the icons whose uid matches the regexp;
 *   --out      writes into another folder (to compare with the existing icons);
 *   --all      with --out: also builds the icons that already exist in masters/data/icons/trainers/.
 * Standard output: the paths of the files written, one per line (used by the pre-commit hook).
 * Exit code: 0, 1 when some icons could not be built (missing image), 2 on error.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ROOT = path.resolve(__dirname, "..", "..");
const PROTO_DIR = path.join(ROOT, "masters", "data", "proto");
const ICONS_DIR = path.join(ROOT, "masters", "data", "icons", "trainers");
const LAYERS_DIR = path.join(__dirname, "icons", "layers");
const PSD_FILE = path.join(ROOT, "masters", "data", "icons", "Modèle Icone.psd");
const DEFAULT_ACTOR_DIR = "D:/Documents/Hack_Datamine/Switch/Tools/ReMasters/Repository/images/ui/image/Actor";

// Layer names of Terastal/Type in the PSD, by type id.
const TYPE_NAMES = {
    1: "Normal", 2: "Feu", 3: "Eau", 4: "Electrik", 5: "Plante", 6: "Glace", 7: "Combat", 8: "Poison",
    9: "Sol", 10: "Vol", 11: "Psy", 12: "Insecte", 13: "Roche", 14: "Spectre", 15: "Dragon",
    16: "Ténèbres", 17: "Acier", 18: "Fée"
};

// Size and place of the Pokémon image (top left corner of its visible pixels), as in MastersIcons.jsx.
const POKEMON = { size: 46, x: 73, y: 76 };
const POKEMON_TERA = { size: 54, x: 64, y: 68 };
// Place of the trainer image, and the almost transparent pixels MastersIcons.jsx merged into it
// (at 1 % opacity) so that Photoshop kept its 128 x 128 frame.
const TRAINER = { x: 2, y: 4, markerAlpha: 0.01, markers: [[0, 0], [127, 127]] };

// Bicubic resampling (Keys kernel), widened when reducing. Values and threshold below were tuned
// against the icons made with Photoshop (Bicubic Sharper): average gap of about 1/255.
const CUBIC = { a: -0.8, widen: true };
// Pixels at least this opaque (0..255) count in the bounds used to place the Pokémon image.
const BOUNDS = { minAlpha: 2 };

// ---------------------------------------------------------------------------------------------
// PNG (8 bits per channel, not interlaced) <-> RGBA image { width, height, data: Uint8Array }

function decodePng(file) {
    const buf = fs.readFileSync(file);
    if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error(`${file}: not a PNG file`);
    let pos = 8, ihdr = null, palette = null, trns = null;
    const idat = [];
    while (pos < buf.length) {
        const len = buf.readUInt32BE(pos), type = buf.toString("latin1", pos + 4, pos + 8);
        const chunk = buf.subarray(pos + 8, pos + 8 + len);
        if (type === "IHDR") ihdr = {
            width: chunk.readUInt32BE(0), height: chunk.readUInt32BE(4), depth: chunk[8],
            color: chunk[9], interlace: chunk[12]
        };
        else if (type === "PLTE") palette = chunk;
        else if (type === "tRNS") trns = chunk;
        else if (type === "IDAT") idat.push(chunk);
        else if (type === "IEND") break;
        pos += 12 + len;
    }
    const { width, height, depth, color, interlace } = ihdr;
    if (interlace) throw new Error(`${file}: interlaced PNG files are not supported`);
    const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color];
    if (!channels || (depth !== 8 && depth !== 16 && !(depth < 8 && (color === 0 || color === 3))))
        throw new Error(`${file}: unsupported PNG format (color ${color}, ${depth} bits)`);

    const raw = zlib.inflateSync(Buffer.concat(idat));
    const bpp = Math.max(1, channels * depth / 8);
    const stride = Math.ceil(width * channels * depth / 8);
    const pixels = Buffer.alloc(stride * height);
    let prev = Buffer.alloc(stride);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
        const out = pixels.subarray(y * stride, (y + 1) * stride);
        for (let i = 0; i < stride; i++) {
            const a = i >= bpp ? out[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
            let v = line[i];
            if (filter === 1) v += a;
            else if (filter === 2) v += b;
            else if (filter === 3) v += (a + b) >> 1;
            else if (filter === 4) {
                const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
                v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
            }
            out[i] = v & 255;
        }
        prev = out;
    }

    const data = new Uint8Array(width * height * 4);
    const sample = (y, x, ch) => {
        if (depth === 8) return pixels[y * stride + x * channels + ch];
        if (depth === 16) return pixels[y * stride + (x * channels + ch) * 2];
        const bit = x * depth, byte = pixels[y * stride + (bit >> 3)];
        return (byte >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
    };
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 4;
        if (color === 3) {
            const idx = sample(y, x, 0);
            data[o] = palette[idx * 3]; data[o + 1] = palette[idx * 3 + 1]; data[o + 2] = palette[idx * 3 + 2];
            data[o + 3] = trns && idx < trns.length ? trns[idx] : 255;
        } else {
            const scale = depth < 8 ? 255 / ((1 << depth) - 1) : 1;
            const g = sample(y, x, 0) * scale;
            const rgb = color === 2 || color === 6 ? [g, sample(y, x, 1), sample(y, x, 2)] : [g, g, g];
            data[o] = rgb[0]; data[o + 1] = rgb[1]; data[o + 2] = rgb[2];
            data[o + 3] = color === 6 ? sample(y, x, 3) : color === 4 ? sample(y, x, 1) : 255;
        }
    }
    return { width, height, data };
}

const CRC_TABLE = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c;
    }
    return t;
})();

function crc32(buf) {
    let c = -1;
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
}

function chunk(type, data) {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "latin1");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, crc]);
}

function encodePng(img) {
    const { width, height, data } = img;
    const stride = width * 4;
    const raw = Buffer.alloc((stride + 1) * height);
    const candidate = Buffer.alloc(stride);
    for (let y = 0; y < height; y++) {
        const line = data.subarray(y * stride, (y + 1) * stride);
        const prev = y > 0 ? data.subarray((y - 1) * stride, y * stride) : null;
        let best = null, bestScore = Infinity, bestFilter = 0;
        // The filter giving the smallest sum of absolute values: usually the smallest file.
        for (let f = 0; f <= 4; f++) {
            let score = 0;
            for (let i = 0; i < stride; i++) {
                const a = i >= 4 ? line[i - 4] : 0, b = prev ? prev[i] : 0, c = prev && i >= 4 ? prev[i - 4] : 0;
                let p = 0;
                if (f === 1) p = a;
                else if (f === 2) p = b;
                else if (f === 3) p = (a + b) >> 1;
                else if (f === 4) {
                    const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
                    p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
                }
                const v = (line[i] - p) & 255;
                candidate[i] = v;
                score += v < 128 ? v : 256 - v;
            }
            if (score < bestScore) { bestScore = score; bestFilter = f; best = Buffer.from(candidate); }
        }
        raw[y * (stride + 1)] = bestFilter;
        best.copy(raw, y * (stride + 1) + 1);
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk("IHDR", ihdr),
        chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
        chunk("IEND", Buffer.alloc(0))
    ]);
}

// ---------------------------------------------------------------------------------------------
// Drawing, in premultiplied floating point RGBA (0..1)

function toFloat(img) {
    const f = new Float64Array(img.width * img.height * 4);
    for (let i = 0; i < f.length; i += 4) {
        const a = img.data[i + 3] / 255;
        f[i] = img.data[i] / 255 * a; f[i + 1] = img.data[i + 1] / 255 * a; f[i + 2] = img.data[i + 2] / 255 * a;
        f[i + 3] = a;
    }
    return { width: img.width, height: img.height, data: f };
}

function toBytes(img) {
    const data = new Uint8Array(img.width * img.height * 4);
    for (let i = 0; i < data.length; i += 4) {
        const a = Math.min(1, Math.max(0, img.data[i + 3]));
        const alpha = Math.round(a * 255);
        data[i + 3] = alpha;
        if (alpha === 0) continue;
        for (let c = 0; c < 3; c++) data[i + c] = Math.round(Math.min(1, Math.max(0, img.data[i + c] / a)) * 255);
    }
    return { width: img.width, height: img.height, data };
}

// "Normal" blending of src over dst, src placed at (dx, dy).
function drawOver(dst, src, dx = 0, dy = 0) {
    for (let y = 0; y < src.height; y++) {
        const ty = y + dy;
        if (ty < 0 || ty >= dst.height) continue;
        for (let x = 0; x < src.width; x++) {
            const tx = x + dx;
            if (tx < 0 || tx >= dst.width) continue;
            const s = (y * src.width + x) * 4, d = (ty * dst.width + tx) * 4;
            const a = src.data[s + 3];
            if (a <= 0) continue;
            const k = 1 - a;
            for (let c = 0; c < 4; c++) dst.data[d + c] = src.data[s + c] + dst.data[d + c] * k;
        }
    }
}

function cubic(x) {
    const a = CUBIC.a;
    x = Math.abs(x);
    if (x < 1) return ((a + 2) * x - (a + 3)) * x * x + 1;
    if (x < 2) return ((a * x - 5 * a) * x + 8 * a) * x - 4 * a;
    return 0;
}

// Weights of the source pixels for each destination pixel along one axis.
function weights(srcSize, dstSize) {
    const filterScale = CUBIC.widen ? Math.min(1, dstSize / srcSize) : 1;
    const scale = dstSize / srcSize, support = 2 / filterScale, out = [];
    for (let i = 0; i < dstSize; i++) {
        const center = (i + 0.5) / scale - 0.5;
        const from = Math.floor(center - support) + 1, to = Math.floor(center + support);
        const list = [];
        let sum = 0;
        for (let j = from; j <= to; j++) {
            const w = cubic((j - center) * filterScale);
            if (w === 0) continue;
            list.push([Math.min(srcSize - 1, Math.max(0, j)), w]);
            sum += w;
        }
        out.push(list.map(([j, w]) => [j, w / sum]));
    }
    return out;
}

function resize(img, width, height) {
    const wx = weights(img.width, width), wy = weights(img.height, height);
    const tmp = new Float64Array(width * img.height * 4);
    for (let y = 0; y < img.height; y++) for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 4;
        for (const [j, w] of wx[x]) {
            const s = (y * img.width + j) * 4;
            for (let c = 0; c < 4; c++) tmp[o + c] += img.data[s + c] * w;
        }
    }
    const data = new Float64Array(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 4;
        for (const [j, w] of wy[y]) {
            const s = (j * width + x) * 4;
            for (let c = 0; c < 4; c++) data[o + c] += tmp[s + c] * w;
        }
        // Premultiplied values stay within 0..alpha..1
        const a = Math.min(1, Math.max(0, data[o + 3]));
        data[o + 3] = a;
        for (let c = 0; c < 3; c++) data[o + c] = Math.min(a, Math.max(0, data[o + c]));
    }
    return { width, height, data };
}

// Top left corner of the visible pixels (alpha rounded to 8 bits at least BOUNDS.minAlpha).
function visibleOrigin(img) {
    let left = img.width, top = img.height;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
        if (Math.round(img.data[(y * img.width + x) * 4 + 3] * 255) >= BOUNDS.minAlpha) {
            if (x < left) left = x;
            if (y < top) top = y;
        }
    }
    return left === img.width ? [0, 0] : [left, top];
}

// ---------------------------------------------------------------------------------------------
// Data

function proto(name) {
    return JSON.parse(fs.readFileSync(path.join(PROTO_DIR, `${name}.json`), "utf8")).entries || [];
}

function firstBy(list, key) {
    const map = new Map();
    for (const e of list) {
        const k = String(e[key]);
        if (!map.has(k)) map.set(k, e);
    }
    return map;
}

function loadData() {
    const d = {
        trainer: proto("Trainer"),
        trainerBase: firstBy(proto("TrainerBase"), "id"),
        trainerDress: firstBy(proto("TrainerDress"), "trainerId"),
        actorDress: firstBy(proto("ActorDress"), "id"),
        monster: firstBy(proto("Monster"), "monsterId"),
        monsterBase: firstBy(proto("MonsterBase"), "monsterBaseId"),
        move: firstBy(proto("Move"), "moveId"),
        passiveSkillExtra: firstBy(proto("PassiveSkillExtra"), "passiveId"),
        replaceActorKeyword: firstBy(proto("ReplaceActorKeyword"), "replacedActorId"),
        evolution: new Map(),
        has6exConfig: new Set(),
        teraMons: new Map()
    };

    for (const me of proto("MonsterEvolution")) {
        const k = `${me.trainerId}|${me.monsterIdCurrent}`;
        if (!d.evolution.has(k)) d.evolution.set(k, me.monsterIdNext);
    }
    for (const p of proto("TrainerBuildUpParameter"))
        if (p.trainerBuildupConfigId === 6) d.has6exConfig.add(String(p.trainerId));

    // Passive skills that terastallize the Pokémon on entry (PassiveSkillElement type 1090, param 9902).
    // u4 and u5 are the former names of elementType and param1
    const teraOnEntry = new Set(proto("PassiveSkillElement")
        .filter(pse => (pse.elementType ?? pse.u4) === 1090 && (pse.param1 ?? pse.u5) === 9902).map(pse => String(pse.passiveId)));
    const passivesByMonster = firstBy(d.trainer, "monsterId");
    for (const mv of proto("MonsterVariation")) {
        if (mv.form !== 7 || !mv.actorId || d.teraMons.has(String(mv.monsterId))) continue;
        const tr = passivesByMonster.get(String(mv.monsterId));
        const passives = tr ? passiveIds(tr) : [];
        d.teraMons.set(String(mv.monsterId), {
            terastalMoveId: mv.terastalMoveId,
            isTeraOnEntry: passives.some(p => teraOnEntry.has(String(p)))
        });
    }
    return d;
}

const passiveIds = t => [t.passive1Id, t.passive2Id, t.passive3Id, t.passive4Id, t.passive5Id];

function trainerUid(d, t) {
    const tb = d.trainerBase.get(String(t.trainerBaseId));
    return tb.actorId === "hero" ? "8000_00" : tb.actorId.substring(2, 9);
}

function monsterUid(d, monsterId) {
    const mb = d.monsterBase.get(String(d.monster.get(String(monsterId)).monsterBaseId));
    return `${String(mb.dexNumber).padStart(4, "0")}_${String(mb.actorVariant).padStart(2, "0")}${mb.isShiny ? "s" : ""}`;
}

function iconUid(d, t, monsterId) {
    return `${trainerUid(d, t)}-${monsterUid(d, monsterId)}${t.scoutMethod === 3 ? `-${t.role}` : ""}`;
}

function medalOf(t) {
    const p1 = String(t.passive1Id);
    if (t.scoutMethod === 5) return "academy";
    if (t.role === 6) return "arcsuit";
    if (/^280[1-2]/.test(p1)) return "masterfest";
    if (/^2804/.test(p1)) return "masterfestex";
    return "";
}

// Types of the attacking moves, sorted; a passive skill may turn the Normal moves into another type.
function moveTypes(d, t, teraMon) {
    let override = -1;
    for (const p of passiveIds(t)) {
        const pse = d.passiveSkillExtra.get(String(p));
        override = pse ? pse.type : -1;
        if (override > 0) break;
    }
    const moves = [t.move1Id, t.move2Id, t.move3Id, t.move4Id];
    if (teraMon && teraMon.terastalMoveId > 0) moves.push(teraMon.terastalMoveId);
    const types = new Set();
    for (const id of moves) {
        const m = d.move.get(String(id));
        if (!m || m.type === 0 || m.category === "Status") continue;
        types.add(m.type === 1 && override > 0 ? override : m.type);
    }
    return [...types].sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------------------------
// Read in the PSD: the masks of the layer groups (the exported layers do not contain them), and the
// visibility of each layer and group (Photoshop reports a layer of a hidden group as hidden).
// Returns { masks: Map group path -> { left, top, width, height, outside, data },
//           hidden: Map layer or group path -> true when hidden in the PSD }

function readPsd(file) {
    const b = fs.readFileSync(file);
    let p = 26;
    const u16 = () => { const v = b.readUInt16BE(p); p += 2; return v; };
    const u32 = () => { const v = b.readUInt32BE(p); p += 4; return v; };
    const i32 = () => { const v = b.readInt32BE(p); p += 4; return v; };
    if (b.toString("latin1", 0, 4) !== "8BPS" || b.readUInt16BE(4) !== 1 || b.readUInt16BE(22) !== 8)
        throw new Error(`${file}: only 8 bit PSD files are supported`);
    const skip = () => { const n = u32(); p += n; };
    skip(); // color mode data
    skip(); // image resources
    u32(); u32(); // layer and mask information, layer info lengths
    const count = Math.abs(b.readInt16BE(p)); p += 2;

    const records = [];
    for (let i = 0; i < count; i++) {
        const r = { top: i32(), left: i32(), bottom: i32(), right: i32(), channels: [] };
        const n = u16();
        for (let c = 0; c < n; c++) { const id = b.readInt16BE(p); p += 2; r.channels.push({ id, length: u32() }); }
        r.hidden = (b[p + 10] & 2) !== 0;
        p += 12; // blend signature, blend key, opacity, clipping, flags, filler
        const extraLength = u32(), extraEnd = p + extraLength;
        const maskLength = u32();
        if (maskLength >= 18) {
            r.mask = {
                top: b.readInt32BE(p), left: b.readInt32BE(p + 4), bottom: b.readInt32BE(p + 8),
                right: b.readInt32BE(p + 12), outside: b[p + 16], disabled: (b[p + 17] & 2) !== 0
            };
        }
        p += maskLength;
        skip(); // blending ranges
        const nameLength = b[p];
        r.name = b.toString("latin1", p + 1, p + 1 + nameLength);
        p += (nameLength + 4) & ~3;
        while (p < extraEnd) {
            const key = b.toString("latin1", p + 4, p + 8), len = b.readUInt32BE(p + 8), start = p + 12;
            if (key === "luni") {
                const chars = b.readUInt32BE(start);
                r.name = "";
                for (let k = 0; k < chars; k++) r.name += String.fromCharCode(b.readUInt16BE(start + 4 + 2 * k));
                r.name = r.name.replace(/\0+$/, "");
            }
            if (key === "lsct" || key === "lsdk") r.section = b.readUInt32BE(start);
            p = start + len;
        }
        p = extraEnd;
        records.push(r);
    }

    // Channel data, in the order of the records: keep the mask channel (-2) of each record.
    for (const r of records) {
        for (const c of r.channels) {
            const end = p + c.length;
            if (c.id === -2 && r.mask) {
                const w = r.mask.right - r.mask.left, h = r.mask.bottom - r.mask.top;
                const compression = b.readUInt16BE(p);
                const data = new Uint8Array(w * h);
                if (compression === 0) data.set(b.subarray(p + 2, p + 2 + w * h));
                else if (compression === 1) {
                    let q = p + 2 + 2 * h, o = 0;
                    for (let y = 0; y < h; y++) {
                        const rowEnd = q + b.readUInt16BE(p + 2 + 2 * y);
                        while (q < rowEnd) {
                            const n = b.readInt8(q++);
                            if (n >= 0) { for (let k = 0; k <= n; k++) data[o++] = b[q++]; }
                            else if (n !== -128) { const v = b[q++]; for (let k = 0; k < 1 - n; k++) data[o++] = v; }
                        }
                    }
                } else throw new Error(`${file}: compressed mask (${compression}) not supported`);
                r.mask.data = data;
            }
            p = end;
        }
    }

    // Group paths: from the top of the stack, a group record (section 1 or 2) opens a group,
    // its divider (section 3), below its layers, closes it.
    const masks = new Map(), hidden = new Map(), stack = [];
    for (let i = records.length - 1; i >= 0; i--) {
        const r = records[i];
        if (r.section === 3) { stack.pop(); continue; }
        hidden.set([...stack, r.name].join("/"), r.hidden);
        if (r.section === 1 || r.section === 2) {
            stack.push(r.name);
            if (r.mask && r.mask.data && !r.mask.disabled) masks.set(stack.join("/"), {
                left: r.mask.left, top: r.mask.top, width: r.mask.right - r.mask.left,
                height: r.mask.bottom - r.mask.top, outside: r.mask.outside, data: r.mask.data
            });
        }
    }
    return { masks, hidden };
}

function applyMask(img, mask) {
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
        const mx = x - mask.left, my = y - mask.top;
        const inside = mx >= 0 && my >= 0 && mx < mask.width && my < mask.height;
        const m = (inside ? mask.data[my * mask.width + mx] : mask.outside) / 255;
        if (m === 1) continue;
        const o = (y * img.width + x) * 4;
        for (let c = 0; c < 4; c++) img.data[o + c] *= m;
    }
}

// ---------------------------------------------------------------------------------------------
// Template (layers exported from the PSD)

function loadTemplate() {
    const file = path.join(LAYERS_DIR, "manifest.json");
    if (!fs.existsSync(file)) return null;
    const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
    const cache = new Map();
    const image = name => {
        if (!cache.has(name)) cache.set(name, toFloat(decodePng(path.join(LAYERS_DIR, name))));
        return cache.get(name);
    };
    const psd = readPsd(PSD_FILE);
    for (const layer of manifest.layers) {
        const parts = layer.path.split("/");
        if (psd.hidden.has(layer.path)) layer.visible = !psd.hidden.get(layer.path);
        layer.groupsVisible = parts.slice(0, -1).every((_, i) => !psd.hidden.get(parts.slice(0, i + 1).join("/")));
    }
    return { width: manifest.width, height: manifest.height, layers: manifest.layers, image, masks: psd.masks };
}

// Visibility of a layer of the PSD for one icon: the rules of MastersIcons.jsx,
// otherwise the visibility saved in the PSD.
function layerVisible(layer, s) {
    const p = layer.path.split("/");
    const name = p[p.length - 1];
    const own = layer.visible;

    switch (p[0]) {
        case "Etoiles":
            if (p[1] === "bg normal") return !s.has6ex;
            if (p[1] === "Full" && name !== "1") return Number(name) <= s.rarity;
            if (p[1] === "6ex") {
                if (!s.has6ex) return false;
                if (name === "full") return s.rarity === 6;
                if (name === "empty") return s.rarity !== 6;
                return own;
            }
            break;
        case "Badges":
            if (p[1] === "Role") return name === String(s.role);
            if (p[1] === "Medal") return name === s.medal;
            break;
        case "Terastal":
            if (!s.isTera) return false;
            if (p[1] === "Type") return name === TYPE_NAMES[s.type];
            return own;
        case "Cadre":
            if (p[1] === "Types") return name === String(s.types[Number(p[2]) - 1]);
            if (p[1] === "Pokémon") return !s.isTera && own;
            if (p[1] === "Trainer" && p[2] === "Cadre") return name === "type";
            if (p[1] === "Trainer" && p[2] === "BG") return name === String(s.rarity < 3 ? 3 : s.rarity);
            break;
    }
    return own && layer.groupsVisible;
}

// Each group is drawn on its own canvas, masked, then drawn on its parent (all the layers and
// groups of the PSD use the "normal" blending mode).
function render(tpl, s, images) {
    const blank = () => ({ width: tpl.width, height: tpl.height, data: new Float64Array(tpl.width * tpl.height * 4) });
    const stack = [{ group: [], canvas: blank() }];
    const closeGroup = () => {
        const { group, canvas } = stack.pop();
        const mask = tpl.masks.get(group.join("/"));
        if (mask) applyMask(canvas, mask);
        drawOver(stack[stack.length - 1].canvas, canvas);
    };

    for (const layer of tpl.layers) {
        const group = layer.path.split("/").slice(0, -1);
        const isPrefix = g => g.length <= group.length && g.every((n, i) => n === group[i]);
        while (!isPrefix(stack[stack.length - 1].group)) closeGroup();
        while (stack[stack.length - 1].group.length < group.length)
            stack.push({ group: group.slice(0, stack[stack.length - 1].group.length + 1), canvas: blank() });
        const canvas = stack[stack.length - 1].canvas;

        if (layer.slot) {
            const slotVisible = layer.slot === "trainer" || (layer.slot === "pokemonTera") === s.isTera;
            const img = images[layer.slot === "trainer" ? "trainer" : "pokemon"];
            if (slotVisible) drawOver(canvas, img.image, img.x, img.y);
            continue;
        }
        if (!layerVisible(layer, s)) continue;
        const file = layer.variants ? layer.variants[s.type] : layer.file;
        if (file) drawOver(canvas, tpl.image(file));
    }
    while (stack.length > 1) closeGroup();
    return encodePng(toBytes(stack[0].canvas));
}

// ---------------------------------------------------------------------------------------------
// Game images

function actorImage(actorDir, kind, actorId) {
    const file = path.join(actorDir, kind, actorId, `${actorId}_128.png`);
    return fs.existsSync(file) ? file : null;
}

function pokemonImage(d, actorDir, actorId, isTera, cache) {
    const key = `${actorId}|${isTera}`;
    if (cache.has(key)) return cache.get(key);
    const file = actorImage(actorDir, "Monster", actorId)
        || actorImage(actorDir, "Monster", replacedActor(d, actorId));
    let result = null;
    if (file) {
        const place = isTera ? POKEMON_TERA : POKEMON;
        const src = toFloat(decodePng(file));
        const image = resize(src, place.size, Math.round(src.height * place.size / src.width));
        const [left, top] = visibleOrigin(image);
        result = { image, x: place.x - left, y: place.y - top };
    }
    cache.set(key, result);
    return result;
}

function replacedActor(d, actorId) {
    const r = d.replaceActorKeyword.get(actorId);
    return r ? r.replacingActorId : actorId;
}

function trainerImage(d, actorDir, actorId, is6ex, dress, cache) {
    const dressActor = is6ex && dress ? d.actorDress.get(String(dress.actorDressId)) : null;
    const actorFor = id => (dressActor ? dressActor.actorDress : id) + (is6ex ? "_expose" : "");
    const key = `${actorId}|${is6ex}|${dressActor ? dressActor.id : ""}`;
    if (cache.has(key)) return cache.get(key);
    let file = actorImage(actorDir, "Trainer", actorFor(actorId));
    if (!file) {
        const r = d.replaceActorKeyword.get(actorId);
        if (r) file = actorImage(actorDir, "Trainer", actorFor(r.replacingActorId));
    }
    let result = null;
    if (file) {
        const image = toFloat(decodePng(file));
        for (const [x, y] of TRAINER.markers) {
            if (x >= image.width || y >= image.height) continue;
            const o = (y * image.width + x) * 4, a = TRAINER.markerAlpha;
            for (let c = 0; c < 3; c++) image.data[o + c] *= 1 - a;
            image.data[o + 3] = a + image.data[o + 3] * (1 - a);
        }
        result = { image, x: TRAINER.x, y: TRAINER.y };
    }
    cache.set(key, result);
    return result;
}

// ---------------------------------------------------------------------------------------------

function parseArgs(argv) {
    const args = { dryRun: false, only: null, out: null, all: false };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === "--dry-run") args.dryRun = true;
        else if (a === "--all") args.all = true;
        else if (a === "--only") args.only = new RegExp(argv[++i]);
        else if (a === "--out") args.out = path.resolve(argv[++i]);
        else throw new Error(`unknown option ${a}`);
    }
    if (args.all && (!args.out || path.resolve(args.out) === ICONS_DIR))
        throw new Error("--all needs --out <another folder>: existing icons are never overwritten");
    return args;
}

function existingUids(dir) {
    const set = new Set();
    if (!fs.existsSync(dir)) return set;
    for (const f of fs.readdirSync(dir)) {
        const m = /^(.*?)(@[2-6])?\.png$/i.exec(f);
        if (m) set.add(m[1].toLowerCase());
    }
    return set;
}

function main() {
    const args = parseArgs(process.argv.slice(2));
    const log = msg => process.stderr.write(`build-icons : ${msg}\n`);

    const actorDir = process.env.MASTERS_ACTOR_DIR || DEFAULT_ACTOR_DIR;
    if (!fs.existsSync(actorDir)) {
        log(`images du jeu introuvables (${actorDir}), aucune icône générée. Variable : MASTERS_ACTOR_DIR.`);
        return 0;
    }
    const tpl = loadTemplate();
    if (!tpl && !args.dryRun) {
        log("calques du modèle absents : lancez masters/tools/icons/export-layers.jsx dans Photoshop.");
        return 0;
    }

    const d = loadData();
    const outDir = args.out || ICONS_DIR;
    const done = args.all ? new Set() : existingUids(ICONS_DIR);
    for (const u of existingUids(outDir)) if (!args.all) done.add(u);

    const pokemonCache = new Map(), trainerCache = new Map();
    const written = [], failed = [];

    const build = (t, monsterId, seen) => {
        if (seen.has(monsterId)) return;
        seen.add(monsterId);
        const next = d.evolution.get(`${t.trainerId}|${monsterId}`);
        if (next !== undefined) build(t, next, seen);

        let uid;
        try {
            uid = iconUid(d, t, monsterId);
        } catch (e) {
            failed.push(`${t.trainerId} : données incomplètes (${e.message})`);
            return;
        }
        if (done.has(uid.toLowerCase()) || (args.only && !args.only.test(uid))) return;
        done.add(uid.toLowerCase());

        if (!TYPE_NAMES[t.type]) {
            failed.push(`${uid} : type ${t.type} inconnu`);
            return;
        }
        const tb = d.trainerBase.get(String(t.trainerBaseId));
        const trActorId = tb.actorId === "hero" ? "ch8000_00_hero" : tb.actorId;
        const mb = d.monsterBase.get(String(d.monster.get(String(monsterId)).monsterBaseId));
        const teraMon = d.teraMons.get(String(t.monsterId)) || null;
        const isTera = !!(teraMon && teraMon.isTeraOnEntry);
        const has6ex = t.exScheduleId !== "NEVER" && d.has6exConfig.has(String(t.trainerId));
        const dress = d.trainerDress.get(String(t.trainerId)) || null;
        const base = {
            type: t.type, role: t.role, medal: medalOf(t), types: moveTypes(d, t, teraMon), isTera, has6ex
        };

        const pokemon = pokemonImage(d, actorDir, mb.actorId, isTera, pokemonCache);
        if (!pokemon) {
            failed.push(`${uid} : image du Pokémon ${mb.actorId} introuvable`);
            return;
        }

        const files = [];
        for (let r = t.rarity; r <= 5 + (has6ex ? 1 : 0); r++) {
            const trainer = trainerImage(d, actorDir, trActorId, r === 6, dress, trainerCache);
            if (!trainer) {
                failed.push(`${uid} : image du dresseur ${trActorId}${r === 6 ? " (6★ EX)" : ""} introuvable`);
                return;
            }
            files.push([`${uid}${r > t.rarity ? `@${r}` : ""}.png`, { ...base, rarity: r }, trainer]);
        }

        for (const [name, state, trainer] of files) {
            const file = path.join(outDir, name);
            if (!args.dryRun) {
                fs.mkdirSync(outDir, { recursive: true });
                fs.writeFileSync(file, render(tpl, state, { trainer, pokemon }));
            }
            written.push(path.relative(ROOT, file).split(path.sep).join("/"));
        }
    };

    for (const t of d.trainer) {
        if (t.scheduleId === "NEVER_CHECK_DICTIONARY") continue;
        build(t, t.monsterId, new Set());
    }

    for (const f of written) process.stdout.write(`${f}\n`);
    log(`${written.length} fichier(s) ${args.dryRun ? "à générer" : "générés"}` +
        (failed.length ? `, ${failed.length} icône(s) impossible(s) :` : "."));
    for (const f of failed) log(`  ${f}`);
    return failed.length ? 1 : 0;
}

if (require.main === module) {
    try {
        process.exitCode = main();
    } catch (e) {
        process.stderr.write(`build-icons : erreur : ${e.message}\n`);
        process.exitCode = 2;
    }
}

module.exports = { main, CUBIC, BOUNDS, decodePng, encodePng, toFloat, resize, visibleOrigin };
