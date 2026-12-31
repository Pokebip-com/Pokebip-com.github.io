/*
 * Texts of the missions, made from the sentences of the game (mission_detail_<lang>.json).
 */

function preloadMissionTexts() {
    // PROTO
    jsonCache.preloadProto("ChampionBattleQuestGroup");
    jsonCache.preloadProto("ChampionBattleRegion");
    jsonCache.preloadProto("MissionTypeParamQuestCompleteSpecifyDeck");
    jsonCache.preloadProto("StoryQuest");
    jsonCache.preloadProto("TrainingQuestGroup");

    // LSD
    jsonCache.preloadLsd("champion_battle_quest_group_name");
    jsonCache.preloadLsd("champion_battle_region_name");
    jsonCache.preloadLsd("event_name");
    jsonCache.preloadLsd("mission_detail");
    jsonCache.preloadLsd("passio_tower_name");
    jsonCache.preloadLsd("profile_hash_tag_name");
    jsonCache.preloadLsd("story_quest_name");
    jsonCache.preloadLsd("team_skill_tag");
}

// Difficulties named in some sentences, from 1. The game files don't have a list of these words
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

// Name of the battles for one player, as in the sentences of the game
const SINGLE_PLAYER_NAMES = {
    "de": "Einzelmodus", "en": "single-player", "es": "solitario", "fr": "solo",
    "it": "singola", "ja": "ひとりであそぶ", "ko": "싱글플레이", "zh-TW": "單隊模式",
};

function getQuestTitle(storyQuestId) {
    if(storyQuestId === "-1") return jData.lsd.missionDetail.all_target_quest_title;

    const quest = findBy(jData.proto.storyQuest, "storyQuestId", storyQuestId);
    return (jData.lsd.storyQuestName[quest?.questNameId] ?? "").replace(/\s*\n\s*/g, " ").trim();
}

// Numbers of the characters, as in "ch0015"
function getCharacterName(number) {
    // Character of the player
    if(Number(number) === 8000) return jData.locale.common.base_trainer_name;

    return (jData.lsd.trainerName[`ch${String(number).padStart(4, "0")}`] ?? "").replace("\n", " ");
}

/**
 * Sentence of the mission, sentence of each of its elements, and values of their tags.
 * digits: values that are not the number of times (objective), by number of digits of the tag (6 for [Digit:6digits ]),
 * or by index ("#1" for [Digit:6digits Idx="1" ]).
 * An array of names is for a sentence with the same tag several times.
 * No text: the game doesn't say what to do.
 */
function getMissionTemplate(mission) {
    const texts = jData.lsd.missionDetail;
    const id = mission.requirementId;
    const params = mission.parameters;
    const names = {};

    if(mission.missionDetailOverride && texts[mission.missionDetailOverride])
        return { text: texts[mission.missionDetailOverride], names };

    const getTags = tags => tags.map(tag => ({ TeamSkillTag: jData.lsd.teamSkillTag[tag] }));
    const getTime = seconds => [Math.floor(seconds / 60), String(seconds % 60).padStart(2, "0")];
    const pairNames = trainerId => ({
        TrainerName: getTrainerName(trainerId),
        TrainerNameAndType: getTrainerName(trainerId),
        PokemonName: getMonsterNameByTrainerId(trainerId),
    });

    switch(id) {
        // First missions of the game: only an area
        case -1:
            names.QuestTitle = getQuestTitle(params[0]);
            return { text: texts[7], names };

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
        case 15: {
            // The area and the team are in the parameters, or in another file
            const deck = findBy(jData.proto.missionTypeParamQuestCompleteSpecifyDeck, "missionTypeParamQuestCompleteSpecifyDeckId", Number(params[0]));
            names.QuestTitle = getQuestTitle(deck?.battleId ?? params[0]);
            return { text: texts[id], names, element: texts[`${id}_element`], elements: (deck?.trainerId ?? params.slice(1)).map(pairNames) };
        }

        // Complete one of these areas. The sentence of the game says "single-player" too, which is not in the data
        case 24:
            return { text: texts[id], names, element: "• [Name:QuestTitle ]", elements: params.map(quest => ({ QuestTitle: getQuestTitle(quest) })) };

        // Sync pairs to upgrade or to use
        case 26:
        case 27:
        case 28:
        case 39:
        case 57:
        case 234:
            return { text: texts[id], names, element: texts[`${id}_element`], elements: params.map(pairNames) };

        // Complete an area of a category (0: all of them)
        case 29:
            names.QuestTypeTitle = texts[`quest_category_${params[0]}`] ?? texts.all_target_quest_title;
            names.QuestDifficulty = QUEST_DIFFICULTY_NAMES[lng][params[1] - 1];
            return { text: texts[names.QuestDifficulty ? "29_2" : "29_1"], names };

        // Complete an area with sync pairs of a type
        case 30:
            names.Type = jData.lsd.motifTypeName[params[0]];
            names.QuestTitle = getQuestTitle(params[2]);
            return { text: texts[`${id}_0`], names, digits: { 3: params[1] } };

        // Complete an area with sync pairs of a role
        case 31:
            names.Role = jData.locale.common.role_name_standard[params[0]];
            names.QuestTitle = getQuestTitle(params[2]);
            return { text: texts[params[1] === "1" ? "31_1_0" : "31_2_0"], names, digits: { 3: params[1] } };

        // Complete an area of an event or of a training group
        case 32:
            names.QuestGroupTitle = jData.lsd.eventName[params[0]]
                ?? jData.lsd.storyQuestName[findBy(jData.proto.trainingQuestGroup, "trainingQuestGroupId", Number(params[0]))?.storyQuestNameKey];
            names.QuestPlayType = SINGLE_PLAYER_NAMES[lng];
            return { text: texts[id], names };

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

        // Damage in an area
        case 46:
        case 48:
            names.QuestTitle = getQuestTitle(params[1]);
            return { text: texts[`${id}_0`], names, digits: id === 48 ? { 6: params[2] } : {} };

        // Battle Villa
        case 54:
        case 94:
        case 97:
            return { text: texts[id], names, digits: { 6: params[1], "#1": params[2] } };

        // Courses with sync pairs
        case 55:
            names.QuestDifficulty = QUEST_DIFFICULTY_NAMES[lng][params[0] - 1];
            return { text: texts[id], names, element: texts[`${id}_element`], elements: params.slice(2).map(pairNames) };

        case 58:
            return { text: texts[id], names, element: texts[`${id}_element`], elements: params.slice(1).map(pairNames) };

        // Moves of a type
        case 60:
        case 61:
            return { text: texts[id], names, element: texts[`${id}_element`], elements: [{ Type: jData.lsd.motifTypeName[params[1]] }] };

        // Use a move: against an opponent, anywhere, in an area
        case 73:
            names.TrainerName = getTrainerNameByTrainerBase(findBy(jData.proto.trainerBase, "id", params[2]) ?? {});
            return { text: texts[id], names, element: texts[`${id}_element`], elements: [{ Move: getMissionMoveName(params[6]) }] };

        case 137:
        case 151:
            names.QuestTitle = getQuestTitle(params[6]);
            return { text: texts[id], names, element: texts[`${id}_element`], elements: [{ Move: getMissionMoveName(params[2]) }] };

        // Level limit broken several times
        case 75:
            // The two numbers are swapped in the German sentence of the game
            return { text: texts[id], names, digits: lng === "de" ? { "#1": params[0] } : { 6: params[0], "#1": mission.objectives[0] } };

        // Complete an area: number of sync pairs in the team, or defeated
        case 76:
        case 78:
            names.QuestTitle = getQuestTitle(params[1]);
            return { text: texts[id], names, digits: { 2: params[0] } };

        case 110:
            names.QuestTitle = getQuestTitle(params[1]);
            return { text: texts[id], names, digits: { 2: params[2] } };

        // Complete other missions of the group
        case 77:
            return { text: texts[id], names, element: texts[`${id}_element`], elements: params.map(missionId =>
                ({ digits: { 6: findBy(jData.proto.mission, "missionId", Number(missionId))?.number } })) };

        // Complete an area of a training group
        case 87:
            const group = findBy(jData.proto.trainingQuestGroup, "trainingQuestGroupId", Number(params[0]));
            names.QuestGroupTitle = jData.lsd.storyQuestName[group?.storyQuestNameKey];
            return { text: texts[id], names };

        // Champion Stadium
        case 89:
        case 88:
            const champions = findBy(jData.proto.championBattleQuestGroup, "questGroupId", Number(params[0]));
            const region = findBy(jData.proto.championBattleRegion, "championBattleRegionId", champions?.championBattleRegionId);
            names.QuestTitle = getQuestTitle(params[1]);
            names.QuestTypeTitle = texts.quest_category_5;
            names.ChampionBattleRegion = jData.lsd.championBattleRegionName[region?.nameId];
            names.QuestGroupTitle = jData.lsd.championBattleQuestGroupName[champions?.questGroupName];
            return { text: texts[id], names };

        // Battles with a team of the same type
        case 90:
            names.QuestPlayType = SINGLE_PLAYER_NAMES[lng];
            return { text: texts[id], names };

        case 91:
            return { text: texts[id], names, digits: { 3: params[0] } };

        // Attacks missed in a row
        case 100:
            return { text: texts[id], names, digits: { 6: params[1] } };

        case 101:
            names.Role = jData.locale.common.role_name_standard[params[0]];
            return { text: texts[id], names };

        // Time attack
        case 102:
            names.TimeAttackClearRank = texts[`time_attack_clear_rank_${params[1]}`];
            names.EventName = jData.lsd.eventName[params[0]];
            return { text: texts[id], names };

        // Complete one or two areas in less than a duration, with or without a theme
        case 104:
        case 105: {
            const [minutes, seconds] = getTime(params[0]);
            names.QuestTitle = params.slice(1).map(getQuestTitle);
            return { text: texts[id], names, digits: { "#1": minutes, "#2": seconds } };
        }

        case 106:
        case 138: {
            const [minutes, seconds] = getTime(params[0]);
            const [count, tag] = params.toReversed();
            names.QuestTitle = params.slice(1, -2).map(getQuestTitle);
            return { text: texts[id], names, digits: { "#1": count, "#2": minutes, "#3": seconds },
                element: texts[`${id}_element`], elements: getTags([tag]) };
        }

        // Exchange items of an event
        case 107:
            names.EventName = jData.lsd.eventName[params[0]];
            return { text: texts[id], names };

        // Complete an area with sync pairs of a theme
        case 108:
        case 111:
            names.QuestTitle = getQuestTitle(params[3]);
            return { text: texts[id], names, digits: { "#1": params[0], "#2": params[2] }, element: texts[`${id}_element`], elements: getTags([params[1]]) };

        case 109:
            names.QuestTitle = getQuestTitle(params[2]);
            names.QuestPlayType = SINGLE_PLAYER_NAMES[lng];
            return { text: texts[id], names, digits: { "#1": params[0] }, element: texts[`${id}_element`], elements: getTags([params[1]]) };

        case 112:
            names.QuestTitle = getQuestTitle(params[2]);
            return { text: texts[id], names, digits: { "#1": params[0], "#2": params[1] }, element: texts[`${id}_element`], elements: getTags(params.slice(3)) };

        case 140:
            return { text: texts[id], names, digits: { "#1": params[0] } };

        // Stamina used with a character, friendship with a character
        case 178:
        case 194:
            return { text: texts[id], names, element: texts[`${id}_element`], elements: params.map(number => ({ TrainerName: getCharacterName(number) })) };

        // The sentence needs a number that is not in the data (secret title)
        case 201:
            return { names };

        // Superawakening
        case 228:
            return { text: texts[id], names, digits: { "#2": params[0] } };

        // Use items
        case 237:
            return { text: texts[id], names, element: texts[`${id}_element`], elements: params.map(itemId => ({ Item: getItemName(itemId) })) };

        case 238:
        case 249:
            return { text: texts[id], names, digits: { 6: params[0] } };

        // Passio Towers
        case 247:
        case 248:
            return { text: texts[id], names, digits: { 6: params[0] }, element: texts[`${id}_element`],
                elements: params.slice(1).map(tower => ({ TowerName: jData.lsd.passioTowerName[tower] })) };

        // Photo with sync pairs of some themes
        case 229:
            return { text: texts[id], names, digits: { 2: params[0] }, element: texts[`${id}_element`],
                elements: params.slice(1).map(tag => ({ TeamSkillTag: jData.lsd.teamSkillTag[tag] })) };
    }

    return { text: texts[id], names };
}

function getMissionMoveName(moveId) {
    return (jData.lsd.moveName[moveId] ?? "").replace(/\s*\n\s*/g, " ");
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

// objective: a number, or the text of a range (missions with several steps)
function fillMissionText(text, names, objective, digits = {}) {
    const getDigit = (size, index) => digits[`#${index}`] ?? (index ? undefined : digits[size]) ?? objective;
    // The seconds are texts, for their first zero
    const format = value => typeof value === "number" || /^[1-9]\d*$/.test(value) ? Number(value).toLocaleString(lng) : value;
    const uses = {};
    const tag = /\[(\w+):(\w+)([^\]]*)\]/g;
    let filled = "", index = 0, number = objective;
    // What follows a line of a list is not a part of it
    text = text.replace(/([•・][^\n]*[\])])\n(?![ \n])/g, "$1\u0000");

    for(const match of text.matchAll(tag)) {
        const [all, kind, name, options] = match;
        filled += text.slice(index, match.index);
        index = match.index + all.length;

        if(kind === "Digit") {
            number = getDigit(parseInt(name), options.match(/Idx="(\d)"/)?.[1]);
            filled += format(number);
        }
        else if(kind === "Name") {
            uses[name] = (uses[name] ?? -1) + 1;
            filled += (Array.isArray(names[name]) ? names[name][uses[name]] : names[name]) ?? "?";
        }
        // Singular or plural, for the number of the same index or the one just before. A range is plural
        else if(name === "Qty") {
            const ref = options.match(/Ref="(\d)"/)?.[1];
            const quantity = Number(ref ? getDigit(0, ref) : number);
            const isPlural = kind === "FR" ? !(quantity <= 1) : quantity !== 1;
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

/*
 * Missions of the secret titles: the game has no sentence for them. These ones are from the parameters of the missions
 * and from https://www.serebii.net/pokemonmasters/titles.shtml. The other languages have the English ones.
 */
const SECRET_MISSION_TEXTS = {
    "fr": {
        195: () => "Transformez un bonus de stats de +6 de l'adversaire en malus de -6, avec Renversement ou une capacité similaire.",
        196: ({ count }) => `Écoutez ${count} morceaux sur le Jukebox.`,
        197: ({ count }) => `Remportez ${count} victoires dans l'Aventure Légendaire.`,
        199: ({ count }) => `Infligez ${count} coups super efficaces.`,
        201: ({ count }) => `Infligez ${count} coups critiques.`,
        202: ({ params }) => `Montez l'Attaque au maximum avec une équipe de 3 Duos ayant le mot-clé « ${jData.lsd.teamSkillTag[params[0]]} ».`,
        203: ({ count }) => `Débloquez ${count} talents avec des Plumes Talent.`,
        204: ({ count }) => `Faites éclore ${count} Pokémon chromatiques.`,
        206: ({ count }) => `Recevez ${count} cadeaux de Dresseurs.`,
        207: ({ count, characters }) => `Parlez ${count} fois à ${characters(2)} au Centre Pokémon.`,
        209: ({ quest, characters }) => `Terminez « ${quest(1)} » dans le scénario principal avec ${characters(4)} dans votre équipe.`,
        210: () => "Exposez 9 exemplaires du même objet au Salon des Dresseurs.",
        212: () => "Terminez une Bataille Légendaire avec un seul Duo.",
        213: ({ params }) => `Cumulez ${params[1]} « Prochain boost capacité physique » ou « Prochain boost capacité spéciale », puis utilisez une capacité.`,
        214: () => "Remportez un combat en n'utilisant que des capacités de statut.",
        215: ({ count }) => `Prenez et enregistrez ${count} photos.`,
        216: ({ count, times, characters }) => `Prenez une photo avec uniquement ${characters(1)} et mettez-la sur votre profil${times > 1 ? `, ${count} fois` : ""}.`,
        217: ({ hashtags }) => `Mettez les hashtags ${hashtags} sur votre profil.`,
        218: ({ count }) => `Recevez ${count} likes sur votre profil.`,
        219: ({ count, characters }) => `Parlez ${count} fois à ${characters(2)} au Centre Pokémon.`,
        220: ({ characters }) => `Envoyez ${characters(1)} ensemble en exploration.`,
        221: () => "Survivez à une attaque avec 1 PV restant, sans l'effet Prêt à encaisser.",
        222: ({ count }) => `Faites tourner ${count} fois le modèle d'un Duo.`,
        223: ({ characters }) => `Terminez une zone avec ${characters(0)} dans votre équipe.`,
        224: ({ count }) => `Obtenez ${count} points en une seule interaction au Salon des Dresseurs.`,
        225: ({ params }) => `Infligez exactement ${params[2]} points de dégâts en un coup.`,
        226: ({ damage }) => `Infligez ${damage} points de dégâts en un coup.`,
        227: ({ params }) => `Touchez l'adversaire avec ${getMissionMoveName(params[2])}, déclenché par Métronome.`,
    },
    "en": {
        195: () => "Turn an opponent's +6 stat boost into a -6 one, with Topsy-Turvy or a similar move.",
        196: ({ count }) => `Play ${count} songs on the jukebox.`,
        197: ({ count }) => `Win ${count} battles in the Legendary Gauntlet.`,
        199: ({ count }) => `Land ${count} supereffective hits.`,
        201: ({ count }) => `Land ${count} critical hits.`,
        202: ({ params }) => `Raise Attack to its maximum with a team of 3 sync pairs that have the “${jData.lsd.teamSkillTag[params[0]]}” theme.`,
        203: ({ count }) => `Unlock ${count} skills with skill feathers.`,
        204: ({ count }) => `Hatch ${count} Shiny Pokémon.`,
        206: ({ count }) => `Receive ${count} gifts from Trainers.`,
        207: ({ count, characters }) => `Talk to ${characters(2)} ${count} times in the Pokémon Center.`,
        209: ({ quest, characters }) => `Complete “${quest(1)}” in the main story with ${characters(4)} on your team.`,
        210: () => "Display 9 of the same item in the Trainer Lodge.",
        212: () => "Complete a Legendary Arena with a single sync pair.",
        213: ({ params }) => `Stack ${params[1]} Physical Moves ↑ Next or Special Moves ↑ Next, then use a move.`,
        214: () => "Win a battle using only status moves.",
        215: ({ count }) => `Take and save ${count} photos.`,
        216: ({ count, times, characters }) => `Take a photo with only ${characters(1)} and set it to your profile${times > 1 ? `, ${count} times` : ""}.`,
        217: ({ hashtags }) => `Add the hashtags ${hashtags} to your profile.`,
        218: ({ count }) => `Receive ${count} likes on your profile.`,
        219: ({ count, characters }) => `Talk to ${characters(2)} ${count} times in the Pokémon Center.`,
        220: ({ characters }) => `Send ${characters(1)} together on an expedition.`,
        221: () => "Survive an attack with 1 HP left, without the Enduring effect.",
        222: ({ count }) => `Spin the model of a sync pair ${count} times.`,
        223: ({ characters }) => `Complete an area with ${characters(0)} on your team.`,
        224: ({ count }) => `Get ${count} points in a single interaction in the Trainer Lodge.`,
        225: ({ params }) => `Deal exactly ${params[2]} damage in one hit.`,
        226: ({ damage }) => `Deal ${damage} damage in one hit.`,
        227: ({ params }) => `Hit an opponent with ${getMissionMoveName(params[2])}, triggered by Metronome.`,
    },
};

// Hashtags of the fans of a character: [hashtag, number of the character]
const FAN_HASHTAGS = { 20201720: 141, 20201730: 142, 20201740: 143, 20201750: 144 };

function getSecretMissionText(mission) {
    const language = SECRET_MISSION_TEXTS[lng] ? lng : "en";
    const getText = SECRET_MISSION_TEXTS[language][mission.requirementId];
    if(!getText) return "";

    const params = mission.parameters;
    const list = names => new Intl.ListFormat(language).format(names);
    return getText({
        params,
        times: mission.objectives[0],
        count: mission.objectives[0].toLocaleString(lng),
        damage: Number(params[2]).toLocaleString(lng),
        quest: index => getQuestTitle(params[index]),
        // From this parameter to the last one
        characters: index => list(params.slice(index).map(getCharacterName)),
        hashtags: list(params.filter(id => FAN_HASHTAGS[id])
            .map(id => fillItemName(jData.lsd.profileHashTagName["210001000"], { TrainerName: getCharacterName(FAN_HASHTAGS[id]) }))),
    });
}

/**
 * What to do to complete a mission, on one or several lines.
 */
function getMissionText(mission) {
    const { text, names, digits, element, elements = [] } = getMissionTemplate(mission);
    if(!text) return getSecretMissionText(mission);

    // Missions with several steps: from the first to the last one
    const steps = mission.objectives;
    const objective = steps.length > 1 ? `${steps[0].toLocaleString(lng)}–${steps.at(-1).toLocaleString(lng)}` : steps[0];
    const lines = element ? elements.map(values => fillMissionText(element, values, objective, values.digits)) : [];

    return [fillMissionText(text, names, objective, digits), ...new Set(lines)].join("\n");
}
