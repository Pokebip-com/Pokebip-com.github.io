/*
 * Duos d'un membre : format enregistré dans Firestore, import et export du Sync Pairs Tracker.
 * Aucune dépendance au navigateur (aussi utilisé par tools/build-tracker-keys.js).
 *
 * Un duo dans la page :
 *   move   niveau des capacités, 1 à 10 (6 à 10 : transcendance 1 à 5)
 *   star   étoiles, 3 à 6 (6 : 6★ EX)
 *   role   rôle EX débloqué (true/false)
 *   grid   énergie du plateau, 0 à 5 (60, 62... 70)
 *   level  niveau du duo, 1 à 200, ou 0 si inconnu (absent du Tracker)
 *   fav    favoris du Tracker (3 chiffres hexadécimaux), conservés pour l'export
 *   image  image choisie dans le Tracker, ou -1 (sert au duo du personnage joueur)
 *   egg    valeur « sync star » du Tracker, conservée pour l'export
 *
 * Dans Firestore, un duo est une chaîne : "move|star|role|grid|level|fav|image|egg".
 */
export const MAX_MOVE = 5;
export const MAX_AWAKENING = 5;
export const MAX_GRID = 5;
export const MAX_LEVEL = 200;

const int = (value, min, max, fallback) => {
    const n = typeof value === "number" ? value : /^-?\d{1,6}$/.test(value ?? "") ? parseInt(value) : NaN;
    return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};

export function newPair(star = 5) {
    return { move: 1, star, role: false, grid: 0, level: 0, fav: "000", image: -1, egg: 0 };
}

export function decodePair(text) {
    const [move, star, role, grid, level, fav, image, egg] = String(text).split("|");
    return {
        move: int(move, 1, MAX_MOVE + MAX_AWAKENING, 1),
        star: int(star, 1, 6, 5),
        role: role === "1",
        grid: int(grid, 0, MAX_GRID, 0),
        level: int(level, 0, MAX_LEVEL, 0),
        fav: /^[0-9A-F]{3}$/.test(fav) ? fav : "000",
        image: int(image, 0, 99, -1),
        egg: int(egg, 0, 9, 0),
    };
}

export function encodePair(pair) {
    return [pair.move, pair.star, pair.role ? 1 : 0, pair.grid, pair.level, pair.fav, pair.image, pair.egg].join("|");
}

/* Liste réduite des duos du Tracker, à partir de son fichier syncpairs.json :
   [clé, trainerId, étoiles de chaque image ("33445566")] */
export function toTrackerKeys(data) {
    return data.SYNCPAIRS.map(pair => [
        `${pair.dexNumber}|${pair.pokemonNumber}`,
        pair.trainerId,
        pair.images.map(image => /_(\d|EX)\.png$/.exec(image)?.[1]).map(star => star === "EX" ? "6" : star ?? "5").join(""),
    ]);
}

/* Identifiant -> ligne du Tracker. Le jeu a donné deux exemplaires du même Charmilly :
   le second a l'identifiant « <trainerId>-2 », comme dans data-slim/guild/pairs.json. */
function rowsById(trackerKeys) {
    const rows = new Map();
    for (const [key, trainerId, stars] of trackerKeys) {
        const id = rows.has(trainerId) ? `${trainerId}-2` : trainerId;
        rows.set(id, [key, id, stars]);
    }
    return rows;
}

/* Lit un code exporté par le Tracker.
   - pairs : duos reconnus, avec le niveau déjà connu (current), que le Tracker n'a pas ;
   - extra : le reste (nouveau duo inconnu du site), conservé tel quel pour l'export. */
export function importTracker(code, trackerKeys, knownIds, current = {}) {
    let data;
    try {
        data = JSON.parse(code);
    } catch {
        throw new Error("invalid");
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("invalid");

    const byKey = new Map([...rowsById(trackerKeys).values()].map(row => [row[0], row]));
    const pairs = {}, extra = {}, invalid = [];
    let newer = false; // le Tracker a ajouté des informations que la page ne sait pas encore lire

    for (const [key, value] of Object.entries(data)) {
        const parts = typeof value === "string" ? value.split("|") : [];
        const [level, image, egg, , role, grid] = parts.map(part => int(part, 0, 99, -1));
        // roleEX et grid sont absents des anciens codes
        if (!/^\w{1,8}\|\w{1,8}(\|\w{1,4})?$/.test(key) || parts.length < 3
            || level < 0 || level >= MAX_MOVE + MAX_AWAKENING || image < 0 || egg < 0) {
            invalid.push(key.slice(0, 40));
            continue;
        }

        if (parts.length > 6) newer = true;
        const row = byKey.get(key);
        if (!row || !knownIds.has(row[1])) {
            extra[key] = parts.map(part => part.replace(/[^\w-]/g, "")).join("|");
            continue;
        }

        const [, id, stars] = row;
        pairs[id] = {
            move: level + 1,
            star: int(stars[Math.min(image, stars.length - 1)], 1, 6, 5),
            role: role > 0,
            grid: int(grid, 0, MAX_GRID, 0),
            level: current[id]?.level || 0,
            fav: /^[0-9A-Fa-f]{1,3}$/.test(parts[3]) ? parts[3].toUpperCase().padStart(3, "0") : "000",
            image,
            egg,
        };
    }

    if (Object.keys(pairs).length + Object.keys(extra).length === 0) throw new Error(invalid.length ? "invalid" : "empty");
    return { pairs, extra, invalid, newer };
}

/* Code à coller dans le Tracker (bouton « Import code »).
   missing : duos que le Tracker ne connaît pas encore. */
export function exportTracker(pairs, extra, trackerKeys) {
    const byId = rowsById(trackerKeys);
    const data = { ...extra };
    const missing = [];
    for (const [id, pair] of Object.entries(pairs)) {
        const row = byId.get(id);
        if (!row) {
            missing.push(id);
            continue;
        }
        const [key, , stars] = row;
        // Garde l'image choisie si elle correspond toujours aux étoiles, sinon la première qui convient
        let image = stars[pair.image] === String(pair.star) ? pair.image : stars.indexOf(String(pair.star));
        if (image === -1) image = Math.max(0, stars.length - 1);
        const hasEx = stars[image] === "6";
        data[key] = [pair.move - 1, image, pair.egg, pair.fav, pair.role && hasEx ? 1 : 0, pair.grid].join("|");
    }
    return { code: JSON.stringify(data), missing };
}
