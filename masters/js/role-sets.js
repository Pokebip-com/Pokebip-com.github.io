// With the roles of the first three floors, only one set is left
const FILTERED_FLOORS = 3;

const filters = []; // { floor, side ("roleA" or "roleB"), role (0: none), setRole }
const sets = [];    // { rows: rows of the set, by floor, card }

async function getData() {
    await buildHeader("..");

    // PROTO
    jsonCache.preloadProto("BattleRallyRoleBonusSet");

    // Locale
    jsonCache.preloadLocale("role-set");

    await jsonCache.runPreload();
}

const getFloorName = floor => `${jData.locale.roleSet.floor} ${floor}`;

function getRoleIcon(role) {
    const icon = document.createElement("img");
    icon.src = `${jsonCache.baseDir}/data/icons/badges/${role}.png`;
    icon.width = 28;
    icon.height = 28;
    icon.alt = "";
    return icon;
}

/**
 * Icon and name of a role, or a dash without role.
 */
function getRoleContent(role) {
    return role ? [getRoleIcon(role), jData.locale.common.role_name_standard[role]] : ["–"];
}

/**
 * Drop-down list of the roles. A <select> cannot show the icons in all the browsers.
 */
function getRoleSelect(floor, side) {
    const filter = { floor, side, role: 0 };
    const label = `${getFloorName(floor)} (${side === "roleA" ? 1 : 2})`;

    const button = document.createElement("button");
    button.type = "button";
    button.className = "roleButton";
    button.setAttribute("aria-haspopup", "listbox");

    const list = document.createElement("div");
    list.className = "roleList";
    list.role = "listbox";
    list.ariaLabel = label;
    list.hidden = true;

    const setOpen = isOpen => {
        list.hidden = !isOpen;
        button.ariaExpanded = String(isOpen);
    };

    filter.setRole = role => {
        filter.role = role;
        button.replaceChildren(...getRoleContent(role));
        button.classList.toggle("chosen", role > 0);
        button.ariaLabel = `${label} : ${role ? jData.locale.common.role_name_standard[role] : "–"}`;
        [...list.children].forEach((option, i) => option.ariaSelected = String(i === role));
    };

    // 0: no filter. The role "Multi" is not in the sets
    list.append(...[0, 1, 2, 3, 4, 5].map(role => {
        const option = document.createElement("button");
        option.type = "button";
        option.role = "option";
        option.tabIndex = -1;
        option.append(...getRoleContent(role));
        option.onclick = () => {
            filter.setRole(role);
            setOpen(false);
            button.focus();
            showSets();
        };
        return option;
    }));

    button.onclick = () => {
        setOpen(list.hidden);
        if(!list.hidden) list.children[filter.role].focus({ preventScroll: true });
    };

    const div = document.createElement("div");
    div.className = "roleSelect";
    div.append(button, list);

    div.addEventListener("keydown", event => {
        if(event.key === "Escape" && !list.hidden) {
            setOpen(false);
            button.focus();
        }
        else if(event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if(list.hidden) return button.click();

            const step = event.key === "ArrowDown" ? 1 : -1, count = list.children.length;
            list.children[([...list.children].indexOf(document.activeElement) + step + count) % count].focus();
        }
    });

    // Another part of the page is used
    div.addEventListener("focusout", event => { if(!div.contains(event.relatedTarget)) setOpen(false); });
    document.addEventListener("pointerdown", event => { if(!div.contains(event.target)) setOpen(false); });

    setOpen(false);
    filter.setRole(0);
    filters.push(filter);
    return div;
}

function printFilters() {
    const title = document.getElementById("filtersTitle");
    title.innerText = jData.locale.common.filters;

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.id = "resetFilters";
    resetBtn.innerText = jData.locale.roleSet.reset;
    resetBtn.onclick = () => {
        filters.forEach(filter => filter.setRole(0));
        showSets();
    };

    const filtersDiv = document.getElementById("filters");
    for(let floor = 1; floor <= FILTERED_FLOORS; floor++) {
        const name = document.createElement("span");
        name.innerText = getFloorName(floor);

        const div = document.createElement("div");
        div.append(name, getRoleSelect(floor, "roleA"), getRoleSelect(floor, "roleB"));
        filtersDiv.append(div);
    }

    title.after(resetBtn);
}

function getRoleCell(role) {
    const td = document.createElement("td");
    td.append(...getRoleContent(role));
    return td;
}

function getSetCard(setId, rows) {
    const table = document.createElement("table");
    table.className = "cardTable setTable";
    table.createCaption().innerText = `SET ${setId}`;
    table.createTHead().innerHTML = `<tr><th>${jData.locale.roleSet.floor}</th><th colspan="2">${jData.locale.roleSet.roles}</th></tr>`;

    const tbody = table.createTBody();
    rows.forEach(({ floor, roleA, roleB }) => {
        const th = document.createElement("th");
        th.scope = "row";
        th.innerText = floor;
        tbody.insertRow().append(th, getRoleCell(roleA), getRoleCell(roleB));
    });

    return table;
}

function printSets() {
    const setIds = [...new Set(jData.proto.battleRallyRoleBonusSet.map(({ setId }) => setId))].sort((a, b) => a - b);

    setIds.forEach(setId => {
        const rows = filterBy(jData.proto.battleRallyRoleBonusSet, "setId", setId).sort((a, b) => a.floor - b.floor);
        sets.push({ rows, card: getSetCard(setId, rows) });
    });

    document.getElementById("roleSetsDiv").append(...sets.map(({ card }) => card));
}

function showSets() {
    const chosen = filters.filter(({ role }) => role > 0);

    sets.forEach(({ rows, card }) => {
        card.hidden = !chosen.every(({ floor, side, role }) => rows.some(row => row.floor === floor && row[side] === role));
    });
}

getData().then(() => {
    document.getElementById("pageTitle").innerText = `${jData.locale.common.menu_battle_rally} > ${jData.locale.common.submenu_rally_role_set}`;

    printFilters();
    printSets();
});
