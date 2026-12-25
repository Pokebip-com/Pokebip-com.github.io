
const starsHex = ["#FFFFFF", "#bed9db", "#cfb19e", "#cbdbe3", "#ebe59a"];
const targetToId = {
    "AllySingle" : 0,
    "AllyAll" : 1,
    "OpponentSingle" : 2,
    "OpponentAll" : 3,
    "Self" : 4,
    "AllyField" : 7,
    "OpponentField" : 8,
    "EntireField" : 9,
};
const categoryToFR = {
    "Physical" : "Physique",
    "Special" : "Spéciale",
    "Status" : "Statut",
};
const exSyncEffect = [
    "Cible tous les ennemis.",
    "Cible tous les ennemis.",
    "Augmente la détermination de deux rangs la première fois qu'une capacité Duo est utilisée.",
    "La puissance des capacités Duo est augmentée de 50 %.",
    "La première fois que le lanceur utilise une capacité Duo, le nombre d'actions nécessaires pour lancer une capacité Duo est réduit de trois.",
    "Implémente un effet de terrain juste avant la première utilisation de la capacité Duo, et rallonge la durée de l'effet.",
];

const typeToFieldTextTag = {
    "1" : "125",
    "2" : "108",
    "3" : "109",
    "4" : "114",
    "5" : "113",
    "6" : "115",
    "7" : "119",
    "8" : "124",
    "9" : "118",
    "10" : "122",
    "11" : "112",
    "12" : "127",
    "13" : "126",
    "14" : "116",
    "15" : "117",
    "16" : "123",
    "17" : "120",
    "18" : "121",
}

const TOAST_SHOW_MS = 2500;
const TOAST_FADE_MS = 240;

// Export libraries are only needed when the user clicks an export/download button:
// they are loaded on demand instead of blocking the page render.
const UTILS_SCRIPT_BASE = new URL(".", document.currentScript.src);
const LAZY_LIBS = {
    jszip: { src: new URL("dist/jszip.min.js", UTILS_SCRIPT_BASE).href },
    fileSaver: { src: new URL("dist/FileSaver.min.js", UTILS_SCRIPT_BASE).href },
    htmlToImage: {
        src: "https://cdnjs.cloudflare.com/ajax/libs/html-to-image/1.11.13/html-to-image.js",
        integrity: "sha512-4W7+nCTcMQMFBnTRwvixN7il649NCqZiBfJ7WvzU7gxF12zOnaKwVYTSIzwrjy/cy+CPQxn2lAIVZIes+rPp2Q=="
    },
    domToImage: {
        src: "https://cdnjs.cloudflare.com/ajax/libs/dom-to-image/2.6.0/dom-to-image.min.js",
        integrity: "sha512-01CJ9/g7e8cUmY0DFTMcUw/ikS799FHiOA0eyHsUWfOetgbx/t6oV4otQ5zXKQyIrQGTHSmRVPIgrgLcZi/WMA=="
    },
};
const lazyLibPromises = new Map();

// Indexed lookups on the loaded data arrays. findBy(arr, key, value) returns the same
// element as arr.find(x => x[key] === value) and filterBy the same elements as
// arr.filter(x => x[key] === value), without scanning the whole array on every call.
// Each index is built once per array and key, and rebuilt if the array length changes.
const lookupIndexes = new WeakMap();

function getLookupIndex(arr, key) {
    let indexesByKey = lookupIndexes.get(arr);
    if (!indexesByKey) {
        indexesByKey = new Map();
        lookupIndexes.set(arr, indexesByKey);
    }

    let index = indexesByKey.get(key);
    if (!index || index.length !== arr.length) {
        const groups = new Map();
        for (const item of arr) {
            const group = groups.get(item[key]);
            if (group) group.push(item);
            else groups.set(item[key], [item]);
        }
        index = { length: arr.length, groups };
        indexesByKey.set(key, index);
    }

    return index.groups;
}

function findBy(arr, key, value) {
    if (value !== value) return undefined; // NaN never matches with ===
    const group = getLookupIndex(arr, key).get(value);
    return group ? group[0] : undefined;
}

function filterBy(arr, key, value) {
    if (value !== value) return [];
    const group = getLookupIndex(arr, key).get(value);
    return group ? group.slice() : [];
}

function loadLibs(...names) {
    return Promise.all(names.map(name => {
        if (!lazyLibPromises.has(name)) {
            const lib = LAZY_LIBS[name];
            lazyLibPromises.set(name, new Promise((resolve, reject) => {
                const script = document.createElement("script");
                script.src = lib.src;
                if (lib.integrity) {
                    script.integrity = lib.integrity;
                    script.crossOrigin = "anonymous";
                    script.referrerPolicy = "no-referrer";
                }
                script.onload = resolve;
                script.onerror = () => {
                    lazyLibPromises.delete(name);
                    script.remove();
                    reject(new Error(`Unable to load ${lib.src}`));
                };
                document.head.appendChild(script);
            }));
        }
        return lazyLibPromises.get(name);
    }));
}

function preloadUtils(preloadItems = false) {

    // Proto
    jsonCache.preloadProto(`ActorDress`);
    jsonCache.preloadProto(`Monster`);
    jsonCache.preloadProto(`MonsterBase`);
    jsonCache.preloadProto(`Move`);
    jsonCache.preloadProto(`ReplaceActorKeyword`);
    jsonCache.preloadProto(`Trainer`);
    jsonCache.preloadProto(`TrainerBase`);
    jsonCache.preloadProto(`TrainerDress`);
    jsonCache.preloadProto(`TrainerExRole`);
    jsonCache.preloadProto(`TextTagValue`);

    // Standard LSD
    jsonCache.preloadLsd(`abnormal_state`);
    jsonCache.preloadLsd(`monster_form`);
    jsonCache.preloadLsd(`monster_name`);
    jsonCache.preloadLsd(`motif_type_name`);
    jsonCache.preloadLsd(`trainer_name`);
    jsonCache.preloadLsd(`trainer_verbose_name`);

    if(preloadItems) {
        // Item Proto
        jsonCache.preloadProto(`AbilityItem`);
        jsonCache.preloadProto(`AcademyItem`);
        jsonCache.preloadProto(`EventExchangeItem`);
        jsonCache.preloadProto(`ExRoleReleaseItem`);
        jsonCache.preloadProto(`Item`);
        jsonCache.preloadProto(`MonsterEnhancement`);
        jsonCache.preloadProto(`MoveLevelUpItem`);
        jsonCache.preloadProto(`PotentialItem`);
        jsonCache.preloadProto(`SpecialAwakingLevelUpItem`);
        jsonCache.preloadProto(`StoryQuest`);
        jsonCache.preloadProto(`TrainerBuildupItem`);

        // References of the names that are not directly in the LSD
        jsonCache.preloadSlim(`item-names`);

        // Item LSD
        jsonCache.preloadLsd(`ability_item_name`);
        jsonCache.preloadLsd(`academy_item_name`);
        jsonCache.preloadLsd(`bardge_item_name`);
        jsonCache.preloadLsd(`battle_rally_item_name`);
        jsonCache.preloadLsd(`breakthrough_item_name`);
        jsonCache.preloadLsd(`deck_item_lvup_item_name`);
        jsonCache.preloadLsd(`deck_item_name`);
        jsonCache.preloadLsd(`egg_item_name`);
        jsonCache.preloadLsd(`expedition_boost_item_name`);
        jsonCache.preloadLsd(`exrole_release_item_name`);
        jsonCache.preloadLsd(`event_item_name`);
        jsonCache.preloadLsd(`gym_stamp_item_name`);
        jsonCache.preloadLsd(`hero_customize_parts_name`);
        jsonCache.preloadLsd(`honor_text`);
        jsonCache.preloadLsd(`jukebox_music_key_item_name`);
        jsonCache.preloadLsd(`move_levelup_item_name`);
        jsonCache.preloadLsd(`other_item_name`);
        jsonCache.preloadLsd(`packed_item_name`);
        jsonCache.preloadLsd(`passio_tower_name`);
        jsonCache.preloadLsd(`passio_tower_random_reward_box_name`);
        jsonCache.preloadLsd(`photo_maker_decoration_item_name`);
        jsonCache.preloadLsd(`potential_item_name`);
        jsonCache.preloadLsd(`salon_exchange_item_name`);
        jsonCache.preloadLsd(`salon_friendship_level_item_name`);
        jsonCache.preloadLsd(`salon_goods_item_name`);
        jsonCache.preloadLsd(`salon_help_item_name`);
        jsonCache.preloadLsd(`salon_memorial_art_item_description`);
        jsonCache.preloadLsd(`salon_memorial_art_item_name`);
        jsonCache.preloadLsd(`salon_photo_item_name`);
        jsonCache.preloadLsd(`salon_present_item_name`);
        jsonCache.preloadLsd(`scout_server_ticket_item_name`);
        jsonCache.preloadLsd(`scout_ticket_item_name`);
        jsonCache.preloadLsd(`skill_deck_item_skill_feather_item_name`);
        jsonCache.preloadLsd(`skill_deck_item_unchanged_pin_item_name`);
        jsonCache.preloadLsd(`story_quest_name`);
        jsonCache.preloadLsd(`trainer_buildup_item_name`);
        jsonCache.preloadLsd(`trainer_rarity_up_item_name`);
        jsonCache.preloadLsd(`training_item_name`);
        jsonCache.preloadLsd(`treat_item_name`);
        jsonCache.preloadLsd(`villa_item_name`);
    }
}

function getAbilityType(ability) {
    switch(ability.type) {
        case 1:
        case 2:
        case 3:
        case 4:
        case 5:
        case 6:
            //stat boosts
            return abilityType[1];

        case 7:
            //Passive
            return abilityType[2];

        case 8:
            //additional move effect
            return abilityType[3];

        case 9:
        case 10:
            //move power/accuracy boost
            if(findBy(jData.proto.move, "moveId", ability.moveId).group === "Sync") {
                return abilityType[5];
            }

            return abilityType[4];

        case 11:
            //Learn Move
            return abilityType[6];
    }
}

function getPairPrettyPrint(trainerId) {
    return `${getStarsRarityString(trainerId)} ${getPairName(trainerId)}`;
}

function getPairName(trainerId) {
    return `${getTrainerName(trainerId)} & ${getMonsterNameByTrainerId(trainerId)}`;
}

function getStarsRarityString(trainerId) {
    return `<span style="color: ${starsHex[getTrainerRarity(trainerId)-1]}; -webkit-text-stroke: thin black;"><b>${"★".repeat(getTrainerRarity(trainerId))}</b></span>`;
}

function getPairPrettyPrintWithUrl(trainerId) {
    return `<a href="./duo.html?pair=${trainerId}">${getPairPrettyPrint(trainerId)}</a>`;
}

function getTrainerUID(t) {
    const tb = jData.proto.trainerBase.find(tb => tb.id.toString() === t.trainerBaseId.toString());
    return tb.actorId === "hero" ? "8000_00" : tb.actorId.substring(2, 9);
}

function getMonsterUID(t, m, variation) {
    const mon = findBy(jData.proto.monster, "monsterId", m);
    const mbid = variation === null ? mon.monsterBaseId : getMonsterBaseIdFromActorId(variation.actorId);
    const mb = jData.proto.monsterBase.find(mb => mb.monsterBaseId.toString() === mbid.toString());

    const dexNumber = mb.dexNumber.toString().padStart(4, "0");
    const actorVariant = mb.actorVariant.toString().padStart(2, "0");
    const shinySuffix = mb.isShiny ? "s" : "";
    let teraTypeSuffix = "";
    if(variation && variation.form === 7) {
        const typeId = variation.type > 0 ? variation.type : t.type;
        teraTypeSuffix = `-${typeId.toString().padStart(2, "0")}`;
    }

    return `${dexNumber}_${actorVariant}${shinySuffix}${teraTypeSuffix}`;
}

function getUID(t, m = null, variation = null) {
    let uid = "";
    uid = getTrainerUID(t);
    uid += "-";
    uid += getMonsterUID(t, m === null ? t.monsterId : m, variation);

    return uid;
}

function getTrainerName(id) {
    if (jData.lsd.trainerVerboseName[id])
        return jData.lsd.trainerVerboseName[id].replace("\n", " ");

    let tr = findBy(jData.proto.trainer, "trainerId", id) || {};
    let tb = findBy(jData.proto.trainerBase, "id", tr.trainerBaseId?.toString()) || {};

    return getTrainerNameByTrainerBase(tb);
}

function getTrainerNameByActorId(actorId) {
    let tb = findBy(jData.proto.trainerBase, "actorId", actorId) || {};
    return getTrainerNameByTrainerBase(tb);
}

function getTrainerNameByTrainerBase(tb) {
    return (jData.lsd.trainerName[tb.altTrainerNameId] || jData.lsd.trainerName[tb.trainerNameId] || jData.locale.common.base_trainer_name).replace("\n", " ").replace("  ", " ");
}

function getMonsterNameByTrainerId(id) {
    let tr = findBy(jData.proto.trainer, "trainerId", id) || {};
    let mon = jData.proto.monster.find(m => m.monsterId.toString() === tr.monsterId?.toString()) || {};
    let mb = findBy(jData.proto.monsterBase, "monsterBaseId", mon.monsterBaseId) || {};
    return jData.lsd.monsterName[mb.monsterNameId] || "";
}

function getMonsterNameByMonsterId(id) {
    let mon = jData.proto.monster.find(m => m.monsterId.toString() === id.toString()) || {};
    return getNameByMonsterBaseId(mon.monsterBaseId);
}

function getNameByMonsterBaseId(id, formId = 0) {
    let mb = findBy(jData.proto.monsterBase, "monsterBaseId", id) || {};
    let name = jData.lsd.monsterName[mb.monsterNameId] || "";

    if(formId > 0 && jData.lsd.monsterForm[formId]) {
        name += ` ${jData.lsd.monsterForm[formId]}`;
    }

    else if(mb.formId && mb.formId > 0 && jData.lsd.monsterForm[mb.formId]) {
        name += ` ${jData.lsd.monsterForm[mb.formId]}`;
    }
    return name;

}

function getTrainerActorId(trainerId) {
    let trainerBaseId = findBy(jData.proto.trainer, "trainerId", trainerId).trainerBaseId;
    let actorId = findBy(jData.proto.trainerBase, "id", trainerBaseId.toString()).actorId;


    if(actorId) {
        let rak = findBy(jData.proto.replaceActorKeyword, "replacedActorId", actorId);

        if(rak) {
            let replacingActorTrainer = findBy(jData.proto.trainerBase, "actorId", rak.replacingActorId);

            if(replacingActorTrainer && (!replacingActorTrainer.isGeneric || rak.useGenericIfAvailable))
                actorId = rak.replacingActorId;
        }
    }

    return actorId;
}

function getActorDressFromTrainerId(trainerId) {
    let val = jData.proto.trainerDress.find(td => td.trainerId == trainerId);

    if(!val)
        return null;

    return jData.proto.actorDress.find(ad => ad.id == val.actorDressId);
}

function getMonsterBaseIdFromMonsterId(monsterId) {
    return findBy(jData.proto.monster, "monsterId", monsterId).monsterBaseId;
}

function getMonsterBaseIdFromTrainerId(trainerId) {
    return getMonsterBaseIdFromMonsterId(findBy(jData.proto.trainer, "trainerId", trainerId).monsterId);
}

function getMonsterBaseIdFromActorId(actorId) {
    return findBy(jData.proto.monsterBase, "actorId", actorId).monsterBaseId || -1;
}

function getPokemonNumberFromMonsterBaseId(monsterBaseId) {
    return findBy(jData.proto.monsterBase, "monsterBaseId", monsterBaseId).actorNumber;
}

function getMonsterActorIdFromBaseId(baseId) {
    return findBy(jData.proto.monsterBase, "monsterBaseId", baseId).actorId;
}

function getMonsterById(monsterId) {
    return findBy(jData.proto.monster, "monsterId", monsterId);
}

function getRoleByTrainerId(id, standard = false) {
    const role = findBy(jData.proto.trainer, "trainerId", id).role;

    return standard ? jData.locale.common.role_name_standard[role] : jData.locale.common.role_names[role];
}

function getRoleUrlByTrainerId(id, specification = true) {
    const role = findBy(jData.proto.trainer, "trainerId", id).role;

    switch(role) {
        case 0:
        case 1:
            if(!specification)
                return "attaquant";
        case 0:
            return "attaquant-physique";
        case 1:
            return "attaquant-special";
        default:
            return removeAccents(jData.locale.common.role_names[role].toLowerCase());
    }
}

function getExRoleUrlByTrainerId(id, specification = true) {
    const role = jData.proto.trainerExRole.find(t => t.trainerId === id).role;

    switch(role) {
        case 0:
        case 1:
            if(!specification)
                return "attaquant";
        case 0:
            return "attaquant-physique";
        case 1:
            return "attaquant-special";
        default:
            return removeAccents(jData.locale.common.role_names[role].toLowerCase());
    }
}

function getTrainerTypeName(id) {
    return jData.lsd.motifTypeName[findBy(jData.proto.trainer, "trainerId", id).type];
}

function getTrainerWeaknessName(id) {
    return jData.lsd.motifTypeName[findBy(jData.proto.trainer, "trainerId", id).weakness];
}

function getTrainerRarity(id) {
    return findBy(jData.proto.trainer, "trainerId", id).rarity;
}

function hasExUnlocked(id) {
    return findBy(jData.proto.trainer, "trainerId", id).exScheduleId !== "NEVER";
}

function hasExRoleUnlocked(id) {
    return jData.proto.trainerExRole.find(t => t.trainerId === id) !== undefined;
}

function getFieldEffect(type) {
    return jData.lsd.abnormalState[jData.proto.textTagValue.find(t => t.textTagValueId === typeToFieldTextTag[type]).value];
}

function getExSyncEffect(roleId, type) {
    switch(roleId) {
        case 0:
        case 1:
        case 2:
        case 3:
        case 4:
            return jData.locale.common.ex_sync_effect[roleId];

        case 5:
            return jData.locale.common.ex_sync_effect[roleId].replace("[Name:FieldEffectType ]", getFieldEffect(type));

        case 6:
            return jData.locale.common.ex_sync_effect[roleId].replace("[Name:Type ]", jData.lsd.motifTypeName[type]);
    }
}

function getExRoleText(id) {
    const ter = jData.proto.trainerExRole.find(ter => ter.trainerId === id);

    if(ter)
        return jData.locale.common.role_names[ter.role]

    return "-";
}

function getExRoleId(id) {
    const ter = jData.proto.trainerExRole.find(ter => ter.trainerId === id);

    return ter ? ter.role : -1;
}

function getTrainerNumber(id) {
    const t = findBy(jData.proto.trainer, "trainerId", id);

    return t ? Math.trunc(t.number / 100) : -1;
}

function getAbilityPanelQty(id) {
    return jData.proto.abilityPanel.filter(ap => ap.trainerId === id && ap.version === 0).length || 0;
}

function removeAccents(string) {
    return string.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[)('.]/g, "");
}

function getDayMonthDate(date) {
    let dmDate = date.toLocaleDateString('fr-fr', {day: "numeric"});

    if(dmDate === "1") {
        dmDate += "er";
    }

    return dmDate + ` ${date.toLocaleDateString('fr-fr', {month: "long"})}`;
}

function getMonday(d) {
    d = new Date(d);
    let day = d.getDay(),
        diff = d.getDate() - day + (day === 0 ? -6 : 1);

    return new Date(d.setDate(diff));
}

function getYMDDate(date) {
    return `${date.getFullYear()}${date.getMonth()}${date.getDate()}`;
}

class Version {
    constructor(version) {
        let expl = version.split(".");

        this.major = parseInt(expl[0]);
        this.minor = parseInt(expl[1]) || 0;
        this.patch = parseInt(expl[2]) || 0;
    }
}

function orderByVersion(data) {

    return data.sort((a, b) => {
        const verA = new Version(a.version);
        const verB = new Version(b.version);

        if(verA.major > verB.major) return -1;
        if(verA.major < verB.major) return 1;

        if(verA.minor > verB.minor) return -1;
        if(verA.minor < verB.minor) return 1;

        if(verA.patch > verB.patch) return -1;
        if(verA.patch < verB.patch) return 1;
    });
}

function getBySpecificID(data, id) {
    return data.reduce(function (r, a) {
        r[a[id]] = r[a[id]] || [];
        r[a[id]].push(a);
        return r;
    }, {});
}

function getNormalizedItemName(itemId) {
    return removeAccents(getItemName(itemId)).toLowerCase().replaceAll(" ", "-");
}

function getItemImage(imageId, rarity = null, dataUrl = "./data") {
    let img = document.createElement("img");

    if(rarity !== null) {
        img.style.backgroundImage = `url(${dataUrl}/item/Frame/128/if01_0${rarity}_128.png)`;
        img.style.backgroundSize = "64px 64px";
    }

    img.src = `${dataUrl}/item/${imageId}/${imageId}_128.png`;
    img.style.width = "64px";
    img.style.height = "64px";
    return img;
}

function getItemSubCategory(itemId) {
    return findBy(jData.proto.item, "itemId", itemId).subCategory || -1;
}

// Icon of a sync pair. The pairs hatched from eggs have one icon per role (see iconUid in build-icons.js)
function getPairIconUrl(trainerId) {
    const trainer = findBy(jData.proto.trainer, "trainerId", trainerId);
    return `./data/icons/trainers/${getUID(trainer)}${trainer.scoutMethod === 3 ? `-${trainer.role}` : ""}.png`;
}

// Where to find the picture of an item, by sub-category: [proto, id field, image field, frame field]
const ITEM_IMAGE_SOURCES = {
    51: ["breakThroughItem", "breakthroughItemNameId", "imageId", "rarity"],
    52: ["trainingItem", "trainingItemNameId", "imageId", "rarity"],
    54: ["potentialItem", "itemId", "imageId", "rarity"],
    57: ["moveLevelUpItem", "itemId", "imageId", "frame"],
    59: ["exRoleReleaseItem", "exRoleItemId", "imageName", "rarity"],
    68: ["trainerRarityUpItem", "trainerRarityUpItemNameId", "imageId", "rarity"],
    69: ["trainerRarityUpItem", "trainerRarityUpItemNameId", "imageId", "rarity"],
    75: ["eventExchangeItem", "itemId", "imageId"],
    77: ["battleRallyTicketItem", "itemId", "imageName"],
    81: ["deckItem", "itemId", "imageId", "rarity"],
    82: ["deckItemLvUpItem", "itemId", "itemImageName", "itemFrame"],
    83: ["packedItem", "packedItemNameId", "imageId"],
    86: ["treatItem", "itemId", "imageId"],
    89: ["scoutTicketItem", "scoutTicketItemNameId", "imageId", "rarity"],
    90: ["scoutServerTicketItem", "scoutServerTicketItemNameId", "imageId", "rarity"],
    93: ["skillDeckItemSkillFeatherItem", "itemId", "imgName", "rarity"],
    94: ["skillDeckItemUnchangedPinItem", "itemId", "imageId"],
    130: ["salonHelpItem", "itemId", "imageId"],
    131: ["salonPresentItem", "salonPresentItemId", "imageId", "itemFrameId"],
    135: ["salonFriendshipLevelItem", "itemId", "imageId"],
    136: ["salonExchangeItem", "itemId", "imageId"],
    140: ["salonExchangeItem", "itemId", "imageId"],
    141: ["expeditionBoostItem", "expeditionBoostItemId", "imageId"],
    143: ["salonExchangeItem", "itemId", "imageId"],
    150: ["salonStyleItem", "itemId", "imageId"],
    151: ["salonMemorialArtItem", "SalonMemorialArtItemId", "ImageID"],
    152: ["salonGoodsItem", "itemId", "imageId"],
    153: ["salonGoodsItem", "itemId", "imageId"],
    170: ["photoMakerDecorationItem", "itemId", "imageId"],
    180: ["specialAwakingLevelUpItem", "itemId", "imgName"],
    230: ["staminaTicketItem", "itemId", "imageId"],
};
const OTHER_ITEM_IMAGE_SOURCE = ["otherItem", "otherItemNameId", "imageId", "rarity"];

// Returns { imageId, rarity } (rarity: number of the frame), or null if the picture is unknown.
// The page has to preload the proto files it needs: a missing one only means no picture.
function getItemImageInfo(itemId) {
    const subCategory = getItemSubCategory(itemId);
    const findItem = (proto, key) => jData.proto[proto]
        && (findBy(jData.proto[proto], key, itemId) || findBy(jData.proto[proto], key, Number(itemId)));

    switch(subCategory) {
        case 3:
            return { imageId: "i003_0001_00", rarity: 0 };

        // Coins
        case 4:
            return { imageId: "i004_0001_00", rarity: 0 };

        // Tickets 1 to 5 stars: white, blue-grey, bronze, silver, gold (13 to 15: same tickets, with an expiry date)
        // The frame is bronze, silver or gold from 3 stars
        case 55:
            const buildupItem = findItem("trainerBuildupItem", "itemId");
            const ticketStars = buildupItem ? buildupItem.trainerBuildupConfigId % 10 : 0;
            return ticketStars ? { imageId: `i055_0001_0${(ticketStars + 2) % 5}`, rarity: Math.max(0, ticketStars - 2) } : null;

        // Sync orbs: co-op, or of one sync pair
        case 56:
            const abilityItem = findItem("abilityItem", "itemId");
            return abilityItem ? { imageId: abilityItem.trainerId === "0" ? "i056_0001_01" : "i056_0001_00", rarity: 0 } : null;

        // Gems of the paid login bonuses
        case 42:
            return { imageId: "i041_0001_00", rarity: 0 };

        case 120:
            return { imageId: "i075_7000_02", rarity: 0 };
    }

    // HeroCustomizeItem.pb: the picture is the only text of the row. Its column is not named here on purpose:
    // build-slim-data.js would keep the columns of the same name in all the files of data-slim.
    if(subCategory === 121) {
        const heroItem = findItem("heroCustomizeItem", "itemId");
        const heroImageId = heroItem && Object.values(heroItem).find(value => /^i121_/.test(value));
        return heroImageId ? { imageId: heroImageId, rarity: 0 } : null;
    }

    const [proto, idField, imageField, frameField] = ITEM_IMAGE_SOURCES[subCategory] || OTHER_ITEM_IMAGE_SOURCE;
    const item = findItem(proto, idField);
    if(!item || !item[imageField])
        return null;

    return { imageId: item[imageField], rarity: Math.max(0, item[frameField] || 0) };
}

// Kinds of decorations of the photo creator (background, frame, effect): the data files don't have these words
const PHOTO_DECORATION_CATEGORIES = {
    "de": { 3: "Hintergrund", 4: "Rahmen", 6: "Effekt" },
    "en": { 3: "Background", 4: "Photo Frame", 6: "Effect" },
    "es": { 3: "Fondo", 4: "Marco", 6: "Efecto" },
    "fr": { 3: "Arrière-plan", 4: "Cadre photo", 6: "Effet" },
    "it": { 3: "Sfondo", 4: "Cornice", 6: "Effetto" },
    "ja": { 3: "背景", 4: "フォトフレーム", 6: "エフェクト" },
    "ko": { 3: "배경", 4: "사진 프레임", 6: "효과" },
    "zh-TW": { 3: "背景", 4: "相片邊框", 6: "特效" },
};

// Replaces the tags of a name of the game: "[Name:TrainerName ]", "[Digit:5digits ]"
function fillItemName(template, values) {
    if(!template)
        return "Unknown Item";

    return template
        .replace(/\[Name:(\w+) \]/g, (tag, name) => values[name] ?? tag)
        .replace(/\[Digit:\w+ \]/g, tag => values.Digit ?? tag)
        .replace(/\s*\n\s*/g, " ");
}

// photo: [type, trainerId]
function getSalonPhotoName(photo) {
    return photo ? `${jData.lsd.salonPhotoItemName[`1320${photo[0]}`]} (${getTrainerName(photo[1])})` : "Unknown Item";
}

function getItemName(itemId, log = false) {
    let lsdName = "";
    let fieldName = itemId;
    let prefix = "";
    let subCategory = getItemSubCategory(itemId);
    // See item-names.json in build-slim-data.js
    const ref = jData.slim.itemNames?.[subCategory]?.[itemId];
    switch(subCategory) {
        // Trainer.pb
        case 1:
            return getPairName(itemId);

        // StoryQuest.pb
        // story_quest_name_xx.lsd => quest_title_{id}
        case 3:
            if(ref) {
                const [towerNameId, floor] = ref;
                const floorName = jData.lsd.storyQuestName[findBy(jData.proto.storyQuest, "storyQuestId", itemId).questNameId];
                return fillItemName(floorName, { TowerName: jData.lsd.passioTowerName[towerNameId], Digit: floor });
            }

            fieldName = findBy(jData.proto.storyQuest, "storyQuestId", itemId).questNameId || "";
            lsdName = `story_quest_name`;
            break;

        // other_item_name_xx.lsd
        case 4:
        case 6:
        case 7:
        case 9:
        case 10:
        case 41:
        case 45:
        case 53:
        case 58:
        case 60:
        case 65:
        case 66:
        case 67:
        case 78:
        case 79:
        case 95:
        case 111:
        case 112:
        case 134:
        case 191:
        case 192:
        case 201:
        case 221:
        case 240:
            lsdName = `other_item_name`;
            break;

        // RewardConfigId.pb
        // item_id.exp
        case 5:
            return "XP";

        // ChequeManagementItem.pb
        case 42:
            return ref ? `${jData.lsd.otherItemName["410000000001"]} (${ref})` : "Unknown Item";

        // breakthrough_item_name_xx.lsd
        case 51:
            lsdName = `breakthrough_item_name`;
            break;

        // training_item_name_xx.lsd
        case 52:
            lsdName = `training_item_name`;
            break;

        // potential_item_name_xx.lsd
        case 54:
            const potentialItem = findBy(jData.proto.potentialItem, "itemId", itemId);

            if(potentialItem.potentialItemName === "") {
                lsdName = `potential_item_name`;
                break;
            }

            return jData.lsd.potentialItemName[potentialItem.potentialItemName].replace("[Name:TrainerNameAndType ]", getTrainerName(potentialItem.trainerId));

            lsdName = `potential_item_name`;
            break;

        // TrainerBuildupItem.pb
        case 55:
            const tbi = findBy(jData.proto.trainerBuildupItem, "itemId", itemId);
            return jData.lsd.trainerBuildupItemName[tbi.trainerBuildupConfigId] + (tbi.trainerId.toString() === "-1" ? "" : ` (${getPairName(tbi.trainerId)})`);

        // AbilityItem.pb
        case 56:
            const trainerId = findBy(jData.proto.abilityItem, "itemId", itemId)["trainerId"] || -1;
            return jData.lsd.abilityItemName[trainerId === "0" ? "1" : "2"] + (trainerId === "0" ? "" : " (" + getPairName(trainerId) + ")");

        // MoveLevelUpItem.pb
        case 57:
            let valId = parseInt(itemId.slice(-4)).toString();
            if(valId <= 12)
                valId++;

            const moveLevelUpItem = findBy(jData.proto.moveLevelUpItem, "itemId", itemId);
            switch (moveLevelUpItem.paramType) {
                case 1:
                case 2:
                case 3:
                    return jData.lsd.moveLevelupItemName[valId];

                case 4:
                    return jData.lsd.moveLevelupItemName["60"] + ` (${getPairName(moveLevelUpItem.param)})`;
            }
            break;

        // exrole_release_item_name_xx.lsd
        case 59:
            let tid = findBy(jData.proto.exRoleReleaseItem, "exRoleItemId", itemId).trainerId;
            return jData.lsd.exroleReleaseItemName[itemId.toString()] + (tid === "-1" ? "" : ` (${getPairName(tid)})`);

        // MonsterEvolution.pb
        case 61:
            return ref ? `${getTrainerName(ref[0])} & ${getMonsterNameByMonsterId(ref[1])} → ${getMonsterNameByMonsterId(ref[2])}` : "Unknown Item";

        // trainer_rarity_up_item_name_xx.lsd
        case 68:
        case 69:
            lsdName = `trainer_rarity_up_item_name`;
            break;

        // bardge_item_name_xx.lsd
        case 73:
            lsdName = `bardge_item_name`;
            break;

        // villa_item_name_xx.lsd
        case 74:
            lsdName = `villa_item_name`;
            break;

        // event_item_name_xx.lsd
        case 75:
            lsdName = `event_item_name`;

            let eventExchangeItem = findBy(jData.proto.eventExchangeItem, "itemId", itemId);
            if(eventExchangeItem && eventExchangeItem.itemNameOverride !== "-1") {
                fieldName = eventExchangeItem.itemNameOverride;
            }
            break;

        // BattleRallyItem.pb
        case 76:
            lsdName = `battle_rally_item_name`;
            fieldName = ref;
            break;

        // BattleRallyTicketItem.pb => other_item_name
        case 77:
            lsdName = `other_item_name`;
            fieldName = ref;
            break;

        // deck_item_name_xx.lsd
        case 81:
            lsdName = `deck_item_name`;
            break;

        // deck_item_lvup_item_name_xx.lsd
        case 82:
            lsdName = `deck_item_lvup_item_name`;
            break;

        // packed_item_name_xx.lsd
        case 83:
            lsdName = `packed_item_name`;
            break;

        // EggItem.pb
        case 85:
            lsdName = `egg_item_name`;
            fieldName = ref;
            break;

        // treat_item_name_xx.lsd
        case 86:
            lsdName = `treat_item_name`;
            break;

        // scout_ticket_item_name_xx.lsd
        case 89:
            lsdName = `scout_ticket_item_name`;
            break;

        // scout_server_ticket_item_name_xx.lsd
        case 90:
            lsdName = `scout_server_ticket_item_name`;
            break;

        // MonsterEnhancement.pb
        case 92:
            let enhancement = findBy(jData.proto.monsterEnhancement, "monsterEnhancementId", itemId);
            if(enhancement) {
                return `${getPairName(enhancement.trainerId)} ${jData.locale.common.enhancement}`;
            }
            break;

        // skill_deck_item_skill_feather_item_name_xx.lsd
        case 93:
            lsdName = `skill_deck_item_skill_feather_item_name`;
            break;

        // skill_deck_item_unchanged_pin_item_name_xx.lsd
        case 94:
            lsdName = `skill_deck_item_unchanged_pin_item_name`;
            break;

        // MissionItem.pb: these items have no name in the game
        case 101:
            return "Unknown Item";

        // jukebox_music_key_item_name_xx.lsd
        case 120:
            lsdName = `jukebox_music_key_item_name`;
            break;

        // RewardConfig.Pb
        // => item_set_id_at_duplication.{itemId} => ItemSetId => Item
        case 121:
            fieldName = itemId.slice(4);
            lsdName = `hero_customize_parts_name`
            break;

        // salon_help_item_name_xx.lsd
        case 130:
            lsdName = `salon_help_item_name`;
            break;

        // salon_present_item_name_xx.lsd
        case 131:
            lsdName = `salon_present_item_name`;
            break;

        // SalonPhotoItem.pb
        case 132:
            return getSalonPhotoName(ref);

        // SalonPhotoCustomItem.pb
        case 133:
            return getSalonPhotoName(jData.slim.itemNames?.[132][ref]);

        // salon_friendship_level_item_name_xx.lsd
        case 135:
            lsdName = `salon_friendship_level_item_name`;
            break;

        // salon_exchange_item_name_xx.lsd
        case 136:
        case 140:
        case 142:
        case 143:
            lsdName = `salon_exchange_item_name`;
            break;

        // expedition_boost_item_name_xx.lsd
        case 141:
            lsdName = `expedition_boost_item_name`;
            break;

        // salon_goods_item_name_xx.lsd
        case 150:
        case 152:
            lsdName = `salon_goods_item_name`;
            break;

        // SalonMemorialArtItem.pb
        case 151:
            if(!ref)
                return "Unknown Item";

            // The first line of the description is the number of the artwork
            const artNumber = fillItemName(jData.lsd.salonMemorialArtItemDescription["151001"].split("\n")[0], { Digit: ref });
            return `${jData.lsd.salonMemorialArtItemName["151001"]} (${artNumber})`;

        // SalonGoodsItem.pb
        case 153:
            return ref ? fillItemName(jData.lsd.salonGoodsItemName["153000001"], { TrainerName: getTrainerName(ref) }) : "Unknown Item";

        // HonorItem.pb
        case 160:
            return ref ? fillItemName(jData.lsd.honorText[ref[0]], { TrainerName: getTrainerName(ref[1]), Digit: ref[2] }) : "Unknown Item";

        // PhotoMakerDecorationItem.pb
        case 170:
            return ref ? fillItemName(jData.lsd.photoMakerDecorationItemName["1"], {
                DecorationCategory: (PHOTO_DECORATION_CATEGORIES[lng] || PHOTO_DECORATION_CATEGORIES.en)[ref[0]],
                Digit: ref[1]
            }) : "Unknown Item";

        // SpecialAwakingLevelUpItem.pb
        case 180:
            let saLevelUpItem = findBy(jData.proto.specialAwakingLevelUpItem, "itemId", itemId);
            if(saLevelUpItem && saLevelUpItem.type === 2) {
                return jData.lsd.otherItemName[parseInt(saLevelUpItem.itemId) - parseInt(saLevelUpItem.trainerId) + 1]
                    + (saLevelUpItem.trainerId === "0" ? "" : " (" + getPairName(saLevelUpItem.trainerId) + ")");
            }

            lsdName = `other_item_name`;
            break;

        // GymStampItem.pb
        case 190:
            return ref ? fillItemName(jData.lsd.gymStampItemName[ref[0]], { TrainerNameAndType: getTrainerName(ref[1]) }) : "Unknown Item";

        // AlternativeItem.pb: generic version of the academy items
        case 210:
            lsdName = `academy_item_name`;
            fieldName = findBy(jData.proto.academyItem, "itemName", itemId)?.academyItemNameId;
            break;

        case 200:
            lsdName = `academy_item_name`;
            let itemType = findBy(jData.proto.academyItem, "academyItemNameId", itemId).itemName;
            fieldName = findBy(jData.proto.academyItem, "itemName", itemType).academyItemNameId;
            break;

        case 220:
            lsdName = `passio_tower_random_reward_box_name`;
            break;

        // OtherItem.pb: several items share the same name
        case 193:
        case 250:
            lsdName = `other_item_name`;
            fieldName = ref || itemId;
            break;

        // StaminaTicketItem.pb: one item per event, all with the same name
        case 230:
            lsdName = `other_item_name`;
            fieldName = "230000000001";
            break;

        // Inconnus...
        case 91:
        case 900:
        default:
            return "Unknown Item";
    }

    if(lsdName === "") {
        console.log(`Item category ${subCategory} not yet implemented...`);
        console.log(`Item ID: ${itemId}`);
        return "Item category not yet implemented...";
    }

    return (prefix === "" ? "" : `${prefix} `) + (jData.lsd[jsonCache.standardizeName(lsdName)][fieldName] || "Unknown Item");

}

function agenderDescription(descr) {
    // Types = [ "FR" ]
    // SubTypes = [ "Gen" ]
    // FR: Gen
    // Params = [ "M", "F", "Ref" ]

    if(!descr)
        return descr;

    let bracketValues = (descr.match(/(?<=\[)[^\][]*(?=])/g) || []).map(match => `[${match}]`);

    for(let i = 0; i < bracketValues.length; i++) {
        let type = bracketValues[i].match(/(?<=\[)(.*?)(?=:)/g)[0];
        let subtype = bracketValues[i].match(/(?<=:)(.*?)(?=\s)/g)[0];
        let params = (bracketValues[i]
            .match(/(?<=\s)(.*?=.*?)(?=\s)/g) || [])
            .map(p => {
                let m = p.match(/^([^=]*)="(.*)"/).slice(1,3);
                return { [m[0]] : m[1] };
            })
            .reduce((acc, curr) => Object.assign(acc, curr), {});

        let replaceValue = "";

        delete params.Ref;

        switch(Object.keys(params).length) {
            case 1:
                replaceValue = `/${params[Object.keys(params)[0]]}`;
                break;

            case 2:
                replaceValue = `${params["M"]}/${params["F"]}`;
                break;

            default:
                console.warn("Unable to handle params : ", params);
                break;
        }

        descr = descr.replace(bracketValues[i], replaceValue);
    }


    return descr;
}

function showToast(message, variant = "success") {
    const region = document.getElementById("toast-region");
    const el = document.createElement("div");
    el.className = `toast toast--${variant}`;
    el.setAttribute("role", variant === "error" ? "alert" : "status");
    el.textContent = message;

    region.prepend(el);

    requestAnimationFrame(() => {
        el.classList.add("toast--open");
    });

    const closeAt = setTimeout(() => {
        el.classList.remove("toast--open");
    }, TOAST_SHOW_MS);

    const removeAt = setTimeout(() => {
        el.remove();
    }, TOAST_SHOW_MS + TOAST_FADE_MS);

    el.addEventListener("click", () => {
        clearTimeout(closeAt);
        clearTimeout(removeAt);
        el.classList.remove("toast--open");
        setTimeout(() => el.remove(), TOAST_FADE_MS);
    });
}
