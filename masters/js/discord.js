let discordMsgTxt;
let firstMsgTxt;

const gymStartScheduleId = "7010_1W_Gym_start";

const DISCORD_MAX_LENGTH = 4000; // with Nitro (2000 without)

// Address of the published site, for the links of the message
const SITE_URL = "https://pokemon.brybry.ch";

async function getData() {
    await buildHeader();

    // PROTO
    jsonCache.preloadProto("AbilityPanel");
    jsonCache.preloadProto("Schedule");
    jsonCache.preloadProto("Trainer");
    jsonCache.preloadProto("TrainerExRole");

    // CUSTOM
    jsonCache.preloadCustom("version_release_dates");

    // Locale
    jsonCache.preloadLocale("discord");

    // Preload utils
    preloadUtils();

    await jsonCache.runPreload();

    orderByVersion(jData.custom.versionReleaseDates);

    jData.proto.schedule = jData.proto.schedule
        .filter(s => s.startDate >= jData.custom.versionReleaseDates[0].releaseTimestamp && (s.scheduleId.startsWith("chara_") || s.scheduleId === gymStartScheduleId));

    jData.proto.trainerExRole.sort((a, b) => b.scheduleId.localeCompare(a.scheduleId));

}

function getNewTrainers() {
    return jData.proto.trainer
        .map(t => {
            // Scout Method 4 === Gym, ScheduleId at FOREVER === Release of the update
            if(t.scoutMethod === 4 && t.scheduleId === "FOREVER") {
                t.scheduleId = gymStartScheduleId;
            }

            return t;
        })
        .filter(t => jData.proto.schedule.map(s => s.scheduleId).includes(t.scheduleId))
        .sort((a, b) => a.scheduleId.localeCompare(b.scheduleId));
}

function appendNewPairs(txtArea, isLink = false) {
    if(isLink) {
        txtArea.value += `## ${jData.locale.discord.new_pairs_information_title}`;
    }
    else {
        txtArea.value += `### ${jData.locale.discord.new_sync_pairs}`
    }

    for(const tr of getNewTrainers()) {
        if(isLink) {
            txtArea.value += `\n- **[${getPairName(tr.trainerId)}](${SITE_URL}/masters/duo.html?pair=${tr.trainerId})**`;
        }
        else {
            txtArea.value += `\n- **${getPairName(tr.trainerId)}** (${getTrainerTypeName(tr.trainerId)}): ${getRoleByTrainerId(tr.trainerId)}${hasExRoleUnlocked(tr.trainerId) ? "/" + jData.locale.common.role_names[getExRoleId(tr.trainerId)] : ""}`;
        }
    }
}

function appendSyncGridUps(txtArea, isLink = false) {
    if (isLink) {
        txtArea.value += `\n## ${jData.locale.discord.sync_grid_ups_title}`;
        txtArea.value += `\n*${jData.locale.discord.sync_grid_ups_text}*`;
    } else {
        txtArea.value += `\n### ${jData.locale.discord.sync_grid_ups_title_small}`
    }

    let updatedGridTrainer = [...new Set(jData.proto.abilityPanel.filter(ap => jData.proto.schedule.map(s => s.scheduleId).includes(ap.scheduleId)).map(ap => ap.trainerId))]

    updatedGridTrainer = updatedGridTrainer.map(tid => {
        let trainerPanels = filterBy(jData.proto.abilityPanel, "trainerId", tid);
        return {
            "trainerId": tid,
            "new": trainerPanels.length,
            "old": trainerPanels.filter(tp => !jData.proto.schedule.map(s => s.scheduleId).includes(tp.scheduleId)).length
        };
    });

    for (const ugt of updatedGridTrainer) {
        if (isLink)
            txtArea.value += `\n- **[${getPairName(ugt.trainerId)} (${ugt.old} → ${ugt.new})](${SITE_URL}/masters/duo.html?pair=${ugt.trainerId})**`;
        else
            txtArea.value += `\n- **${getPairName(ugt.trainerId)} (${ugt.old} → ${ugt.new})**`;
    }
}

function appendNewExRoles(txtArea, isLink = false) {
    // The new pairs are already in their own category
    const newTrainerIds = getNewTrainers().map(t => t.trainerId);

    let newExRoles = jData.proto.trainerExRole
        .filter(ter => jData.proto.schedule.map(s => s.scheduleId).includes(ter.scheduleId) && !newTrainerIds.includes(ter.trainerId))
        .sort((a, b) => {
            let aSched = jData.proto.schedule.find(s => s.scheduleId === a.scheduleId);
            let bSched = jData.proto.schedule.find(s => s.scheduleId === b.scheduleId);

            return aSched.startDate - bSched.startDate;
        });

    if(newExRoles.length === 0) return;

    if(isLink)
        txtArea.value += `\n## ${jData.locale.discord.new_ex_roles_title}`;
    else
        txtArea.value += `\n### ${jData.locale.discord.new_ex_roles_title_small}`

    for(const entry of newExRoles) {
        let role = jData.locale.common.role_names[entry.role];

        if(isLink)
            txtArea.value += `\n- **[${getPairName(entry.trainerId)}](${SITE_URL}/masters/duo.html?pair=${entry.trainerId}) :** ${role}`;
        else
            txtArea.value += `\n- **${getPairName(entry.trainerId)} :** ${role}`;
    }
}

/**
 * Title, length and copy button of a message. The text can be changed before it is copied.
 */
function setMessageCard(txtArea, title) {
    const card = txtArea.closest(".messageCard");
    card.querySelector("h2").innerText = title;
    txtArea.ariaLabel = title;

    const length = card.querySelector(".messageLength");
    const setLength = () => {
        length.innerText = `${txtArea.value.length} / ${DISCORD_MAX_LENGTH}`;
        length.classList.toggle("tooLong", txtArea.value.length > DISCORD_MAX_LENGTH);
    };
    txtArea.addEventListener("input", setLength);
    setLength();

    const copyBtn = card.querySelector("button");
    copyBtn.innerText = jData.locale.discord.copy;
    copyBtn.onclick = async () => {
        try {
            await navigator.clipboard.writeText(txtArea.value);
            showToast(jData.locale.discord.copied);
        } catch (e) {
            // The browser refuses: the text is selected, ready to be copied by hand
            txtArea.focus();
            txtArea.select();
        }
    };
}

getData().then(async () => {
    document.getElementById("pageTitle").innerText = jData.locale.discord.title;

    firstMsgTxt = document.getElementById("firstMsg")

    appendNewPairs(firstMsgTxt);
    appendNewExRoles(firstMsgTxt);
    appendSyncGridUps(firstMsgTxt);

    discordMsgTxt = document.getElementById("discordMsg");
    discordMsgTxt.value = `## [${jData.locale.discord.monthly_schedule}](${SITE_URL}/masters/programme.html)\n`;

    appendNewPairs(discordMsgTxt, true);
    appendSyncGridUps(discordMsgTxt, true);
    appendNewExRoles(discordMsgTxt, true);

    setMessageCard(firstMsgTxt, jData.locale.discord.message_summary);
    setMessageCard(discordMsgTxt, jData.locale.discord.message_links);
});
