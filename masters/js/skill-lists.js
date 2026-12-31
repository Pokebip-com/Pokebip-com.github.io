/*
 * Tiles and tables of the pages Skill Gears, Lucky Skills and Superawakening, and items of the pages
 * Item Exchange and Bingo (with css/skill-lists.css).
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

function getPairIcon(trainerId) {
    const img = document.createElement("img");
    img.loading = "lazy";
    img.onerror = () => {
        img.onerror = null;
        img.src = "./data/icons/trainers/unknown.png";
    };
    img.src = getPairIconUrl(trainerId);
    return img;
}

/**
 * Name of the trainer, with the Pokémon when several sync pairs with cookies have the same trainer name.
 */
function getShortPairName(trainerId) {
    if(!pairsByTrainerName) {
        pairsByTrainerName = new Map();
        new Set(jData.proto.potentialItem.map(pi => pi.trainerId)).forEach(id => {
            const name = getTrainerName(id);
            pairsByTrainerName.set(name, (pairsByTrainerName.get(name) ?? 0) + 1);
        });
    }

    const name = getTrainerName(trainerId);
    return pairsByTrainerName.get(name) > 1 ? getPairName(trainerId) : name;
}

/**
 * Skills that make up a skill.
 */
function getPassiveChildIds(id) {
    return jData.proto.passiveSkillChild.find(psc => psc.passiveSkillId.toString() === id.toString())?.passiveSkillChildIds ?? [];
}

/**
 * Names of these skills in pills, with their description on hover.
 */
function createSubSkillList(childIds) {
    const ul = document.createElement("ul");
    ul.className = "subSkills";
    ul.append(...childIds.map(id => {
        const li = document.createElement("li");
        li.innerText = getPassiveSkillName(id);
        li.title = getPassiveSkillDescr(id);
        return li;
    }));
    return ul;
}

// Picture of an item with its quantity in the corner, and its name.
// A sync pair is always given once: no quantity, it would hide the Pokémon.
function createItemElement(itemId, quantity) {
    const subCategory = getItemSubCategory(itemId);
    // Enhancement of a sync pair: icon of the pair with an arrow, as in the game
    const enhancement = subCategory === 92 ? findBy(jData.proto.monsterEnhancement, "monsterEnhancementId", itemId) : null;
    const pairId = subCategory === 1 ? itemId : enhancement?.trainerId;
    const info = pairId ? null : getItemImageInfo(itemId);

    const item = document.createElement("div");
    item.classList.add("item");

    const name = document.createElement("span");
    name.innerText = getItemName(itemId);

    const qty = document.createElement("b");
    qty.innerText = `×${quantity}`;

    if(!pairId && !info) {
        name.append(" ", qty);
        item.appendChild(name);
        return item;
    }

    const image = document.createElement("img");
    image.loading = "lazy";
    image.decoding = "async";
    image.width = image.height = 48;
    image.alt = "";

    if(pairId) {
        image.onerror = () => {
            image.onerror = null;
            image.src = "./data/icons/trainers/unknown.png";
        };
        image.src = getPairIconUrl(pairId);
    } else {
        image.style.backgroundImage = `url(./data/item/Frame/128/if01_0${info.rarity}_128.png)`;
        image.src = `./data/item/${info.imageId}/${info.imageId}_128.png`;
    }

    const picture = document.createElement("span");
    picture.classList.add("itemPicture");
    picture.appendChild(image);

    if(!pairId || quantity > 1) {
        qty.innerText = quantity;
        picture.appendChild(qty);
    }

    if(enhancement) {
        const arrow = document.createElement("img");
        arrow.classList.add("enhancementArrow");
        arrow.alt = "";
        arrow.src = "./data/icons/enhancement.png";
        picture.appendChild(arrow);
    }

    item.append(picture, name);
    return item;
}

/**
 * Tooltip of the elements with a data-tooltip attribute: on hover, tap or keyboard focus (same as in schedule.js).
 */
function initIconTooltip(container) {
    const tooltip = document.createElement("div");
    tooltip.id = "iconTooltip";
    tooltip.hidden = true;
    document.body.appendChild(tooltip);

    const getIcon = target => target instanceof Element ? target.closest("[data-tooltip]") : null;
    const hide = () => tooltip.hidden = true;
    const show = event => {
        const icon = getIcon(event.target);
        if(!icon)
            return;

        tooltip.textContent = icon.dataset.tooltip;
        tooltip.hidden = false;

        // Above the picture (or below it if there is no room), without leaving the screen
        const margin = 6;
        const rect = icon.getBoundingClientRect();
        const maxLeft = document.documentElement.clientWidth - tooltip.offsetWidth - margin;
        const left = rect.left + (rect.width - tooltip.offsetWidth) / 2;
        const top = rect.top - tooltip.offsetHeight - margin;
        tooltip.style.left = `${Math.max(margin, Math.min(left, maxLeft))}px`;
        tooltip.style.top = `${top < margin ? rect.bottom + margin : top}px`;
    };

    container.addEventListener("mouseover", show);
    container.addEventListener("focusin", show);
    container.addEventListener("click", show);
    container.addEventListener("mouseout", event => getIcon(event.target) && hide());
    container.addEventListener("focusout", hide);
    document.addEventListener("pointerdown", event => !getIcon(event.target) && hide(), { passive: true });
    document.addEventListener("keydown", event => event.key === "Escape" && hide());
    window.addEventListener("scroll", hide, { passive: true });
    window.addEventListener("pagehide", hide);
}
