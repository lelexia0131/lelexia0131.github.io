export interface AuthEnv {
  DB: D1Database;
  ADMIN_ORIGIN?: string;
  ADMIN_CALLBACK_URL?: string;
  ADMIN_GITHUB_ID?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
}

const sessionSeconds = 8 * 60 * 60;
function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, "0")).join("");
}

async function digest(text: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function readCookie(request: Request, name: string) {
  const item = request.headers.get("Cookie")?.split(";").map(s => s.trim()).find(s => s.startsWith(name + "="));
  return item?.slice(name.length + 1) ?? "";
}

function validOrigin(url: URL) {
  return url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname));
}

// A null result is the only way to continue to a privileged handler.
export async function authorize(request: Request, env: AuthEnv, path: string): Promise<Response | null> {
  const { ADMIN_ORIGIN: site, ADMIN_CALLBACK_URL: callback, ADMIN_GITHUB_ID: owner,
    GITHUB_CLIENT_ID: client, GITHUB_CLIENT_SECRET: secret } = env;
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  const deny = (status = 403) => Response.json({ error: status === 401 ? "登录已失效，请重新登录。" : "无权执行此操作。" }, { status });
  const get = request.method === "GET";
  const session = get && path === "/session";
  if (!site || !callback || !owner || !client || !secret || !/^[1-9]\d+$/.test(owner)
    || !validOrigin(new URL(site)) || !validOrigin(new URL(callback))
    || new URL(callback).pathname !== "/api/admin/callback") {
    if (session) return Response.json({ configured: false, authenticated: false });
    return deny();
  }
  const secure = callback.startsWith("https:");
  const prefix = secure ? "__Host-lelexia-" : "lelexia-local-";
  const cookie = (name: string, value: string, seconds: number) =>
    `${prefix}${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
  const redirect = (location: string, ...cookies: string[]) => {
    const headers = new Headers({ Location: location });
    for (const value of cookies) headers.append("Set-Cookie", value);
    return new Response(null, { status: 302, headers });
  };

  if (origin && origin !== site) return deny();
  if (get && path === "/login") {
    const state = randomToken();
    const verifier = randomToken();
    const params = new URLSearchParams({
      client_id: client, redirect_uri: callback, state,
      code_challenge: await digest(verifier), code_challenge_method: "S256",
    });
    return redirect("https://github.com/login/oauth/authorize?" + params, cookie("oauth", state + "." + verifier, 600));
  }

  if (get && path === "/callback") {
    const [state, verifier] = readCookie(request, prefix + "oauth").split(".");
    const code = url.searchParams.get("code");
    const clear = cookie("oauth", "", 0);
    const fail = () => redirect(site + "/#/admin?login=failed", clear);
    if (!code || code.length > 256 || !state || !verifier || state !== url.searchParams.get("state")) return fail();
    try {
      const exchange = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(10000),
        headers: { Accept: "application/json", "User-Agent": "Lelexia-Blog" },
        body: new URLSearchParams({ client_id: client, client_secret: secret, redirect_uri: callback,
          code, code_verifier: verifier }),
      });
      if (!exchange.ok) return fail();
      const token = (await exchange.json<{ access_token?: string }>()).access_token;
      if (!token) return fail();
      const account = await fetch("https://api.github.com/user", {
        redirect: "manual", signal: AbortSignal.timeout(10000),
        headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + token, "User-Agent": "Lelexia-Blog" },
      });
      if (!account.ok) return fail();
      const user = await account.json<{ id: number }>();
      if (!Number.isSafeInteger(user.id) || String(user.id) !== owner) return fail();

      const id = randomToken();
      await env.DB.batch([
        env.DB.prepare("DELETE FROM admin_sessions WHERE expires <= unixepoch()"),
        env.DB.prepare("INSERT INTO admin_sessions VALUES (?, ?, unixepoch() + ?)")
          .bind(await digest(id), owner, sessionSeconds),
      ]);
      return redirect(site + "/#/admin", clear, cookie("session", id, sessionSeconds));
    } catch { return fail(); }
  }

  if (request.headers.get("X-Admin-Request") !== "1" || (!get && origin !== site)) return deny();
  const value = readCookie(request, prefix + "session");
  const key = value && await digest(value);
  const authenticated = !!key && !!await env.DB.prepare(
    "SELECT 1 FROM admin_sessions WHERE token_hash = ? AND owner_id = ? AND expires > unixepoch()"
  ).bind(key, owner).first();
  if (session) return Response.json({ configured: true, authenticated });
  if (!authenticated) return deny(401);
  if (path === "/logout" && request.method === "POST") {
    await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash = ?").bind(key).run();
    return Response.json({ ok: true }, { headers: { "Set-Cookie": cookie("session", "", 0) } });
  }
  return null;
}
