#!/usr/bin/env node
/*
 * Identifiants des duos du Sync Pairs Tracker (https://pomasters.github.io/SyncPairsTracker/).
 *
 *   node masters/tools/build-tracker-keys.js
 *
 * Écrit masters/data/custom/tracker-keys.json : [clé du Tracker, trainerId, étoiles de ses images].
 * La page « Mon Arène » lit d'abord la liste à jour sur le site du Tracker. Ce fichier ne sert que
 * si le site du Tracker ne répond pas : le relancer de temps en temps suffit (Node.js 18 ou plus).
 */
const fs = require("fs");
const path = require("path");

const URL_TRACKER = "https://pomasters.github.io/SyncPairsTracker/js/syncpairs.json";
const OUTPUT = path.resolve(__dirname, "..", "data", "custom", "tracker-keys.json");

(async () => {
    const { toTrackerKeys } = await import("../js/guild/tracker.mjs");
    const source = process.argv[2]; // un fichier local peut remplacer le site
    const data = source ? JSON.parse(fs.readFileSync(source, "utf8")) : await (await fetch(URL_TRACKER)).json();
    const entries = toTrackerKeys(data);
    fs.writeFileSync(OUTPUT, JSON.stringify({ entries }));
    console.log(`${entries.length} duos -> ${OUTPUT}`);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
