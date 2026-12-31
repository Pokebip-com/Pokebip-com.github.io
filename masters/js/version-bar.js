/**
 * Bar to choose the version of the game, in <div id="versionBar">: the list, between the previous and next versions.
 * Used with css/version-bar.css.
 */
const versionBar = {
    /**
     * @param versions from the newest to the oldest: { version, releaseTimestamp }
     * @param setVersion called with the chosen version, and false when the URL must not be changed
     * @returns the <select> of the versions
     */
    init(versions, setVersion) {
        const texts = jData.locale.common;
        const arrow = path => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;

        document.getElementById("versionBar").innerHTML = `
            <label for="versionSelect" id="changeVersion">${texts.change_version}</label>
            <button type="button" id="previousVersion" title="${texts.previous_version}">${arrow("M15 5l-7 7 7 7")}<span></span></button>
            <select id="versionSelect"></select>
            <button type="button" id="nextVersion" title="${texts.next_version}"><span></span>${arrow("M9 5l7 7-7 7")}</button>`;

        this.setVersion = setVersion;
        this.select = document.getElementById("versionSelect");

        let yearGroup;
        versions.forEach(({ version, releaseTimestamp }) => {
            const date = new Date(releaseTimestamp * 1000);
            const year = date.getFullYear().toString();

            if (yearGroup?.label !== year) {
                yearGroup = document.createElement("optgroup");
                yearGroup.label = year;
                this.select.appendChild(yearGroup);
            }

            yearGroup.appendChild(new Option(`Ver. ${version} (${date.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' })})`, version));
        });

        this.select.onchange = () => setVersion(this.select.value);

        // "Previous" and "next" buttons of the browser
        window.addEventListener("popstate", () => {
            const id = new URL(window.location).searchParams.get('version') ?? this.select.options[0].value;

            if (id !== this.select.value && [...this.select.options].some(option => option.value === id)) {
                setVersion(id, false);
            }
        });

        return this.select;
    },

    /**
     * Shows the version displayed on the page.
     */
    show(id) {
        this.select.value = id;
        const { options, selectedIndex } = this.select;

        [["previousVersion", options[selectedIndex + 1]], ["nextVersion", options[selectedIndex - 1]]].forEach(([buttonId, option]) => {
            const button = document.getElementById(buttonId);
            button.disabled = !option;
            button.querySelector("span").innerText = option?.value ?? "";
            button.ariaLabel = `${button.title} ${option?.value ?? ""}`;
            button.onclick = () => this.setVersion(option.value);
        });
    }
};
