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

let syncLevel = 5;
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
        for (const el of this.sorted) {
            const idx = this.indexById.get(this.getCellId(el));
            const bit = (bytes[idx >> 3] >> (idx & 7)) & 1;
            if (bit) changeSelection(el);
        }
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

function setPairOverview(contentDiv, monsterName, monsterId, monsterBaseId, variation = null) {
    let table = document.createElement("table");
    let firstRow = document.createElement("tr");
    let trainerName = document.createElement("th");
    let pokemonName = document.createElement("th");

    table.classList.add("bipcode");
    table.style.textAlign = "center";
    table.style.maxWidth = "512px";

    trainerName.colSpan = 5;
    trainerName.innerText = getTrainerName(syncPairSelect.value);

    pokemonName.colSpan = 5;
    pokemonName.innerText = monsterName;

    firstRow.appendChild(trainerName);
    firstRow.appendChild(pokemonName);
    table.appendChild(firstRow);

    let secondRow = document.createElement("tr");

    let trainerActorId = getTrainerActorId(syncPairSelect.value);
    let trainerActorDress = getActorDressFromTrainerId(syncPairSelect.value);
    let trainerImageCell = document.createElement("td");
    let trainerImg = document.createElement("img");
    trainerImg.src = `./data/actor/Trainer/${trainerActorId}/${trainerActorId}_1024.png`;
    trainerImg.style.maxWidth = "256px";
    trainerImageCell.appendChild(trainerImg);

    let pokemonActorId = getMonsterActorIdFromBaseId(monsterBaseId);
    let pokemonImageCell = document.createElement("td");
    let pokemonImg = document.createElement("img");
    pokemonImg.src = `./data/actor/Monster/${pokemonActorId}/${pokemonActorId}_256.png`;

    pokemonImageCell.appendChild(pokemonImg);

    trainerImageCell.colSpan = 5;
    pokemonImageCell.colSpan = 5;
    secondRow.appendChild(trainerImageCell);
    secondRow.appendChild(pokemonImageCell);
    table.appendChild(secondRow);

    let exTitleRow, exImageRow;

    let mindscapeCell = trainerImageCell;

    if (hasExUnlocked(syncPairSelect.value) && trainerActorDress) {
        pokemonImageCell.rowSpan = 3;

        exTitleRow = document.createElement("tr");
        let exTitle = document.createElement("th");
        exTitle.innerText = jData.locale.syncPairs.ex_clothing;
        exTitle.colSpan = 5;
        exTitleRow.appendChild(exTitle);

        exImageRow = document.createElement("tr");
        let exImageCell = document.createElement("td");

        mindscapeCell = exImageCell;
        exImageCell.colSpan = 5;

        let exImg = document.createElement("img");

        exImg.src = `./data/actor/Trainer/${trainerActorDress.actorDress}_expose/${trainerActorDress.actorDress}_expose_1024.png`;
        exImg.style.maxWidth = "256px";

        exImageCell.appendChild(exImg);
        exImageRow.appendChild(exImageCell);

        table.appendChild(exTitleRow);
        table.appendChild(exImageRow);
    }

    mindscapeCell.style.backgroundImage = `url("./data/actor/mindscape/Tx_${trainerActorId}_mindscape00.png")`;
    mindscapeCell.style.backgroundPosition = "center";
    mindscapeCell.style.backgroundSize = "cover";
    mindscapeCell.style.backgroundRepeat = "no-repeat";


    let infosTitleRow = document.createElement("tr");
    let roleTitle = document.createElement("th");
    roleTitle.innerText = jData.locale.syncPairs.role;
    roleTitle.colSpan = 2;

    let exRoleTitle = document.createElement("th");
    exRoleTitle.innerText = jData.locale.syncPairs.ex_role;
    exRoleTitle.colSpan = 2;

    let potentielTitle = document.createElement("th");
    potentielTitle.innerText = jData.locale.syncPairs.potential_base;
    potentielTitle.colSpan = 2;

    let typeTitle = document.createElement("th");
    typeTitle.innerText = jData.locale.syncPairs.type;
    typeTitle.colSpan = 2;

    let weaknessTitle = document.createElement("th");
    weaknessTitle.innerText = jData.locale.syncPairs.weakness;
    weaknessTitle.colSpan = 2;

    infosTitleRow.appendChild(roleTitle);
    infosTitleRow.appendChild(exRoleTitle);
    infosTitleRow.appendChild(potentielTitle);
    infosTitleRow.appendChild(typeTitle);
    infosTitleRow.appendChild(weaknessTitle);
    table.appendChild(infosTitleRow);

    let infosRow = document.createElement("tr");

    let roleCell = document.createElement("td");
    roleCell.innerText = getRoleByTrainerId(syncPairSelect.value);
    roleCell.colSpan = 2;

    let exRoleCell = document.createElement("td");
    exRoleCell.innerText = getExRoleText(syncPairSelect.value);
    exRoleCell.colSpan = 2;

    let potentielCell = document.createElement("td");
    potentielCell.innerHTML = getStarsRarityString(syncPairSelect.value);
    potentielCell.colSpan = 2;

    let typeCell = document.createElement("td");
    typeCell.innerText = variation && variation.type > 0 ? jData.lsd.motifTypeName[variation.type] : getTrainerTypeName(syncPairSelect.value);
    typeCell.colSpan = 2;

    let weaknessCell = document.createElement("td");
    weaknessCell.innerText = variation && variation.weakness > 0 ? jData.lsd.motifTypeName[variation.weakness] : getTrainerWeaknessName(syncPairSelect.value);
    weaknessCell.colSpan = 2;

    infosRow.appendChild(roleCell);
    infosRow.appendChild(exRoleCell);
    infosRow.appendChild(potentielCell);
    infosRow.appendChild(typeCell);
    infosRow.appendChild(weaknessCell);
    table.appendChild(infosRow);

    let descrTitleRow = document.createElement("tr");
    let descrTitle = document.createElement("th");
    descrTitle.innerText = jData.locale.syncPairs.descriptions;
    descrTitle.colSpan = 10;
    descrTitleRow.appendChild(descrTitle);
    table.appendChild(descrTitleRow);

    let descrTrainerTxt = agenderDescription(jData.lsd.trainerDescription[syncPairSelect.value]);

    if (descrTrainerTxt) {
        let descrTrainerRow = document.createElement("tr");
        let descrTrainer = document.createElement("td");
        descrTrainer.innerText = descrTrainerTxt.replaceAll("\n", " ");
        descrTrainer.colSpan = 10;
        descrTrainerRow.appendChild(descrTrainer);
        table.appendChild(descrTrainerRow);
    }

    let descrMonsterTxt = jData.lsd.monsterDescription[monsterBaseId];

    if (descrMonsterTxt) {
        let descrMonsterRow = document.createElement("tr");
        let descrMonster = document.createElement("td");
        descrMonster.innerText = descrMonsterTxt.replaceAll("\n", " ");
        descrMonster.colSpan = 10;
        descrMonsterRow.appendChild(descrMonster);
        table.appendChild(descrMonsterRow);
    }

    let tableWrapperOverview = document.createElement("div");
    tableWrapperOverview.style.overflowX = "auto";
    tableWrapperOverview.appendChild(table);
    contentDiv.appendChild(tableWrapperOverview);
}

function getStatRow(name, statValues, rarity, level, exRoleBonus, scale = 1) {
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

        statValue += exRoleBonus;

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
    table.classList.add("bipcode");
    table.style.textAlign = "center";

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
    table.appendChild(getStatRow("hp", monsterData.hpValues, rarity, input.value, exRoleBonus.hp));
    table.appendChild(getStatRow("atk", monsterData.atkValues, rarity, input.value, exRoleBonus.atk, (variation ? variation.atkScale / 100 : 1)));
    table.appendChild(getStatRow("def", monsterData.defValues, rarity, input.value, exRoleBonus.def, (variation ? variation.defScale / 100 : 1)));
    table.appendChild(getStatRow("spa", monsterData.spaValues, rarity, input.value, exRoleBonus.spa, (variation ? variation.spaScale / 100 : 1)));
    table.appendChild(getStatRow("spd", monsterData.spdValues, rarity, input.value, exRoleBonus.spd, (variation ? variation.spdScale / 100 : 1)));
    table.appendChild(getStatRow("spe", monsterData.speValues, rarity, input.value, exRoleBonus.spe, (variation ? variation.speScale / 100 : 1)));
    statsDiv.appendChild(table);
}

function setPairStats(contentDiv, monsterName, monsterId, monsterBaseId, formId, variation = null) {

    let monsterData = getMonsterById(monsterId);

    let statsH2 = document.createElement("h2");
    statsH2.innerText = jData.locale.syncPairs.stats;
    contentDiv.appendChild(statsH2);

    let statContainer = document.createElement("div");
    statContainer.style.textAlign = "center";

    let toolFieldset = document.createElement("fieldset");
    toolFieldset.style.width = "fit-content";
    toolFieldset.style.borderRadius = "8px";
    toolFieldset.style.lineHeight = "1.6rem";
    toolFieldset.style.display = "inline-block";
    toolFieldset.style.verticalAlign = "middle";
    toolFieldset.style.margin = "5px";
    toolFieldset.innerHTML = `<legend><b>${jData.locale.syncPairs.stats_settings}</b></legend>`;

    let defaultLevels = document.createElement("dataList");
    defaultLevels.id = "defaultLevels";
    defaultLevels.appendChild(new Option("", "1"));
    defaultLevels.appendChild(new Option("", "110"));
    defaultLevels.appendChild(new Option("", "120"));
    defaultLevels.appendChild(new Option("", "125"));
    defaultLevels.appendChild(new Option("", "130"));
    defaultLevels.appendChild(new Option("", "135"));
    defaultLevels.appendChild(new Option("", "140"));
    defaultLevels.appendChild(new Option("", "150"));
    defaultLevels.appendChild(new Option("", "200"));
    toolFieldset.appendChild(defaultLevels);

    let lvlP = document.createElement("p");
    lvlP.style.display = "table-row";

    let lvlLabel = document.createElement("label");
    lvlLabel.setAttribute("for", "levelInput");
    lvlLabel.innerHTML = `<b>${jData.locale.syncPairs.level}: </b>`;
    lvlLabel.style.display = "table-cell";
    lvlLabel.style.textAlign = "right";
    lvlP.appendChild(lvlLabel);

    let lvlInput = document.createElement("input");
    lvlInput.type = "number";
    lvlInput.value = "200";
    lvlInput.min = "1";
    lvlInput.max = "200";
    lvlInput.id = "levelInput";
    lvlInput.style.display = "table-cell";
    lvlInput.style.marginLeft = "5px";
    lvlInput.setAttribute("list", "defaultLevels");
    lvlP.appendChild(lvlInput);
    toolFieldset.appendChild(lvlP);

    if (hasExRoleUnlocked(syncPairSelect.value)) {
        let exRoleP = document.createElement("p");
        exRoleP.style.display = "table-row";

        let exRoleLabel = document.createElement("label");
        exRoleLabel.setAttribute("for", "exRoleCheckbox");
        exRoleLabel.style.display = "table-cell";
        exRoleLabel.style.textAlign = "right";
        exRoleLabel.innerHTML = `<b>${jData.locale.syncPairs.ex_role_unlocked}: </b>`;
        exRoleP.appendChild(exRoleLabel)


        let exRoleCheckbox = document.createElement("input");
        exRoleCheckbox.type = "checkbox";
        exRoleCheckbox.id = `exRoleCheckbox-${monsterBaseId}-${formId}`;
        exRoleCheckbox.style.display = "table-cell";
        exRoleCheckbox.style.marginLeft = "5px";
        exRoleCheckbox.addEventListener("change", (_) => setStatsTable(lvlInput, statsDiv, monsterData, variation, hasExRoleUnlocked(syncPairSelect.value), `exRoleCheckbox-${monsterBaseId}-${formId}`));
        exRoleP.appendChild(exRoleCheckbox)
        toolFieldset.appendChild(exRoleP);
    }

    let statsDiv = document.createElement("div");
    statsDiv.id = "statsDiv";
    statsDiv.style.display = "inline-block";
    statsDiv.style.verticalAlign = "middle";
    statsDiv.style.margin = "5px";

    statContainer.appendChild(toolFieldset);
    statContainer.appendChild(statsDiv);
    contentDiv.appendChild(statContainer)

    lvlInput.addEventListener("change", (e) => setStatsTable(e.currentTarget, statsDiv, monsterData, variation, hasExRoleUnlocked(syncPairSelect.value), `exRoleCheckbox-${monsterBaseId}-${formId}`));
    setStatsTable(lvlInput, statsDiv, monsterData, variation);
}

function addPassiveRow(table, passiveId, isSpecialAwaking = false) {
    const name = getDetailedPassiveSkillName(passiveId);
    const descr = getPassiveSkillDescr(passiveId);

    if(name === undefined || descr === undefined) return;

    let row = document.createElement("tr");

    let nameCell = document.createElement("td");

    if(isSpecialAwaking) {
        nameCell.innerHTML += `<img src="./data/sync-grids/icons/transcendance.png" style="width: 25px; vertical-align: top;" /> `;
    }

    nameCell.innerHTML += getDetailedPassiveSkillName(passiveId);

    row.appendChild(nameCell);

    let descrCell = document.createElement("td");
    descrCell.innerText = getPassiveSkillDescr(passiveId);
    row.appendChild(descrCell);

    table.appendChild(row);
}

function setPairPassives(contentDiv, monsterId, variation = null) {
    let tr = findBy(jData.proto.trainer, "trainerId", syncPairSelect.value);
    let mb = jData.proto.monsterBase.find(m => m.monsterBaseId === getMonsterBaseIdFromMonsterId(monsterId));

    let skillsH2 = document.createElement("h2");
    skillsH2.innerText = jData.locale.syncPairs.skills_title;
    contentDiv.appendChild(skillsH2);

    let table = document.createElement("table");
    table.classList.add("bipcode");
    table.style.textAlign = "center";

    let headRow = document.createElement("tr");
    let headTitle = document.createElement("th");
    headTitle.colSpan = 2;
    headTitle.innerText = jData.locale.syncPairs.passive_skills;
    headRow.appendChild(headTitle);
    table.appendChild(headRow);

    let titleRow = document.createElement("tr");
    let nameTitle = document.createElement("th");
    nameTitle.innerText = jData.locale.syncPairs.passive_skill_name;
    titleRow.appendChild(nameTitle);

    let descrTitle = document.createElement("th");
    descrTitle.innerText = jData.locale.syncPairs.passive_skill_description;
    titleRow.appendChild(descrTitle);

    table.appendChild(titleRow);

    let specialAwaking = findBy(jData.proto.trainerSpecialAwaking, "trainerId", syncPairSelect.value);

    if (specialAwaking) {
        addPassiveRow(table, specialAwaking["passiveSkillId"], true);
    }

    if(mb.formPassiveId > 0) {
        addPassiveRow(table, mb.formPassiveId);
    }

    for (let i = 1; i <= 5; i++) {
        const passiveId = variation && variation[`passive${i}Id`] > 0 ? variation[`passive${i}Id`] : tr[`passive${i}Id`];

        if (passiveId === 0)
            continue;

        addPassiveRow(table, passiveId);
    }

    let tableWrapper = document.createElement("div");
    tableWrapper.style.overflowX = "auto";
    tableWrapper.appendChild(table);
    contentDiv.appendChild(tableWrapper);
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

    let table = document.createElement("table");
    table.classList.add("bipcode");
    table.style.textAlign = "center";

    let headRow = document.createElement("tr");

    let headLevel = document.createElement("th");
    headLevel.innerText = jData.locale.syncPairs.superawakening_level;
    headRow.appendChild(headLevel);

    let headEffect = document.createElement("th");
    headEffect.innerText = jData.locale.syncPairs.superawakening_effect;
    headRow.appendChild(headEffect);

    table.appendChild(headRow);

    for (let i = 1; i <= Object.keys(saEffect).length; i++) {
        let row = document.createElement("tr");

        let levelCell = document.createElement("th");
        levelCell.innerText = i;
        row.appendChild(levelCell);

        let effectCell = document.createElement("td");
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

        switch (saEffect[i].specialAwakingLevelEffect) {
            case 1:
                headEffect.innerText = jData.locale.syncPairs.superawakening_effect;
                break;
            case 2:
                headEffect.innerText = jData.locale.syncPairs.superawakening_effect_2;
                break;
            case 3:
                headEffect.innerText = jData.locale.syncPairs.superawakening_effect_3;
                break;
        }

        row.appendChild(effectCell);
        table.appendChild(row);
    }

    contentDiv.appendChild(table);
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

    contentDiv.appendChild(document.createElement("br"));

    let table = document.createElement("table");
    table.classList.add("bipcode");
    table.style.textAlign = "center";

    let lsTitleRow = document.createElement("tr");
    let lsTitleCell = document.createElement("th");
    lsTitleCell.innerText = jData.locale.common.submenu_lucky_skills;
    lsTitleCell.colSpan = 4;
    lsTitleRow.appendChild(lsTitleCell);
    table.appendChild(lsTitleRow);

    let titleRow = document.createElement("tr");
    let imageTitleCell = document.createElement("th");
    imageTitleCell.innerText = jData.locale.luckySkills.trainer_cookies;
    let nameTitleCell = document.createElement("th");
    nameTitleCell.innerText = jData.locale.luckySkills.passive_name_title;
    let descriptionTitleCell = document.createElement("th");
    descriptionTitleCell.innerText = jData.locale.luckySkills.passive_descr_title;
    let dropRateTitleCell = document.createElement("th");
    dropRateTitleCell.innerText = jData.locale.luckySkills.passive_drop_rate_title;

    titleRow.appendChild(imageTitleCell);
    titleRow.appendChild(nameTitleCell);
    titleRow.appendChild(descriptionTitleCell);
    titleRow.appendChild(dropRateTitleCell);
    table.appendChild(titleRow);

    luckySkills.forEach(ls => {
        let lot = jData.proto.potentialLot.filter(pl => parseInt(pl.potentialLotId) === ls.potentialLotId);
        let lotFullRate = lot.reduce((acc, val) => acc + val.rate, 0);

        let cookieTD = document.createElement("td");
        cookieTD.appendChild(getCookieItemImage(ls));
        cookieTD.appendChild(document.createElement("br"));
        let bTag = document.createElement("b");
        bTag.innerText = getCookieName(ls);
        cookieTD.appendChild(bTag);

        cookieTD.rowSpan = lot.length;

        for (let i = 0; i < lot.length; i++) {
            let row = document.createElement("tr");

            if (i === 0)
                row.appendChild(cookieTD);

            let nameTD = document.createElement("td");
            nameTD.innerHTML = getDetailedPassiveSkillName(lot[i].potentialId);

            let descriptionTD = document.createElement("td");
            descriptionTD.innerHTML = getPassiveSkillDescr(lot[i].potentialId);

            let dropRateTD = document.createElement("td");
            dropRateTD.innerText = `${Math.round(lot[i].rate / lotFullRate * 100)}%`;

            row.appendChild(nameTD);
            row.appendChild(descriptionTD);
            row.appendChild(dropRateTD);

            table.appendChild(row);
        }
    });

    let tableWrapper = document.createElement("div");
    tableWrapper.style.overflowX = "auto";
    tableWrapper.appendChild(table);
    contentDiv.appendChild(tableWrapper);
}

function setPairTeamSkills(contentDiv) {
    let tr = findBy(jData.proto.trainer, "trainerId", syncPairSelect.value);

    let table = document.createElement("table");
    table.classList.add("bipcode");
    table.style.textAlign = "center";

    let titleRow = document.createElement("tr");
    let titleCell = document.createElement("th");
    titleCell.innerText = jData.locale.syncPairs.team_skills;

    let row = document.createElement("tr");

    for (let i = 1; i <= 5; i++) {
        let ts = jData.proto.teamSkill.find(tsk => tsk.teamSkillId == tr[`teamSkill${i}Id`] && tsk.teamSkillPropNum === 1);

        if (!ts)
            continue;

        let td = document.createElement("td");
        td.innerText = jData.lsd.teamSkillTag[ts.teamSkillPropValue];
        row.appendChild(td);

        titleCell.colSpan++;
    }

    titleRow.appendChild(titleCell);
    table.appendChild(titleRow);
    table.appendChild(row);

    contentDiv.appendChild(document.createElement("br"));
    let tableWrapper = document.createElement("div");
    tableWrapper.style.overflowX = "auto";
    tableWrapper.appendChild(table);
    contentDiv.appendChild(tableWrapper);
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

function getMoveRow(moveId, convertNormalTo = -1, moveOverrideData = []) {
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

    let tr = document.createElement("tr");

    let nameCell = document.createElement("td");
    nameCell.innerText = jData.lsd.moveName[moveId];
    tr.appendChild(nameCell);

    let typeCell = document.createElement("td");
    typeCell.innerText = jData.lsd.motifTypeName[mov.type === 1 && convertNormalTo > 1 ? convertNormalTo : mov.type];
    tr.appendChild(typeCell);

    let categoryCell = document.createElement("td");
    categoryCell.innerText = jData.locale.common.category_names[mov.category];
    tr.appendChild(categoryCell);

    let power = mov.power;

    if(doOverrideMove && moveOverrideIsScalePower) {
        power = Math.floor(power * moveOverrideScaleValue / 100);
    }

    let powerCell = document.createElement("td");
    powerCell.innerText = mov.power > 0 ? `${power}\n-\n${Math.floor(power * 1.2)}` : "—";

    tr.appendChild(powerCell);

    let accuracyCell = document.createElement("td");
    accuracyCell.innerText = mov.accuracy || "—";
    tr.appendChild(accuracyCell);

    let gauge = mov.gaugeDrain;

    if(doOverrideMove && moveOverrideScaleGaugeType > 0) {
        if(moveOverrideScaleGaugeType === 1) {
            gauge = Math.floor(gauge * moveOverrideScaleGaugeValue / 100);
        } else if(moveOverrideScaleGaugeType === 2) {
            gauge += moveOverrideScaleGaugeValue;
        }
    }

    let gaugeCell = document.createElement("td");
    gaugeCell.innerText = gauge || "—";
    tr.appendChild(gaugeCell);

    let targetCell = document.createElement("td");
    targetCell.innerText = jData.lsd.moveTargetType[targetToId[mov.target]] || "—";
    tr.appendChild(targetCell);

    let descrCell = document.createElement("td");
    descrCell.innerText = getMoveDescr(moveId);
    tr.appendChild(descrCell);

    let limitCell = document.createElement("td");
    limitCell.innerText = mov.uses || "—";
    tr.appendChild(limitCell);

    return tr;
}

function getGMaxMoveRow(moveId) {
    let mov = jData.proto.move.find(m => m.moveId == moveId);

    let tr = document.createElement("tr");

    let nameCell = document.createElement("td");
    nameCell.innerText = jData.lsd.moveName[moveId];
    tr.appendChild(nameCell);

    let typeCell = document.createElement("td");
    typeCell.innerText = jData.lsd.motifTypeName[mov.type];
    tr.appendChild(typeCell);

    let categoryCell = document.createElement("td");
    categoryCell.innerText = jData.locale.common.category_names[mov.category];
    tr.appendChild(categoryCell);

    let powerCell = document.createElement("td");
    powerCell.innerText = mov.power > 0 ? `${mov.power}\n-\n${Math.floor(mov.power * 1.2)}` : "—";
    tr.appendChild(powerCell);

    let targetCell = document.createElement("td");
    targetCell.innerText = jData.lsd.moveTargetType[targetToId[mov.target]] || "—";
    tr.appendChild(targetCell);

    let descrCell = document.createElement("td");
    descrCell.innerText = getMoveDescr(moveId);
    tr.appendChild(descrCell);

    return tr;
}

function getSyncMoveRow(syncMoveId, tr) {
    let row = document.createElement("tr");
    let mov = findBy(jData.proto.move, "moveId", syncMoveId);

    let nameCell = document.createElement("td");
    nameCell.innerText = jData.lsd.moveName[syncMoveId];
    row.appendChild(nameCell);

    let typeCell = document.createElement("td");
    typeCell.innerText = jData.lsd.motifTypeName[mov.type];
    row.appendChild(typeCell);

    let categoryCell = document.createElement("td");
    categoryCell.innerText = jData.locale.common.category_names[mov.category];
    row.appendChild(categoryCell);

    let powerCell = document.createElement("td");
    powerCell.innerText = mov.power > 0 ? `${mov.power}\n-\n${Math.floor(mov.power * 1.2)}` : "—";
    row.appendChild(powerCell);

    let targetCell = document.createElement("td");
    targetCell.innerText = jData.lsd.moveTargetType[targetToId[mov.target]] || "—";
    row.appendChild(targetCell);

    let effectCell = document.createElement("td");
    effectCell.innerText = getMoveDescr(syncMoveId);
    row.appendChild(effectCell);

    if (hasExUnlocked(tr.trainerId)) {
        let exEffectCell = document.createElement("td");
        exEffectCell.innerText = getExSyncEffect(tr.role, tr.type);
        row.appendChild(exEffectCell);
    }

    if (hasExRoleUnlocked(tr.trainerId)) {
        let exRoleEffectCell = document.createElement("td");
        exRoleEffectCell.innerText = getExSyncEffect(getExRoleId(tr.trainerId), tr.type);
        row.appendChild(exRoleEffectCell);
    }

    return row;
}

function setPairMoves(contentDiv, monsterId, variation = null) {
    let table = document.createElement("table");
    table.classList.add("bipcode");
    table.style.textAlign = "center";

    let movesH2 = document.createElement("h2");
    movesH2.innerText = jData.locale.syncPairs.moves_title;
    contentDiv.appendChild(movesH2);

    let headRow = document.createElement("tr");
    let headTitle = document.createElement("th");
    headTitle.innerText = jData.locale.syncPairs.moves;
    headTitle.colSpan = 9;
    headRow.appendChild(headTitle);
    table.appendChild(headRow);

    let titleRow = document.createElement("tr");

    let titleName = document.createElement("th");
    titleName.innerText = jData.locale.syncPairs.move_name;
    titleRow.appendChild(titleName);

    let titleType = document.createElement("th");
    titleType.innerText = jData.locale.syncPairs.move_type;
    titleRow.appendChild(titleType);

    let titleCategory = document.createElement("th");
    titleCategory.innerText = jData.locale.syncPairs.move_category;
    titleRow.appendChild(titleCategory);

    let titlePower = document.createElement("th");
    titlePower.innerText = jData.locale.syncPairs.move_power;
    titleRow.appendChild(titlePower);

    let titleAccuracy = document.createElement("th");
    titleAccuracy.innerText = jData.locale.syncPairs.move_accuracy;
    titleRow.appendChild(titleAccuracy);

    let titleGauge = document.createElement("th");
    titleGauge.innerText = jData.locale.syncPairs.move_gauge;
    titleRow.appendChild(titleGauge);

    let titleTarget = document.createElement("th");
    titleTarget.innerText = jData.locale.syncPairs.move_target;
    titleRow.appendChild(titleTarget);

    let titleEffect = document.createElement("th");
    titleEffect.innerText = jData.locale.syncPairs.move_description;
    titleRow.appendChild(titleEffect);

    let titleLimit = document.createElement("th");
    titleLimit.innerText = jData.locale.syncPairs.move_uses;
    titleRow.appendChild(titleLimit);

    table.appendChild(titleRow);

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
            table.appendChild(getMoveRow(moveId, convertNormalTo, moveOverrideData));
        }
    }

    let tableWrapper = document.createElement("div");
    tableWrapper.style.overflowX = "auto";
    tableWrapper.appendChild(table);
    contentDiv.appendChild(tableWrapper);

    // Capacités Duo Dynamax

    let gmaxVar = jData.proto.monsterVariation.find(mv => mv.monsterId === monsterId && mv.form === 4);

    if (gmaxVar) {
        contentDiv.appendChild(document.createElement("br"));

        let table = document.createElement("table");
        table.classList.add("bipcode");
        table.style.textAlign = "center";

        let titleRow = document.createElement("tr");

        let titleDynamax = document.createElement("th");
        titleDynamax.innerText = jData.locale.syncPairs.max_moves;
        titleDynamax.colSpan = 6;
        titleRow.appendChild(titleDynamax);
        table.appendChild(titleRow);

        let headRow = document.createElement("tr");

        let headName = document.createElement("th");
        headName.innerText = jData.locale.syncPairs.move_name;
        headRow.appendChild(headName);

        let headType = document.createElement("th");
        headType.innerText = jData.locale.syncPairs.move_type;
        headRow.appendChild(headType);

        let headCategory = document.createElement("th");
        headCategory.innerText = jData.locale.syncPairs.move_category;
        headRow.appendChild(headCategory);

        let headPower = document.createElement("th");
        headPower.innerText = jData.locale.syncPairs.move_power;
        headRow.appendChild(headPower);

        let headTarget = document.createElement("th");
        headTarget.innerText = jData.locale.syncPairs.move_target;
        headRow.appendChild(headTarget);

        let headEffect = document.createElement("th");
        headEffect.innerText = jData.locale.syncPairs.move_description;
        headRow.appendChild(headEffect);

        table.appendChild(headRow);

        for (let i = 1; i < 5; i++) {
            let moveId = gmaxVar[`moveDynamax${i}Id`];

            if (moveId > -1) {
                table.appendChild(getGMaxMoveRow(moveId));
            }
        }

        let tableWrapperGMax = document.createElement("div");
        tableWrapperGMax.style.overflowX = "auto";
        tableWrapperGMax.appendChild(table);
        contentDiv.appendChild(tableWrapperGMax);
    }

    // Capacité Teracristal
    let teraMove = variation?.terastalMoveId ?? null;

    if (teraMove && teraMove > 0) {
        contentDiv.appendChild(document.createElement("br"));

        let table = document.createElement("table");
        table.classList.add("bipcode");
        table.style.textAlign = "center";

        let titleRow = document.createElement("tr");

        let titleTera = document.createElement("th");
        titleTera.innerText = jData.locale.syncPairs.tera_move;
        titleTera.colSpan = 9;
        titleRow.appendChild(titleTera);
        table.appendChild(titleRow);

        let headRow = document.createElement("tr");

        let headName = document.createElement("th");
        headName.innerText = jData.locale.syncPairs.move_name;
        headRow.appendChild(headName);

        let headType = document.createElement("th");
        headType.innerText = jData.locale.syncPairs.move_type;
        headRow.appendChild(headType);

        let headCategory = document.createElement("th");
        headCategory.innerText = jData.locale.syncPairs.move_category;
        headRow.appendChild(headCategory);

        let headPower = document.createElement("th");
        headPower.innerText = jData.locale.syncPairs.move_power;
        headRow.appendChild(headPower);

        let headAccuracy = document.createElement("th");
        headAccuracy.innerText = jData.locale.syncPairs.move_accuracy;
        headRow.appendChild(headAccuracy);

        let headGauges = document.createElement("th");
        headGauges.innerText = jData.locale.syncPairs.move_gauge;
        headRow.appendChild(headGauges);

        let headTarget = document.createElement("th");
        headTarget.innerText = jData.locale.syncPairs.move_target;
        headRow.appendChild(headTarget);

        let headEffect = document.createElement("th");
        headEffect.innerText = jData.locale.syncPairs.move_description;
        headRow.appendChild(headEffect);

        let headLimit = document.createElement("th");
        headLimit.innerText = jData.locale.syncPairs.move_uses;
        headRow.appendChild(headLimit);

        table.appendChild(headRow);

        table.appendChild(getMoveRow(teraMove));

        let tableWrapperTera = document.createElement("div");
        tableWrapperTera.style.overflowX = "auto";
        tableWrapperTera.appendChild(table);
        contentDiv.appendChild(tableWrapperTera);
    }

    contentDiv.appendChild(document.createElement("br"));

    table = document.createElement("table");
    table.classList.add("bipcode");
    table.style.textAlign = "center";

    titleRow = document.createElement("tr");

    let titleSync = document.createElement("th");
    titleSync.innerText = jData.locale.syncPairs.sync_move;
    titleSync.colSpan = 6 + hasExUnlocked(syncPairSelect.value) + hasExRoleUnlocked(syncPairSelect.value);
    titleRow.appendChild(titleSync);
    table.appendChild(titleRow);

    headRow = document.createElement("tr");

    let syncHeadName = document.createElement("th");
    syncHeadName.innerText = jData.locale.syncPairs.move_name;
    headRow.appendChild(syncHeadName);

    let syncHeadType = document.createElement("th");
    syncHeadType.innerText = jData.locale.syncPairs.move_type;
    headRow.appendChild(syncHeadType);

    let syncHeadCategory = document.createElement("th");
    syncHeadCategory.innerText = jData.locale.syncPairs.move_category;
    headRow.appendChild(syncHeadCategory);

    let syncHeadPower = document.createElement("th");
    syncHeadPower.innerText = jData.locale.syncPairs.move_power;
    headRow.appendChild(syncHeadPower);

    let syncHeadTarget = document.createElement("th");
    syncHeadTarget.innerText = jData.locale.syncPairs.move_target;
    headRow.appendChild(syncHeadTarget);

    let syncHeadEffect = document.createElement("th");
    syncHeadEffect.innerText = jData.locale.syncPairs.move_description;
    headRow.appendChild(syncHeadEffect);

    if (hasExUnlocked(syncPairSelect.value)) {
        let syncHeadExEffect = document.createElement("th");
        syncHeadExEffect.innerText = jData.locale.syncPairs.sync_move_ex_title;
        headRow.appendChild(syncHeadExEffect);
    }

    if (hasExRoleUnlocked(syncPairSelect.value)) {
        let syncHeadExRoleEffect = document.createElement("th");
        syncHeadExRoleEffect.innerText = jData.locale.syncPairs.sync_move_ex_role_title;
        headRow.appendChild(syncHeadExRoleEffect);
    }

    table.appendChild(headRow);

    let syncMoveId = variation?.syncMoveId ?? mon.syncMoveId;
    syncMoveId = syncMoveId > 0 ? syncMoveId : mon.syncMoveId;

    table.appendChild(getSyncMoveRow(syncMoveId, tr));

    let tableWrapperSync = document.createElement("div");
    tableWrapperSync.style.overflowX = "auto";
    tableWrapperSync.appendChild(table);
    contentDiv.appendChild(tableWrapperSync);
}

function appendGridCategory(table, panels, category) {
    panels = panels.filter(p => p.type === category)
        .sort((a, b) => a.level - b.level || a.cellId - b.cellId);

    if (panels.length === 0)
        return;

    let headRow = document.createElement("tr");

    let categoryName = document.createElement("th");
    categoryName.style.backgroundColor = abilityTypeBGColor[category];
    categoryName.colSpan = 5;
    categoryName.innerText = jData.locale.syncPairs.sync_grid_ability_type_title[category];
    headRow.appendChild(categoryName);
    table.appendChild(headRow);

    panels.forEach(p => {
        let tr = document.createElement("tr");

        if (p.isNew) {
            tr.style.backgroundColor = "#7afa96";
        }

        let ameliorationCell = document.createElement("td");

        ameliorationCell.innerHTML = jData.lsd.abilityName[p.ability.type]
            .replace("[Digit:5digits ]", "+" + p.ability.value)
            .replace("[Name:Ability ]", getDetailedPassiveSkillName(p.ability.passiveId))
            .replace("[Name:Move ]", jData.lsd.moveName[p.ability.moveId]).replace("\n", " ");



        tr.appendChild(ameliorationCell);

        let effectCell = document.createElement("td");
        if (p.ability.type === 11) {
            effectCell.appendChild(getTooltipMoveData(p.ability.moveId));
        }
        else if (p.ability.passiveId) {
            effectCell.innerText = getPassiveSkillDescr(p.ability.passiveId);
        }
        else {
            effectCell.innerText = "—";
        }
        tr.appendChild(effectCell);

        let energyCell = document.createElement("td");
        energyCell.innerText = p.energyCost || "—";
        tr.appendChild(energyCell);

        let orbCostCell = document.createElement("td");
        orbCostCell.innerText = p.orbCost;
        tr.appendChild(orbCostCell);

        let levelCell = document.createElement("td");
        levelCell.innerText = `${p.level}/5`;
        tr.appendChild(levelCell);

        table.appendChild(tr);
    });
}

function suppressCellData(cell) {
    let orbCell = document.getElementById("orbCell");
    let energyCell = document.getElementById("energyCell");
    let cellId = cell.getAttribute("data-cell-id");
    let tileDiv = document.getElementById(`tile-${cellId}`);

    cell.removeAttribute("selected");

    let items = JSON.parse(orbCell.getAttribute("data-items"));

    JSON.parse(cell.getAttribute("data-items")).forEach((i) => {
        let item = items.find(item => item.itemName === i.itemName);

        if (!item) {
            return;
        }

        item.cost -= i.cost;

        if(item.cost <= 0) {
            items.splice(items.indexOf(item), 1);
        }
    });

    orbCell.setAttribute("data-items", JSON.stringify(items));

    orbCell.innerText = items.length === 0 ? "—" : items.map(i => `${i.itemName} x${i.cost}`).join("\n");
    energyCell.innerText = (parseInt(energyCell.innerText) + parseInt(cell.getAttribute("data-energy"))).toString();
    if (tileDiv) tileDiv.remove();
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

function changeSelection(g) {

    if (g.getAttribute("selected") !== null) {
        suppressCellData(g);
    }
    else {
        let orbCell = document.getElementById("orbCell");
        let energyCell = document.getElementById("energyCell");
        let cellId = g.getAttribute("data-cell-id");
        let tilesCell = document.getElementById("tilesCell");
        let tileDiv = document.createElement("div");

        const passiveId = g.getAttribute("data-passive-id");

        tileDiv.id = `tile-${cellId}`;
        tileDiv.innerHTML = passiveId === "0" ? g.getAttribute("data-tile-name") : getDetailedPassiveSkillName(passiveId);
        tileDiv.style.background = "rgba(0, 0, 0, 0.1)";
        tileDiv.style.margin = "3px auto";

        g.setAttribute("selected", '');

        let items = JSON.parse(orbCell.getAttribute("data-items"));

        JSON.parse(g.getAttribute("data-items")).forEach((i) => {
            let item = items.find(item => item.itemName === i.itemName);

            if (!item) {
                item = i;
                items.push(item);

                return;
            }

            item.cost += i.cost;
        });

        orbCell.setAttribute("data-items", JSON.stringify(items));

        orbCell.innerText = items.map(i => `${i.itemName} x${i.cost}`).join("\n");
        energyCell.innerText = (parseInt(energyCell.innerText) - parseInt(g.getAttribute("data-energy"))).toString();
        tilesCell.appendChild(tileDiv);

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

    resizeObserver.observe(gridWrapper);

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

            gVisual.setAttribute("data-energy", panel.energyCost);
            gVisual.setAttribute("data-orbs", panel.orbCost);
            gVisual.setAttribute("data-items", JSON.stringify(panel.items));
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
    controlTbl.classList.add("bipcode");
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

        levelDiv.addEventListener("click", () => {
            syncLevel = i;

            for (let j = 1; j < 6; j++) {
                document.getElementById(`syncLevel${j}`).style.backgroundImage = `url("./data/sync-grids/icons/level${j > syncLevel ? "-off" : ""}.png")`;
            }

            let tiles = document.querySelectorAll(`[data-level]`);

            tiles.forEach(setTileBackground);
        });

        levelContainer.appendChild(levelDiv);
    }

    capaCell.appendChild(levelContainer);
    tr.appendChild(capaCell);
    controlTbl.appendChild(tr);

    tr = document.createElement("tr");
    let energyLimitTitle = document.createElement("th");
    energyLimitTitle.innerText = jData.locale.syncPairs.sync_grid_energy_level;
    energyLimitTitle.colSpan = 2;

    tr.appendChild(energyLimitTitle);
    controlTbl.appendChild(tr);

    tr = document.createElement("tr");
    let energyLimitCell = document.createElement("td");
    energyLimitCell.colSpan = 2;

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
            let oldMax = maxEnergy;
            maxEnergy = 60 + (i * 2);

            let energyCell = document.getElementById("energyCell");
            energyCell.innerText = (parseInt(energyCell.innerText) + maxEnergy - oldMax).toString();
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
    let orbTitle = document.createElement("th");
    orbTitle.innerText = jData.locale.syncPairs.sync_orbs;

    let energyTitle = document.createElement("th");
    energyTitle.innerText = jData.locale.syncPairs.sync_grid_energy;

    tr.appendChild(orbTitle);
    tr.appendChild(energyTitle);
    controlTbl.appendChild(tr);

    tr = document.createElement("tr");
    let orbCell = document.createElement("td");
    orbCell.id = "orbCell";
    orbCell.innerText = "—";
    orbCell.style.fontWeight = "bold";
    orbCell.setAttribute("data-items", JSON.stringify([]));

    let energyCell = document.createElement("td");
    energyCell.id = "energyCell";
    energyCell.innerText = maxEnergy.toString();
    energyCell.style.fontWeight = "bold";

    tr.appendChild(orbCell);
    tr.appendChild(energyCell);
    controlTbl.appendChild(tr);

    tr = document.createElement("tr");
    let tilesTitle = document.createElement("th");
    tilesTitle.innerText = jData.locale.syncPairs.sync_grid_selected_tiles;
    tilesTitle.colSpan = 2;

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
        () => [...document.querySelectorAll("g[selected]")]
            .forEach(svg => {
                suppressCellData(svg);
                setTileBackground(svg);
            })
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
                ap.items.push({ "itemName": jData.lsd.abilityItemName["2"], "cost": ap.orbCost });
            }

            for (let i = 1; ap.releaseItemSet && ap.releaseItemSet[`item${i}`] !== "0" && i <= 3; i++) {
                ap.items.push( { "itemName": getItemName(ap.releaseItemSet[`item${i}`]), "cost": ap.releaseItemSet[`item${i}Qty`] });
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
    container.appendChild(document.createElement("br"));

    let table = document.createElement("table");
    table.classList.add("bipcode");
    table.style.textAlign = "center";

    let headRow = document.createElement("tr");

    let upgradeTitle = document.createElement("th");
    upgradeTitle.innerText = jData.locale.syncPairs.sync_grid_tile_upgrade_title;
    headRow.appendChild(upgradeTitle);

    let effectTitle = document.createElement("th");
    effectTitle.innerText = jData.locale.syncPairs.sync_grid_tile_description_title;
    headRow.appendChild(effectTitle);

    let energyTitle = document.createElement("th");
    energyTitle.innerText = jData.locale.syncPairs.sync_grid_tile_required_energy_title;
    headRow.appendChild(energyTitle);

    let spheresTitle = document.createElement("th");
    spheresTitle.innerText = jData.locale.syncPairs.sync_grid_tile_required_orbs_title;
    headRow.appendChild(spheresTitle);

    let trainerLevelTitle = document.createElement("th");
    trainerLevelTitle.innerText = jData.locale.syncPairs.sync_grid_tile_required_pair_level_title;
    headRow.appendChild(trainerLevelTitle);

    table.appendChild(headRow);

    Object.keys(abilityType).forEach(key => appendGridCategory(table, ap, abilityType[key]));

    let tableWrapper = document.createElement("div");
    tableWrapper.style.overflowX = "auto";
    tableWrapper.appendChild(table);
    container.appendChild(tableWrapper);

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
    setPairOverview(contentDiv, monsterName, monsterId, monsterBaseId, variation);
    setPairStats(contentDiv, monsterName, monsterId, monsterBaseId, formId, variation);
    setPairSuperAwakening(contentDiv);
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

    let h2 = document.createElement("h2");
    h2.innerText = jData.locale.syncPairs.last_update;
    lastReleasePairsDiv.appendChild(h2);

    let addedH3 = document.createElement("h3");
    addedH3.innerText = jData.locale.syncPairs.pairs_added;
    lastReleasePairsDiv.appendChild(addedH3);

    let ul = document.createElement("ul");

    for (const tr of newTrainers) {
        if (!landingPairId) {
            landingPairId = tr.trainerId;
        }

        let li = document.createElement("li");
        let b = document.createElement("b");
        let anchor = document.createElement("a");

        let url = new URL(window.location);
        url.searchParams.delete('monsterId');
        url.searchParams.delete('baseId');
        url.searchParams.delete('formId');
        url.searchParams.delete('build');
        url.searchParams.set('pair', tr.trainerId);
        url.hash = "";

        anchor.href = url.toString();
        anchor.textContent = getPairName(tr.trainerId);
        anchor.addEventListener("click", (e) => {
            e.preventDefault();
            syncPairSelect.value = tr.trainerId;
            selectChange();
        });

        b.appendChild(anchor);
        li.appendChild(b);
        ul.appendChild(li);
    }

    lastReleasePairsDiv.appendChild(ul);

    let gridH3 = document.createElement("h3");
    gridH3.innerText = jData.locale.syncPairs.extended_grids;
    lastReleasePairsDiv.appendChild(gridH3);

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

    ul = document.createElement("ul");

    for (const ugt of updatedGridTrainer) {
        let li = document.createElement("li");
        let b = document.createElement("b");
        let anchor = document.createElement("a");

        let url = new URL(window.location);
        url.searchParams.delete('monsterId');
        url.searchParams.delete('baseId');
        url.searchParams.delete('formId');
        url.searchParams.delete('build');
        url.searchParams.set('pair', ugt.trainerId);
        url.hash = "";

        anchor.href = url.toString();

        anchor.innerText = `${getPairName(ugt.trainerId)} (${ugt.old} → ${ugt.new})`;
        anchor.addEventListener("click", (e) => {
            e.preventDefault();
            syncPairSelect.value = ugt.trainerId;
            selectChange();
        });

        b.appendChild(anchor);
        li.appendChild(b);
        ul.appendChild(li);
    }

    lastReleasePairsDiv.appendChild(ul);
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
