/*
 * Tiles and tables of the pages Skill Gears and Lucky Skills (with css/skill-lists.css).
 */

/**
 * Number of an item in its name ("Special Skill Feather 12"), or the whole name without number.
 */
function getItemNumber(name) {
    return name.match(/[\d０-９]+/)?.[0] ?? name;
}

/**
 * Tile that displays the details of an item, then scrolls to them.
 * @param id id of the element with the details, created by onClick
 */
function createItemTile({ image, name, label, id, onClick }) {
    image.className = "tileImg";
    image.style.width = image.style.height = image.style.backgroundSize = "";
    image.width = 48;
    image.height = 48;
    image.alt = "";

    const link = document.createElement("a");
    link.href = `#${id}`;
    link.innerText = label;
    link.title = name;
    link.ariaLabel = name;
    link.onclick = () => onClick();

    const li = document.createElement("li");
    li.className = "listh-bipcode listh-click";
    li.onclick = event => {
        // Nothing must be returned: false would cancel the link, and the page would not scroll to the details
        if(event.target !== link) link.click();
    };
    li.append(image, link);

    return li;
}

/**
 * Texts that only differ by their numbers, in one text: "↑ 1 %", "↑ 2 %" and "↑ 3 %" become "↑ 1 / 2 / 3 %".
 * Returns null if something else is different.
 * @param bests for each text, true if its numbers must be highlighted
 */
function mergeNumbers(texts, bests) {
    const parts = texts.map(text => text.split(/([\d０-９]+(?:[.,][\d０-９]+)?)/));
    if(parts.some(p => p.length !== parts[0].length || p.some((part, i) => i % 2 === 0 && part !== parts[0][i])))
        return null;

    const span = document.createElement("span");
    parts[0].forEach((part, i) => {
        if(parts.every(p => p[i] === part)) {
            span.append(part);
            return;
        }

        parts.forEach((p, j) => {
            if(j > 0) span.append(" / ");

            const value = document.createElement(bests[j] ? "b" : "span");
            if(bests[j]) value.className = "bestValue";
            value.innerText = p[i];
            span.append(value);
        });
    });
    return span;
}
