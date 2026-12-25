let exchangeList;
let exchangeInfos;

async function getData() {
    await buildHeader();

    // PROTO
    jsonCache.preloadProto("Banner");
    jsonCache.preloadProto("ItemSet");
    jsonCache.preloadProto("ItemExchangeGroup");
    jsonCache.preloadProto("ItemExchange");

    // PROTO: pictures of the items (see getItemImageInfo)
    ["BreakThroughItem", "DeckItem", "DeckItemLvUpItem", "ExpeditionBoostItem", "HeroCustomizeItem", "OtherItem", "PackedItem",
        "SalonExchangeItem", "SalonFriendshipLevelItem", "SalonGoodsItem", "SalonHelpItem", "SalonMemorialArtItem",
        "SalonPresentItem", "SalonStyleItem", "ScoutTicketItem", "SkillDeckItemSkillFeatherItem", "SkillDeckItemUnchangedPinItem",
        "TrainerRarityUpItem", "TrainingItem", "TreatItem"].forEach(proto => jsonCache.preloadProto(proto));

    // LSD
    jsonCache.preloadLsd("banner_text");

    // Locale
    jsonCache.preloadLocale("item-exchange");

    // Other Preloads
    preloadUtils(true);

    await jsonCache.runPreload();

    jData.proto.itemExchangeGroup = jData.proto.itemExchangeGroup.reverse().map(ieg => {
        ieg.banner = findBy(jData.proto.banner, "bannerId", ieg.bannerId);

        if (!ieg.banner)
            return ieg;

        ieg.banner.text1 = jData.lsd.bannerText[ieg.banner.text1Id] || "";
        ieg.banner.text2 = jData.lsd.bannerText[ieg.banner.text2Id] || "";
        return ieg;
    });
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

function setEventInfos(exchangeId) {
    exchangeInfos.innerHTML = "";

    let exchange = jData.proto.itemExchange.filter(ie => ie.itemExchangeGroupId.toString() === exchangeId.toString());

    let table = document.createElement("table");
    table.classList.add("bipcode");
    table.style.textAlign = "center";

    let thead = document.createElement("thead");

    let tr = document.createElement("tr");

    let nameTh = document.createElement("th");
    nameTh.innerText = jData.locale.itemExchange.item;
    nameTh.colSpan = "1";

    let qtyTh = document.createElement("th");
    qtyTh.innerText = jData.locale.itemExchange.max;

    let pointsTh = document.createElement("th");
    pointsTh.innerText = jData.locale.itemExchange.currency;

    tr.appendChild(nameTh);
    tr.appendChild(qtyTh);
    tr.appendChild(pointsTh);
    thead.appendChild(tr);
    table.appendChild(thead);

    let tbody = document.createElement("tbody");

    for(let i = 0; i < exchange.length; i++) {
        let is = jData.proto.itemSet.find(is => is.itemSetId === exchange[i].itemSetId);
        if(!is["item1"]) continue;

        let tr = document.createElement("tr");
        let nameTd = document.createElement("td");
        nameTd.appendChild(createItemElement(exchange[i].itemId, exchange[i].quantity));

        let qtyTd = document.createElement("td");
        qtyTd.innerText = exchange[i].limit === -1 ? "-" : exchange[i].limit;

        let pointsTd = document.createElement("td");
        // Some exchanges cost several items
        for(let j = 1; j <= 10; j++) {
            if(is[`item${j}`] && is[`item${j}`] !== "0")
                pointsTd.appendChild(createItemElement(is[`item${j}`], is[`item${j}Quantity`]));
        }

        tr.appendChild(nameTd);
        tr.appendChild(qtyTd);
        tr.appendChild(pointsTd);
        tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    exchangeInfos.appendChild(table);
}

function getExchangeBipcodeTable() {
    const exchangeId = new URL(window.location).searchParams.get('exchangeId');
    if(exchangeId == null) return;

    let exchange = jData.proto.itemExchange.filter(ie => ie.itemExchangeGroupId.toString() === exchangeId.toString());

    let str = "[listh][item|nostyle][table]\n";
    str += "[tr][th|colspan=2]Objet[/th][th]Limite[/th][th]Échange contre[/th][/tr]\n";

    for(let i = 0; i < exchange.length; i++) {
        let is = jData.proto.itemSet.find(is => is.itemSetId === exchange[i].itemSetId);
        if(!is["item1"]) continue;

        str += "[tr]\n";
        str += `\t[td][img]/pages/jeuxvideo/pokemon-masters/images/item-2/${getNormalizedItemName(exchange[i].itemId)}.png[/img][/td]\n`;
        str += `\t[td]${getItemName(exchange[i].itemId)} (x${exchange[i].quantity})[/td]\n`;
        str += `\t[td]${exchange[i].limit === -1 ? "-" : exchange[i].limit}[/td]\n`;
        str += `\t[td]${getItemName(is["item1"])} x${is["item1Quantity"]}[/td]\n`;
        str += "[/tr]\n";
    }

    str += "[/table][/item][/listh]";

    return str;
}

function populateSelect() {
    for (let i = 0; i < jData.proto.itemExchangeGroup.length; i++) {

        if(jData.proto.itemExchangeGroup[i].banner == null) continue;

        let text = jData.proto.itemExchangeGroup[i].banner.text1 + (jData.proto.itemExchangeGroup[i].banner.text2 ? " - " + jData.proto.itemExchangeGroup[i].banner.text2 : "");

        let option = new Option(text.replace("\n", " "), jData.proto.itemExchangeGroup[i].itemExchangeGroupId);
        exchangeList.appendChild(option);
    }

    exchangeList.addEventListener("change", selectChange);

    urlStateChange();
    window.addEventListener('popstate', urlStateChange);
}

function selectChange() {
    const url = new URL(window.location);
    url.searchParams.set('exchangeId', exchangeList.value);

    window.history.pushState(null, '', url.toString());

    setEventInfos(exchangeList.value);
}

function urlStateChange() {
    const url = new URL(window.location);
    const urlExchangeId = url.searchParams.get('exchangeId');

    if(urlExchangeId !== null) {
        exchangeList.value = urlExchangeId;
    }

    setEventInfos(exchangeList.value);
}

function setup() {
    document.getElementById("pageTitle").innerText = jData.locale.common.adminsubmenu_itemExchange;
    exchangeList = document.getElementById("exchangeList");
    exchangeInfos = document.getElementById("exchangeInfosDiv");

    populateSelect();
}

getData().then(() => setup());
