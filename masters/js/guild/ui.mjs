/*
 * Outils communs aux onglets de la page « Mon Arène ».
 * Utilise header.js et utils.js (jData, showToast, removeAccents).
 */
export function t(key, values = {}) {
    let text = jData.locale.guild[key] ?? key;
    for (const [name, value] of Object.entries(values)) text = text.replaceAll(`{${name}}`, () => value);
    return text;
}

/* h("div", { class: "x", onclick: f }, "texte", enfant) : le texte n'est jamais interprété comme du HTML */
export function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(props)) {
        if (value === undefined || value === null || value === false) continue;
        if (name.startsWith("on")) el.addEventListener(name.slice(2), value);
        else if (name === "value" || name === "checked") el[name] = value;
        else el.setAttribute(name, value === true ? "" : value);
    }
    el.append(...children.flat().filter(child => child !== null && child !== undefined && child !== false));
    return el;
}

export const button = (label, onclick, className = "", props = {}) =>
    h("button", { type: "button", class: `g-btn ${className}`, onclick, ...props }, label);

export const select = (options, value, onchange, props = {}) =>
    h("select", { onchange: event => onchange(event.target.value), ...props },
        options.map(([optionValue, label]) => h("option", { value: optionValue, selected: String(optionValue) === String(value) }, label)));

export const field = (label, control, className = "") => h("label", { class: `g-field ${className}` }, h("span", {}, label), control);

export const normalize = text => removeAccents(text).toLowerCase();

export const localGet = key => { try { return localStorage.getItem(key); } catch { return null; } };
export const localSet = (key, value) => {
    try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch { /* sans importance */ }
};

/* Lance une action asynchrone en bloquant son bouton, et affiche une erreur si elle échoue */
export async function run(event, action, errorKey = "error") {
    const target = event?.currentTarget;
    if (target) target.disabled = true;
    try {
        await action();
    } catch (error) {
        console.error(error);
        showToast(t(errorKey), "error");
    } finally {
        if (target) target.disabled = false;
    }
}

export async function copy(text) {
    try {
        await navigator.clipboard.writeText(text);
        showToast(t("copied"));
    } catch { /* presse-papiers refusé : le texte reste sélectionnable */ }
}

/* Fenêtre. build(close) renvoie le contenu. */
export function openDialog(title, build) {
    const dialog = h("dialog", { class: "g-dialog", "aria-label": title });
    const close = () => dialog.close();
    dialog.append(
        h("header", {}, h("h2", {}, title), h("button", { type: "button", class: "g-close", "aria-label": t("close"), onclick: close }, "×")),
        h("div", { class: "g-dialog-body" }, build(close)),
    );
    dialog.addEventListener("close", () => dialog.remove());
    dialog.addEventListener("click", event => { if (event.target === dialog) close(); });
    document.body.append(dialog);
    dialog.showModal();
    return dialog;
}

export function confirmDialog(message, action, danger = true) {
    openDialog(t("confirm"), close => [
        h("p", {}, message),
        h("div", { class: "g-actions" },
            button(t("cancel"), close),
            button(t("confirm"), event => run(event, async () => {
                await action();
                close();
            }), danger ? "g-danger" : "g-primary")),
    ]);
}
