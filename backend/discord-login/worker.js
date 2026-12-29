/*
 * Connexion Discord pour la page « Mon Arène » (Cloudflare Worker).
 *
 *   GET /login?return=<url de la page>&nonce=<valeur aléatoire>
 *       Envoie la personne sur Discord.
 *   GET /callback?code=...&state=...
 *       Retour de Discord : vérifie le compte, crée un jeton Firebase et renvoie sur la page.
 *
 * Le Worker ne stocke rien et ne demande à Discord que l'identité (scope "identify", pas l'e-mail).
 *
 * Variables (Settings > Variables and Secrets) :
 *   DISCORD_CLIENT_ID         texte
 *   DISCORD_CLIENT_SECRET     secret
 *   FIREBASE_SERVICE_ACCOUNT  secret : contenu complet du fichier JSON du compte de service
 *   ALLOWED_RETURN_URLS       texte : pages autorisées, séparées par des virgules
 */
const COOKIE = "__Host-guild-login";
const COOKIE_MAX_AGE = 600; // 10 minutes pour se connecter sur Discord
const TOKEN_AUDIENCE = "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit";

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        if (request.method !== "GET") return text("Method not allowed", 405);
        if (url.pathname === "/login") return login(url, env);
        if (url.pathname === "/callback") return callback(request, url, env);
        return text("Not found", 404);
    },
};

function login(url, env) {
    const returnUrl = url.searchParams.get("return") || "";
    const nonce = url.searchParams.get("nonce") || "";
    const allowed = (env.ALLOWED_RETURN_URLS || "").split(",").map(u => u.trim()).filter(Boolean);
    if (!allowed.includes(returnUrl)) return text("Return URL not allowed", 400);
    if (!/^[\w-]{16,100}$/.test(nonce)) return text("Invalid nonce", 400);

    const state = base64Url(crypto.getRandomValues(new Uint8Array(24)));
    const discord = new URL("https://discord.com/oauth2/authorize");
    discord.search = new URLSearchParams({
        client_id: env.DISCORD_CLIENT_ID,
        response_type: "code",
        redirect_uri: `${url.origin}/callback`,
        scope: "identify",
        state,
        prompt: "none", // pas de nouvelle autorisation si elle a déjà été donnée
    });

    const saved = base64Url(new TextEncoder().encode(JSON.stringify({ state, nonce, returnUrl })));
    return redirect(discord, `${COOKIE}=${saved}; Path=/; Max-Age=${COOKIE_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`);
}

async function callback(request, url, env) {
    const saved = readCookie(request);
    // Le cookie prouve que c'est bien ce navigateur qui a commencé la connexion
    if (!saved || url.searchParams.get("state") !== saved.state) {
        return text("Login expired or invalid. Please go back to the website and try again.", 400);
    }
    const clear = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
    const back = params => redirect(`${saved.returnUrl}#${new URLSearchParams({ nonce: saved.nonce, ...params })}`, clear);

    const code = url.searchParams.get("code");
    if (!code) return back({ login_error: "cancelled" });

    try {
        const user = await getDiscordUser(code, `${url.origin}/callback`, env);
        const token = await createFirebaseToken(user, JSON.parse(env.FIREBASE_SERVICE_ACCOUNT));
        return back({ token });
    } catch (error) {
        console.error(error.message); // visible dans les logs du Worker, jamais sur la page
        return back({ login_error: "failed" });
    }
}

async function getDiscordUser(code, redirectUri, env) {
    const tokenResponse = await fetch("https://discord.com/api/v10/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            client_id: env.DISCORD_CLIENT_ID,
            client_secret: env.DISCORD_CLIENT_SECRET,
            grant_type: "authorization_code",
            code,
            redirect_uri: redirectUri,
        }),
    });
    if (!tokenResponse.ok) throw new Error(`Discord token: HTTP ${tokenResponse.status}`);
    const { access_token } = await tokenResponse.json();

    const userResponse = await fetch("https://discord.com/api/v10/users/@me", {
        headers: { Authorization: `Bearer ${access_token}` },
    });
    if (!userResponse.ok) throw new Error(`Discord user: HTTP ${userResponse.status}`);
    const user = await userResponse.json();
    if (!/^\d{5,25}$/.test(user.id)) throw new Error("Discord user: unexpected id");
    return user;
}

// Jeton personnalisé Firebase : https://firebase.google.com/docs/auth/admin/create-custom-tokens
async function createFirebaseToken(user, account) {
    const now = Math.floor(Date.now() / 1000);
    const header = { alg: "RS256", typ: "JWT" };
    const payload = {
        iss: account.client_email,
        sub: account.client_email,
        aud: TOKEN_AUDIENCE,
        iat: now,
        exp: now + 300, // la page l'utilise tout de suite
        uid: `discord:${user.id}`,
        claims: {
            discord_name: String(user.global_name || user.username || "").slice(0, 40),
            discord_avatar: /^\w{1,64}$/.test(user.avatar || "") ? user.avatar : "",
        },
    };

    const encode = value => base64Url(new TextEncoder().encode(JSON.stringify(value)));
    const unsigned = `${encode(header)}.${encode(payload)}`;
    const der = Uint8Array.from(
        atob(account.private_key.replace(/-----[^-]+-----/g, "").replace(/\s/g, "")),
        c => c.charCodeAt(0)
    );
    const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
    const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
    return `${unsigned}.${base64Url(new Uint8Array(signature))}`;
}

function readCookie(request) {
    const cookies = (request.headers.get("Cookie") || "").split(";").map(c => c.trim());
    const cookie = cookies.find(c => c.startsWith(`${COOKIE}=`));
    if (!cookie) return null;
    try {
        const raw = atob(cookie.slice(COOKIE.length + 1).replace(/-/g, "+").replace(/_/g, "/"));
        return JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, c => c.charCodeAt(0))));
    } catch {
        return null;
    }
}

function base64Url(bytes) {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function redirect(location, cookie) {
    return new Response(null, {
        status: 302,
        headers: {
            Location: String(location),
            "Set-Cookie": cookie,
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
        },
    });
}

function text(message, status) {
    return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
