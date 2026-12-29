/*
 * GvG : calculs sur les tickets, le plan et les malus.
 * Aucune dépendance au navigateur. Données : data-slim/guild/gvg.json (voir tools/build-slim-data.js).
 *
 * Dans Firestore, une attaque est une chaîne : "boss|circuit|tickets|a ou s|date en secondes".
 * Les boss sont numérotés de 1 à 8, dans l'ordre du jeu.
 */
export const DAYS = 7;
export const SLOTS = ["8-12", "12-17", "17-20", "20-24"];
export const BOSS_COUNT = 8;
export const MAX_ROUND = 99;
export const MAX_ATTACK_TICKETS = 30;
const DEFAULT_ROUNDS = 15;
const ALL_TICKETS_FROM = 6; // premier GvG qui donne tous ses tickets d'un coup
const DAY = 86400;
const START_HOUR = "T06:00:00Z"; // tous les GvG ont commencé à cette heure

export const cellKey = (boss, round) => `${boss}-${round}`;
export const slotKey = (day, slot) => `${day}-${slot}`; // jour 1 à 7, créneau 0 à 3

/* Les GvG connus, plus le suivant, que le jeu n'a pas encore annoncé (known: false) */
export function gvgList(gvgs) {
    const last = gvgs.reduce((a, b) => a.num > b.num ? a : b);
    return [...gvgs.map(gvg => ({ ...gvg, known: true })), {
        num: last.num + 1, start: null, end: null, known: false, points: [],
        startTickets: last.startTickets, dailyTickets: last.dailyTickets, maxTickets: last.maxTickets,
        bosses: Array.from({ length: BOSS_COUNT }, () => null),
    }].sort((a, b) => a.num - b.num);
}

/* Le GvG en cours, sinon le prochain */
export const currentGvg = (list, now) => list.find(gvg => gvg.end === null || gvg.end > now);

/* Dates du jeu, ou celle saisie dans l'Arène ("2027-02-03") tant que le jeu ne la donne pas */
export function withStart(gvg, startText) {
    if (gvg.start !== null) return gvg;
    const start = /^\d{4}-\d{2}-\d{2}$/.test(startText || "") ? Date.parse(startText + START_HOUR) / 1000 : NaN;
    return Number.isFinite(start) ? { ...gvg, start, end: start + DAYS * DAY } : gvg;
}

/* Jour du GvG : 0 avant le début (ou date inconnue), 1 à 7 pendant, 8 après */
export function gvgDay(gvg, now) {
    if (gvg.start === null || now < gvg.start) return 0;
    return now >= gvg.end ? DAYS + 1 : Math.floor((now - gvg.start) / DAY) + 1;
}

/* Tickets reçus depuis le début. Jusqu'au GvG 5 : ceux du départ, plus ceux de chaque jour, premier compris (12, 15... 30).
   À partir du GvG 6, tous sont donnés dès le premier jour. */
export function ticketsReceived(gvg, now) {
    if (gvg.num >= ALL_TICKETS_FROM) return gvg.maxTickets;
    const day = Math.min(DAYS, Math.max(1, gvgDay(gvg, now)));
    return Math.min(gvg.maxTickets, gvg.startTickets + gvg.dailyTickets * day);
}

export const encodeAttack = ({ boss, round, tickets, role, time }) => [boss, round, tickets, role, time].join("|");

export function decodeAttack(text) {
    const match = /^(\d{1,2})\|(\d{1,2})\|(\d{1,2})\|([as])\|(\d{1,11})$/.exec(text);
    if (!match) return null;
    const [boss, round, tickets, , time] = match.slice(1).map(Number);
    if (boss < 1 || boss > BOSS_COUNT || round < 1 || tickets > MAX_ATTACK_TICKETS) return null;
    return { boss, round, tickets, role: match[4], time };
}

/* [{ id, boss, round, tickets, role, time }], la plus récente d'abord */
export const listAttacks = entry => Object.entries(entry?.attacks || {})
    .map(([id, text]) => ({ id, ...decodeAttack(text) })).filter(attack => attack.boss)
    .sort((a, b) => b.time - a.time);

export const ticketsUsed = entry => listAttacks(entry).reduce((sum, attack) => sum + attack.tickets, 0);

/* Tickets réels. Tous les circuits comptent, y compris au-delà du dernier donné par le jeu.
   cells : Map "boss-circuit" -> { tickets, a: Map uid -> tickets, s: idem } */
export function totals(entries) {
    const cells = new Map(), byBoss = {}, byRound = {};
    let all = 0;
    for (const [uid, entry] of entries) {
        for (const { boss, round, tickets, role } of listAttacks(entry)) {
            const key = cellKey(boss, round);
            if (!cells.has(key)) cells.set(key, { tickets: 0, a: new Map(), s: new Map() });
            const cell = cells.get(key);
            cell.tickets += tickets;
            cell[role].set(uid, (cell[role].get(uid) || 0) + tickets);
            byBoss[boss] = (byBoss[boss] || 0) + tickets;
            byRound[round] = (byRound[round] || 0) + tickets;
            all += tickets;
        }
    }
    return { cells, byBoss, byRound, all };
}

/* Dernier circuit à afficher : ceux du jeu, et au moins un de plus que le plus loin déjà utilisé */
export function lastRound(gvg, keys) {
    const known = gvg.bosses[0]?.rounds.length || DEFAULT_ROUNDS;
    const used = Math.max(0, ...[...keys].map(key => Number(key.split("-")[1]) || 0));
    return Math.min(MAX_ROUND, used >= known ? used + 1 : known);
}

/* Malus, PV et faiblesses d'un circuit, ou null si le jeu ne les donne pas encore */
export function roundInfo(gvg, boss, round) {
    const data = gvg.bosses[boss - 1];
    if (!data) return null;
    const last = data.rounds.length;
    const [rules, center, sides, centerWeak, sideWeak] = data.rounds[Math.min(round, last) - 1];
    return {
        rules: round > last ? data.loop[(round - last) % data.loop.length] : rules,
        center, sides, weak: [...new Set([centerWeak, sideWeak])],
        points: gvg.points[Math.min(round, gvg.points.length) - 1] || 0,
    };
}

/* Case du plan, sans doublon ni valeur inattendue */
export const planCell = (plan, key) => ({ a: plan?.[key]?.a || [], s: plan?.[key]?.s || [], t: plan?.[key]?.t || 0 });
