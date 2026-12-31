let abilityType = {
    "1": "StatsBoost",
    "2": "Passive",
    "3": "AdditionalMoveEffect",
    "4": "MovePowerAccuracyBoost",
    "5": "SyncMove",
    "6": "LearnMove"
};

let abilityTypeBGColor = {
    "StatsBoost": "#779EFF",
    "MovePowerAccuracyBoost": "#47D147",
    "AdditionalMoveEffect": "#FF0066",
    "Passive": "#FFC266",
    "SyncMove": "#BF80FF",
    "LearnMove": "#FF80BF"
};

// Categories of the tiles, in their order, with the colors of the tile pictures.
// On the page only: the BBCode keeps the categories and the colors above.
const tileCategoryBackground = {
    "StatsBoost": "#568dd1",
    "Passive": "#e6ce5e",
    "AdditionalMoveEffect": "#ce5d72",
    "MovePowerAccuracyBoost": "#3eae8d",
    "MaxMove": "linear-gradient(135deg, #ffbf2b, #fc5484)",
    "SyncMove": "linear-gradient(135deg, #65d0f8, #bd84f1)",
    "LearnMove": "linear-gradient(135deg, #65d0f8, #86e4d9)"
};

const gymStartScheduleId = "7010_1W_Gym_start";

let dataArea;
let lastReleasePairsDiv;
let syncPairSelect;
let syncPairDiv;
let toolsDiv;

let pairSearchModal;
let pairSearchInput;
let pairSearchResults;
let openPairSearchBtn;
let allPairs = [];

let landingPairId;

let syncLevel = 1;

// Selected tiles of the grid, and functions that display the stats of each tab again when they change
let selectedPanels = [];
let statsUpdaters = [];

// Stat improved by each type of tile (Ability.type)
const tileStats = { 1: "hp", 2: "atk", 3: "def", 4: "spa", 5: "spd", 6: "spe" };
let maxEnergy = 60;

const NOT_IMPLEMENTED = [];
const iconErrorSrc = "./data/icons/trainers/unknown.png";

class SyncGridShareManager {

    constructor() {
        this.paramName = 'build';
    }

    init(container) {
        this.container = container ?? document;
        this.refresh();
        this.observer = new MutationObserver((list) => {
            for (const m of list) {
                if (m.type === "attributes" && m.attributeName === "selected") {
                    this.dirty = true
                    break;
                }
            }
        });
        this.observer.observe(this.container, {
            subtree: true,
            attributes: true,
            attributeFilter: ["selected"]
        });
    }

    refresh() {
        this.cells = Array.from(document.querySelectorAll("g[data-cell-id]"));
        this.sorted = [...this.cells].sort((a, b) => BigInt(this.getCellId(a)) < BigInt(this.getCellId(b)) ? -1 : 1);
        this.indexById = new Map(this.sorted.map((el, idx) => [this.getCellId(el), idx]));
        this.dirty = false;
    }

    b64urlEncode(bytes) {
        let bin = '';
        bytes.forEach(b => bin += String.fromCharCode(b));
        return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    b64urlDecode(b64u) {
        const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
        const bin = atob(b64);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }

    encodeState() {
        const n = this.sorted.length;
        const bytes = new Uint8Array(Math.ceil(n / 8));
        for (const el of this.sorted) {
            const idx = this.indexById.get(this.getCellId(el));
            const selected = el.hasAttribute('selected');
            if (selected) bytes[idx >> 3] |= (1 << (idx & 7));
        }
        return this.b64urlEncode(bytes);
    }

    applyState(token) {
        const bytes = this.b64urlDecode(token);
        const selected = this.sorted.filter(el => {
            const idx = this.indexById.get(this.getCellId(el));
            return (bytes[idx >> 3] >> (idx & 7)) & 1;
        });

        // The level is not in the link: without it, the tiles that need a higher one would be lost
        const neededLevel = Math.max(1, ...selected.map(el => el.panel.level));
        if (neededLevel > syncLevel) setSyncLevel(neededLevel);

        selected.forEach(changeSelection);
    }

    readTokenFromURL() {
        const url = new URL(location.href);
        return url.searchParams.get(this.paramName);
    }

    buildShareURL() {
        if (this.dirty)
            this.refresh();

        const url = new URL(location.href);
        let state = this.encodeState();
        if (state !== "") {
            url.searchParams.set(this.paramName, this.encodeState());
        }
        return url.toString();
    }

    getCellId = (el) => el.dataset.cellId ?? null;

    copyUrl = async () => {
        const text = this.buildShareURL();
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.setAttribute("readonly", "");
            ta.style.position = "absolute";
            ta.style.left = "-9999px";
            document.body.appendChild(ta);
            ta.select();
            const isDoneOk = document.execCommand && document.execCommand("copy");
            document.body.removeChild(ta);
            return !!isDoneOk;
        }
    }

    shareBuild = async () => {
        const url = this.buildShareURL();
        if (navigator.share) {
            try {
                await navigator.share({ title: document.title, url });
            } catch { }
        } else {
            await this.copyUrl();
        }
    }
}

const syncGridShareManager = new SyncGridShareManager();

// AbilityPanel is loaded pair by pair (data-slim/ability-panel/<trainerId>.json, ~10 KB)
// instead of the full 7 MB file. jData.proto.abilityPanel holds the rows of the pairs
// loaded so far, so filterBy(jData.proto.abilityPanel, "trainerId", id) is unchanged.
const pairPanelPromises = new Map();
const loadedPairPanels = new Set();
let allPanelsPromise = null;
let allPanelsLoaded = false;

function arePairPanelsLoaded(trainerId) {
    return allPanelsLoaded || loadedPairPanels.has(trainerId);
}

function loadPairPanels(trainerId) {
    if (allPanelsPromise) return allPanelsPromise;
    if (!pairPanelPromises.has(trainerId)) {
        const promise = jsonCache.fetchData(`${jsonCache.baseDir}/data-slim/ability-panel/${encodeURIComponent(trainerId)}.json`, true)
            .then(panels => {
                if (allPanelsPromise) {
                    return allPanelsPromise; // the full file is being loaded: wait for it
                }
                jData.proto.abilityPanel.push(...panels);
                loadedPairPanels.add(trainerId);
            })
            // Missing file (pair added before the slim files were regenerated): use the full file
            .catch(() => loadAllPanels())
            .catch(error => {
                pairPanelPromises.delete(trainerId);
                throw error;
            });
        pairPanelPromises.set(trainerId, promise);
    }
    return pairPanelPromises.get(trainerId);
}

function loadAllPanels() {
    if (!allPanelsPromise) {
        allPanelsPromise = jsonCache.fetchData(`${jsonCache.baseDir}/data/proto/AbilityPanel.json`, true)
            .then(panels => {
                jData.proto.abilityPanel = panels;
                allPanelsLoaded = true;
            })
            .catch(error => {
                allPanelsPromise = null;
                throw error;
            });
    }
    return allPanelsPromise;
}

async function getData() {

    // Start loading the panels of the pair given in the URL right away
    jData.proto.abilityPanel = [];
    const urlPairId = new URL(window.location).searchParams.get('pair');
    if (urlPairId !== null) {
        loadPairPanels(urlPairId).catch(() => {});
    }

    // PROTO
    jsonCache.preloadProto("Ability");
    jsonCache.preloadProto("AbilityPanelReleaseItemSet");
    jsonCache.preloadProto("AbilityReleaseCondition");
    jsonCache.preloadProto("ExRoleStatusUp");
    jsonCache.preloadProto("Monster");
    jsonCache.preloadProto("MonsterEnhancement");
    jsonCache.preloadProto("MonsterEvolution");
    jsonCache.preloadProto("MonsterVariation");
    jsonCache.preloadProto("PotentialItem");
    jsonCache.preloadProto("PotentialLot");
    jsonCache.preloadProto("Schedule");
    jsonCache.preloadProto("SpecialAwakingEffect");
    jsonCache.preloadProto("TeamSkill");
    jsonCache.preloadProto("Trainer");
    jsonCache.preloadProto("TrainerBuildupConfig");
    jsonCache.preloadProto("TrainerBuildupParameter");
    jsonCache.preloadProto("TrainerSpecialAwaking");

    // LSD
    jsonCache.preloadLsd("ability_name");
    jsonCache.preloadLsd("monster_description");
    jsonCache.preloadLsd("motif_type_name");
    jsonCache.preloadLsd("special_awaking_level_effect_description");
    jsonCache.preloadLsd("team_skill_tag");
    jsonCache.preloadLsd("team_skill_effect");
    jsonCache.preloadLsd("trainer_description");

    // Locale
    jsonCache.preloadLocale("sync-pairs");
    jsonCache.preloadLocale("lucky-skills");

    // Custom
    jsonCache.preloadCustom("version_release_dates");

    // Slim
    jsonCache.preloadSlim("ability-panel-summary", null, true);

    // Abbreviated tile names (optional: without them, the tiles show the full names)
    const abbrPromise = jsonCache.fetchData(`${jsonCache.baseDir}/data-slim/abbr/${lng}.json`, false)
        .catch(() => null);

    preloadUtils(true);
    preloadMovePassiveSkills();

    await jsonCache.runPreload()
    jData.slim.abbr = await abbrPromise;
    orderByVersion(jData.custom.versionReleaseDates);

    jData.proto.schedule = jData.proto.schedule
        .filter(s => s.startDate >= jData.custom.versionReleaseDates[0].releaseTimestamp && (s.scheduleId.startsWith("chara_") || s.scheduleId === gymStartScheduleId));
}

function populateSelect() {
    while (syncPairSelect.length > 0) {
        syncPairSelect.remove(0);
    }
    allPairs = [];
    let optionData = jData.proto.trainer.filter(t => t.scheduleId !== "NEVER_CHECK_DICTIONARY" && t.scheduleId !== "NEVER" && t.scoutMethod !== 3)
        .map(t => {
            let data = {};
            data.value = t.trainerId;
            data.text = getPairName(t.trainerId);
            data.rarity = getTrainerRarity(t.trainerId);
            let actorId = getTrainerActorId(t.trainerId);
            data.image = `./data/actor/Trainer/${actorId}/${actorId}_1024.png`;

            let monsterBaseId = getMonsterBaseIdFromMonsterId(t.monsterId);
            let pokemonActorId = getMonsterActorIdFromBaseId(monsterBaseId);
            data.pokemonImage = `./data/actor/Monster/${pokemonActorId}/${pokemonActorId}_256.png`;

            let uid = getUID(t);
            data.uid = uid;

            data.icon = `./data/icons/trainers/${uid}.png`;

            return data;
        }).sort((a, b) => a.text.localeCompare(b.text));

    for (const opt of optionData) {
        syncPairSelect.add(new Option(opt.text, opt.value));
        allPairs.push(opt);
    }
}

function switchTab(monsterId, monsterBaseId, formId, pushstate = true) {
    setUrlMonsterInfos(monsterId, monsterBaseId, formId, pushstate);

    [...document.getElementsByClassName("tabContent")].forEach(tc => tc.style.display = "none");
    [...document.getElementsByClassName("tabLinks")].forEach(tl => tl.classList.remove("active"));
    document.getElementById(`${monsterId}-${monsterBaseId}-${formId}`).style.display = "block";
    document.getElementById(`btn-${monsterId}-${monsterBaseId}-${formId}`).classList.add("active");
}

/**
 * Creates an element from its tag, its classes and its HTML content.
 */
function createNode(tag, className = "", html = "") {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.innerHTML = html;
    return node;
}

function createCard(titleHtml, className = "") {
    const card = createNode("div", `card ${className}`.trim());
    card.appendChild(createNode("h4", "cardTitle", titleHtml));
    return card;
}

/**
 * Adds a paragraph of plain text to a card, with an optional title above it.
 */
function addCardText(card, text, title = "") {
    const paragraph = createNode("div", "cardText");
    paragraph.innerText = text;
    if (title) {
        const titleNode = document.createElement("b");
        titleNode.innerText = title;
        paragraph.prepend(titleNode);
    }
    card.appendChild(paragraph);
}

/**
 * List of [label, HTML value], displayed on one line when there is enough room.
 */
function createValues(values) {
    return createNode("dl", "values", values.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join(""));
}

/**
 * Name with its icon. The icon is only decorative: the name is always written.
 */
function getIconText(src, text, width = 18, height = 18) {
    return `<span class="iconText"><img src="${src}" alt="" width="${width}" height="${height}" decoding="async">${text}</span>`;
}

function getTypeHtml(type) {
    const name = jData.lsd.motifTypeName[type];
    // No icon for the Stellar type (99)
    return type >= 1 && type <= 18 ? getIconText(`./data/icons/types/${type}.png`, name) : name;
}

function getCategoryHtml(category) {
    const icon = { "Physical": "physical", "Special": "special", "Status": "status" }[category];
    const name = jData.locale.common.category_names[category];
    return icon ? getIconText(`./data/custom/moves/${icon}.png`, name, 32, 16) : name;
}

function getExRoleHtml(trainerId) {
    // The physical (0) and special (1) attackers have the same icon
    const icon = Math.max(getExRoleId(trainerId), 1);
    return getIconText(`./data/custom/guild/ex-role-${icon}-on.png`, getExRoleText(trainerId), 35);
}

/**
 * One segment for each bar of the move gauge that is used.
 */
function getGaugeHtml(gauge) {
    return `<span class="moveGauge" role="img" aria-label="${gauge}" title="${gauge}">${`<img src="./data/custom/moves/gauge.png" alt="" width="19" height="10" decoding="async">`.repeat(gauge)}</span>`;
}

function addSectionTitle(contentDiv, text) {
    const title = createNode("h3", "pairSection");
    title.innerText = text;
    contentDiv.appendChild(title);
}

function createPicture(title, src, background = "") {
    const card = createCard(title);
    const picture = createNode("div", "pairPicture");
    const img = document.createElement("img");
    img.src = src;
    img.alt = title;
    picture.appendChild(img);

    if (background) {
        picture.style.backgroundImage = `url("${background}")`;
    }

    card.appendChild(picture);
    return card;
}

/**
 * Pictures of the pair and its main information. Returns the block of the information,
 * where the stats and the superawakening are added.
 */
function setPairOverview(contentDiv, monsterName, monsterId, monsterBaseId, variation = null) {
    const trainerId = syncPairSelect.value;
    const trainerActorId = getTrainerActorId(trainerId);
    const trainerActorDress = getActorDressFromTrainerId(trainerId);
    const pokemonActorId = getMonsterActorIdFromBaseId(monsterBaseId);
    const mindscape = `./data/actor/mindscape/Tx_${trainerActorId}_mindscape00.png`;
    const hasExDress = hasExUnlocked(trainerId) && trainerActorDress;

    const pictures = createNode("div", "pairPictures");
    pictures.appendChild(createPicture(getTrainerName(trainerId), `./data/actor/Trainer/${trainerActorId}/${trainerActorId}_1024.png`, hasExDress ? "" : mindscape));

    if (hasExDress) {
        pictures.appendChild(createPicture(jData.locale.syncPairs.ex_clothing, `./data/actor/Trainer/${trainerActorDress.actorDress}_expose/${trainerActorDress.actorDress}_expose_1024.png`, mindscape));
    }

    pictures.appendChild(createPicture(monsterName, `./data/actor/Monster/${pokemonActorId}/${pokemonActorId}_256.png`));

    const trainer = findBy(jData.proto.trainer, "trainerId", trainerId);

    const infos = createNode("div", "card pairInfos");
    infos.appendChild(createValues([
        [jData.locale.syncPairs.role, getIconText(`./data/icons/badges/${trainer.role}.png`, getRoleByTrainerId(trainerId), 32, 32)],
        ...(hasExRoleUnlocked(trainerId) ? [[jData.locale.syncPairs.ex_role, getExRoleHtml(trainerId)]] : []),
        [jData.locale.syncPairs.potential_base, getStarsRarityString(trainerId)],
        [jData.locale.syncPairs.type, getTypeHtml(variation && variation.type > 0 ? variation.type : trainer.type)],
        [jData.locale.syncPairs.weakness, getTypeHtml(variation && variation.weakness > 0 ? variation.weakness : trainer.weakness)]
    ]));

    const summary = createNode("div", "pairSummary");
    summary.appendChild(infos);

    const descriptions = [agenderDescription(jData.lsd.trainerDescription[trainerId]), jData.lsd.monsterDescription[monsterBaseId]].filter(text => text);

    if (descriptions.length > 0) {
        const card = createCard(jData.locale.syncPairs.descriptions);
        descriptions.forEach(text => addCardText(card, text.replaceAll("\n", " ")));
        summary.appendChild(card);
    }

    const top = createNode("div", "pairTop");
    top.append(pictures, summary);
    contentDiv.appendChild(top);

    return summary;
}

function getTileBonusHtml(bonus) {
    return bonus > 0 ? ` <small class="tileBonus">+${bonus}</small>` : "";
}

function getStatRow(name, statValues, rarity, level, exRoleBonus, scale = 1, tileBonus = 0) {
    const breakPointLevels = [1, 30, 45, 100, 120, 140, 200];

    let tr = document.createElement("tr");
    let th = document.createElement("th");
    th.innerText = jData.locale.common[name];

    tr.appendChild(th);

    let pointBIdx = breakPointLevels.findIndex((a) => a >= level);
    let pointAIdx = pointBIdx - 1;

    let buildupParameter = filterBy(jData.proto.trainerBuildupParameter, "trainerId", syncPairSelect.value);
    let buildupBonus = 0;

    let numCols = 6 - rarity + 1;

    for (let i = 0; i < numCols; i++) {
        let statValue = statValues[pointAIdx] + (level - breakPointLevels[pointAIdx]) * (statValues[pointBIdx] - statValues[pointAIdx]) / (breakPointLevels[pointBIdx] - breakPointLevels[pointAIdx]);

        if (i > 0) {
            let buildupPowerups = jData.proto.trainerBuildupConfig.find(tbc => tbc.trainerBuildupConfigId === buildupParameter[i - 1].trainerBuildupConfigId).nbPowerups || 0;
            buildupBonus += buildupPowerups * buildupParameter[i - 1][name];
            statValue += buildupBonus;
        }

        statValue = Math.trunc(statValue * scale);

        // The bonus of the tiles is not multiplied by the scale of the form
        statValue += exRoleBonus + tileBonus;

        let td = document.createElement("td");

        if (scale > 1) {
            td.innerHTML = `<b style="color: green">${statValue}</b>`;
        }
        else if (scale < 1) {
            td.innerHTML = `<b style="color: darkred">${statValue}</b>`;
        }
        else {
            td.innerText = statValue;
        }

        td.insertAdjacentHTML("beforeend", getTileBonusHtml(tileBonus));
        tr.appendChild(td);
    }

    return tr;
}

function setStatsTable(input, statsDiv, monsterData, variation = null, hasExRole = false, exRoleCheckboxId = "") {
    if (input.value === "")
        return;

    statsDiv.innerHTML = "";

    let rarity = getTrainerRarity(syncPairSelect.value);
    let exRoleCheckbox = document.getElementById(exRoleCheckboxId);
    let exRoleStats = hasExRole && exRoleCheckbox && exRoleCheckbox.checked;

    let table = document.createElement("table");
    table.classList.add("bipcode", "cardTable", "statsTable");

    let headRow = document.createElement("tr");

    let statsMaxTh = document.createElement("th");
    statsMaxTh.innerText = jData.locale.syncPairs.max_stats;
    headRow.appendChild(statsMaxTh);

    for (let i = rarity; i <= 6; i++) {
        let th = document.createElement("th");
        th.innerText = (i === 6 ? "5+★" : `${i}★`);
        headRow.appendChild(th);
    }

    let exRoleBonus = { "hp": 0, "atk": 0, "spa": 0, "def": 0, "spd": 0, "spe": 0 };

    if (exRoleStats) {
        let exRoleId = getExRoleId(syncPairSelect.value);
        exRoleBonus = findBy(jData.proto.exRoleStatusUp, "roleId", exRoleId);
    }

    table.appendChild(headRow);

    const tileBonus = { "hp": 0, "atk": 0, "def": 0, "spa": 0, "spd": 0, "spe": 0 };
    selectedPanels.filter(({ ability }) => tileStats[ability.type]).forEach(({ ability }) => tileBonus[tileStats[ability.type]] += ability.value);

    Object.keys(tileBonus).forEach(stat => {
        const scale = variation && stat !== "hp" ? variation[`${stat}Scale`] / 100 : 1;
        table.appendChild(getStatRow(stat, monsterData[`${stat}Values`], rarity, input.value, exRoleBonus[stat], scale, tileBonus[stat]));
    });

    statsDiv.appendChild(table);
}

function setPairStats(contentDiv, monsterName, monsterId, monsterBaseId, formId, variation = null) {

    let monsterData = getMonsterById(monsterId);

    let statsH2 = document.createElement("h2");
    statsH2.innerText = jData.locale.syncPairs.stats;
    contentDiv.appendChild(statsH2);

    const hasExRole = hasExRoleUnlocked(syncPairSelect.value);
    const exRoleCheckboxId = `exRoleCheckbox-${monsterBaseId}-${formId}`;
    const levelsId = `defaultLevels-${monsterId}-${monsterBaseId}-${formId}`;

    const settings = createNode("fieldset", "statSettings", `<legend><b>${jData.locale.syncPairs.stats_settings}</b></legend>`
        + `<datalist id="${levelsId}">${[1, 110, 120, 125, 130, 135, 140, 150, 200].map(level => `<option value="${level}"></option>`).join("")}</datalist>`
        + `<label>${jData.locale.syncPairs.level}: <input type="number" class="levelInput" value="200" min="1" max="200" list="${levelsId}" /></label>`
        + (hasExRole ? `<label>${jData.locale.syncPairs.ex_role_unlocked}: <input type="checkbox" id="${exRoleCheckboxId}" /></label>` : ""));

    const lvlInput = settings.querySelector(".levelInput");
    const statsDiv = document.createElement("div");
    const updateStats = () => setStatsTable(lvlInput, statsDiv, monsterData, variation, hasExRole, exRoleCheckboxId);

    settings.querySelectorAll("input").forEach(input => input.addEventListener("change", updateStats));

    const statContainer = document.createElement("div");
    statContainer.append(settings, statsDiv);
    contentDiv.appendChild(statContainer);

    statsUpdaters.push(updateStats);
    updateStats();
}

/**
 * Name of a passive skill, followed by the skills it contains.
 */
function getPassiveNameHtml(passiveId) {
    const children = jData.proto.passiveSkillChild.find(psc => psc.passiveSkillId.toString() === passiveId.toString());
    const childrenNames = (children?.passiveSkillChildIds ?? []).map(id => getPassiveSkillName(id)).filter(name => name);

    return `<span>${getPassiveSkillName(passiveId)}</span>` + childrenNames.map(name => `<span class="subSkill">${name}</span>`).join("");
}

function addPassiveCard(cards, passiveId, isSpecialAwaking = false) {
    const descr = getPassiveSkillDescr(passiveId);

    if(getPassiveSkillName(passiveId) === undefined || descr === undefined) return;

    const icon = isSpecialAwaking ? `<img src="./data/sync-grids/icons/transcendance.png" width="25" height="25" alt="" />` : "";
    const card = createCard(icon + getPassiveNameHtml(passiveId));
    addCardText(card, descr);
    cards.appendChild(card);
}

function setPairPassives(contentDiv, monsterId, variation = null) {
    let tr = findBy(jData.proto.trainer, "trainerId", syncPairSelect.value);
    let mb = jData.proto.monsterBase.find(m => m.monsterBaseId === getMonsterBaseIdFromMonsterId(monsterId));

    let skillsH2 = document.createElement("h2");
    skillsH2.innerText = jData.locale.syncPairs.skills_title;
    contentDiv.appendChild(skillsH2);

    addSectionTitle(contentDiv, jData.locale.syncPairs.passive_skills);

    const cards = createNode("div", "cards");
    let specialAwaking = findBy(jData.proto.trainerSpecialAwaking, "trainerId", syncPairSelect.value);

    if (specialAwaking) {
        addPassiveCard(cards, specialAwaking["passiveSkillId"], true);
    }

    if(mb.formPassiveId > 0) {
        addPassiveCard(cards, mb.formPassiveId);
    }

    for (let i = 1; i <= 5; i++) {
        const passiveId = variation && variation[`passive${i}Id`] > 0 ? variation[`passive${i}Id`] : tr[`passive${i}Id`];

        if (passiveId === 0)
            continue;

        addPassiveCard(cards, passiveId);
    }

    contentDiv.appendChild(cards);
}

function setPairSuperAwakening(contentDiv) {
    let trsa = findBy(jData.proto.trainerSpecialAwaking, "trainerId", syncPairSelect.value);
    const role = findBy(jData.proto.trainer, "trainerId", syncPairSelect.value).role;

    if (!trsa || !role)
        return;

    const saEffect = Object.groupBy(filterBy(jData.proto.specialAwakingEffect, "roleId", role)
        .sort((a, b) => a.specialAwakingLevel - b.specialAwakingLevel), ({ specialAwakingLevel }) => specialAwakingLevel);

    let specialAwakingH2 = document.createElement("h2");
    specialAwakingH2.innerText = jData.locale.syncPairs.superawakening;
    contentDiv.appendChild(specialAwakingH2);

    const list = createNode("ol", "card awakening");

    for (let i = 1; i <= Object.keys(saEffect).length; i++) {
        const row = createNode("li", "", `<b>${i}</b>`);
        let effectCell = document.createElement("div");
        let titleEffectShown = false;

        for (let j = 0; j < saEffect[i].length; j++) {
            switch (saEffect[i][j].specialAwakingLevelEffect) {
                case 1:
                    if (!titleEffectShown) {
                        titleEffectShown = true;
                        effectCell.innerText = jData.lsd.specialAwakingLevelEffectDescription[`${saEffect[i][j].specialAwakingLevelEffect}`]
                            .replaceAll("\n", " ");
                    }

                    effectCell.innerHTML += "<br>" + jData.lsd.specialAwakingLevelEffectDescription[`${saEffect[i][j].specialAwakingLevelEffect}_element_${saEffect[i][j].arg1}`]
                        .replace("[Digit:3digits ]", saEffect[i][j].arg2);
                    break;

                case 2:
                    effectCell.innerText = jData.lsd.specialAwakingLevelEffectDescription[`${saEffect[i][j].specialAwakingLevelEffect}`]
                        .replaceAll("\n", " ")
                        .replace("[Digit:3digits ]", saEffect[i][j].arg2 / 100)
                    break;

                case 3:
                    effectCell.innerText = jData.lsd.specialAwakingLevelEffectDescription[`${saEffect[i][j].specialAwakingLevelEffect}`]
                        .replaceAll("\n", " ") + ` (x${saEffect[i][j].arg1 / 100})`;
                    break;

                case 4:
                    effectCell.innerText = jData.lsd.specialAwakingLevelEffectDescription[`${saEffect[i][j].specialAwakingLevelEffect}`].replaceAll("\n", " ") + ` (x${saEffect[i][j].arg1 / 100})`;
                    effectCell.innerHTML += "<br>" + jData.lsd.specialAwakingLevelEffectDescription[`${saEffect[i][j].specialAwakingLevelEffect}_element`].replaceAll("\n", " ") + ` (x${saEffect[i][j].arg1 / 100})`;
                    break;

                case 5:
                    effectCell.innerText = jData.lsd.specialAwakingLevelEffectDescription[`${saEffect[i][j].specialAwakingLevelEffect}`]
                        .replaceAll("\n", " ");
                    break;
            }
        }

        row.appendChild(effectCell);
        list.appendChild(row);
    }

    contentDiv.appendChild(list);
}

function getCookieItemImage(cookie) {
    return getItemImage(cookie.imageId, cookie.rarity);
}

function getCookieName(cookie) {
    if (cookie.potentialItemName === "")
        return jData.lsd.potentialItemName[cookie.itemId];

    return jData.lsd.potentialItemName[cookie.potentialItemName].replace("[Name:TrainerNameAndType ]", getTrainerName(cookie.trainerId));
}

function setPairLuckySkills(contentDiv) {
    let luckySkills = filterBy(jData.proto.potentialItem, "trainerId", syncPairSelect.value);

    if (luckySkills.length === 0)
        return;

    addSectionTitle(contentDiv, jData.locale.common.submenu_lucky_skills);

    luckySkills.forEach(ls => {
        let lot = jData.proto.potentialLot.filter(pl => parseInt(pl.potentialLotId) === ls.potentialLotId);
        let lotFullRate = lot.reduce((acc, val) => acc + val.rate, 0);

        // One card per cookie, which contains its skills
        const cookie = createCard(`<span>${getCookieName(ls)}</span>`, "cookie");
        const image = getCookieItemImage(ls);
        image.alt = "";
        cookie.firstChild.prepend(image);

        const skills = createNode("div", "cookieSkills", lot.map(({ potentialId, rate }) => `<div>`
            + `<div class="cookieSkill">${getPassiveNameHtml(potentialId)}<span class="cookieRate" title="${jData.locale.luckySkills.passive_drop_rate_title}">${Math.round(rate / lotFullRate * 100)}%</span></div>`
            + `${getPassiveSkillDescr(potentialId)}</div>`).join(""));

        cookie.appendChild(skills);
        contentDiv.appendChild(cookie);
    });
}

function setPairTeamSkills(contentDiv) {
    let tr = findBy(jData.proto.trainer, "trainerId", syncPairSelect.value);

    addSectionTitle(contentDiv, jData.locale.syncPairs.team_skills);

    const list = createNode("ul", "teamSkills");

    for (let i = 1; i <= 5; i++) {
        let ts = jData.proto.teamSkill.find(tsk => tsk.teamSkillId == tr[`teamSkill${i}Id`] && tsk.teamSkillPropNum === 1);

        if (!ts)
            continue;

        const li = document.createElement("li");
        li.innerText = jData.lsd.teamSkillTag[ts.teamSkillPropValue];
        list.appendChild(li);
    }

    contentDiv.appendChild(list);
}

function getTooltipMoveData(moveId) {
    let mov = jData.proto.move.find(m => m.moveId == moveId);
    let p = document.createElement("p");

    p.innerHTML += `<b>${jData.locale.syncPairs.move_description}:</b> ${getMoveDescr(moveId)}<br />`;

    if (mov.type > 0) {
        p.innerHTML += `<b>${jData.locale.syncPairs.move_type}:</b> ${jData.lsd.motifTypeName[mov.type]}<br />`;
    }
    p.innerHTML += `<b>${jData.locale.syncPairs.move_category}:</b> ${jData.locale.common.category_names[mov.category]}<br />`;
    if (mov.gaugeDrain) {
        p.innerHTML += `<b>${jData.locale.syncPairs.move_gauge}:</b> ${mov.gaugeDrain}<br />`;
    }
    if (mov.power > 0) {
        p.innerHTML += `<b>${jData.locale.syncPairs.move_power}:</b> ${mov.power + " - " + Math.floor(mov.power * 1.2)}<br />`;
    }
    if (mov.accuracy) {
        p.innerHTML += `<b>${jData.locale.syncPairs.move_accuracy}:</b> ${mov.accuracy}<br />`;
    }
    if (jData.lsd.moveTargetType[targetToId[mov.target]]) {
        p.innerHTML += `<b>${jData.locale.syncPairs.move_target}:</b> ${jData.lsd.moveTargetType[targetToId[mov.target]]}<br />`;
    }
    if (mov.uses) {
        p.innerHTML += `<b>${jData.locale.syncPairs.move_uses}:</b> ${mov.uses}<br />`;
    }

    return p;
}

function createPairMoveCard(moveId, convertNormalTo = -1, moveOverrideData = []) {
    let mov = jData.proto.move.find(m => m.moveId.toString() === moveId.toString());

    let moveOverrideType = -1;
    let doOverrideMove = false;

    let moveOverrideIsScalePower = false;
    let moveOverrideScaleValue = 100;

    let moveOverrideScaleGaugeType = 0;
    let moveOverrideScaleGaugeValue = 0;

    if(moveOverrideData.length > 0) {
        moveOverrideType = moveOverrideData[0];

        switch(moveOverrideType) {
            case 0:
                if(mov.category !== "Status") {
                    doOverrideMove = true;
                }
                break;

            case 1:
                if(mov.moveId === moveOverrideData[1]) {
                    doOverrideMove = true;
                }
                break;

            case 2:
                break;

            case 3:
                if(mov.user === "Pokemon") {
                    doOverrideMove = true;
                }
                break;

            case 4:
                if([moveOverrideData[1], moveOverrideData[6], moveOverrideData[7]].includes(mov.moveId)) {
                    doOverrideMove = true;
                }
                break;
        }

        moveOverrideIsScalePower = moveOverrideData[2];
        moveOverrideScaleValue = moveOverrideData[3];

        moveOverrideScaleGaugeType = moveOverrideData[4];
        moveOverrideScaleGaugeValue = moveOverrideData[5];
    }

    let power = mov.power;

    if(doOverrideMove && moveOverrideIsScalePower) {
        power = Math.floor(power * moveOverrideScaleValue / 100);
    }

    let gauge = mov.gaugeDrain;

    if(doOverrideMove && moveOverrideScaleGaugeType > 0) {
        if(moveOverrideScaleGaugeType === 1) {
            gauge = Math.floor(gauge * moveOverrideScaleGaugeValue / 100);
        } else if(moveOverrideScaleGaugeType === 2) {
            gauge += moveOverrideScaleGaugeValue;
        }
    }

    return createMoveCard(mov, {
        type: mov.type === 1 && convertNormalTo > 1 ? convertNormalTo : mov.type,
        power,
        gauge,
        isFull: true
    });
}

/**
 * Card of a move, without the values it does not have (no power, no limit of uses...).
 * isFull adds the values that the sync and max moves never have.
 */
function createMoveCard(mov, { type = mov.type, power = mov.power, gauge = 0, isFull = false } = {}) {
    const locale = jData.locale.syncPairs;
    const card = createCard(jData.lsd.moveName[mov.moveId].replaceAll("\n", " "), "moveCard");

    card.appendChild(createValues([
        [locale.move_type, type > 0 && getTypeHtml(type)],
        [locale.move_category, getCategoryHtml(mov.category)],
        [locale.move_power, mov.power > 0 && `<span class="movePower" data-move-id="${mov.moveId}" data-power="${power}">${power}-${Math.floor(power * 1.2)}</span>`],
        ...(isFull ? [[locale.move_accuracy, mov.accuracy > 0 && `<span class="moveAccuracy" data-move-id="${mov.moveId}" data-accuracy="${mov.accuracy}">${mov.accuracy}</span>`], [locale.move_gauge, gauge > 0 && getGaugeHtml(gauge)]] : []),
        [locale.move_target, jData.lsd.moveTargetType[targetToId[mov.target]]],
        ...(isFull ? [[locale.move_uses, mov.uses]] : [])
    ].filter(([, value]) => value)));

    addCardText(card, getMoveDescr(mov.moveId));

    return card;
}

/**
 * Power and accuracy of the moves, with the level of the moves and the selected tiles.
 */
function updateMoves() {
    const displayedIds = new Set([...document.querySelectorAll(".movePower, .moveAccuracy")].map(node => Number(node.dataset.moveId)));

    // Some moves have several ids with the same name (apart from the line breaks):
    // a tile whose move has no card improves the one of the same name
    const getKey = id => {
        const { group, power } = findBy(jData.proto.move, "moveId", id);
        return [group, power, jData.lsd.moveName[id].replace(/\s+/g, "")].join();
    };
    const isImproved = (tileMoveId, moveId) => tileMoveId === moveId || (!displayedIds.has(tileMoveId) && getKey(tileMoveId) === getKey(moveId));

    const getBonus = (abilityType, moveId) => selectedPanels
        .filter(({ ability }) => ability.type === abilityType && isImproved(ability.moveId, moveId))
        .reduce((sum, { ability }) => sum + ability.value, 0);

    document.querySelectorAll(".movePower").forEach(node => {
        const bonus = getBonus(9, Number(node.dataset.moveId));
        // 5 % for each level, then the tiles
        const power = Math.floor(node.dataset.power * (100 + 5 * (syncLevel - 1)) / 100);
        node.innerHTML = (power + bonus) + getTileBonusHtml(bonus);
    });

    document.querySelectorAll(".moveAccuracy").forEach(node => {
        const bonus = getBonus(10, Number(node.dataset.moveId));
        node.innerHTML = (Number(node.dataset.accuracy) + bonus) + getTileBonusHtml(bonus);
    });

    document.querySelectorAll(".movesLevel").forEach(node => node.innerText = ` (${syncLevel}/5)`);
}

function createSyncMoveCard(syncMoveId, tr) {
    const card = createMoveCard(findBy(jData.proto.move, "moveId", syncMoveId));

    if (hasExUnlocked(tr.trainerId)) {
        addCardText(card, getExSyncEffect(tr.role, tr.type), jData.locale.syncPairs.sync_move_ex_title);
    }

    if (hasExRoleUnlocked(tr.trainerId)) {
        addCardText(card, getExSyncEffect(getExRoleId(tr.trainerId), tr.type), jData.locale.syncPairs.sync_move_ex_role_title);
    }

    return card;
}

function addMoveCards(contentDiv, title, moveCards) {
    addSectionTitle(contentDiv, title);

    const cards = createNode("div", "cards");
    cards.append(...moveCards);
    contentDiv.appendChild(cards);
}

function setPairMoves(contentDiv, monsterId, variation = null) {
    let movesH2 = document.createElement("h2");
    movesH2.innerText = jData.locale.syncPairs.moves_title;
    movesH2.appendChild(createNode("span", "movesLevel"));
    contentDiv.appendChild(movesH2);

    let tr = findBy(jData.proto.trainer, "trainerId", syncPairSelect.value);

    let convertNormalTo = -1;
    let moveOverrideData = [];

    for(let i = 1; i <= 5; i++) {
        let passive = tr[`passive${i}Id`];

        if(variation && variation[`passive${i}Id`] > 0) {
            passive = variation[`passive${i}Id`];
        }
        convertNormalTo = Math.max(convertNormalTo, passiveSkillConvertsNormalMoveToType(passive));

        let pse = jData.proto.passiveSkillExtra.find(pse => pse.passiveId.toString() === passive.toString());

        if (moveOverrideData.length === 0 && pse && pse.moveOverrideParams.length > 0) {
            moveOverrideData = pse.moveOverrideParams;
        }
    }

    let mon = findBy(jData.proto.monster, "monsterId", monsterId);

    const moveCards = [];

    for (let i = 1; i <= 4; i++) {
        let moveId;

        if (variation && variation[`move${i}Id`] > -1) {
            moveId = variation[`move${i}Id`]
        } else if (mon && mon[`move${i}ChangeId`] > -1) {
            moveId = mon[`move${i}ChangeId`];
        } else {
            moveId = tr[`move${i}Id`];
        }

        if (moveId > -1) {
            moveCards.push(createPairMoveCard(moveId, convertNormalTo, moveOverrideData));
        }
    }

    addMoveCards(contentDiv, jData.locale.syncPairs.moves, moveCards);

    // Capacités Duo Dynamax

    let gmaxVar = jData.proto.monsterVariation.find(mv => mv.monsterId === monsterId && mv.form === 4);

    if (gmaxVar) {
        const maxMoves = [1, 2, 3, 4].map(i => gmaxVar[`moveDynamax${i}Id`]).filter(moveId => moveId > -1);
        addMoveCards(contentDiv, jData.locale.syncPairs.max_moves, maxMoves.map(moveId => createMoveCard(jData.proto.move.find(m => m.moveId == moveId))));
    }

    // Capacité Teracristal
    let teraMove = variation?.terastalMoveId ?? null;

    if (teraMove && teraMove > 0) {
        addMoveCards(contentDiv, jData.locale.syncPairs.tera_move, [createPairMoveCard(teraMove)]);
    }

    let syncMoveId = variation?.syncMoveId ?? mon.syncMoveId;
    syncMoveId = syncMoveId > 0 ? syncMoveId : mon.syncMoveId;

    addMoveCards(contentDiv, jData.locale.syncPairs.sync_move, [createSyncMoveCard(syncMoveId, tr)]);
}

/**
 * Full name of a tile, with a tooltip when its passive skill contains other ones.
 */
function getTileNameHtml(ability, value = ability.value) {
    return jData.lsd.abilityName[ability.type]
        .replace("[Digit:5digits ]", "+" + value)
        .replace("[Name:Ability ]", getDetailedPassiveSkillName(ability.passiveId))
        .replace("[Name:Move ]", jData.lsd.moveName[ability.moveId]).replace("\n", " ");
}

function getTileCategory(panel) {
    const isMaxMove = panel.type === "MovePowerAccuracyBoost" && findBy(jData.proto.move, "moveId", panel.ability.moveId).group === "Maxmove";
    return isMaxMove ? "MaxMove" : panel.type;
}

function appendGridCategory(list, panels, category) {
    panels = panels.filter(p => getTileCategory(p) === category)
        .sort((a, b) => a.level - b.level || a.cellId - b.cellId);

    if (panels.length === 0)
        return;

    const categoryName = createNode("h3", "tileCategory");
    categoryName.style.background = tileCategoryBackground[category];
    categoryName.innerText = jData.locale.syncPairs.sync_grid_ability_type_title[category] ?? jData.locale.syncPairs.max_moves;
    list.appendChild(categoryName);

    panels.forEach(p => {
        const tile = createNode("div", `card tile${p.isNew ? " newTile" : ""}`, `<div class="tileName">${getTileNameHtml(p.ability)}</div>`
            + `<div>${p.energyCost || "—"}</div><div>${p.orbCost}</div><div>${p.level}/5</div>`);

        if (p.ability.type === 11) {
            const effect = createNode("div", "tileEffect");
            effect.appendChild(getTooltipMoveData(p.ability.moveId));
            tile.appendChild(effect);
        }
        else if (p.ability.passiveId) {
            const effect = createNode("div", "tileEffect");
            effect.innerText = getPassiveSkillDescr(p.ability.passiveId);
            tile.appendChild(effect);
        }

        list.appendChild(tile);
    });
}

/**
 * Energy, orbs and list of the selected tiles in the panel of the sync grid, then stats and moves of the pair.
 */
function updateGridPanel() {
    selectedPanels = [...document.querySelectorAll("#grid g[selected]")].map(g => g.panel);

    setUsedEnergy(selectedPanels);
    setRequiredOrbs(selectedPanels);
    setSelectedTiles(selectedPanels);
    updateMoves();
    statsUpdaters.forEach(updateStats => updateStats());
}

function setUsedEnergy(selected) {
    const energy = selected.reduce((sum, panel) => sum + panel.energyCost, 0);
    const gauge = createNode("div", `energyGauge${energy > maxEnergy ? " tooMuch" : ""}`, `<div><div></div></div><span>${energy} / ${maxEnergy}</span>`);
    gauge.firstChild.firstChild.style.width = `${Math.min(100, energy / maxEnergy * 100)}%`;
    document.getElementById("energyCell").replaceChildren(gauge);
}

function setRequiredOrbs(selected) {
    const orbs = new Map();

    selected.flatMap(panel => panel.items).forEach(({ itemName, imageId, cost }) => {
        const orb = orbs.get(itemName) ?? { itemName, imageId, cost: 0 };
        orb.cost += cost;
        orbs.set(itemName, orb);
    });

    const list = createNode("ul", "requiredOrbs", [...orbs.values()]
        .sort((a, b) => a.imageId.localeCompare(b.imageId))
        .map(({ itemName, imageId, cost }) => `<li><img src="./data/item/${imageId}/${imageId}_128.png" width="64" height="64" alt="" /><b>×${cost}</b><small>${itemName}</small></li>`)
        .join(""));

    document.getElementById("orbCell").replaceChildren(orbs.size > 0 ? list : "—");
}

/**
 * List by category. The tiles that improve the same thing are on one line, with their total.
 */
function setSelectedTiles(selected) {
    const lines = new Map();

    selected.forEach(panel => {
        const { ability } = panel;
        const key = [ability.type, ability.moveId, ability.passiveId].join("-");
        const line = lines.get(key) ?? { ability, category: getTileCategory(panel), value: 0, count: 0 };
        line.value += ability.value;
        line.count++;
        lines.set(key, line);
    });

    const categories = Object.keys(tileCategoryBackground);
    const list = createNode("ul", "selectedTiles");

    [...lines.values()]
        .sort((a, b) => categories.indexOf(a.category) - categories.indexOf(b.category) || a.ability.type - b.ability.type || a.ability.moveId - b.ability.moveId)
        .forEach(({ ability, category, value, count }) => {
            const li = createNode("li", "", `<span>${getTileNameHtml(ability, value)}</span>${count > 1 ? `<small>×${count}</small>` : ""}`);
            li.style.setProperty("--category", tileCategoryBackground[category]);
            list.appendChild(li);
        });

    document.getElementById("tilesCell").replaceChildren(selected.length > 0 ? list : "—");
    document.getElementById("tilesCount").innerText = selected.length > 0 ? ` (${selected.length})` : "";
}

function suppressCellData(cell) {
    cell.removeAttribute("selected");
    updateGridPanel();
}

function setTileBackground(g) {
    let bgLayer = g.querySelector(".bg-layer");
    let iconLayer = g.querySelector(".icon-layer");
    let overlayLayer = g.querySelector(".overlay-layer");
    let lockedLayer = g.querySelector(".locked-layer");

    let tileIcon;
    let panelType = g.getAttribute("data-panel-type") || g.getAttribute("data-category");
    let dataLevel = g.getAttribute("data-level");

    const locked = dataLevel !== null && Number(dataLevel) > syncLevel;
    lockedLayer.style.display = locked ? "block" : "none";

    if (locked) {
        tileIcon = `locked-${dataLevel}`;

        if (g.getAttribute("selected") !== null) {
            suppressCellData(g)
        }
    }
    else {
        tileIcon = g.getAttribute("data-category");

        if (g.getAttribute("data-type") !== null) {
            tileIcon += `-${g.getAttribute("data-type")}`;
        }
    }

    if (g.getAttribute("selected") !== null) {
        overlayLayer.style.display = "block";

        let selectedSuffix = (panelType === 'arceuspanel' ? '' : '-selected');
        iconLayer.setAttribute("href", `./data/sync-grids/icons/${tileIcon + selectedSuffix}.png`);
        bgLayer.setAttribute("href", `./data/sync-grids/${panelType}-selected.png`);
    }
    else {
        overlayLayer.style.display = "none";
        iconLayer.setAttribute("href", `./data/sync-grids/icons/${tileIcon}.png`);
        bgLayer.setAttribute("href", `./data/sync-grids/${panelType}.png`);
    }
}

/**
 * Changes the level of the moves: some tiles are locked under the level they need.
 */
function setSyncLevel(level) {
    syncLevel = level;

    for (let i = 1; i < 6; i++) {
        document.getElementById(`syncLevel${i}`).style.backgroundImage = `url("./data/sync-grids/icons/level${i > syncLevel ? "-off" : ""}.png")`;
    }

    document.querySelectorAll("[data-level]").forEach(setTileBackground);
    updateGridPanel();
}

function changeSelection(g) {

    if (g.getAttribute("selected") !== null) {
        suppressCellData(g);
    }
    else {
        g.setAttribute("selected", '');
        updateGridPanel();
    }

    setTileBackground(g);

    syncGridShareManager.dirty = true;
}

// Abbreviated tile names, always shown over the tiles (data-slim/abbr/<lang>.json, see masters/tools/build-abbr.js).
// Without an abbreviation, the full name is used.
function getPassiveShortName(passiveId) {
    const full = getPassiveSkillName(passiveId) || "";
    const abbr = jData.slim.abbr;
    if (!abbr) return full;

    const id = passiveId.toString();
    let short = abbr.passive[id];
    if (short === undefined) {
        short = abbr.passive[Math.floor(Number(id) / 10).toString()];
        if (short === undefined) return full;
        // The rank is the number that ends the full name (half or full width digits)
        const rank = (full.match(/[0-9０-９]+$/) || [""])[0];
        short = short.replace("{{value}}", rank);
    }
    return short;
}

function getMoveShortName(moveId, genericCounts) {
    const abbr = jData.slim.abbr;
    const full = (jData.lsd.moveName[moveId] || "").replace(/\n/g, " ");
    if (!abbr) return full;

    // Like pomatools: a sync move or a trainer move is shown with a generic label,
    // unless the grid has several of them
    const kind = getGenericMoveKind(moveId);
    if (kind && genericCounts[kind] <= 1 && abbr.template[kind]) {
        return abbr.template[kind];
    }
    return abbr.move[moveId.toString()] ?? full;
}

// "sync" for a sync move, "trainer" for a trainer move, null otherwise (same rule as masters/tools/build-abbr.js)
function getGenericMoveKind(moveId) {
    const move = findBy(jData.proto.move, "moveId", moveId);
    if (!move) return null;
    if (move.group === "Sync") return "sync";
    if (move.user === "Trainer") return "trainer";
    return null;
}

function getTileShortName(panel, fullName, genericCounts) {
    const abbr = jData.slim.abbr;
    if (!abbr) return fullName;

    const a = panel.ability;
    const t = abbr.template;
    const fill = (template, values) => template.replace(/\{\{(\w+)\}\}/g, (m, k) => values[k] ?? "");

    switch (a.type) {
        case 1: case 2: case 3: case 4: case 5: case 6:
            return t.stat && abbr.stat[a.type] ? fill(t.stat, { stat: abbr.stat[a.type], value: a.value }) : fullName;
        case 7:
            return getPassiveShortName(a.passiveId);
        case 8:
            return t.movePassive
                ? fill(t.movePassive, { move: getMoveShortName(a.moveId, genericCounts), passive: getPassiveShortName(a.passiveId) })
                : fullName;
        case 9:
            return t.power ? fill(t.power, { move: getMoveShortName(a.moveId, genericCounts), value: a.value }) : fullName;
        case 10:
            return t.accuracy ? fill(t.accuracy, { move: getMoveShortName(a.moveId, genericCounts), value: a.value }) : fullName;
        case 11:
            return t.learn ? fill(t.learn, { move: getMoveShortName(a.moveId, genericCounts) }) : fullName;
    }
    return fullName;
}

const GRID_SCALE = 1.5;
// Tile names shown over the tiles (toggle in the grid tools); kept when another sync pair is chosen
// and remembered by the browser (localStorage can be unavailable, e.g. blocked by the user)
const TILE_LABELS_STORAGE_KEY = "masters-show-tile-names";
let showTileLabels = true;
try {
    showTileLabels = localStorage.getItem(TILE_LABELS_STORAGE_KEY) !== "0";
} catch (e) { /* shown by default */ }
const TILE_LABEL_FONT = "Arial, Helvetica, sans-serif";
// Every label uses the same font size, on up to 5 lines that follow the shape of the hexagon.
const TILE_LABEL_SIZE = 8.5;
const TILE_LABEL_WEIGHT = "normal";
const TILE_LABEL_LINE_HEIGHT = TILE_LABEL_SIZE * 1.08;
const TILE_LABEL_MAX_LINES = 5;
let tileLabelContext = null;

function measureTileLabel(text) {
    if (!tileLabelContext) {
        tileLabelContext = document.createElement("canvas").getContext("2d");
        tileLabelContext.font = `${TILE_LABEL_WEIGHT} ${TILE_LABEL_SIZE}px ${TILE_LABEL_FONT}`;
    }
    return tileLabelContext.measureText(text).width;
}

// Usable width of each line when the label has n lines, centered in the 69x60 hexagon
// (it is 69 wide in the middle and 35 wide at the top and bottom).
// "wide": used when a word does not fit otherwise, the lines then go up to the edge of the hexagon
// (the outlined text stays readable over the border of the tile).
function tileLabelLineWidths(n, wide = false) {
    const widths = [];
    for (let i = 0; i < n; i++) {
        const offset = Math.abs((i - (n - 1) / 2) * TILE_LABEL_LINE_HEIGHT) + TILE_LABEL_SIZE * 0.45;
        const hexagon = 2 * (34.5 - 17 * offset / 30);
        widths.push(wide ? Math.max(56, Math.min(64, hexagon)) : Math.max(50, Math.min(58, hexagon - 6)));
    }
    return widths;
}

// Greedy layout on the given line widths. Returns the lines, whether a word had to be cut,
// and whether the text needs more lines than there are widths.
function layoutTileLabel(tokens, widths, allowCut) {
    const lines = [];
    let cut = false;
    let current = "";
    const width = () => widths[Math.min(lines.length, widths.length - 1)];
    for (const token of tokens) {
        if (current.trim() === "" || measureTileLabel((current + token).trim()) <= width()) {
            current += token;
        } else {
            lines.push(current.trim());
            current = token.trimStart();
        }
        // A word wider than the line is cut by characters
        while (measureTileLabel(current.trim()) > width() && [...current.trim()].length > 1) {
            if (!allowCut) return null;
            const chars = [...current.trim()];
            let n = chars.length - 1;
            while (n > 1 && measureTileLabel(chars.slice(0, n).join("")) > width()) n--;
            lines.push(chars.slice(0, n).join(""));
            current = chars.slice(n).join("");
            cut = true;
        }
    }
    if (current.trim() !== "") lines.push(current.trim());
    return { lines, cut, overflow: lines.length > widths.length };
}

function wrapTileLabel(text) {
    // Break opportunities: spaces, after "-" and "/" in Latin scripts, between CJK characters.
    const tokens = text.match(/[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]|[^\s\-\/\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]+[\-\/]?|[\-\/]|\s+/g) || [text];
    // Fewest lines without cutting a word, then with wider outer lines, then with cut words
    // (masters/tools/build-abbr.js checks the names with the same rules: keep them in sync)
    for (const [wide, allowCut] of [[false, false], [true, false], [true, true]]) {
        for (let n = 1; n <= TILE_LABEL_MAX_LINES; n++) {
            const layout = layoutTileLabel(tokens, tileLabelLineWidths(n, wide), allowCut);
            if (layout && !layout.overflow) return layout.lines;
        }
    }
    // Too long for 5 lines: the last line ends with "…"
    const widths = tileLabelLineWidths(TILE_LABEL_MAX_LINES, true);
    const lines = (layoutTileLabel(tokens, widths, false) || layoutTileLabel(tokens, widths, true)).lines;
    lines.length = TILE_LABEL_MAX_LINES;
    let last = lines[TILE_LABEL_MAX_LINES - 1];
    const lastWidth = widths[TILE_LABEL_MAX_LINES - 1];
    while ([...last].length > 1 && measureTileLabel(last + "…") > lastWidth) last = [...last].slice(0, -1).join("");
    lines[TILE_LABEL_MAX_LINES - 1] = last.trimEnd() + "…";
    return lines;
}

function appendTileLabel(container, text) {
    const lines = wrapTileLabel(text);
    const size = TILE_LABEL_SIZE;
    const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
    label.classList.add("tile-label");
    label.setAttribute("x", "34.5");
    label.setAttribute("text-anchor", "middle");
    label.setAttribute("font-family", TILE_LABEL_FONT);
    label.setAttribute("font-weight", TILE_LABEL_WEIGHT);
    label.setAttribute("font-size", size);
    label.setAttribute("fill", "#ffffff");
    // Black outline at 80% opacity (like pomatools) around a regular weight text
    label.setAttribute("stroke", "#000000");
    label.setAttribute("stroke-opacity", "0.8");
    label.setAttribute("stroke-width", "1.8");
    label.setAttribute("stroke-linejoin", "round");
    label.setAttribute("paint-order", "stroke");
    label.setAttribute("aria-hidden", "true");
    label.style.pointerEvents = "none";
    label.style.userSelect = "none";

    const lineHeight = TILE_LABEL_LINE_HEIGHT;
    const firstY = 30 - (lines.length - 1) * lineHeight / 2 + size * 0.35;
    lines.forEach((line, i) => {
        const tspan = document.createElementNS("http://www.w3.org/2000/svg", "tspan");
        tspan.setAttribute("x", "34.5");
        tspan.setAttribute("y", (firstY + i * lineHeight).toFixed(2));
        tspan.textContent = line;
        label.appendChild(tspan);
    });
    container.appendChild(label);
}

function setGridPicker(ap, gridPickerDiv) {
    let gridWrapper = document.createElement("div");
    let gridDiv = document.createElement("div");

    let pickerDiv = document.createElement("div");

    gridPickerDiv.style.display = "flex";
    gridPickerDiv.style.justifyContent = "center";
    gridPickerDiv.style.flexWrap = "wrap"; // Allow wrapping for responsiveness
    gridPickerDiv.style.alignItems = "flex-start"; // Align items to top
    gridPickerDiv.style.rowGap = "20px"; // Between the grid and the tools, when they are below it

    gridWrapper.style.margin = "0";
    gridWrapper.style.overflow = "auto"; // Enable scrolling for responsiveness
    gridWrapper.style.maxWidth = "100%"; // Ensure it doesn't overflow the screen width
    gridWrapper.style.flex = "0 1 auto"; // Don't grow, allow shrinking. Keeps it close to pickerDiv.
    gridWrapper.style.textAlign = "center"; // Center the gridDiv inside

    pickerDiv.style.margin = "auto 25px";
    pickerDiv.style.flex = "0 0 auto"; // Keep natural size, wrap if needed

    gridWrapper.appendChild(gridDiv);
    gridPickerDiv.appendChild(gridWrapper);
    gridPickerDiv.appendChild(pickerDiv);

    // Move zoom controls to be inside gridPickerDiv but before gridWrapper
    // (This is handled in the main replacement block, but ensuring gridWrapper styles here)

    let maxX = 0, maxY = 0, maxZ = 0, minX = 0, minY = 0, minZ = 0;

    ap.forEach(panel => {
        if (panel.x > maxX) maxX = panel.x;
        if (panel.x < minX) minX = panel.x;
        if (panel.y > maxY) maxY = panel.y;
        if (panel.y < minY) minY = panel.y;
        if (panel.z > maxZ) maxZ = panel.z;
        if (panel.z < minZ) minZ = panel.z;
    });

    let allPanels = [...ap, { x: 0, y: 0, z: 0, isCenter: true }];

    // Number of different sync moves and trainer moves on this grid (a single one is shown with a generic label)
    const genericCounts = { sync: new Set(), trainer: new Set() };
    ap.forEach(p => {
        const kind = p.ability.moveId ? getGenericMoveKind(p.ability.moveId) : null;
        if (kind) genericCounts[kind].add(p.ability.moveId.toString());
    });
    genericCounts.sync = genericCounts.sync.size;
    genericCounts.trainer = genericCounts.trainer.size;

    let xValues = allPanels.map(p => p.x * 51);
    let yValues = allPanels.map(p => (p.y - p.z) * 30);

    let xMin = Math.min(...xValues);
    let xMax = Math.max(...xValues);
    let yMin = Math.min(...yValues);
    let yMax = Math.max(...yValues);

    let totalWidth = (xMax - xMin) + 69;
    let totalHeight = (yMax - yMin) + 60;

    let svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.id = "grid";
    // Tiles are drawn larger than their 69x60 layout so that their names can be read
    // (the tile images are 138x120, so they stay sharp).
    const displayWidth = totalWidth * GRID_SCALE;
    const displayHeight = totalHeight * GRID_SCALE;
    svg.setAttribute("width", displayWidth);
    svg.setAttribute("height", displayHeight);
    svg.setAttribute("viewBox", `0 0 ${totalWidth} ${totalHeight}`);
    svg.style.display = "block";
    svg.style.transformOrigin = "top left";
    svg.style.transition = "transform 0.2s ease";

    let tooltip = document.createElement("div");
    tooltip.classList.add("tooltip");
    tooltip.style.display = "none";
    tooltip.style.position = "absolute";
    tooltip.style.zIndex = "1000"; // High z-index to sit on top of everything
    tooltip.style.pointerEvents = "none";
    document.body.appendChild(tooltip); // Append to body to avoid clipping

    // Zoom and Auto-Resize Logic
    let currentZoom = 1;

    const updateZoom = () => {
        svg.style.transform = `scale(${currentZoom})`;
        gridDiv.style.width = `${displayWidth * currentZoom}px`;
        gridDiv.style.height = `${displayHeight * currentZoom}px`;
    };

    // Auto-resize observer (only when not manually zooming)
    let isManuallyZooming = false;
    let minZoom = 1; // Store the initial auto-fit zoom level
    const resizeObserver = new ResizeObserver(entries => {
        if (isManuallyZooming) return; // Don't auto-resize during manual zoom

        for (let entry of entries) {
            const availableWidth = entry.contentRect.width;
            if (availableWidth > 0 && availableWidth < displayWidth) {
                currentZoom = availableWidth / displayWidth;
            } else {
                currentZoom = 1;
            }
            minZoom = currentZoom; // Store this as the minimum zoom level
            updateZoom();
        }
    });

    // Not gridWrapper: it shrinks with the grid, so it would never see that there is more room again
    resizeObserver.observe(gridPickerDiv);

    // Pinch-to-Zoom Logic
    let initialPinchDistance = null;
    let initialZoom = null;
    let pinchCenterX = null;
    let pinchCenterY = null;

    gridWrapper.addEventListener("touchstart", (e) => {
        if (e.touches.length === 2) {
            isManuallyZooming = true; // Disable auto-resize
            initialPinchDistance = Math.hypot(
                e.touches[0].pageX - e.touches[1].pageX,
                e.touches[0].pageY - e.touches[1].pageY
            );
            initialZoom = currentZoom;

            // Calculate pinch center point relative to gridWrapper
            const rect = gridWrapper.getBoundingClientRect();
            pinchCenterX = ((e.touches[0].pageX + e.touches[1].pageX) / 2) - rect.left + gridWrapper.scrollLeft;
            pinchCenterY = ((e.touches[0].pageY + e.touches[1].pageY) / 2) - rect.top + gridWrapper.scrollTop;
        }
    }, { passive: false });

    gridWrapper.addEventListener("touchmove", (e) => {
        if (e.touches.length === 2 && initialPinchDistance !== null) {
            e.preventDefault(); // Prevent page zoom
            const currentDistance = Math.hypot(
                e.touches[0].pageX - e.touches[1].pageX,
                e.touches[0].pageY - e.touches[1].pageY
            );

            const scaleFactor = currentDistance / initialPinchDistance;
            // Amplify the zoom response for easier zooming (1.2x multiplier for smoother control)
            const amplifiedFactor = 1 + (scaleFactor - 1) * 1.2;
            let newZoom = initialZoom * amplifiedFactor;

            // Limit zoom levels (min = initial auto-fit, max = 3x for detailed viewing)
            if (newZoom < minZoom) newZoom = minZoom;
            if (newZoom > 3) newZoom = 3;

            currentZoom = newZoom;
            updateZoom();

            // Calculate scroll adjustment to keep pinch center fixed
            // The pinch center should remain at the same position in the viewport
            const rect = gridWrapper.getBoundingClientRect();
            const viewportCenterX = ((e.touches[0].pageX + e.touches[1].pageX) / 2) - rect.left;
            const viewportCenterY = ((e.touches[0].pageY + e.touches[1].pageY) / 2) - rect.top;

            gridWrapper.scrollLeft = pinchCenterX * (newZoom / initialZoom) - viewportCenterX;
            gridWrapper.scrollTop = pinchCenterY * (newZoom / initialZoom) - viewportCenterY;
        }
    }, { passive: false });

    gridWrapper.addEventListener("touchend", (e) => {
        if (e.touches.length < 2) {
            initialPinchDistance = null;
            initialZoom = null;
            pinchCenterX = null;
            pinchCenterY = null;
            // Don't re-enable auto-resize - keep manual zoom control
        }
    });

    // Create layers for Z-indexing
    let visualsLayer = document.createElementNS("http://www.w3.org/2000/svg", "g");
    let interactionLayer = document.createElementNS("http://www.w3.org/2000/svg", "g");

    // Tile names go above all the tiles, so that a long name is never hidden by the next tile
    let labelsLayer = document.createElementNS("http://www.w3.org/2000/svg", "g");
    labelsLayer.classList.add("tile-labels");
    if (!showTileLabels) labelsLayer.style.display = "none";

    svg.appendChild(visualsLayer);
    svg.appendChild(labelsLayer);
    svg.appendChild(interactionLayer);

    gridDiv.appendChild(svg);
    gridDiv.style.position = "relative";
    gridDiv.style.overflow = "hidden"; // Contain the scaled SVG
    gridDiv.id = "gridDiv";

    const addTile = (panel, isCenter) => {
        // Visual Group (Images)
        let gVisual = document.createElementNS("http://www.w3.org/2000/svg", "g");
        // Interaction Group (Polygon)
        let gInteraction = document.createElementNS("http://www.w3.org/2000/svg", "g");

        let pX = panel.x * 51;
        let pY = (panel.y - panel.z) * 30;

        let svgX = pX - xMin;
        let svgY = totalHeight - (pY - yMin) - 60;

        gVisual.setAttribute("transform", `translate(${svgX}, ${svgY})`);
        gInteraction.setAttribute("transform", `translate(${svgX}, ${svgY})`);

        let bgImg = document.createElementNS("http://www.w3.org/2000/svg", "image");
        bgImg.setAttribute("width", "69");
        bgImg.setAttribute("height", "60");
        bgImg.classList.add("bg-layer");

        let iconImg = document.createElementNS("http://www.w3.org/2000/svg", "image");
        iconImg.setAttribute("width", "69");
        iconImg.setAttribute("height", "60");
        iconImg.classList.add("icon-layer");

        let overlayImg = document.createElementNS("http://www.w3.org/2000/svg", "image");
        overlayImg.setAttribute("width", "69");
        overlayImg.setAttribute("height", "60");
        overlayImg.setAttribute("href", "./data/sync-grids/selected-overlay.png");
        overlayImg.classList.add("overlay-layer");
        overlayImg.style.display = "none";

        // Black filter over a locked tile, under its name (shown by setTileBackground)
        let lockedOverlay = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
        lockedOverlay.setAttribute("points", "17,0 52,0 69,30 52,60 17,60 0,30");
        lockedOverlay.setAttribute("fill", "#000000");
        lockedOverlay.setAttribute("fill-opacity", "0.25");
        lockedOverlay.classList.add("locked-layer");
        lockedOverlay.style.display = "none";

        let polygon = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
        // Standard hexagon points
        polygon.setAttribute("points", "17,0 52,0 69,30 52,60 17,60 0,30");
        polygon.setAttribute("style", "fill: white; fill-opacity: 0; cursor: pointer; pointer-events: all;");

        if (isCenter) {
            bgImg.setAttribute("href", "./data/sync-grids/center.png");
            gVisual.appendChild(bgImg);
        } else {
            gVisual.appendChild(bgImg);
            gVisual.appendChild(iconImg);
            gVisual.appendChild(overlayImg);
            gVisual.appendChild(lockedOverlay);

            // Polygon goes to interaction group
            gInteraction.appendChild(polygon);

            if (panel.level > 1) gVisual.setAttribute("data-level", panel.level);

            switch (panel.ability.type) {
                case 1: case 2: case 3: case 4: case 5: case 6:
                    gVisual.setAttribute("data-category", "statsup");
                    break;
                case 7:
                    gVisual.setAttribute("data-category", "passiveskill");
                    break;
                case 8:
                    gVisual.setAttribute("data-category", "moveeffect");
                    break;
                case 9: case 10:
                    let m = findBy(jData.proto.move, "moveId", panel.ability.moveId);
                    if (m.group === "Sync") {
                        gVisual.setAttribute("data-category", "syncmove");
                    } else if (m.group === "Maxmove") {
                        gVisual.setAttribute("data-category", "maxmove");
                    } else {
                        gVisual.setAttribute("data-type", m.type.toString());
                        gVisual.setAttribute("data-category", "movepowerup");
                    }
                    break;
                case 11:
                    gVisual.setAttribute("data-category", "learnmove");
            }

            if (panel.conditionIds.filter(cid => cid >= 16 && cid <= 19).length > 0) {
                gVisual.setAttribute("data-panel-type", "arceuspanel");
            }

            gVisual.panel = panel;
            gVisual.setAttribute("data-energy", panel.energyCost);
            gVisual.setAttribute("data-orbs", panel.orbCost);
            gVisual.setAttribute("data-cell-id", panel.cellId);
            gVisual.setAttribute("data-passive-id", panel.ability.passiveId);

            let text = jData.lsd.abilityName[panel.ability.type]
                .replace("[Digit:5digits ]", "+" + panel.ability.value)
                .replace("[Name:Ability ]", getPassiveSkillName(panel.ability.passiveId))
                .replace("[Name:Move ]", jData.lsd.moveName[panel.ability.moveId]).replace("\n", " ");

            gVisual.setAttribute("data-tile-name", text);
            let gLabel = document.createElementNS("http://www.w3.org/2000/svg", "g");
            gLabel.setAttribute("transform", `translate(${svgX}, ${svgY})`);
            appendTileLabel(gLabel, getTileShortName(panel, text, genericCounts));
            labelsLayer.appendChild(gLabel);

            polygon.addEventListener("click", () => changeSelection(gVisual));

            polygon.addEventListener("mouseenter", (e) => {
                if (panel.level <= syncLevel) {
                    polygon.style.fillOpacity = "0.25";
                } else {
                    polygon.style.cursor = "default";
                }

                tooltip.innerHTML = "";
                let titleP = document.createElement("p");
                titleP.style.textAlign = "center";
                titleP.innerHTML = `<b>${text}</b>`;
                tooltip.appendChild(titleP);

                if (panel.ability.type === 11) {
                    tooltip.appendChild(getTooltipMoveData(panel.ability.moveId));
                } else if (panel.ability.passiveId) {
                    tooltip.innerHTML += `<p><b>${jData.locale.syncPairs.sync_grid_tile_description_tooltip}:</b> ${getPassiveSkillDescr(panel.ability.passiveId)}`;
                }

                tooltip.innerHTML += `<p><b>${jData.locale.syncPairs.sync_grid_tile_items_tooltip}:</b><br />${panel.items.map(i => `${i.itemName} x${i.cost}`).join("<br />")}</p>`;
                tooltip.innerHTML += `<p><b>${jData.locale.syncPairs.sync_grid_tile_energy_tooltip}:</b> ${panel.energyCost}</p>`;

                tooltip.style.display = "block";

                // Calculate position relative to viewport + scroll
                const tileRect = gVisual.getBoundingClientRect();
                const tooltipRect = tooltip.getBoundingClientRect();

                // Center horizontally over the tile
                let left = tileRect.left + (tileRect.width / 2) - (tooltipRect.width / 2) + window.scrollX;

                // Position above the tile
                let top = tileRect.top - tooltipRect.height - 10 + window.scrollY;

                // Flip if going off-screen (top edge)
                if (top < window.scrollY) {
                    top = tileRect.bottom + 10 + window.scrollY;
                    tooltip.classList.add("flipped");
                } else {
                    tooltip.classList.remove("flipped");
                }

                // Adjust if going off-screen (left edge)
                if (left < 0) left = 0;

                tooltip.style.left = `${left}px`;
                tooltip.style.top = `${top}px`;
                tooltip.style.bottom = "auto";
            });

            polygon.addEventListener("mouseleave", () => {
                polygon.style.fillOpacity = "0";
                tooltip.style.display = "none";
            });

            setTileBackground(gVisual);
        }

        visualsLayer.appendChild(gVisual);
        interactionLayer.appendChild(gInteraction);
    };

    addTile({ x: 0, y: 0, z: 0 }, true);
    ap.forEach(p => addTile(p, false));

    let controlTbl = document.createElement("table");
    controlTbl.classList.add("bipcode", "cardTable");
    controlTbl.style.textAlign = "center";
    controlTbl.style.width = "250px";

    let tr = document.createElement("tr");
    let capaTitle = document.createElement("th");
    capaTitle.innerText = jData.locale.syncPairs.sync_pair_level;
    capaTitle.colSpan = 2;

    tr.appendChild(capaTitle);
    controlTbl.appendChild(tr);

    tr = document.createElement("tr");
    let capaCell = document.createElement("td");
    capaCell.colSpan = 2;

    let levelContainer = document.createElement("span");
    levelContainer.style.display = "flex";
    levelContainer.style.justifyContent = "space-around";

    for (let i = 1; i < 6; i++) {
        let levelDiv = document.createElement("div");
        levelDiv.style.backgroundImage = `url("./data/sync-grids/icons/level${i > syncLevel ? "-off" : ""}.png")`;
        levelDiv.style.backgroundRepeat = "no-repeat";
        levelDiv.style.backgroundSize = "contain";
        levelDiv.style.cursor = "pointer";
        levelDiv.style.width = "30px";
        levelDiv.style.height = "27px";
        levelDiv.style.order = i.toString();
        levelDiv.setAttribute("data-sync-level", `${i}`);
        levelDiv.id = `syncLevel${i}`

        levelDiv.addEventListener("click", () => setSyncLevel(i));

        levelContainer.appendChild(levelDiv);
    }

    capaCell.appendChild(levelContainer);
    tr.appendChild(capaCell);
    controlTbl.appendChild(tr);

    tr = document.createElement("tr");
    let energyLimitTitle = document.createElement("th");
    energyLimitTitle.innerText = jData.locale.syncPairs.sync_grid_energy_level;
    energyLimitTitle.colSpan = 2;

    // Some grids (event orbs) do not use energy
    const usesEnergy = ap.some(panel => panel.energyCost > 0);
    tr.hidden = !usesEnergy;

    tr.appendChild(energyLimitTitle);
    controlTbl.appendChild(tr);

    tr = document.createElement("tr");
    let energyLimitCell = document.createElement("td");
    energyLimitCell.colSpan = 2;
    tr.hidden = !usesEnergy;

    let energyContainer = document.createElement("div");
    energyContainer.classList.add("radio-container");

    let radioTileGroup = document.createElement("div");
    radioTileGroup.classList.add("radio-tile-group");

    for (let i = 0; i < 6; i++) {
        let inputContainer = document.createElement("div");
        inputContainer.classList.add("input-container");

        let input = document.createElement("input");
        input.id = `energy-${60 + (i * 2)}`;
        input.classList.add("radio-button");
        input.type = "radio";
        input.name = "energy-radio";

        input.addEventListener("click", () => {
            maxEnergy = 60 + (i * 2);
            updateGridPanel();
        })

        if (i === 0) {
            input.checked = true;
            maxEnergy = 60;
        }

        let radioTile = document.createElement("div");
        radioTile.classList.add("radio-tile");

        let radioLabel = document.createElement("label");
        radioLabel.setAttribute("for", `energy-${60 + (i * 2)}`);
        radioLabel.classList.add("radio-tile-label");
        radioLabel.innerText = `${60 + (i * 2)}`

        radioTile.appendChild(radioLabel);

        inputContainer.appendChild(input);
        inputContainer.appendChild(radioTile);

        radioTileGroup.appendChild(inputContainer);
    }

    energyContainer.appendChild(radioTileGroup);

    energyLimitCell.appendChild(energyContainer);
    tr.appendChild(energyLimitCell);
    controlTbl.appendChild(tr);

    tr = document.createElement("tr");
    let energyTitle = document.createElement("th");
    energyTitle.innerText = jData.locale.syncPairs.sync_grid_energy;
    energyTitle.colSpan = 2;

    tr.hidden = !usesEnergy;

    tr.appendChild(energyTitle);
    controlTbl.appendChild(tr);

    tr = document.createElement("tr");
    let energyCell = document.createElement("td");
    energyCell.id = "energyCell";
    energyCell.colSpan = 2;
    tr.hidden = !usesEnergy;

    tr.appendChild(energyCell);
    controlTbl.appendChild(tr);

    tr = document.createElement("tr");
    let orbTitle = document.createElement("th");
    orbTitle.innerText = jData.locale.syncPairs.sync_orbs;
    orbTitle.colSpan = 2;

    tr.appendChild(orbTitle);
    controlTbl.appendChild(tr);

    tr = document.createElement("tr");
    let orbCell = document.createElement("td");
    orbCell.id = "orbCell";
    orbCell.colSpan = 2;

    tr.appendChild(orbCell);
    controlTbl.appendChild(tr);

    tr = document.createElement("tr");
    let tilesTitle = document.createElement("th");
    tilesTitle.innerText = jData.locale.syncPairs.sync_grid_selected_tiles;
    tilesTitle.colSpan = 2;

    let tilesCount = document.createElement("span");
    tilesCount.id = "tilesCount";
    tilesTitle.appendChild(tilesCount);

    tr.appendChild(tilesTitle);
    controlTbl.appendChild(tr);

    tr = document.createElement("tr");
    let tilesCell = document.createElement("td");
    tilesCell.id = "tilesCell";
    tilesCell.colSpan = 2;
    tilesCell.style.fontWeight = "bold";

    tr.appendChild(tilesCell);
    controlTbl.appendChild(tr);

    tr = document.createElement("tr");
    let toolsTitle = document.createElement("th");
    toolsTitle.innerText = jData.locale.syncPairs.sync_grid_tools;
    toolsTitle.colSpan = 2;

    tr.appendChild(toolsTitle);
    controlTbl.appendChild(tr);

    tr = document.createElement("tr");

    let resetCell = document.createElement("td");
    resetCell.id = "resetCell";

    let resetButton = document.createElement("button");
    resetButton.innerText = jData.locale.syncPairs.sync_grid_reset;
    resetButton.classList.add("blueBtn");
    resetButton.addEventListener("click",
        () => {
            document.querySelectorAll("#grid g[selected]").forEach(g => {
                g.removeAttribute("selected");
                setTileBackground(g);
            });
            updateGridPanel();
        }
    );

    resetCell.appendChild(resetButton);

    tr.appendChild(resetCell);

    let exportCell = document.createElement("td");
    exportCell.id = "exportCell";

    let exportButton = document.createElement("button");
    exportButton.innerText = jData.locale.syncPairs.sync_grid_export;
    exportButton.classList.add("orangeBtn");
    exportButton.addEventListener("click", () =>
        loadLibs("htmlToImage", "fileSaver")
            .then(() => htmlToImage.toPng(document.getElementById("grid")))
            .then(function (dataUrl) {
                saveAs(dataUrl, "sync-grid.png");
            })
    );

    exportCell.appendChild(exportButton);
    tr.appendChild(exportCell);
    controlTbl.appendChild(tr);

    tr = document.createElement("tr");

    let copyUrlCell = document.createElement("td");
    copyUrlCell.id = "copyUrlCell";
    let copyUrlButton = document.createElement("button");
    copyUrlButton.innerText = jData.locale.syncPairs.sync_grid_copy_url;
    copyUrlButton.classList.add("orangeBtn");
    copyUrlButton.addEventListener("click", () => {
        syncGridShareManager.copyUrl().then((res) => {
            if (res)
                showToast(jData.locale.syncPairs.copy_success, "success");
            else
                showToast(jData.locale.syncPairs.copy_failure, "error");
        });
    });
    copyUrlCell.appendChild(copyUrlButton);
    tr.appendChild(copyUrlCell);
    controlTbl.appendChild(tr);

    let shareCell = document.createElement("td");
    shareCell.id = "shareCell";
    let shareButton = document.createElement("button");
    shareButton.innerText = jData.locale.syncPairs.sync_grid_share;
    shareButton.classList.add("orangeBtn");
    shareButton.addEventListener("click", syncGridShareManager.shareBuild);
    shareCell.appendChild(shareButton);
    tr.appendChild(shareCell);
    controlTbl.appendChild(tr);

    tr = document.createElement("tr");
    let labelsCell = document.createElement("td");
    labelsCell.colSpan = 2;
    let labelsToggle = document.createElement("label");
    labelsToggle.style.cursor = "pointer";
    let labelsCheckbox = document.createElement("input");
    labelsCheckbox.type = "checkbox";
    labelsCheckbox.id = "tileLabelsToggle";
    labelsCheckbox.checked = showTileLabels;
    labelsCheckbox.addEventListener("change", () => {
        showTileLabels = labelsCheckbox.checked;
        try {
            localStorage.setItem(TILE_LABELS_STORAGE_KEY, showTileLabels ? "1" : "0");
        } catch (e) { /* only kept until the page is closed */ }
        document.querySelectorAll("#grid .tile-labels").forEach(g => g.style.display = showTileLabels ? "" : "none");
    });
    labelsToggle.appendChild(labelsCheckbox);
    labelsToggle.append(" " + (jData.locale.syncPairs.sync_grid_show_tile_names ?? "Show tile names"));
    labelsCell.appendChild(labelsToggle);
    tr.appendChild(labelsCell);
    controlTbl.appendChild(tr);

    pickerDiv.appendChild(controlTbl);

    syncGridShareManager.init(gridDiv);
}

/**
 * Orbs of the academy events: the generic item ends with 1 to 5 (red, green, blue, yellow, grey)
 */
function getEventOrbImageId(itemId) {
    const { itemName } = findBy(jData.proto.academyItem, "academyItemNameId", itemId);
    return `i200_000${itemName % 10 - 1}_00`;
}

function setSyncGrid() {

    let charaScheduleId = new Set(jData.proto.schedule.map(s => s.scheduleId));
    let ap = filterBy(jData.proto.abilityPanel, "trainerId", syncPairSelect.value)
        .map(ap => {
            ap.ability = findBy(jData.proto.ability, "abilityId", ap.abilityId);
            ap.level = 1;
            ap.conditionIds.forEach(cid => {
                let releaseCon = findBy(jData.proto.abilityReleaseCondition, "conditionId", cid);

                switch (releaseCon.type) {
                    case 6:
                    case 7:
                        ap.level = releaseCon.parameter;
                }
            });
            ap.items = [];
            ap.releaseItemSet = findBy(jData.proto.abilityPanelReleaseItemSet, "abilityPanelId", ap.cellId);

            if (ap.orbCost > 0 && !ap.releaseItemSet) {
                ap.items.push({ "itemName": jData.lsd.abilityItemName["2"], "imageId": "i056_0001_00", "cost": ap.orbCost });
            }

            for (let i = 1; ap.releaseItemSet && ap.releaseItemSet[`item${i}`] !== "0" && i <= 3; i++) {
                const itemId = ap.releaseItemSet[`item${i}`];
                ap.items.push({ "itemName": getItemName(itemId), "imageId": getEventOrbImageId(itemId), "cost": ap.releaseItemSet[`item${i}Qty`] });
            }
            ap.type = getAbilityType(ap.ability);
            ap.isNew = charaScheduleId.has(ap.scheduleId);
            return ap;
        })
        .reduce((acc, curr) => {
            let cell = acc.find(a => a.cellId === curr.cellId);

            if (cell) {
                if (cell.version < curr.version) {
                    acc = acc.filter(a => a.cellId !== curr.cellId);
                    acc.push(curr);
                }

                return acc;
            }

            acc = acc.concat(curr);
            return acc;
        }, []);

    if (ap.length === 0)
        return;

    let container = document.getElementById("syncGridContainer");
    let gridPickerDiv = document.createElement("div");
    gridPickerDiv.style.textAlign = "center";

    setGridPicker(ap, gridPickerDiv);

    container.innerHTML = `<br /><h2>${jData.locale.syncPairs.sync_grid_title} (${ap.length} ${jData.locale.syncPairs.sync_grid_tiles})</h2>`;
    container.appendChild(gridPickerDiv);
    updateGridPanel();
    container.appendChild(document.createElement("br"));

    const list = createNode("div", "tileList");
    const headHtml = ["upgrade", "required_energy", "required_orbs", "required_pair_level"]
        .map(key => `<div>${jData.locale.syncPairs[`sync_grid_tile_${key}_title`]}</div>`).join("");

    // The second one is above the second column, on wide screens only
    const secondHead = createNode("div", "tileHead", headHtml);
    secondHead.ariaHidden = "true";
    list.append(createNode("div", "tileHead", headHtml), secondHead);

    Object.keys(tileCategoryBackground).forEach(category => appendGridCategory(list, ap, category));

    container.appendChild(list);

    syncGridShareManager.refresh();

    const initial = syncGridShareManager.readTokenFromURL();
    if (initial) {
        syncGridShareManager.applyState(initial);

        requestAnimationFrame(() => {
            const target = document.querySelector('#gridDiv');
            if (target) {
                window.scrollTo({
                    top: target.getBoundingClientRect().top + window.scrollY - 125,
                    behavior: 'smooth'
                });
            }
        })
    }
}

function setTabContent(contentDiv, monsterName, monsterId, monsterBaseId, formId, variation = null) {
    const summary = setPairOverview(contentDiv, monsterName, monsterId, monsterBaseId, variation);
    setPairStats(summary, monsterName, monsterId, monsterBaseId, formId, variation);
    setPairSuperAwakening(summary);
    setPairPassives(contentDiv, monsterId, variation);
    setPairTeamSkills(contentDiv);
    setPairLuckySkills(contentDiv);
    setPairMoves(contentDiv, monsterId, variation);
}

function createTab(monsterId, monTabs, tabContentDiv, pushState = false, isDefault = false, variation = null) {
    let monsterBaseId = 0;
    let formId = 0;
    let monsterName;

    if (variation) {
        formId = variation.formId;
        monsterBaseId = getMonsterBaseIdFromActorId(variation.actorId);
        monsterName = getNameByMonsterBaseId(monsterBaseId, formId);
    } else {
        monsterBaseId = getMonsterBaseIdFromMonsterId(monsterId);
        monsterName = getMonsterNameByMonsterId(monsterId);
    }

    let miBtn = document.createElement("button");
    miBtn.classList.add("tabLinks");
    miBtn.innerHTML = monsterName;
    miBtn.id = `btn-${monsterId}-${monsterBaseId}-${formId}`;
    miBtn.addEventListener("click", () => switchTab(monsterId, monsterBaseId, formId));
    monTabs.appendChild(miBtn);

    let contentDiv = document.createElement("div");
    contentDiv.id = `${monsterId}-${monsterBaseId}-${formId}`;
    contentDiv.classList.add("tabContent");

    setTabContent(contentDiv, monsterName, monsterId, monsterBaseId, formId, variation);

    tabContentDiv.appendChild(contentDiv);

    if (isDefault) {
        switchTab(monsterId, monsterBaseId, formId, pushState);
    }
}

let pairInfosRequest = 0;

function setPairInfos(id, pushState = false) {
    const request = ++pairInfosRequest;

    if (arePairPanelsLoaded(id)) {
        renderPairInfos(id, pushState);
        return;
    }

    loadPairPanels(id)
        .then(() => {
            // Ignore the answer if another pair was requested in the meantime
            if (request === pairInfosRequest) {
                renderPairInfos(id, pushState);
            }
        })
        .catch(() => loadingIndicator.showError());
}

function renderPairInfos(id, pushState = false) {
    let pairEvolutions = filterBy(jData.proto.monsterEvolution, "trainerId", id);
    let monsterIds = [];
    let pairVariations = {};

    let title = document.createElement("h1");
    title.textContent = getPairName(id);

    selectedPanels = [];
    statsUpdaters = [];
    syncPairDiv.innerHTML = "";
    syncPairDiv.appendChild(title);

    if (NOT_IMPLEMENTED.includes(id)) {
        let warning = document.createElement("div");
        warning.style.backgroundColor = "red";
        warning.style.color = "white";
        warning.style.textAlign = "center";
        warning.style.fontSize = "2em";
        warning.style.padding = "5px";
        warning.style.fontWeight = "bold";
        warning.style.marginBottom = "20px";

        warning.innerText = "WARNING : This sync pair has some new features that are not fully supported yet. Some information might change after I'm done adding support for it!";

        syncPairDiv.appendChild(warning);
    }

    let monTabs = document.createElement("div");
    monTabs.classList.add("tab");
    syncPairDiv.appendChild(monTabs);

    let tabContentDiv = document.createElement("div");
    tabContentDiv.id = "tabContentDiv";
    syncPairDiv.appendChild(tabContentDiv);

    monsterIds.push(findBy(jData.proto.trainer, "trainerId", id).monsterId);
    pairEvolutions.forEach(pe => monsterIds.push(pe.monsterIdNext));

    for (let i = 0; i < monsterIds.length; i++) {
        if (i === (monsterIds.length - 1)) {
            createTab(monsterIds[i], monTabs, tabContentDiv, pushState, true);
        } else {
            createTab(monsterIds[i], monTabs, tabContentDiv, pushState);
        }

        let variations = jData.proto.monsterVariation.filter(mv => mv.monsterId === monsterIds[i]);
        let enhancements = jData.proto.monsterEnhancement.filter(me => me.monsterIdCurrent === monsterIds[i] && me.type !== "2");

        if (enhancements.length > 0) {
            enhancements.forEach(e => {
                variations.push(...filterBy(jData.proto.monsterVariation, "monsterId", e.monsterIdNext));
            });
        }

        if (variations.length > 0) {
            pairVariations[monsterIds[i]] = variations;

            for (const v of variations) {
                if (v.form !== 4)    // Ne pas inclure les Gigamax
                    createTab(monsterIds[i], monTabs, tabContentDiv, pushState, false, v)
            }
        }
    }

    setSyncGrid();

    if (isAdminMode) {
        dataArea.value = getPairBipCode(syncPairSelect.value);
    }
}

function setUrlMonsterInfos(monsterId, baseId, formId, pushState) {

    const url = new URL(window.location);

    if (url.searchParams.get('pair') !== syncPairSelect.value) {
        url.searchParams.set('pair', syncPairSelect.value);
    }

    url.searchParams.set('monsterId', monsterId);
    url.searchParams.set('baseId', baseId);
    url.searchParams.set('formId', formId);
    url.hash = "";

    if (pushState)
        window.history.pushState(null, '', url.toString());
}

const CLOSED_LISTS_KEY = "duoClosedLists";

/**
 * Card that can be closed, with a list of links to sync pairs. The choice is kept for the next visits.
 */
function createPairList(key, title, pairs) {
    let closedLists = [];

    try {
        closedLists = JSON.parse(localStorage.getItem(CLOSED_LISTS_KEY)) ?? [];
    } catch (e) { /* no storage: the list is open */ }

    const details = createNode("details", "card");
    details.open = !closedLists.includes(key);

    const summary = createNode("summary", "cardTitle");
    summary.innerText = title;
    details.appendChild(summary);

    details.addEventListener("toggle", () => {
        try {
            const closed = new Set(JSON.parse(localStorage.getItem(CLOSED_LISTS_KEY)) ?? []);
            details.open ? closed.delete(key) : closed.add(key);
            localStorage.setItem(CLOSED_LISTS_KEY, JSON.stringify([...closed]));
        } catch (e) { /* only kept until the page is closed */ }
    });

    const ul = document.createElement("ul");

    for (const { trainerId, detail } of pairs) {
        const url = new URL(window.location);
        ['monsterId', 'baseId', 'formId', 'build'].forEach(param => url.searchParams.delete(param));
        url.searchParams.set('pair', trainerId);
        url.hash = "";

        const anchor = document.createElement("a");
        anchor.href = url.toString();
        anchor.addEventListener("click", (e) => {
            e.preventDefault();
            syncPairSelect.value = trainerId;
            selectChange();
        });

        const icon = document.createElement("img");
        icon.width = icon.height = 48;
        icon.alt = "";
        icon.onerror = () => { icon.onerror = null; icon.src = iconErrorSrc; };
        icon.src = getPairIconUrl(trainerId);

        const name = document.createElement("span");
        name.textContent = getPairName(trainerId);

        if (detail) {
            const small = document.createElement("small");
            small.textContent = detail;
            name.appendChild(small);
        }

        anchor.append(icon, name);

        const li = document.createElement("li");
        li.appendChild(anchor);
        ul.appendChild(li);
    }

    details.appendChild(ul);
    return details;
}

function setLatestPairs() {
    const scheduleIdSet = new Set(jData.proto.schedule.map(s => s.scheduleId));
    lastReleasePairsDiv = document.getElementById('lastReleasedPairs');

    let newTrainers = jData.proto.trainer
        .map(t => {
            // Scout Method 4 === Gym, ScheduleId at FOREVER === Release of the update
            if (t.scoutMethod === 4 && t.scheduleId === "FOREVER") {
                t.scheduleId = gymStartScheduleId;
            }

            return t;
        })
        .filter(t => scheduleIdSet.has(t.scheduleId))
        .sort((a, b) => a.scheduleId.localeCompare(b.scheduleId));

    if (!landingPairId && newTrainers.length > 0) {
        landingPairId = newTrainers[0].trainerId;
    }

    // Summary rows: [trainerId, scheduleId, number of panels], in AbilityPanel order
    const panelSummary = jData.slim.abilityPanelSummary;
    let updatedGridTrainer = [...new Set(panelSummary.filter(([, scheduleId]) => scheduleIdSet.has(scheduleId)).map(([trainerId]) => trainerId))]

    updatedGridTrainer = updatedGridTrainer.map(tid => {
        let trainerPanels = panelSummary.filter(([trainerId]) => trainerId === tid);
        return {
            "trainerId": tid,
            "new": trainerPanels.reduce((sum, [, , count]) => sum + count, 0),
            "old": trainerPanels.filter(([, scheduleId]) => !scheduleIdSet.has(scheduleId)).reduce((sum, [, , count]) => sum + count, 0)
        };
    });

    let h2 = document.createElement("h2");
    h2.innerText = jData.locale.syncPairs.last_update;
    lastReleasePairsDiv.appendChild(h2);

    const lists = createNode("div", "lastUpdate");
    lists.append(
        createPairList("added", jData.locale.syncPairs.pairs_added, newTrainers),
        createPairList("grids", jData.locale.syncPairs.extended_grids, updatedGridTrainer.map(ugt => ({ trainerId: ugt.trainerId, detail: `${ugt.old} → ${ugt.new}` })))
    );
    lastReleasePairsDiv.appendChild(lists);
}

function updateFabIcons(trainerId) {
    const fabPairIcons = document.getElementById("fabPairIcons");
    if (!fabPairIcons) return;

    // Clear existing icons
    fabPairIcons.innerHTML = "";

    // Find the pair data
    const pair = allPairs.find(p => p.value === trainerId);
    if (!pair) return;

    const icon = document.createElement("img");
    icon.loading = "lazy";
    icon.style.width = "75px";
    icon.style.height = "75px";
    icon.src = pair.icon;
    icon.onerror = () => { if(icon.src !== iconErrorSrc) icon.src = iconErrorSrc; };
    fabPairIcons.appendChild(icon);
}

function selectChange(instantScroll = false) {
    const url = new URL(window.location);
    url.searchParams.delete('monsterId');
    url.searchParams.delete('baseId');
    url.searchParams.delete('formId');
    url.searchParams.delete('build');
    url.searchParams.set('pair', syncPairSelect.value);


    window.history.pushState(null, '', url.toString());

    setPairInfos(syncPairSelect.value, false);
    updateFabIcons(syncPairSelect.value);

    // Scroll to the h1 element, accounting for the sticky header
    const h1Element = document.querySelector('#syncPairDiv h1');
    if (h1Element) {
        const headerHeight = document.getElementById('headerBody')?.offsetHeight || 60;
        const elementPosition = h1Element.getBoundingClientRect().top + window.pageYOffset;
        const offsetPosition = elementPosition - headerHeight - 10; // 10px extra margin

        window.scrollTo({
            top: offsetPosition,
            behavior: instantScroll ? 'auto' : 'smooth'
        });
    }
}

function urlStateChange() {
    const url = new URL(window.location);
    const urlPairId = url.searchParams.get('pair');

    if (urlPairId !== null && !arePairPanelsLoaded(urlPairId)) {
        const request = ++pairInfosRequest;
        loadPairPanels(urlPairId)
            .then(() => {
                if (request === pairInfosRequest) {
                    urlStateChange();
                }
            })
            .catch(() => loadingIndicator.showError());
        return;
    }

    if (urlPairId !== null) {
        syncPairSelect.value = urlPairId;

        setPairInfos(syncPairSelect.value);
        updateFabIcons(syncPairSelect.value);

        const monsterId = url.searchParams.get('monsterId');
        const baseId = url.searchParams.get('baseId');
        const formId = url.searchParams.get('formId');

        if (monsterId && baseId && formId) {
            switchTab(monsterId, baseId, formId, false);
        }
    }
    else {
        syncPairSelect.value = landingPairId;
        selectChange();
    }
}

function cropTransparentPixels(img) {
    // Create a canvas to analyze the image
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    // Set canvas size to match image
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;

    // Draw the image on the canvas
    ctx.drawImage(img, 0, 0);

    try {
        // Get image data
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const data = imageData.data;

        // Find the first row with non-transparent pixels
        let firstNonTransparentRow = 0;
        for (let y = 0; y < canvas.height; y++) {
            let hasNonTransparent = false;
            for (let x = 0; x < canvas.width; x++) {
                const index = (y * canvas.width + x) * 4;
                const alpha = data[index + 3];
                if (alpha > 10) { // Consider pixels with alpha > 10 as non-transparent
                    hasNonTransparent = true;
                    break;
                }
            }
            if (hasNonTransparent) {
                firstNonTransparentRow = y;
                break;
            }
        }

        // Calculate where the first non-transparent row is
        const cropPercentage = (firstNonTransparentRow / canvas.height) * 100;

        // Strategy:
        // 1. Set transform-origin to top center so scaling expands downward
        // 2. Use translateY to shift the image so the first non-transparent pixel is at top
        // 3. Add extra offset to move it higher in the circle

        // Negative translateY moves UP - add extra to position head near top of circle
        const translateY = -cropPercentage - 30;

        img.style.transformOrigin = 'center top';
        img.style.transform = `translateY(${translateY}%) scale(3.0)`;
        // Remove object-position as it conflicts with transform
        img.style.objectPosition = 'center center';
    } catch (e) {
        // If CORS or other error, fall back to default positioning
        // Apply similar transform to maintain consistent appearance
        console.warn('Could not analyze image for cropping:', e);
        img.style.transformOrigin = 'center top';
        img.style.transform = 'translateY(-20%) scale(3.0)';
        img.style.objectPosition = 'center center';
    }
}

function openModal() {
    pairSearchModal.style.display = "flex";
    pairSearchInput.value = "";
    filterPairs("");
    pairSearchInput.focus();
}

function closeModal() {
    // Blur the search input to dismiss the mobile keyboard
    if (pairSearchInput) {
        pairSearchInput.blur();
    }

    // Close the modal immediately
    pairSearchModal.style.display = "none";

    // Wait for keyboard to fully dismiss before recalculating viewport
    // Use resize event to detect when keyboard is gone
    let resizeTimeout;
    const handleResize = () => {
        clearTimeout(resizeTimeout);
        resizeTimeout = setTimeout(() => {
            // Force viewport recalculation
            window.scrollTo(window.scrollX, window.scrollY);
            // Remove listener after handling
            window.removeEventListener('resize', handleResize);
        }, 100);
    };

    window.addEventListener('resize', handleResize);

    // Fallback: if no resize event fires (keyboard wasn't open), clean up after 300ms
    setTimeout(() => {
        window.removeEventListener('resize', handleResize);
    }, 300);
}

function filterPairs(query) {
    const lowerQuery = query.toLowerCase();
    const results = allPairs.filter(pair => pair.text.toLowerCase().includes(lowerQuery));
    renderResults(results);
    pairSearchResults.scrollTop = 0;
}

function renderResults(results) {
    pairSearchResults.innerHTML = "";
    results.forEach(pair => {
        const li = document.createElement("li");
        li.addEventListener("click", () => selectPair(pair.value));

        const imagesDiv = document.createElement("div");
        imagesDiv.classList.add("pair-images");

        const icon = document.createElement("img");
        icon.loading = "lazy";
        icon.src = pair.icon;
        icon.onerror = () => { if (icon.src !== iconErrorSrc) icon.src = iconErrorSrc; };
        icon.style.width = "75px";
        icon.style.height = "75px";

        imagesDiv.appendChild(icon);

        li.appendChild(imagesDiv);

        const infoDiv = document.createElement("div");
        infoDiv.classList.add("pair-info");

        const starsSpan = document.createElement("span");
        starsSpan.classList.add("pair-stars");
        starsSpan.innerHTML = getStarsRarityString(pair.value);
        infoDiv.appendChild(starsSpan);

        const nameSpan = document.createElement("span");
        nameSpan.classList.add("pair-name");
        nameSpan.innerText = pair.text;
        infoDiv.appendChild(nameSpan);

        li.appendChild(infoDiv);
        pairSearchResults.appendChild(li);
    });
}

function selectPair(value) {
    syncPairSelect.value = value;

    // Close modal immediately for instant feedback
    closeModal();

    // Update URL and FAB icons immediately (fast operations)
    const url = new URL(window.location);
    url.searchParams.delete('monsterId');
    url.searchParams.delete('baseId');
    url.searchParams.delete('formId');
    url.searchParams.delete('build');
    url.searchParams.set('pair', value);
    window.history.pushState(null, '', url.toString());

    updateFabIcons(value);

    // Load pair data immediately (takes less than a second)
    setPairInfos(value, false);

    // Scroll to top after content is loaded
    const h1Element = document.querySelector('#syncPairDiv h1');
    if (h1Element) {
        const headerHeight = document.getElementById('headerBody')?.offsetHeight || 60;
        const elementPosition = h1Element.getBoundingClientRect().top + window.pageYOffset;
        const offsetPosition = elementPosition - headerHeight - 10;
        window.scrollTo({
            top: offsetPosition,
            behavior: 'auto'
        });
    }
}

async function init() {
    syncPairSelect = document.getElementById("syncPairSelect");
    syncPairDiv = document.getElementById("syncPairDiv");
    toolsDiv = document.getElementById('adminTools');

    pairSearchModal = document.getElementById("pairSearchModal");
    pairSearchInput = document.getElementById("pairSearchInput");
    pairSearchResults = document.getElementById("pairSearchResults");
    openPairSearchBtn = document.getElementById("openPairSearchBtn");

    await buildHeader();
    await getData();

    // document.getElementById("changePairLabel").innerText = jData.locale.syncPairs.change_pair;

    document.getElementById("pairSelectSpan").innerText = jData.locale.syncPairs.change_pair;
    document.getElementById("pairSearchInput").placeholder = jData.locale.syncPairs.search_placeholder;

    if (isAdminMode) {
        dataArea = document.getElementById("dataArea");

        toolsDiv.style.display = "table";

        let downloadAllBtn = document.getElementById("downloadAll");
        downloadAllBtn.onclick = downloadAll;

        let downloadOneBtn = document.getElementById("downloadOne");
        downloadOneBtn.onclick = downloadData;

        let copyBtn = document.getElementById("copyBtn");
        copyBtn.addEventListener('click', () => navigator.clipboard.writeText(dataArea.value));
    }



    const url = new URL(window.location);
    if (url.searchParams.has('lang')) {
        url.searchParams.delete('lang');
        url.hash = "";
        window.history.pushState(null, '', url.toString());
    }

    populateSelect();
    setLatestPairs();

    syncPairSelect.addEventListener('change', selectChange);

    openPairSearchBtn.addEventListener("click", openModal);
    document.querySelector(".close-modal").addEventListener("click", closeModal);
    window.addEventListener("click", (event) => {
        if (event.target == pairSearchModal) {
            closeModal();
        }
    });
    pairSearchInput.addEventListener("input", (e) => filterPairs(e.target.value));

    // Scroll-to-hide FAB logic
    let lastScrollTop = 0;
    window.addEventListener("scroll", () => {
        const scrollTop = window.pageYOffset || document.documentElement.scrollTop;

        if (scrollTop > lastScrollTop && scrollTop > 100) {
            // Scrolling down - hide FAB
            openPairSearchBtn.classList.add("hidden");
        } else {
            // Scrolling up or at top - show FAB
            openPairSearchBtn.classList.remove("hidden");
        }

        lastScrollTop = scrollTop <= 0 ? 0 : scrollTop;
    });

    urlStateChange();
    window.addEventListener('popstate', () => urlStateChange());
}
function getPairStatsRowBipCode(name, statValues, t, scale = 1) {
    const breakPointLevels = [1, 30, 45, 100, 120, 140, 200];

    let string = `\t\t[tr][th]${jData.locale.common[name]}[/th]`;

    let level = 200;
    let pointBIdx = breakPointLevels.findIndex((a) => a >= level);
    let pointAIdx = pointBIdx - 1;

    let buildupParameter = filterBy(jData.proto.trainerBuildupParameter, "trainerId", t.trainerId);
    let buildupBonus = 0;

    let numCols = 6 - t.rarity + 1;

    for (let i = 0; i < numCols; i++) {
        let statValue = statValues[pointAIdx] + (level - breakPointLevels[pointAIdx]) * (statValues[pointBIdx] - statValues[pointAIdx]) / (breakPointLevels[pointBIdx] - breakPointLevels[pointAIdx]);

        if (i > 0) {
            let buildupPowerups = jData.proto.trainerBuildupConfig.find(tbc => tbc.trainerBuildupConfigId === buildupParameter[i - 1].trainerBuildupConfigId).nbPowerups || 0;
            buildupBonus += buildupPowerups * buildupParameter[i - 1][name];
            statValue += buildupBonus;
        }

        statValue = Math.trunc(statValue * scale);

        string += `[td]`;

        if (scale > 1) {
            string += `[b][color=green]${statValue}[/color][/b]`;
        }
        else if (scale < 1) {
            string += `[b][color=red]${statValue}[/color][/b]`;
        }
        else {
            string += statValue;
        }

        string += `[/td]`;
    }

    string += `[/tr]\n`;
    return string;
}

function getMonsterStatsBipCode(m, t, v = null) {
    let string = `\t[item|nostyle][table]\n`
        + `\t\t[tr][th|colspan=${t.rarity + 1}]${(v ? v.monsterName : getMonsterNameByMonsterId(m.monsterId))}[/th][/tr]\n`
        + `\t\t[tr][th]Stats max[/th]`;

    for (let i = t.rarity; i <= 6; i++) {
        string += `[th|width=50px]${i === 6 ? "5+" : i}★[/th]`;
    }

    string += `[/tr]\n`;
    string += getPairStatsRowBipCode("hp", m.hpValues, t);
    string += getPairStatsRowBipCode("atk", m.atkValues, t, (v ? v.atkScale / 100 : 1));
    string += getPairStatsRowBipCode("def", m.defValues, t, (v ? v.defScale / 100 : 1));
    string += getPairStatsRowBipCode("spa", m.spaValues, t, (v ? v.spaScale / 100 : 1));
    string += getPairStatsRowBipCode("spd", m.spdValues, t, (v ? v.spdScale / 100 : 1));
    string += getPairStatsRowBipCode("spe", m.speValues, t, (v ? v.speScale / 100 : 1));

    string += `\t[/table][/item]\n`;

    return string;
}

function getPassiveSkillBipCode(t, v = null) {
    let string = `[center][table]\n`
        + `\t[tr][th|colspan=2]Talents passifs[/th][/tr]\n`
        + `\t[tr][th|width=200px]Nom[/th][th|width=400px]Effet[/th][/tr]\n`;

    for (let i = 1; i <= 5; i++) {
        const passiveId = v && v[`passive${i}Id`] > 0 ? v[`passive${i}Id`] : t[`passive${i}Id`];

        if (passiveId === 0)
            continue;

        string += `\t[tr][td]${getPassiveSkillName(passiveId)}[/td][td]${getPassiveSkillDescr(passiveId)}[/td][/tr]\n`;
    }

    string += `[/table][/center]\n\n`;
    return string;
}

function getMoveBipCode(t, m, v = null) {
    let string = `[center][table]\n`
        + `\t[tr][th|colspan=9]Capacités[/th][/tr]\n`
        + `\t[tr][th|width=100px]Nom[/th][th|width=80px]Type[/th][th|width=80px]Catég.[/th][th|width=50px]Puis.[/th][th]Précis.[/th][th]Jauge[/th][th|width=80px]Cible[/th]\n`
        + `\t[th|width=350]Effet[/th][th|width=80px]Limite[/th][/tr]\n`;

    for (let i = 1; i < 5; i++) {
        let moveId;

        if (v && v[`move${i}Id`] > -1) {
            moveId = v[`move${i}Id`]
        }
        else if (m && m[`move${i}ChangeId`] > -1) {
            moveId = m[`move${i}ChangeId`];
        }
        else {
            moveId = t[`move${i}Id`];
        }

        if (moveId > -1) {
            let mov = jData.proto.move.find(m => m.moveId == moveId);
            string += `\t[tr]\n`
                + `\t\t[td]${jData.lsd.moveName[moveId].replace("\n", " ")}[/td]\n`
                + `\t\t[td]${mov.type ? `[type=${removeAccents(jData.lsd.motifTypeName[mov.type].toLowerCase())}|MX]` : "–"}[/td]\n`
                + `\t\t[td][type=${removeAccents(categoryToFR[mov.category].toLowerCase())}|MX][/td]\n`
                + `\t\t[td]${mov.power ? `${mov.power}-${Math.trunc(mov.power * 1.2)}` : "–"}[/td]\n`
                + `\t\t[td]${mov.accuracy || "–"}[/td]\n`
                + `\t\t[td]${mov.gaugeDrain ? `[img]/pages/jeuxvideo/pokemon-masters/images/jauge-capa-${mov.gaugeDrain}.png[/img]` : "–"}[/td]\n`
                + `\t\t[td]${jData.lsd.moveTargetType[targetToId[mov.target]] || "–"}[/td]\n`
                + `\t\t[td]${getMoveDescr(moveId)}[/td]\n`
                + `\t\t[td]${mov.uses ? `${mov.uses} fois par combat` : "–"}[/td]\n`
                + `\t[/tr]\n`
        }
    }

    string += `[/table][/center]\n`;
    return string;
}

function appendGridCategoryBipCode(panels, category) {
    panels = panels.filter(p => p.type === category)
        .reduce((acc, curr) => {
            let cell = acc.find(a => a.cellId === curr.cellId);

            if (cell) {
                if (cell.version < curr.version) {
                    acc = acc.filter(a => a.cellId !== curr.cellId);
                    acc.push(curr);
                }

                return acc;
            }

            acc = acc.concat(curr);
            return acc;
        }, [])
        .sort((a, b) => a.level - b.level || a.cellId - b.cellId);

    let string = `\t[tr][th|bgcolor=${abilityTypeBGColor[category]}|colspan=5]${jData.locale.syncPairs.sync_grid_ability_type_title[category]}[/th][/tr]\n`;

    for (let p of panels) {
        let amelioration = jData.lsd.abilityName[p.ability.type]
            .replace("[Digit:5digits ]", "+" + p.ability.value)
            .replace("[Name:Ability ]", getPassiveSkillName(p.ability.passiveId))
            .replace("[Name:Move ]", jData.lsd.moveName[p.ability.moveId]).replace("\n", " ");

        string += `\t[tr]\n`
            + `\t\t[td]${amelioration}[/td]\n`
            + `\t\t[td]${p.ability.passiveId ? getPassiveSkillDescr(p.ability.passiveId) : "–"}[/td]\n`
            + `\t\t[td]${p.energyCost || "–"}[/td]\n`
            + `\t\t[td]${p.orbCost} [img]/pages/jeuxvideo/pokemon-masters/images/plateau-duo-gemme/duo-sphere.png[/img][/td]\n`
            + `\t\t[td][img]/pages/jeuxvideo/pokemon-masters/images/plateau-duo-gemme/niveau-capacites-${p.level}.png[/img][/td]\n`
            + `\t[/tr]\n`;
    }

    return string;
}

function getPairBipCode(trainerId) {
    let string = `[title]Pokémon Masters EX > ${getPairName(trainerId)}[/title]\n`
        + `[nav]jeuxvideo/pokemon-masters/navigation[/nav]\n`
        + `[h1]Pokémon Masters EX\nDuos Dex\n${getPairName(trainerId)}[/h1]\n`
        + `[include=jeuxvideo/pokemon-masters/duos/0-menu-deroulant]\n`
        + `[include=jeuxvideo/pokemon-masters/duos/menus-deroulants/A_MODIFIER]\n\n`
        + `[include=jeuxvideo/pokemon-masters/duos/0-sommaire-duo]\n\n`;

    let t = findBy(jData.proto.trainer, "trainerId", trainerId);
    let trainerActorDress = getActorDressFromTrainerId(trainerId);
    let pairEvolutions = filterBy(jData.proto.monsterEvolution, "trainerId", trainerId);
    let monsterIds = [];
    let monsters = [];
    let pairVariations = {};
    monsterIds.push(t.monsterId);
    pairEvolutions.forEach(pe => monsterIds.push(pe.monsterIdNext));

    for (let i = 0; i < monsterIds.length; i++) {
        pairVariations[monsterIds[i]] = null;
        let variations = jData.proto.monsterVariation.filter(mv => mv.monsterId === monsterIds[i] && mv.form !== 4);

        let enhancements = jData.proto.monsterEnhancement.filter(me => me.monsterIdCurrent === monsterIds[i] && me.type !== "2");

        if (enhancements.length > 0) {
            enhancements.forEach(e => {
                variations.push(...filterBy(jData.proto.monsterVariation, "monsterId", e.monsterIdNext));
            });
        }

        if (variations.length > 0) {
            pairVariations[monsterIds[i]] = variations.map(v => {
                v.monsterBaseId = getMonsterBaseIdFromActorId(v.actorId);
                v.monsterName = getNameByMonsterBaseId(v.monsterBaseId, v.formId);
                return v;
            });
        }

        monsters.push(jData.proto.monster.find(m => m.monsterId === monsterIds[i]));
    }

    string += `[center][table]\n`
        + `\t[tr][th|width=430px|colspan=4]${getTrainerName(trainerId).replace("\n", "")}[/th][th|colspan=2|width=230px]`;

    for (let i = 0; i < monsters.length; i++) {
        if (i > 0)
            string += ", ";

        string += getMonsterNameByMonsterId(monsters[i].monsterId);

        if (pairVariations[monsterIds[i]])
            pairVariations[monsterIds[i]].forEach(v => {
                string += `, ${v.monsterName}`
            });
    }

    string += "[/th][/tr]\n"
        + "\t[tr]\n";

    string += `\t[td${(hasExUnlocked(trainerId) && trainerActorDress) ? "|rowspan=3" : ""}|colspan=4][img]/pages/jeuxvideo/pokemon-masters/images/personnages/A_MODIFIER.png[/img][/td]\n`
        + `\t[td|colspan=2]`;

    for (let i = 0; i < monsters.length; i++) {
        string += `[pokeimg=${getPokemonNumberFromMonsterBaseId(monsters[i].monsterBaseId)}|MX]`;

        if (pairVariations[monsterIds[i]])
            for (const v of pairVariations[monsterIds[i]]) {
                string += `[pokeimg=${getPokemonNumberFromMonsterBaseId(monsters[i].monsterBaseId)}A_MODIFIER|MX]`;
            }
    }

    string += `[/td]\n\t[/tr]\n`;

    if (hasExUnlocked(trainerId) && trainerActorDress) {
        string += `\t[tr][th|colspan=2]Tenue 6★ EX[/th][/tr]\n`
            + `\t[tr][td|colspan=2][img|w=230]/pages/jeuxvideo/pokemon-masters/images/personnages/A_MODIFIER-ex.png[/img][/td][/tr]\n`;
    }

    string += `\t[tr][th]Rôle[/th][th]Potentiel (Base)[/th][th]Type[/th][th]Faiblesse[/th][th]Origine[/th][th]Tenue[/th][/tr]\n`
        + `\t[tr]\n`
        + `\t[td|width=100px][img]/pages/jeuxvideo/pokemon-masters/images/roles/${getRoleUrlByTrainerId(trainerId)}.png[/img][br]${getRoleByTrainerId(trainerId)}[/td]\n`
        + `\t[td|width=100px]${"★".repeat(getTrainerRarity(trainerId))}[/td]\n`
        + `\t[td|width=100px][type=${removeAccents(jData.lsd.motifTypeName[t.type].toLowerCase())}|MX][/td]\n`
        + `\t[td|width=100px][type=${removeAccents(jData.lsd.motifTypeName[t.weakness].toLowerCase())}|MX][/td]\n`
        + `\t[td|width=200px]Pokémon A_MODIFIER[/td]\n`
        + `\t[td|width=200px]Pokémon A_MODIFIER[/td]\n`
        + `\t[/tr]\n`
        + `\t[tr][th|colspan=6]Descriptions[/th][/tr]\n`;

    if (jData.lsd.trainerDescription[trainerId])
        string += `\t[tr][td|colspan=6]${agenderDescription(jData.lsd.trainerDescription[trainerId].replaceAll("\n", " "))}[/td][/tr]\n`;

    monsters.map(m => m.monsterBaseId).forEach(mbId => {
        if (jData.lsd.monsterDescription[mbId])
            string += `\t[tr][td|colspan=6]${jData.lsd.monsterDescription[mbId].replaceAll("\n", " ")}[/td][/tr]\n`;
    }
    );

    string += "[/table][/center]\n\n";

    string += `[ancre=analyse][h2]Analyse du Duo[/h2]\n`
        + `[i]Aucune pour le moment ![/i]\n\n`;

    string += `[ancre=stats][h2]Statistiques[/h2]\n`
        + `[listh]\n`;

    for (const m of monsters) {
        string += getMonsterStatsBipCode(m, t);

        if (pairVariations[m.monsterId])
            for (const v of pairVariations[m.monsterId]) {
                string += getMonsterStatsBipCode(m, t, v);
            }
    }

    if (hasExRoleUnlocked(trainerId)) {
        string += `\t[include=jeuxvideo/pokemon-masters/duos/include/role-ex-${getExRoleUrlByTrainerId(trainerId)}]\n`;
    }

    string += `[/listh]\n\n`;

    string += `[ancre=talents][h2]Talents[/h2]\n`;

    string += `[h3]${getMonsterNameByMonsterId(monsterIds[monsterIds.length - 1])}[/h3]\n`;
    string += getPassiveSkillBipCode(t);

    monsterIds.forEach(mId => {
        if (pairVariations[mId]) {
            pairVariations[mId].forEach(v => {
                string += `[h3]${v.monsterName}[/h3]\n`;
                string += getPassiveSkillBipCode(t, v);
            });
        }
    });

    string += `[center][table]\n`
        + `\t[tr][th|colspan=2]Talents d'équipe (Niv. 1 à 4)[/th][/tr]\n`
        + `\t[tr][td|colspan=2]Créez une équipe avec au moins deux Duos qui partagent un même mot-clé pour activer son effet.[/td][/tr]\n`
        + `\t[tr][th|width=200px]Nom[/th][th|width=400px]Effet (${getRoleByTrainerId(trainerId, true)})[/th][/tr]\n`;

    for (let i = 1; i <= 5; i++) {
        let ts = jData.proto.teamSkill.find(tsk => tsk.teamSkillId == t[`teamSkill${i}Id`] && tsk.teamSkillPropNum === 1);
        let descr = []
        descr.push(jData.proto.teamSkill.find(tsk => tsk.teamSkillId == t[`teamSkill${i}Id`] && tsk.teamSkillPropNum === 3));
        descr.push(jData.proto.teamSkill.find(tsk => tsk.teamSkillId == t[`teamSkill${i}Id`] && tsk.teamSkillPropNum === 4));

        if (!ts)
            continue;

        string += `\t[tr][td]${jData.lsd.teamSkillTag[ts.teamSkillPropValue]}[/td][td]`;

        let include = `[include=/jeuxvideo/pokemon-masters/duos/talents/mots-cles-${getRoleUrlByTrainerId(trainerId, false)}]`;
        if (i === 1) {
            include = `[include=/jeuxvideo/pokemon-masters/duos/talents/type-${getRoleUrlByTrainerId(trainerId, false)}]`;
        }

        const digitBlock = "[Digit:3digits ]";

        for (let i = 0; i < descr.length; i++) {
            if (descr[i]) {
                let d = jData.lsd.teamSkillEffect[descr[i].teamSkillPropValue].replace("\n", " ");
                let index = d.indexOf(digitBlock);
                d = d.replace(digitBlock, "X");

                if (i > 0)
                    string += " ";

                string += `[tooltip=${d.substring(0, index + 1)}]${include}[/tooltip]${d.substring(index + 1)}`;
            }

        }

        string += "[/td][/tr]\n";
    }

    string += `[/table][/center]\n\n`;

    string += `[ancre=capacites][h2]Capacités[/h2]\n`

    string += `[h3]${getMonsterNameByMonsterId(monsterIds[monsterIds.length - 1])}[/h3]\n`;
    string += getMoveBipCode(t, monsters[monsters.length - 1]);

    monsters.forEach(m => {
        if (pairVariations[m.monsterId]) {
            pairVariations[m.monsterId].forEach(v => {
                string += `\n[h3]${v.monsterName}[/h3]\n`;
                string += getMoveBipCode(t, m, v);
            });
        }
    });

    let gmaxVar = jData.proto.monsterVariation.find(mv => mv.monsterId === monsterIds[monsterIds.length - 1] && mv.form === 4);

    if (gmaxVar) {

        string += `\n[center][table]\n`
            + `\t[tr][th|colspan=6|width=1000px][img|w=32]/pages/jeuxvideo/pokemon-masters/images/icones-combat/capacite-duo-dynamax.png[/img] Capacités Duo Dynamax[/th][/tr]\n`
            + `\t[tr][th|width=100px]Nom[/th][th|width=80px]Type[/th][th|width=80px]Catég.[/th][th|width=50px]Puis.[/th][th|width=80px]Cible[/th][th]Effet[/th][/tr]\n`;

        for (let i = 1; i < 5; i++) {
            let moveId = gmaxVar[`moveDynamax${i}Id`];

            if (moveId > -1) {
                let mov = jData.proto.move.find(m => m.moveId == moveId);
                string += `\t[tr]\n`
                    + `\t\t[td]${jData.lsd.moveName[moveId].replace("\n", " ")}[/td]\n`
                    + `\t\t[td]${mov.type ? `[type=${removeAccents(jData.lsd.motifTypeName[mov.type].toLowerCase())}|MX]` : "–"}[/td]\n`
                    + `\t\t[td][type=${removeAccents(categoryToFR[mov.category].toLowerCase())}|MX][/td]\n`
                    + `\t\t[td]${mov.power ? `${mov.power}-${Math.trunc(mov.power * 1.2)}` : "–"}[/td]\n`
                    + `\t\t[td]${jData.lsd.moveTargetType[targetToId[mov.target]] || "–"}[/td]\n`
                    + `\t\t[td]${getMoveDescr(moveId)}[/td]\n`
                    + `\t[/tr]\n`
            }
        }

        string += `[/table][/center]\n`;
    }

    let syncMove = jData.proto.move.find(mov => mov.moveId === monsters[monsters.length - 1].syncMoveId);

    string += "\n[center][table]\n"
        + `\t[tr][th|colspan=${6 + hasExUnlocked(trainerId) + hasExRoleUnlocked(trainerId)}|width=1000px][img|w=32]/pages/jeuxvideo/pokemon-masters/images/icones-combat/capacite-duo.png[/img] Capacité Duo[/th][/tr]\n`
        + `\t[tr][th|width=100px]Nom[/th][th|width=80px]Type[/th][th|width=80px]Catég.[/th][th|width=50px]Puis.[/th][th|width=200px]Effet[/th]`;

    if (hasExUnlocked(trainerId)) {
        string += `[th|width=150px]Effet (EX)[/th]`;
    }
    if (hasExRoleUnlocked(trainerId)) {
        string += `[th|width=150px]Rôle EX[/th]`;
    }

    string += `[/tr]\n`
        + `\t[tr]\n`
        + `\t\t[td]${jData.lsd.moveName[syncMove.moveId]}[/td]\n`
        + `\t\t[td]${syncMove.type ? `[type=${removeAccents(jData.lsd.motifTypeName[syncMove.type].toLowerCase())}|MX]` : "–"}[/td]\n`
        + `\t\t[td][type=${removeAccents(categoryToFR[syncMove.category].toLowerCase())}|MX][/td]\n`
        + `\t\t[td]${syncMove.power ? `${syncMove.power}-${Math.trunc(syncMove.power * 1.2)}` : "–"}[/td]\n`
        + `\t\t[td]${getMoveDescr(syncMove.moveId)}[/td]\n`;

    if (hasExUnlocked(trainerId)) {
        string += `\t\t[td]${exSyncEffect[t.role]}[/td]\n`;
    }
    if (hasExRoleUnlocked(trainerId)) {
        string += `\t\t[td]${exSyncEffect[getExRoleId(trainerId)]}[/td]\n`;
    }

    string += `\t[/tr]\n`
        + `[/table][/center]\n\n`;

    string += `[ancre=plateau][h2]Plateau Duo-Gemme[/h2]\n`
        + `[center][table]\n`
        + `\t[tr][th|width=250px]Amélioration[/th][th|width=300px]Effet[/th][th|width=100px]Énergie requise[/th][th|width=100px]Duo-Sphères requises[/th][th|width=100px]Niveau des Capacités requis[/th][/tr]\n`;

    let ap = filterBy(jData.proto.abilityPanel, "trainerId", trainerId)
        .map(ap => {
            ap.ability = findBy(jData.proto.ability, "abilityId", ap.abilityId);
            ap.level = 1;
            ap.conditionIds.forEach(cid => {
                let releaseCon = findBy(jData.proto.abilityReleaseCondition, "conditionId", cid);

                switch (releaseCon.type) {
                    case 6:
                    case 7:
                        ap.level = releaseCon.parameter;
                }
            });
            ap.type = getAbilityType(ap.ability);
            return ap;
        });

    for (const key of Object.keys(abilityType)) {
        string += appendGridCategoryBipCode(ap, abilityType[key]);
    }

    string += `[/table][/center]\n\n`;

    string += `[hr][center][b][url=/page/jeuxvideo/pokemon-masters/duos/accueil][fa=list] Retour à l'accueil du Duos Dex[/url]\n`
        + `[url=/page/jeuxvideo/pokemon-masters/accueil][fa-lg=home] Retour à l'accueil du dossier[/url][/b][/center]`;

    return string;
}

function downloadData() {
    let e = document.createElement('a');
    e.href = window.URL.createObjectURL(
        new Blob([getPairBipCode(syncPairSelect.value)], { "type": "text/plain" })
    );
    e.setAttribute('download', removeAccents(getPairName(syncPairSelect.value)));
    e.style.display = 'none';

    document.body.appendChild(e);
    e.click();
    document.body.removeChild(e);
}

async function downloadAll() {
    await Promise.all([loadLibs("jszip", "fileSaver"), loadAllPanels()]);
    let zip = new JSZip();
    let trainerIds = jData.proto.trainer.filter(t => t.scheduleId !== "NEVER_CHECK_DICTIONARY" && t.scheduleId !== "NEVER")
        .map(t => t.trainerId);

    for (const tid of trainerIds) {
        let filename = removeAccents(getPairName(tid)).replace("/", "-") + '.txt';
        zip.file(filename, getPairBipCode(tid));
    }

    zip.generateAsync({ type: 'blob' })
        .then(function (content) {
            saveAs(content, "Duos.zip");
        });
}

init().then();
