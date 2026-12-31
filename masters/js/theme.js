/**
 * Light or dark theme. Loaded in <head> without "defer": the theme is set before the page is displayed.
 * It follows the device until the button of the menu is used, then the choice is kept for all the pages.
 */
const siteTheme = (() => {
    const STORAGE_KEY = "theme";
    const darkDevice = window.matchMedia("(prefers-color-scheme: dark)");
    let choice = null;

    const readChoice = () => {
        try {
            choice = localStorage.getItem(STORAGE_KEY);
        } catch (e) { /* no storage: the choice is only kept on this page */ }
    };

    const isDark = () => choice ? choice === "dark" : darkDevice.matches;

    const apply = () => {
        document.documentElement.dataset.theme = isDark() ? "dark" : "light";
    };

    const toggle = () => {
        choice = isDark() ? "light" : "dark";

        try {
            localStorage.setItem(STORAGE_KEY, choice);
        } catch (e) { /* no storage */ }

        apply();
    };

    readChoice();
    apply();

    darkDevice.addEventListener("change", apply);

    // Choice made in another tab, or before coming back with the "previous" button
    window.addEventListener("storage", () => { readChoice(); apply(); });
    window.addEventListener("pageshow", event => { if (event.persisted) { readChoice(); apply(); } });

    return { toggle };
})();
