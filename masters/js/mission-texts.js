/*
 * Texts of the missions, made from the sentences of the game (mission_detail_<lang>.json).
 */

function preloadMissionTexts() {
    // PROTO
    jsonCache.preloadProto("ChampionBattleQuestGroup");
    jsonCache.preloadProto("ChampionBattleRegion");
    jsonCache.preloadProto("StoryQuest");
    jsonCache.preloadProto("TrainingQuestGroup");

    // LSD
    jsonCache.preloadLsd("champion_battle_quest_group_name");
    jsonCache.preloadLsd("champion_battle_region_name");
    jsonCache.preloadLsd("event_name");
    jsonCache.preloadLsd("mission_detail");
    jsonCache.preloadLsd("story_quest_name");
    jsonCache.preloadLsd("team_skill_tag");
}

// Difficulties of the areas, from 1. The game files don't have a list of these words
const QUEST_DIFFICULTIES = ["Normal", "Hard", "VeryHard", "SuperHard", "UltraHard"];
const QUEST_DIFFICULTY_NAMES = {
    "de": ["Normal", "Schwer", "Sehr schwer", "Superschwer", "Ultraschwer"],
    "en": ["Normal", "Hard", "Very Hard", "Super Hard", "Ultra Hard"],
    "es": ["Normal", "Difícil", "Muy difícil", "Superdifícil", "Ultradifícil"],
    "fr": ["Normal", "Difficile", "Très difficile", "Super difficile", "Ultra difficile"],
    "it": ["Normale", "Difficile", "Molto difficile", "Super difficile", "Ultra difficile"],
    "ja": ["NORMAL", "HARD", "VERY HARD", "SUPER HARD", "ULTRA HARD"],
    "ko": ["NORMAL", "HARD", "VERY HARD", "SUPER HARD", "ULTRA HARD"],
    "zh-TW": ["NORMAL", "HARD", "VERY HARD", "SUPER HARD", "ULTRA HARD"],
};

function getQuestTitle(storyQuestId) {
    const getTitle = quest => (jData.lsd.storyQuestName[quest?.questNameId] ?? "").replace(/\s*\n\s*/g, " ").trim();
    const quest = findBy(jData.proto.storyQuest, "storyQuestId", storyQuestId);
    const title = getTitle(quest);
    const difficulty = QUEST_DIFFICULTY_NAMES[lng][QUEST_DIFFICULTIES.indexOf(quest?.difficulty)];

    // "Normal" is only useful if the same area has other difficulties
    if(!difficulty || (quest.difficulty === "Normal" && !jData.proto.storyQuest.some(q => q.questGroupId === quest.questGroupId
        && q.difficulty !== "Normal" && getTitle(q) === title)))
        return title;

    return `${title} (${difficulty})`;
}

/**
 * Sentence of the mission, sentence of each of its elements, and values of their tags.
 * digits: value of [Digit:Ndigits ] when it is not the number of times (objective).
 */
function getMissionTemplate(mission) {
    const texts = jData.lsd.missionDetail;
    const id = mission.requirementId;
    const params = mission.parameters;
    const names = {};

    if(mission.missionDetailOverride && texts[mission.missionDetailOverride])
        return { text: texts[mission.missionDetailOverride], names };

    const pairNames = trainerId => ({
        TrainerName: getTrainerName(trainerId),
        TrainerNameAndType: getTrainerName(trainerId),
        PokemonName: getMonsterNameByTrainerId(trainerId),
    });

    switch(id) {
        // Obtain an item
        case 3:
            names.Item = getItemName(params[0]) + (mission.objectives[0] > 1 ? ` ×${mission.objectives[0].toLocaleString(lng)}` : "");
            return { text: texts[id], names };

        // Complete an area
        case 7:
            names.QuestTitle = getQuestTitle(params[0]);
            return { text: texts[id], names };

        // Sync pairs to a level
        case 9:
            return { text: texts[id], names, digits: { 3: params[0] } };

        // Complete an area with a team
        case 15:
            names.QuestTitle = getQuestTitle(params[0]);
            return { text: texts[id], names, element: texts[`${id}_element`], elements: params.slice(1).map(pairNames) };

        // Complete one of these areas. The sentence of the game says "single-player" too, which is not in the data
        case 24:
            return { text: texts[id], names, element: "• [Name:QuestTitle ]", elements: params.map(quest => ({ QuestTitle: getQuestTitle(quest) })) };

        // Sync pairs to upgrade or to use
        case 26:
        case 27:
        case 39:
        case 57:
        case 234:
            return { text: texts[id], names, element: texts[`${id}_element`], elements: params.map(pairNames) };

        // Complete an area of a category (0: all of them)
        case 29:
            names.QuestTypeTitle = texts[`quest_category_${params[0]}`] ?? texts.all_target_quest_title;
            names.QuestDifficulty = QUEST_DIFFICULTY_NAMES[lng][params[1] - 1];
            return { text: texts[names.QuestDifficulty ? "29_2" : "29_1"], names };

        // Complete an area with sync pairs of a role
        case 31:
            names.Role = jData.locale.common.role_name_standard[params[0]];
            names.QuestTitle = getQuestTitle(params[2]);
            return { text: texts[params[1] === "1" ? "31_1_0" : "31_2_0"], names, digits: { 3: params[1] } };

        // Courses (3) and supercourses (4)
        case 33:
            return { text: texts[params[0] === "4" ? "33_2" : "33_1"], names };

        // Use sync moves, max moves, supereffective attacks: in an event, or anywhere (-1)
        case 40:
        case 42:
        case 49:
            names.EventName = jData.lsd.eventName[params[1]];
            names.QuestTitle = texts.all_target_quest_title;
            return { text: texts[names.EventName ? `${id}_3` : `${id}_0`], names };

        // Complete an area of a training group
        case 87:
            const group = findBy(jData.proto.trainingQuestGroup, "trainingQuestGroupId", Number(params[0]));
            names.QuestGroupTitle = jData.lsd.storyQuestName[group?.storyQuestNameKey];
            return { text: texts[id], names };

        // Champion Stadium
        case 88:
            const champions = findBy(jData.proto.championBattleQuestGroup, "questGroupId", Number(params[0]));
            const region = findBy(jData.proto.championBattleRegion, "championBattleRegionId", champions?.championBattleRegionId);
            names.QuestTitle = getQuestTitle(params[1]);
            names.QuestTypeTitle = texts.quest_category_5;
            names.ChampionBattleRegion = jData.lsd.championBattleRegionName[region?.nameId];
            names.QuestGroupTitle = jData.lsd.championBattleQuestGroupName[champions?.questGroupName];
            return { text: texts[id], names };

        // Photo with sync pairs of some themes
        case 229:
            return { text: texts[id], names, digits: { 2: params[0] }, element: texts[`${id}_element`],
                elements: params.slice(1).map(tag => ({ TeamSkillTag: jData.lsd.teamSkillTag[tag] })) };
    }

    return { text: texts[id], names };
}

/**
 * Korean particle after a word: it depends on the last sound of the word.
 */
function getKoreanParticle(before, particle) {
    const last = before.match(/([가-힣]|\d)[^가-힣\da-zA-Z]*$/)?.[1];
    // Number of the final consonant (0: none, 8: ㄹ). Digits: 영, 일, 이, 삼, 사, 오, 육, 칠, 팔, 구
    const final = !last ? null : /\d/.test(last) ? [21, 8, 0, 16, 0, 0, 1, 8, 8, 0][last] : (last.charCodeAt(0) - 0xAC00) % 28;

    if(particle === "wo") return final === null ? "을(를)" : final ? "을" : "를";
    if(particle === "ni") return final === null ? "(으)로" : final && final !== 8 ? "으로" : "로";
    return "";
}

function fillMissionText(text, names, objective, digits = {}) {
    const tag = /\[(\w+):(\w+)([^\]]*)\]/g;
    let filled = "", index = 0, number = objective;

    for(const match of text.matchAll(tag)) {
        const [all, kind, name, options] = match;
        filled += text.slice(index, match.index);
        index = match.index + all.length;

        if(kind === "Digit") {
            number = Number(digits[parseInt(name)] ?? objective);
            filled += number.toLocaleString(lng);
        }
        else if(kind === "Name") {
            filled += names[name] ?? "?";
        }
        // Singular or plural, for the number just before
        else if(name === "Qty") {
            const isPlural = kind === "FR" ? number > 1 : number !== 1;
            filled += options.match(isPlural ? /\bP="([^"]*)"/ : /\bS="([^"]*)"/)?.[1] ?? "";
        }
        else if(name === "Particle") {
            filled += getKoreanParticle(filled, options.match(/char="(\w+)"/)?.[1]);
        }
        else if(name === "Gen") {
            filled += options.match(/\bM="([^"]*)"/)?.[1] ?? "";
        }
    }
    filled += text.slice(index);

    // The line breaks of the game are for the width of its window: only those of the lists and of the notes are kept
    const space = ["ja", "zh-TW"].includes(lng) ? "" : " ";
    return filled
        .replace(/[ \t　]*\n[ \t　]*(?=[•・※])/g, "\u0000")
        .replace(/\n\s*\n/g, "\u0000")
        .replace(/[ \t　]*\n[ \t　]*/g, space)
        .replace(/[ \u00a0]{2,}/g, " ")
        // The French punctuation stays with its word
        .replace(/ (?=[:;!?»])|(?<=«) /g, "\u00a0")
        .replaceAll("\u0000", "\n")
        .trim();
}

/**
 * What to do to complete a mission, on one or several lines.
 */
function getMissionText(mission) {
    const { text, names, digits, element, elements = [] } = getMissionTemplate(mission);
    if(!text) return "";

    const objective = mission.objectives[0];
    const lines = element ? elements.map(values => fillMissionText(element, values, objective)) : [];

    return [fillMissionText(text, names, objective, digits), ...new Set(lines)].join("\n");
}
