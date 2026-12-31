/*
 * Pages Passives List and Passives Extra List: names and descriptions of the passive skills.
 * The second one also loads passives-extra-list.js, which chooses its rows and adds a column.
 */

// Rows added at each step: the list has more than 14 000 of them
const ROWS_STEP = 100;

const isExtraList = typeof getExtraValues === "function";

let passives;
let results = [];
let displayedCount = 0;
let tbody;

async function getData() {
    await buildHeader();

    // Data used by getPassiveSkillName and getPassiveSkillDescr (moves-passive-skills.js)
    jsonCache.preloadProto("PassiveSkillChild");
    jsonCache.preloadSlim("move-and-passive-skill-digit");
    jsonCache.preloadLsd("move_name");
    jsonCache.preloadLsd("passive_skill_and_move_number");
    jsonCache.preloadLsd("passive_skill_description");
    jsonCache.preloadLsd("passive_skill_description_parts");
    jsonCache.preloadLsd("passive_skill_name");
    jsonCache.preloadLsd("passive_skill_name_parts");
    jsonCache.preloadLsd("tag_name_with_prepositions");

    if(isExtraList)
        preloadExtraList();

    // Locale
    jsonCache.preloadLocale("passives-list");

    await jsonCache.runPreload();
}

// Text without accents nor capitals
function getSearchText(text) {
    return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").toLowerCase();
}

function getPassives() {
    const children = new Map(jData.proto.passiveSkillChild.map(psc => [String(psc.passiveSkillId), psc.passiveSkillChildIds]));
    const ids = isExtraList ? getExtraIds() : Object.keys(jData.lsd.passiveSkillName);

    return ids.map(id => {
        const passive = {
            id,
            name: getPassiveSkillName(id) || "—",
            descr: getPassiveSkillDescr(id) || "—",
            children: (children.get(id) ?? []).map(childId => getPassiveSkillName(childId)).filter(Boolean),
            extra: isExtraList ? getExtraValues(id) : [],
        };
        passive.search = getSearchText([id, passive.name, passive.descr, ...passive.children, ...passive.extra].join("\n"));
        return passive;
    });
}

function createPills(texts) {
    const list = document.createElement("ul");
    list.className = "subSkills";
    list.append(...texts.map(text => {
        const li = document.createElement("li");
        li.innerText = text;
        return li;
    }));
    return list;
}

function createRow(passive) {
    const tr = document.createElement("tr");
    tr.insertCell().innerText = passive.id;

    const name = document.createElement("th");
    name.scope = "row";
    name.innerText = passive.name;
    tr.appendChild(name);

    const descr = tr.insertCell();
    descr.innerText = passive.descr;
    if(passive.children.length > 0)
        descr.appendChild(createPills(passive.children));

    if(isExtraList)
        tr.insertCell().appendChild(createPills(passive.extra));

    return tr;
}

function displayMore() {
    const rows = results.slice(displayedCount, displayedCount + ROWS_STEP);
    tbody.append(...rows.map(createRow));
    displayedCount += rows.length;
}

function setResults() {
    const words = getSearchText(document.getElementById("searchInput").value).split(/\s+/).filter(Boolean);
    results = passives.filter(passive => words.every(word => passive.search.includes(word))
        && (!isExtraList || matchesValueFilter(passive)));

    document.getElementById("resultsCount").innerText = jData.locale.passivesList.count
        .replace("{{count}}", results.length.toLocaleString(lng));

    displayedCount = 0;
    tbody.replaceChildren();
    displayMore();
}

function setup() {
    const { adminsubmenu_passives, adminsubmenu_passives_extra } = jData.locale.common;
    document.getElementById("pageTitle").innerText = isExtraList ? adminsubmenu_passives_extra : adminsubmenu_passives;

    const { id, name, description, values, search } = jData.locale.passivesList;
    document.querySelectorAll("#passivesTable thead th").forEach((th, i) => th.innerText = [id, name, description, values][i]);
    tbody = document.querySelector("#passivesTable tbody");
    passives = getPassives();

    const url = new URL(window.location);
    const searchInput = document.getElementById("searchInput");
    searchInput.placeholder = search;
    searchInput.ariaLabel = search;
    searchInput.value = url.searchParams.get("q") ?? "";

    let timer;
    searchInput.addEventListener("input", () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            const newUrl = new URL(window.location);
            if(searchInput.value) newUrl.searchParams.set("q", searchInput.value);
            else newUrl.searchParams.delete("q");
            window.history.replaceState(null, "", newUrl.toString());

            setResults();
        }, 150);
    });

    if(isExtraList)
        initValueFilter(passives, setResults);

    setResults();
    document.getElementById("passivesListDiv").hidden = false;

    // The next rows are added before the end of the table is visible. The observer is started again after each step,
    // because it says nothing when the end is still visible
    const observer = new IntersectionObserver(entries => {
        if(!entries.at(-1).isIntersecting || displayedCount >= results.length) return;

        displayMore();
        observer.unobserve(listEnd);
        observer.observe(listEnd);
    }, { rootMargin: "1500px" });
    const listEnd = document.getElementById("listEnd");
    observer.observe(listEnd);
}

getData().then(() => setup());
