// Local integration preview. This server is never imported by the site or the Worker.
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { randomUUID, createHash } from "node:crypto";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { migrate, seedCatalog } from "../worker/local-data.mjs";

const host = "127.0.0.1";
const port = 4184;
const origin = "http://" + host + ":" + port;
const callback = origin + "/api/admin/callback";
const client = randomUUID(), secret = randomUUID();
const grants = new Map(), tokens = new Map();
const bundle = await build({
  entryPoints: ["worker/index.ts"], bundle: true, write: false, format: "esm", platform: "browser",
});
const mf = new Miniflare(convertV4MiniflareOptions({
  host,
  modules: true, script: bundle.outputFiles[0].text, compatibilityDate: "2026-10-01",
  d1Databases: ["DB"], r2Buckets: ["FILES"],
  bindings: {
    ADMIN_ORIGIN: origin, ADMIN_CALLBACK_URL: callback, ADMIN_GITHUB_ID: "12345678",
    GITHUB_CLIENT_ID: client, GITHUB_CLIENT_SECRET: secret,
  },
  // No upstream network. Test the real callback, PKCE, allowlist and session code with two fictional identities.
  async outboundService(request) {
    if (request.url === "https://github.com/login/oauth/access_token") {
      const fields = new URLSearchParams(await request.text());
      const code = fields.get("code");
      const grant = grants.get(code);
      grants.delete(code);
      const proof = createHash("sha256").update(fields.get("code_verifier") || "").digest("base64url");
      if (fields.get("client_secret") !== secret || fields.get("client_id") !== client ||
        fields.get("redirect_uri") !== callback || !grant || grant.challenge !== proof) {
        return new Response(null, { status: 400 });
      }
      const token = randomUUID();
      tokens.set(token, grant.id);
      return Response.json({ access_token: token });
    }
    if (request.url === "https://api.github.com/user") {
      const token = request.headers.get("authorization")?.slice(7);
      const id = tokens.get(token);
      tokens.delete(token);
      return id ? Response.json({ id }) : new Response(null, { status: 401 });
    }
    return new Response(null, { status: 503 });
  },
}));

const db = await mf.getD1Database("DB");
await migrate(db);
if (existsSync("materials/readonly")) await seedCatalog(db, await mf.getR2Bucket("FILES"));

const types = { js: "text/javascript", mjs: "text/javascript", html: "text/html", css: "text/css", woff2: "font/woff2", svg: "image/svg+xml", ico: "image/x-icon", png: "image/png", jpg: "image/jpeg" };
const server = createServer(async (req, res) => {
  const send = (status, body, headers = {}) => {
    res.writeHead(status, { "Cache-Control": "no-store", "X-Frame-Options": "DENY", ...headers });
    res.end(body);
  };
  if (req.headers.host !== host + ":" + port) return send(403);
  const url = new URL(req.url, origin);
  if (url.origin !== origin) return send(403);
  try {
    if (url.pathname === "/__preview/github") {
      const { searchParams: params } = url;
      if (req.method === "GET") {
        return send(200, '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="/favicon.svg"><title>本机身份模拟</title><style>body{margin:0 auto;max-width:480px;padding:18vh 24px;color:#151927;font:16px/1.8 system-ui;background:#f7f9ff}button{font:inherit;cursor:pointer;background:#254eda;color:white;border:0;border-radius:9px;padding:9px 16px;margin:6px 10px 0 0}button+button{background:#e6ebfc;color:#1a2b60}</style><h1>本机身份模拟</h1><p>使用测试身份走完登录流程。此页面不会连接 GitHub 或更改正式站点。</p><form method="post"><button name="role" value="owner">模拟站主登录</button><button name="role" value="other">模拟其他账号</button></form></html>', { "Content-Type": "text/html; charset=utf-8" });
      }
      if (req.headers.origin !== origin || req.method !== "POST") return send(403);
      let body = "";
      for await (const part of req) body += part;
      const code = randomUUID();
      grants.set(code, { id: body === "role=owner" ? 12345678 : 87654321, challenge: params.get("code_challenge") });
      return send(303, null, { Location: callback + "?" + new URLSearchParams({ code, state: params.get("state") }) });
    }
    if (url.pathname.startsWith("/api/")) {
      const body = [];
      for await (const chunk of req) body.push(chunk);
      const response = await mf.dispatchFetch(url.href, {
        method: req.method, headers: req.headers, body: body.length ? Buffer.concat(body) : undefined, redirect: "manual",
      });
      const headers = Object.fromEntries(response.headers);
      if (headers["set-cookie"]) headers["set-cookie"] = response.headers.getSetCookie();
      if (headers.location?.startsWith("https://github.com/login/oauth/authorize?")) {
        headers.location = "/__preview/github" + new URL(headers.location).search;
      }
      if (url.pathname === "/api/admin/usage" && response.ok && req.method === "GET" && existsSync(".tmp/admin-usage.json")) {
        delete headers["content-length"];
        return send(200, readFileSync(".tmp/admin-usage.json"), headers);
      }
      return send(response.status, Buffer.from(await response.arrayBuffer()), headers);
    }
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    if (!/^\/(index\.html|favicon\.(?:svg|ico)|(?:assets|games|score-radar|pdfjs)\/[a-zA-Z0-9_.\/-]+)$/.test(path) || path.includes("..")) return send(404);
    let data = readFileSync("dist" + path);
    if (path === "/index.html") data = data.toString().replace("<body>", '<body data-isolated-preview>');
    return send(200, data, { "Content-Type": types[path.split(".").pop()] || "application/octet-stream" });
  } catch {
    send(500, "Preview request failed");
  }
});
server.listen(port, host, () => console.log("Isolated admin preview " + origin + "/#/admin"));
