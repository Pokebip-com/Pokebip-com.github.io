/*
 * Onglets « Tickets », « Plan » et « Dispos » de la page « Mon Arène ».
 * ctx (fourni par app.mjs) : gid, user, members, can(droit), memberName(uid), sortedMembers(), render(partie).
 */
import * as store from "./store.mjs";
import { t, h, button, select, field, run, openDialog, confirmDialog } from "./ui.mjs";
import {
    DAYS, SLOTS, BOSS_COUNT, MAX_ROUND, MAX_ATTACK_TICKETS, cellKey, slotKey, gvgList, currentGvg, withStart, gvgDay,
    ticketsReceived, encodeAttack, listAttacks, ticketsUsed, totals, lastRound, roundInfo, planCell,
} from "./gvg.mjs";

const DATE_DELAY_MS = 400;

const nowSeconds = () => Date.now() / 1000;
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const sum = values => values.reduce((a, b) => a + b, 0);

export function createGvgTabs(ctx) {
    let num = null, stop = () => {};
    let plan = null, entries = null, failed = false;
    let bossTab = 1, extraRounds = 0;

    const list = gvgList(jData.slim.guildGvg.gvgs);
    const gvg = () => withStart(list.find(item => item.num === num), plan?.start);

    /* ---------- Suivi ---------- */

    function watch(nextNum) {
        stop();
        num = nextNum;
        plan = entries = null;
        failed = false;
        extraRounds = 0;
        const watched = { active: true };
        const update = action => value => {
            if (!watched.active) return;
            action(value);
            ctx.render();
        };
        const stopWatching = store.watchGvg(ctx.gid, num, {
            onPlan: update(data => { plan = data; }),
            onEntries: update(data => { entries = data; }),
            onError: update(error => { console.error(error); failed = true; }),
        });
        stop = () => { watched.active = false; stopWatching(); };
    }

    const open = () => watch(currentGvg(list, nowSeconds()).num);
    function close() {
        stop();
        stop = () => {};
        num = plan = entries = null;
    }

    /* ---------- Textes ---------- */

    function bossName(boss) {
        const data = gvg().bosses[boss - 1];
        if (!data) return t("boss_number", { number: boss });
        const { trainerName } = jData.lsd;
        return (trainerName[data.name[1]] || trainerName[data.name[0]] || t("boss_number", { number: boss })).replace(/\s+/g, " ");
    }
    const typeIcon = type => h("img", {
        class: "g-boss-type", src: `./data/icons/types/${type}.png`, width: 22, height: 22,
        alt: jData.lsd.motifTypeName[type], title: jData.lsd.motifTypeName[type],
    });
    const number = value => value.toLocaleString(locale);
    const cellName = (boss, round) => `${bossName(boss)} · ${t("round_number", { number: round })}`;
    // Une personne partie n'est plus dans la liste, mais ses tickets ont bien été utilisés
    const name = uid => ctx.members.has(uid) ? ctx.memberName(uid) : t("former_member");
    const dayLabel = day => {
        const { start } = gvg();
        return start === null ? t("day_number", { number: day })
            : new Date((start + (day - 1) * 86400) * 1000).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "numeric" });
    };
    const remaining = uid => ticketsReceived(gvg(), nowSeconds()) - ticketsUsed(entries.get(uid));
    const freeCount = uid => range(1, DAYS).flatMap(day => SLOTS.map((_, slot) => slotKey(day, slot)))
        .filter(key => entries.get(uid)?.avail?.[key]).length;

    /* Dispos en une ligne : les créneaux du jour pendant le GvG, sinon le total de la semaine */
    function availText(uid) {
        const day = gvgDay(gvg(), nowSeconds());
        if (day < 1 || day > DAYS) return t("slots_count", { count: freeCount(uid) });
        const slots = SLOTS.filter((_, slot) => entries.get(uid)?.avail?.[slotKey(day, slot)]);
        return `${t("today")} : ${slots.join(", ") || "–"}`;
    }

    const bossOptions = () => range(1, BOSS_COUNT).map(boss => [boss, bossName(boss)]);
    const usedKeys = () => [...Object.keys(plan.plan || {}), ...Object.keys(plan.done || {}), ...totals(entries).cells.keys()];
    const roundOptions = () => range(1, Math.min(MAX_ROUND, lastRound(gvg(), usedKeys()) + 10)).map(round => [round, String(round)]);
    const isDone = key => Boolean(plan.done?.[key]);

    /* Champ date. Le navigateur signale un changement à chaque chiffre tapé (« 2 » donne déjà l'an 0002) :
       une date tapée n'est enregistrée qu'en quittant le champ ou avec Entrée, une date choisie dans le calendrier aussitôt.
       data-editing empêche la page de redessiner le champ pendant la saisie (voir renderGuild). */
    function dateInput(value, save) {
        let typing = false, timer = null;
        const finish = () => {
            clearTimeout(timer);
            typing = false;
            delete input.dataset.editing;
            // une date incomplète ou hors limites n'est pas enregistrée
            if (input.value !== value && input.validity.valid) {
                value = input.value;
                save(value).catch(error => { console.error(error); showToast(t("save_error"), "error"); });
            }
            ctx.render();
        };
        const later = delay => { clearTimeout(timer); timer = setTimeout(finish, delay); };
        const input = h("input", {
            type: "date", value, min: "2020-01-01", max: "2099-12-31", "data-key": "gvg-start",
            onkeydown: event => {
                if (event.key === "Enter") return finish();
                if (event.key === "Tab") return;
                clearTimeout(timer);
                typing = true;
                input.dataset.editing = "";
            },
            onchange: () => {
                input.dataset.editing = "";
                if (!typing) later(DATE_DELAY_MS);
            },
            // un court délai laisse le clic qui fait quitter le champ atteindre son bouton
            onblur: () => { if ("editing" in input.dataset) later(DATE_DELAY_MS); },
        });
        return input;
    }

    /* ---------- Cadre commun ---------- */

    function frame(content) {
        const current = gvg(), day = gvgDay(current, nowSeconds());
        const date = seconds => new Date(seconds * 1000).toLocaleDateString(locale);
        const status = current.start === null ? t("gvg_no_date")
            : `${date(current.start)} – ${date(current.end)}${day >= 1 && day <= DAYS ? ` · ${t("day_number", { number: day })}` : ""}`;
        const gid = ctx.gid, gvgNum = num; // la date tapée va au GvG affiché à ce moment-là, même si on en change aussitôt
        const startInput = !current.known && ctx.can("plan") && plan && dateInput(plan.start || "", start => store.saveStart(gid, gvgNum, start));
        return h("section", {},
            h("div", { class: "g-panel g-toolbar" },
                field("GvG", select(list.map(item => [item.num, `GvG ${item.num}`]).reverse(), num, value => { watch(Number(value)); ctx.render(); })),
                h("p", { class: "g-gvg-status" }, status),
                startInput && field(t("gvg_start"), startInput)),
            !current.known && h("p", { class: "g-note" }, t("gvg_unknown")),
            failed ? h("p", { class: "g-error", role: "alert" }, t("gvg_error"))
                : plan && entries ? content() : h("p", { class: "g-lead" }, t("loading")));
    }

    /* ---------- Tickets ---------- */

    function openAttack(uid, attack = null, preset = {}) {
        const values = { boss: bossTab, round: 1, tickets: 1, role: "a", ...preset, ...attack };
        const target = { uid };
        const gid = ctx.gid, gvgNum = num;
        openDialog(t(attack ? "attack_edit" : "attack_add"), close => [
            !attack && ctx.can("tickets") && field(t("member"),
                select(ctx.sortedMembers().map(id => [id, ctx.memberName(id)]), uid, value => { target.uid = value; })),
            field(t("boss"), select(bossOptions(), values.boss, value => { values.boss = Number(value); })),
            field(t("round"), select(roundOptions(), values.round, value => { values.round = Number(value); })),
            field(t("role"), select([["a", t("attacker")], ["s", t("supporter")]], values.role, value => { values.role = value; })),
            field(t("tickets_used"), h("input", {
                type: "number", min: 0, max: MAX_ATTACK_TICKETS, value: values.tickets,
                oninput: event => { values.tickets = Math.min(MAX_ATTACK_TICKETS, Math.max(0, Math.trunc(Number(event.target.value)) || 0)); },
            })),
            h("div", { class: "g-actions" },
                button(t("cancel"), close),
                button(t("save"), event => run(event, async () => {
                    const text = encodeAttack({ ...values, time: attack?.time ?? Math.floor(nowSeconds()) });
                    await store.saveAttack(gid, gvgNum, target.uid, attack?.id ?? store.newAttackId(), text);
                    close();
                }), "g-primary")),
        ].filter(Boolean));
    }

    const canEditTickets = uid => ctx.members.has(uid) && (uid === ctx.user.uid || ctx.can("tickets"));

    function attackList(uid, onchange = () => {}) {
        const attacks = listAttacks(entries.get(uid));
        if (attacks.length === 0) return h("p", { class: "g-note" }, t("no_attack"));
        const gid = ctx.gid, gvgNum = num;
        return h("ul", { class: "g-attacks" }, attacks.map(attack => h("li", {},
            h("span", {}, h("strong", {}, cellName(attack.boss, attack.round)), " · ",
                t(attack.role === "a" ? "attacker" : "supporter"), " · ", t("tickets_count", { count: attack.tickets }),
                h("small", {}, new Date(attack.time * 1000).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" }))),
            canEditTickets(uid) && h("span", { class: "g-member-actions" },
                button(t("edit"), () => { onchange(); openAttack(uid, attack); }),
                button(t("remove"), () => { onchange(); confirmDialog(t("attack_remove_confirm"), () => store.saveAttack(gid, gvgNum, uid, attack.id, null)); }, "g-danger")))));
    }

    function openCell(boss, round) {
        const key = cellKey(boss, round), gid = ctx.gid, gvgNum = num;
        const cell = totals(entries).cells.get(key), planned = planCell(plan.plan, key);
        const people = role => [...(cell?.[role] || [])].map(([uid, tickets]) => `${name(uid)} (${tickets})`).join(", ") || "–";
        openDialog(cellName(boss, round), close => [
            h("p", {}, h("strong", {}, `${t("real")} : `), t("tickets_count", { count: cell?.tickets || 0 }),
                h("br"), `${t("attackers")} : ${people("a")}`, h("br"), `${t("supporters")} : ${people("s")}`),
            h("p", {}, h("strong", {}, `${t("planned")} : `), t("tickets_count", { count: planned.t }),
                h("br"), `${t("attackers")} : ${planned.a.map(name).join(", ") || "–"}`, h("br"), `${t("supporters")} : ${planned.s.map(name).join(", ") || "–"}`),
            h("label", { class: "g-check" }, h("input", {
                type: "checkbox", checked: isDone(key), disabled: !ctx.can("tickets"),
                onchange: event => run(event, () => store.saveDone(gid, gvgNum, key, event.target.checked)),
            }), t("round_done")),
            h("div", { class: "g-actions" },
                button(t("close"), close),
                button(t("attack_add"), () => { close(); openAttack(ctx.user.uid, null, { boss, round }); }, "g-primary")),
        ]);
    }

    function ticketsContent() {
        const me = ctx.user.uid, real = totals(entries);
        const uids = [...ctx.sortedMembers(), ...[...entries.keys()].filter(uid => !ctx.members.has(uid) && ticketsUsed(entries.get(uid)) > 0)];
        const rounds = range(1, lastRound(gvg(), usedKeys()));
        const bosses = range(1, BOSS_COUNT);

        return h("div", {},
            h("div", { class: "g-panel" },
                h("div", { class: "g-toolbar" },
                    h("h3", {}, t("my_tickets")),
                    button(t("attack_add"), () => openAttack(me), "g-primary", { "data-key": "attack-add" })),
                h("p", { class: remaining(me) < 0 ? "g-error" : "g-big" }, t("tickets_left", { count: remaining(me), total: ticketsReceived(gvg(), nowSeconds()) })),
                attackList(me)),
            h("div", { class: "g-panel" },
                h("h3", {}, t("tickets_members")),
                h("div", { class: "g-table" }, h("table", { class: "bipcode" },
                    h("thead", {}, h("tr", {}, [t("member"), t("tickets_left_short"), t("tickets_used"), t("availability")].map(label => h("th", {}, label)))),
                    h("tbody", {}, uids.map(uid => h("tr", {},
                        h("th", { scope: "row" }, h("button", {
                            type: "button", class: "g-member-link", "data-key": `tickets-${uid}`,
                            onclick: () => openDialog(name(uid), close => attackList(uid, close)),
                        }, name(uid))),
                        h("td", { class: remaining(uid) < 0 ? "g-over" : "" }, ctx.members.has(uid) ? String(remaining(uid)) : "–"),
                        h("td", {}, String(ticketsUsed(entries.get(uid)))),
                        h("td", {}, availText(uid)))))))),
            h("div", { class: "g-panel" },
                h("h3", {}, t("tickets_bosses")),
                h("p", { class: "g-note" }, t("tickets_bosses_help")),
                h("div", { class: "g-table" }, h("table", { class: "bipcode g-matrix" },
                    h("thead", {}, h("tr", {}, h("th", {}, t("round")),
                        bosses.map(boss => h("th", {}, bossName(boss))), h("th", {}, t("total")))),
                    h("tbody", {}, rounds.map(round => h("tr", {},
                        h("th", { scope: "row" }, String(round)),
                        bosses.map(boss => {
                            const key = cellKey(boss, round), used = real.cells.get(key)?.tickets || 0, planned = planCell(plan.plan, key).t;
                            const text = `${isDone(key) ? "✓ " : ""}${used || planned ? used : "·"}${planned ? ` / ${planned}` : ""}`;
                            return h("td", { class: isDone(key) ? "g-done" : "" }, h("button", {
                                type: "button", class: "g-cell", "data-key": `cell-${key}`, "aria-label": `${cellName(boss, round)} : ${text}`,
                                onclick: () => openCell(boss, round),
                            }, text));
                        }),
                        h("td", {}, String(real.byRound[round] || 0))))),
                    h("tfoot", {}, h("tr", {}, h("th", { scope: "row" }, t("total")),
                        bosses.map(boss => h("td", {}, String(real.byBoss[boss] || 0))), h("td", {}, h("strong", {}, String(real.all)))))))));
    }

    /* ---------- Plan ---------- */

    function ruleChips(rules) {
        const { championBattleTheme: names, championBattleRule: descriptions } = jData.lsd;
        return rules.map(rule => {
            const [nameKey, descriptionKey] = jData.slim.guildGvg.rules[rule];
            const description = (descriptions[descriptionKey] || "").replace(/\s+/g, " ");
            return h("span", { class: "g-badge g-rule", title: description }, (names[nameKey] || description).replace(/\s+/g, " "));
        });
    }

    function openPlanCell(boss, round) {
        const key = cellKey(boss, round), gid = ctx.gid, gvgNum = num;
        const cell = planCell(plan.plan, key);
        const roles = new Map([...cell.a.map(uid => [uid, "a"]), ...cell.s.map(uid => [uid, "s"])].filter(([uid]) => ctx.members.has(uid)));
        let tickets = cell.t;
        openDialog(cellName(boss, round), close => [
            field(t("tickets_planned"), h("input", {
                type: "number", min: 0, max: 999, value: tickets,
                oninput: event => { tickets = Math.min(999, Math.max(0, Math.trunc(Number(event.target.value)) || 0)); },
            })),
            h("ul", { class: "g-plan-members" }, ctx.sortedMembers().map(uid => h("li", {},
                h("span", {}, ctx.memberName(uid), h("small", {}, `${t("tickets_left_short")} : ${remaining(uid)} · ${availText(uid)}`)),
                select([["", "–"], ["a", t("attacker")], ["s", t("supporter")]], roles.get(uid) || "",
                    value => { value ? roles.set(uid, value) : roles.delete(uid); }, { "aria-label": ctx.memberName(uid) })))),
            h("div", { class: "g-actions" },
                button(t("cancel"), close),
                button(t("save"), event => run(event, async () => {
                    const pick = role => [...roles].filter(([, value]) => value === role).map(([uid]) => uid);
                    const next = { a: pick("a"), s: pick("s"), t: tickets };
                    await store.savePlanCell(gid, gvgNum, key, roles.size || tickets ? next : null);
                    close();
                }), "g-primary")),
        ]);
    }

    function planContent() {
        const real = totals(entries), current = gvg(), editable = ctx.can("plan");
        const last = Math.min(MAX_ROUND, lastRound(current, usedKeys()) + extraRounds);
        const people = uids => uids.map(name).join(", ") || "–";
        const plannedOf = boss => sum(Object.keys(plan.plan || {}).filter(key => key.startsWith(`${boss}-`)).map(key => planCell(plan.plan, key).t));

        return h("div", {},
            h("div", { class: "g-choices g-bosses" }, range(1, BOSS_COUNT).map(boss => {
                const data = current.bosses[boss - 1];
                return h("button", {
                    type: "button", class: "g-choice", "aria-pressed": String(boss === bossTab), "data-key": `boss-${boss}`,
                    onclick: () => { bossTab = boss; ctx.render(); },
                }, data && typeIcon(data.type), ` ${bossName(boss)}`, h("small", {}, `${real.byBoss[boss] || 0} / ${plannedOf(boss)}`));
            })),
            !editable && h("p", { class: "g-note" }, t("plan_read_only")),
            h("ul", { class: "g-rounds" }, range(1, last).map(round => {
                const key = cellKey(bossTab, round), info = roundInfo(current, bossTab, round);
                const planned = planCell(plan.plan, key), used = real.cells.get(key)?.tickets || 0, gap = used - planned.t;
                return h("li", { class: `g-panel g-round${isDone(key) ? " g-done" : ""}` },
                    h("div", { class: "g-round-head" },
                        h("strong", {}, `${isDone(key) ? "✓ " : ""}${t("round_number", { number: round })}`),
                        info && h("small", {}, t("points", { count: number(info.points) }))),
                    info && h("div", {},
                        h("p", {}, h("span", {}, `${t("weakness")} : `), info.weak.map(typeIcon)),
                        h("p", {}, t("hp", { center: number(info.center), sides: number(info.sides) })),
                        h("p", { class: "g-rules" }, info.rules.length ? ruleChips(info.rules) : h("small", {}, t("no_rule")))),
                    h("div", {},
                        h("p", {}, h("b", {}, `${t("attackers")} : `), people(planned.a)),
                        h("p", {}, h("b", {}, `${t("supporters")} : `), people(planned.s))),
                    h("div", {},
                        h("p", {}, `${t("planned")} : ${planned.t} · ${t("real")} : ${used}`),
                        (planned.t > 0 || used > 0) && h("p", { class: gap > 0 ? "g-over" : "" }, `${t("gap")} : ${gap > 0 ? "+" : ""}${gap}`)),
                    editable && button(t("edit"), () => openPlanCell(bossTab, round), "", { "data-key": `plan-${key}`, "aria-label": `${t("edit")} : ${cellName(bossTab, round)}` }));
            })),
            last < MAX_ROUND && h("div", { class: "g-actions" }, button(t("more_rounds"), () => { extraRounds += 5; ctx.render(); })));
    }

    /* Depuis la recherche : ajoute un membre à une case du plan */
    function openPlace(uid) {
        const gid = ctx.gid, gvgNum = num;
        let boss = bossTab, round = 1, role = "a";
        openDialog(t("place_title", { name: ctx.memberName(uid) }), close => [
            h("p", { class: "g-note" }, `GvG ${num} · ${t("tickets_left_short")} : ${remaining(uid)} · ${availText(uid)}`),
            field(t("boss"), select(bossOptions(), boss, value => { boss = Number(value); })),
            field(t("round"), select(roundOptions(), round, value => { round = Number(value); })),
            field(t("role"), select([["a", t("attacker")], ["s", t("supporter")]], role, value => { role = value; })),
            h("div", { class: "g-actions" },
                button(t("cancel"), close),
                button(t("place"), event => run(event, async () => {
                    await store.placeInPlan(gid, gvgNum, cellKey(boss, round), role, uid);
                    showToast(t("placed", { name: ctx.memberName(uid), cell: cellName(boss, round) }));
                    close();
                }), "g-primary")),
        ]);
    }

    /* ---------- Dispos ---------- */

    function openNote() {
        const gid = ctx.gid, gvgNum = num;
        const input = h("textarea", { rows: 4, maxlength: 300, "aria-label": t("note") }, entries.get(ctx.user.uid)?.note || "");
        openDialog(t("note"), close => [input, h("div", { class: "g-actions" }, button(t("cancel"), close),
            button(t("save"), event => run(event, async () => {
                await store.saveNote(gid, gvgNum, input.value.trim());
                close();
            }), "g-primary"))]);
    }

    function availContent() {
        const me = ctx.user.uid, mine = entries.get(me), days = range(1, DAYS);
        const headers = () => days.map(day => h("th", {}, dayLabel(day)));
        const isFree = (uid, day, slot) => Boolean(entries.get(uid)?.avail?.[slotKey(day, slot)]);
        const members = ctx.sortedMembers();

        return h("div", {},
            h("div", { class: "g-panel" },
                h("h3", {}, t("my_availability")),
                h("p", { class: "g-note" }, t("availability_help")),
                h("div", { class: "g-table" }, h("table", { class: "bipcode g-matrix" },
                    h("thead", {}, h("tr", {}, h("th", {}, t("hours")), headers())),
                    h("tbody", {}, SLOTS.map((label, slot) => h("tr", {}, h("th", { scope: "row" }, `${label} h`),
                        days.map(day => {
                            const free = isFree(me, day, slot), key = slotKey(day, slot);
                            return h("td", { class: free ? "g-done" : "" }, h("button", {
                                type: "button", class: "g-cell", "aria-pressed": String(free), "aria-label": `${dayLabel(day)}, ${label} h`, "data-key": `free-${key}`,
                                onclick: () => store.saveAvail(ctx.gid, num, key, !free).catch(error => { console.error(error); showToast(t("save_error"), "error"); }),
                            }, free ? "✓" : "·"));
                        })))))),
                h("p", { class: "g-user-note" }, mine?.note || ""),
                button(t(mine?.note ? "note_edit" : "note_add"), openNote, "", { "data-key": "note" })),
            h("div", { class: "g-panel" },
                h("h3", {}, t("availability_all")),
                h("div", { class: "g-table" }, h("table", { class: "bipcode g-matrix" },
                    h("thead", {}, h("tr", {}, h("th", {}, t("member")), headers(), h("th", {}, t("note")))),
                    h("tbody", {},
                        members.map(uid => h("tr", {}, h("th", { scope: "row" }, ctx.memberName(uid)),
                            days.map(day => {
                                const free = SLOTS.filter((_, slot) => isFree(uid, day, slot));
                                return h("td", { class: free.length ? "g-done" : "" }, free.length === SLOTS.length ? t("all_day") : free.map(label => h("span", { class: "g-slot" }, label)));
                            }),
                            h("td", { class: "g-user-note" }, entries.get(uid)?.note || ""))),
                        SLOTS.map((label, slot) => h("tr", {}, h("th", { scope: "row" }, `${t("total")} ${label} h`),
                            days.map(day => h("td", {}, String(members.filter(uid => isFree(uid, day, slot)).length))), h("td", {}))))))));
    }

    return {
        open, close, openPlace, availText, remaining,
        ready: () => Boolean(plan && entries && !failed),
        tickets: () => frame(ticketsContent),
        plan: () => frame(planContent),
        avail: () => frame(availContent),
    };
}
