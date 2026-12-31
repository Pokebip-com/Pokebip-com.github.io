const supportedLanguages = ["fr", "en", "de", "es", "it", "ja", "ko", "zh-TW"];
const pageParams = new URLSearchParams(window.location.search);
const pageUrl = new URL(window.location);
let urlLang = pageUrl.searchParams.get("lang");

let locale;
let jData = {
    "proto": {},
    "lsd": {},
    "locale": {},
    "custom": {},
    "slim": {}
};

switch (urlLang) {
    case "fr":
        locale = "fr-FR";
        setCookie("locale", "fr-FR", 8000);
        break;

    case "en":
        locale = "en-US";
        setCookie("locale", "en-US", 8000);
        break;

    case "de":
        locale = "de-DE";
        setCookie("locale", "de-DE", 8000);
        break;

    case "es":
        locale = "es-ES";
        setCookie("locale", "es-ES", 8000);
        break;

    case "it":
        locale = "it-IT";
        setCookie("locale", "it-IT", 8000);
        break;

    case "ja":
        locale = "ja-JP";
        setCookie("locale", "ja-JP", 8000);
        break;

    case "ko":
        locale = "ko-KR";
        setCookie("locale", "ko-KR", 8000);
        break;

    case "zh-TW":
        locale = "zh-TW";
        setCookie("locale", "zh-TW", 8000);
        break;

    default:
        locale = getCookie("locale") || navigator.language || navigator.userLanguage || "en-US";
        break;
}

class JsonCache {
    baseDir = ".";
    // Folder of the proto files: a page can use its lighter copies from data-slim/<page>
    protoDir = "data/proto";

    constructor() {
        this.preloadPromises = [];
        this.preloadScopes = [];
    }

    async fetchData(url, hasEntries = false, dataType = null, variableName = null) {
        return fetch(url)
            .then(async (response) => {
                if (!response.ok) {
                    throw new Error(`HTTP ${response.status} while loading ${url}`);
                }
                const data = hasEntries ? (await response.json()).entries : await response.json();
                if (dataType && variableName) {
                    jData[dataType][variableName] = data;
                }
                return data;
            })
            .catch((error) => {
                throw error;
            });
    }

    preloadPromise(url, dataType, variableName, hasEntries = true, fallbackUrl = null) {
        if (this.preloadScopes.includes(`${dataType}.${variableName}`) || Object.keys(jData[dataType]).includes(variableName)) {
            return;
        }

        let promise = this.fetchData(url, hasEntries, dataType, variableName);
        if (fallbackUrl) {
            promise = promise.catch(() => this.fetchData(fallbackUrl, hasEntries, dataType, variableName));
        }
        this.preloadScopes.push(`${dataType}.${variableName}`);
        this.preloadPromises.push(promise);
    }

    preloadProto(protoName, variableName = null, hasEntries = true) {
        variableName = variableName ? variableName : this.standardizeName(protoName);
        const fallbackUrl = this.protoDir !== "data/proto" ? `${this.baseDir}/data/proto/${protoName}.json` : null;
        this.preloadPromise(`${this.baseDir}/${this.protoDir}/${protoName}.json`, "proto", variableName, hasEntries, fallbackUrl);
    }

    preloadLsd(lsdName, variableName = null, hasEntries = false) {
        variableName = variableName ? variableName : this.standardizeName(lsdName);
        this.preloadPromise(`${this.baseDir}/data/lsd/${lsdName}_${lng}.json`, "lsd", variableName, hasEntries);
    }

    preloadLocale(localeName, variableName = null, hasEntries = false) {
        variableName = variableName ? variableName : this.standardizeName(localeName);
        this.preloadPromise(`${this.baseDir}/data/locales/${lng}/${localeName}.json`, "locale", variableName, hasEntries);
    }

    preloadCustom(customName, variableName = null, hasEntries = true) {
        variableName = variableName ? variableName : this.standardizeName(customName);
        this.preloadPromise(`${this.baseDir}/data/custom/${customName}.json`, "custom", variableName, hasEntries);
    }

    // Lighter files derived from /data by masters/tools/build-slim-data.js
    preloadSlim(slimName, variableName = null, hasEntries = false) {
        variableName = variableName ? variableName : this.standardizeName(slimName);
        this.preloadPromise(`${this.baseDir}/data-slim/${slimName}.json`, "slim", variableName, hasEntries);
    }

    standardizeName(name) {
        name = name.charAt(0).toLowerCase() + name.substring(1);
        let splitName = name.split(/[-_]+/);
        for (let i = 1; i < splitName.length; i++) {
            splitName[i] = splitName[i].charAt(0).toUpperCase() + splitName[i].substring(1);
            splitName[i] = splitName[i].replace(/_([a-z])/g, (match) => match.toUpperCase());
        }

        return splitName.join("");
    }

    async runPreload() {
        loadingIndicator.start();
        try {
            await Promise.all(this.preloadPromises);
        } catch (error) {
            loadingIndicator.showError();
            throw error;
        } finally {
            loadingIndicator.stop();
        }
        this.preloadScopes = [];
        this.preloadPromises = [];
    }
}

// Small status box shown while data files are loading (only if it takes more than
// a moment) and when a data file cannot be loaded. Fixed position: no layout shift.
const loadingIndicator = {
    pending: 0,
    timer: null,
    element: null,

    texts() {
        return lng === "fr"
            ? { loading: "Chargement des données…", error: "Impossible de charger les données. Vérifiez votre connexion.", retry: "Réessayer" }
            : { loading: "Loading data…", error: "Unable to load the data. Please check your connection.", retry: "Retry" };
    },

    getElement() {
        if (!this.element) {
            const el = document.createElement("div");
            el.id = "loadingIndicator";
            el.setAttribute("role", "status");
            el.setAttribute("aria-live", "polite");
            el.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:1000;"
                + "padding:10px 18px;border-radius:6px;background:#4879ab;color:#fff;font-size:15px;"
                + "box-shadow:0 2px 8px rgba(0,0,0,.3);max-width:90vw;text-align:center;";
            el.hidden = true;
            document.body.appendChild(el);
            this.element = el;
        }
        return this.element;
    },

    start() {
        this.pending++;
        if (this.pending === 1 && !this.timer) {
            this.timer = setTimeout(() => {
                this.timer = null;
                const el = this.getElement();
                if (this.pending > 0 && !el.dataset.error) {
                    el.textContent = this.texts().loading;
                    el.hidden = false;
                }
            }, 400);
        }
    },

    stop() {
        this.pending = Math.max(0, this.pending - 1);
        if (this.pending === 0) {
            clearTimeout(this.timer);
            this.timer = null;
            if (this.element && !this.element.dataset.error) {
                this.element.hidden = true;
            }
        }
    },

    showError() {
        const el = this.getElement();
        const texts = this.texts();
        el.dataset.error = "true";
        el.setAttribute("role", "alert");
        el.style.background = "#b3261e";
        el.textContent = texts.error + " ";
        const retryBtn = document.createElement("button");
        retryBtn.type = "button";
        retryBtn.textContent = texts.retry;
        retryBtn.style.cssText = "margin-left:8px;cursor:pointer;";
        retryBtn.addEventListener("click", () => window.location.reload());
        el.appendChild(retryBtn);
        el.hidden = false;
    }
};

const jsonCache = new JsonCache();

let lng = locale === "zh-TW" ? "zh-TW" : locale.substring(0, 2);
if (!supportedLanguages.includes(lng)) lng = "en";

let body = document.getElementsByTagName("body")[0];
const currentUrl = window.location.pathname.split("/").pop();
let isAdminMode = getCookie("admin");

window.onpopstate = function (event) {
    let langElements = document.querySelectorAll('a[data-lang]');
    let params = new URLSearchParams(window.location.search);

    langElements.forEach(element => {
        params.delete("lang");
        params.append("lang", element.getAttribute("data-lang"));
        element.href = pageUrl.toString().split("?")[0] + "?" + params.toString();
    })
}

function getCookie(cname) {
    let name = cname + "=";
    let decodedCookie = decodeURIComponent(document.cookie);
    let ca = decodedCookie.split(';');
    for (let i = 0; i < ca.length; i++) {
        let c = ca[i];
        while (c.charAt(0) === ' ') {
            c = c.substring(1);
        }
        if (c.indexOf(name) === 0) {
            return c.substring(name.length, c.length);
        }
    }
    return "";
}

function setCookie(cname, cvalue, exdays) {
    const d = new Date();
    d.setTime(d.getTime() + (exdays * 24 * 60 * 60 * 1000));
    let expires = "expires=" + d.toUTCString();
    document.cookie = cname + "=" + cvalue + ";" + expires + ";path=/;  SameSite=Lax";
}

function createNavEntry(url, title) {
    let a = document.createElement("a");
    a.href = url;
    a.innerText = title;

    if (url.split("/").pop() === currentUrl) {
        a.classList.add("active");
    }

    return a;
}

function getSubnav(data) {
    if (data["drop"].length === 0) {
        return createNavEntry(data.url, data.title);
    }

    let subnav = document.createElement('div');
    subnav.classList.add("subnav");

    let subnavBtn = document.createElement("button");
    subnavBtn.classList.add("subnavbtn")
    subnavBtn.innerHTML = `${data["title"]} <span class="material-symbols-outlined">arrow_drop_down</span>`;
    subnav.appendChild(subnavBtn);

    let subnavContent = document.createElement('div');
    subnavContent.classList.add("subnav-content");

    const links = document.createElement('div');
    links.classList.add("navScroll");
    subnavContent.appendChild(links);

    for (let i = 0; i < data["drop"].length; i++) {
        let a = createNavEntry(data["drop"][i].url, data["drop"][i].title);

        if (data["drop"][i].dataLang) {
            a.setAttribute("data-lang", data["drop"][i].dataLang);
        }

        if (a.classList.contains("active")) {
            subnav.classList.add("active");
        }

        links.appendChild(a);
    }

    addScrollArrows(subnavContent, links);

    subnav.appendChild(subnavContent);

    return subnav;

}

/**
 * Adds the arrows showing that a menu (or a submenu) can be scrolled.
 */
function addScrollArrows(container, navScroll) {
    // Only for the mouse and touch: with the keyboard, the browser scrolls to the focused menu
    const createArrow = (className, direction) => {
        const arrow = document.createElement("button");
        arrow.type = "button";
        arrow.className = `navArrow ${className}`;
        arrow.tabIndex = -1;
        arrow.ariaHidden = "true";
        arrow.hidden = true;
        arrow.onclick = () => navScroll.scrollBy({ left: direction * navScroll.clientWidth * 0.6, behavior: "smooth" });
        container.appendChild(arrow);
        return arrow;
    };

    const leftArrow = createArrow("navArrowLeft", -1);
    const rightArrow = createArrow("navArrowRight", 1);

    const updateArrows = () => {
        const maxScroll = navScroll.scrollWidth - navScroll.clientWidth;
        leftArrow.hidden = navScroll.scrollLeft <= 2;
        rightArrow.hidden = navScroll.scrollLeft >= maxScroll - 2;
    };

    navScroll.addEventListener("scroll", updateArrows, { passive: true });

    // The entries are observed too: their width changes when the font is loaded.
    // A submenu has no size while it is closed: this also runs each time it opens
    const observer = new ResizeObserver(updateArrows);
    [navScroll, ...navScroll.children].forEach(element => observer.observe(element));
}

/**
 * Button to change the theme, only on the pages that load theme.js.
 */
function addThemeButton(headerBody) {
    if (typeof siteTheme === "undefined") return;

    const button = document.createElement("button");
    button.type = "button";
    button.className = "themeButton";
    button.title = jData.locale.common.menu_theme ?? "Light / dark theme";
    button.ariaLabel = button.title;
    button.innerHTML = `<svg class="moon" viewBox="0 0 24 24" fill="currentColor"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"/></svg>`
        + `<svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.5" fill="currentColor"/>`
        + `<path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1"/></svg>`;
    button.addEventListener("click", siteTheme.toggle);

    headerBody.classList.add("withThemeButton");
    headerBody.appendChild(button);
}

/**
 * Keeps the page below the header, whatever its height.
 */
function keepPageBelowHeader(headerBody) {
    const updateMargin = () => body.style.marginTop = headerBody.offsetHeight + "px";

    new ResizeObserver(updateMargin).observe(headerBody);
    updateMargin();
}

async function getLocale() {
    jsonCache.preloadLocale("common");
    await jsonCache.runPreload();
}

async function buildHeader(baseDir = ".") {
    jsonCache.baseDir = baseDir;
    await getLocale();

    let headerData = [
        {
            "title": jData.locale.common.menu_schedule, "url": "", "drop": [
                { "title": jData.locale.common.submenu_schedule, "url": `${baseDir}/programme.html` },
                { "title": jData.locale.common.submenu_gem_count, "url": `${baseDir}/gems.html` },
            ]
        },
        {
            "title": jData.locale.common.menu_sync_pairs, "url": "", "drop": [
                { "title": jData.locale.common.submenu_pair_page, "url": `${baseDir}/duo.html` },
                { "title": jData.locale.common.submenu_pair_ex_role, "url": `${baseDir}/ex-role.html` },
                { "title": jData.locale.common.submenu_skill_gear, "url": `${baseDir}/skill-gears.html` },
                { "title": jData.locale.common.submenu_lucky_skills, "url": `${baseDir}/lucky-skills.html` },
                { "title": jData.locale.common.submenu_superawakening, "url": `${baseDir}/superawakening.html` },
            ]
        },
        {
            "title": jData.locale.common.menu_battle_rally, "url": "", "drop": [
                { "title": jData.locale.common.submenu_rally_role_set, "url": `${baseDir}/rally/role-set.html` }
            ]
        },
        {
            "title": jData.locale.common.menu_language, "url": "", "drop": []
        }
    ];

    supportedLanguages.forEach(language => {
        let params = pageParams;
        params.delete("lang");
        params.append("lang", language);
        headerData[3]["drop"].push({ "title": jData.locale.common[`submenu_language`][`${language}`], "url": pageUrl.toString().split("?")[0] + "?" + params.toString(), "dataLang": `${language}` });
    });

    let adminHeaderData = [
        {
            "title": jData.locale.common.adminmenu_title, "url": "", "drop": [
                { "title": jData.locale.common.adminsubmenu_discord, "url": `${baseDir}/discord.html` },
                { "title": jData.locale.common.adminsubmenu_eventRewards, "url": `${baseDir}/progress-events.html` },
                { "title": jData.locale.common.adminsubmenu_itemExchange, "url": `${baseDir}/item-exchange.html` },
                { "title": jData.locale.common.adminsubmenu_bingo, "url": `${baseDir}/bingo.html` },
                { "title": jData.locale.common.adminsubmenu_missions, "url": `${baseDir}/missions.html` },
                { "title": jData.locale.common.adminsubmenu_lodge, "url": `${baseDir}/lodge.html` },
                { "title": jData.locale.common.adminsubmenu_towerRewards, "url": `${baseDir}/tower/rewards.html` },
                { "title": jData.locale.common.adminsubmenu_passives, "url": `${baseDir}/passives-list.html` },
                { "title": jData.locale.common.adminsubmenu_passives_extra, "url": `${baseDir}/passives-extra-list.html` },
                { "title": jData.locale.common.submenu_guild, "url": `${baseDir}/guild.html` },
            ]
        }
    ];


    if (!isAdminMode) {
        isAdminMode = pageUrl.searchParams.get("admin");

        if (isAdminMode !== null || adminHeaderData.filter(ahd => ahd.url === currentUrl && ahd.giveAdmin !== null && ahd.giveAdmin === true).length > 0) {
            setCookie("admin", "true", 8000);
            isAdminMode = true;
        }
    }

    if (isAdminMode !== null) {
        headerData.push(...adminHeaderData);
    }

    let headerBody = document.createElement('div');
    headerBody.setAttribute('id', 'headerBody');
    headerBody.classList.add("navbar");

    const navScroll = document.createElement('div');
    navScroll.classList.add("navScroll");
    headerData.forEach(hd => navScroll.appendChild(getSubnav(hd)));
    headerBody.appendChild(navScroll);

    body.appendChild(headerBody);

    addScrollArrows(headerBody, navScroll);
    addThemeButton(headerBody);
    keepPageBelowHeader(headerBody);

    let toastRegion = document.createElement('div');
    toastRegion.classList.add('toast-region');
    toastRegion.ariaLive = "polite";
    toastRegion.ariaAtomic = "true";
    toastRegion.id = "toast-region";
    body.appendChild(toastRegion);
}
