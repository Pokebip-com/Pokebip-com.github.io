let tablesDiv;

let eggGroups = [80900013, 80900023, 80900033, 80900043, 80900053, 80900063];


async function getData() {

    // PROTO
    jsonCache.preloadProto("EggLotGroup");
    jsonCache.preloadProto("FarmMonster");

    // LSD

    // Locale

    preloadUtils(false);

    await jsonCache.runPreload()

}

function setTable(eggGroup) {
    let li = document.createElement("li");

    let groupTable = document.createElement("table");

    groupTable.classList.add("cardTable");

    let thead = document.createElement("thead");

    let headerRow = document.createElement("tr");
    let headers = ["Pokémon", "Type", "Role", "Nb passifs", "Shiny"];
    headers.forEach(headerText => {
        let th = document.createElement("th");
        th.innerText = headerText;
        headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    groupTable.appendChild(thead);

    let tbody = document.createElement("tbody");

    let lastMonName = "";
    let lastGender = -1;
    let types = [];

    // One row per role of a Pokémon: the numbers of passive skills are together
    let lastRow = null;

    jData.proto.eggLotGroup
        .filter(elg => elg.eggLotGroupId === eggGroup)
        .map(elg => {
            let fm = findBy(jData.proto.farmMonster, "farmMonsterId", elg.farmMonsterId);
            fm.monsterBaseId = getMonsterBaseIdFromTrainerId(fm.trainerId);
            fm.gender = findBy(jData.proto.monsterBase, "monsterBaseId", fm.monsterBaseId).gender;
            fm.monName = getMonsterNameByTrainerId(fm.trainerId);
            fm.trainer = findBy(jData.proto.trainer, "trainerId", fm.trainerId);
            fm.type = jData.lsd.motifTypeName[fm.trainer.type];
            fm.role = jData.locale.common.role_names[fm.trainer.role];
            return fm;
        })
        .sort((a, b) => a.trainer.type - b.trainer.type || a.monName.localeCompare(b.monName) || a.role.localeCompare(b.role) || a.nbPassives - b.nbPassives || a.isShiny - b.isShiny)
        .forEach(farmMon => {

            if(farmMon.monName === lastMonName && farmMon.gender !== lastGender) {
                return;
            }

            types.push({ typeName: farmMon.type, order: farmMon.trainer.type });

            lastMonName = farmMon.monName;
            lastGender = farmMon.gender;

            const key = `${farmMon.monName}|${farmMon.type}|${farmMon.role}`;
            if(lastRow?.key !== key) {
                const groupRow = tbody.insertRow();

                const monTh = document.createElement("th");
                monTh.scope = "row";
                monTh.innerText = farmMon.monName;
                groupRow.appendChild(monTh);

                groupRow.insertCell().innerText = farmMon.type;
                groupRow.insertCell().innerText = farmMon.role;
                lastRow = { key, normal: [], shiny: [], normalTd: groupRow.insertCell(), shinyTd: groupRow.insertCell() };
            }

            (farmMon.isShiny ? lastRow.shiny : lastRow.normal).push(farmMon.nbPassives);
            lastRow.normalTd.innerText = lastRow.normal.join(", ") || "–";
            lastRow.shinyTd.innerText = lastRow.shiny.join(", ") || "–";
        });
    groupTable.appendChild(tbody);

    types = [...new Set(types
        .sort((a, b) => a.order - b.order || a.typeName.localeCompare(b.typeName))
        .map(t => t.typeName)
    )];

    const title = document.createElement("p");
    title.className = "groupTitle";
    title.innerText = types.slice(0, -1).join(", ") + (types.length > 1 ? " & " : "") + (types.at(-1) ?? "");
    groupTable.ariaLabel = title.innerText;
    li.appendChild(title);

    li.appendChild(groupTable);
    tablesDiv.appendChild(li);
}

async function init() {
    tablesDiv = document.getElementById("tables");

    tablesDiv.innerHTML = "";

    await buildHeader();
    await getData();

    eggGroups.forEach(eggGroup => {
        setTable(eggGroup);
    });
}

init().then();
