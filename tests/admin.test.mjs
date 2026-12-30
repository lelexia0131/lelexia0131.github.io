import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { migrate } from "../worker/local-data.mjs";

const site = "https://blog.example.test";
const api = "https://backend.example.test/api/admin";
const headers = { Origin: site, "X-Admin-Request": "1" };

test("only the configured GitHub ID can create or use a session", async t => {
  const bundle = await build({ entryPoints: ["worker/index.ts"], bundle: true, write: false, format: "esm" });
  let challenge;
  let identity = 91;
  const mf = new Miniflare(convertV4MiniflareOptions({
    host: "127.0.0.1", compatibilityDate: "2026-10-01", modules: true,
    script: bundle.outputFiles[0].text, d1Databases: ["DB"], r2Buckets: ["FILES"],
    bindings: {
      ADMIN_ORIGIN: site, ADMIN_CALLBACK_URL: api + "/callback", ADMIN_GITHUB_ID: "99",
      GITHUB_CLIENT_ID: "fixture", GITHUB_CLIENT_SECRET: "fixture-only",
    },
    async outboundService(request) {
      if (request.url === "https://github.com/login/oauth/access_token") {
        const form = new URLSearchParams(await request.text());
        if (form.get("redirect_uri") !== api + "/callback" || form.get("code") !== "example"
          || createHash("sha256").update(form.get("code_verifier")).digest("base64url") !== challenge) {
          return new Response(null, { status: 400 });
        }
        return Response.json({ access_token: "only-for-testing" });
      }
      if (request.url === "https://api.github.com/user" && request.headers.get("Authorization") === "Bearer only-for-testing") {
        return Response.json({ id: identity });
      }
      return new Response(null, { status: 503 });
    },
  }));
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  await migrate(db);
  await migrate(db);
  const call = (path, method = "GET", extra = {}) => mf.dispatchFetch(api + path, {
    method, headers: { ...headers, ...extra }, redirect: "manual",
  });

  for (const [path, method] of [["/usage","GET"],["/dashboard","GET"],["/courses","POST"],
    ["/files","POST"],["/files/x/pdf","GET"],["/files/x","PATCH"],["/files/x","DELETE"],["/content","PUT"]]) {
    assert.equal((await call(path, method, { Cookie: "__Host-lelexia-session=invalid" })).status, 401);
  }
  const login = await call("/login");
  const params = new URL(login.headers.get("location")).searchParams;
  assert.equal(params.get("code_challenge_method"), "S256");
  challenge = params.get("code_challenge");
  const oauth = login.headers.get("set-cookie").split(";")[0];
  const callback = "/callback?code=example&state=" + params.get("state");
  const complete = (path, cookie) => call(path, "GET", { Cookie: cookie });
  for (const [path, cookie] of [[callback, ""], [callback + "x", oauth], [callback, oauth]]) {
    assert.equal((await complete(path, cookie)).headers.get("location"), site + "/#/admin?login=failed");
  }
  identity = 99;
  const success = await complete(callback, oauth);
  const session = success.headers.getSetCookie().find(item => item.startsWith("__Host-lelexia-session="));
  assert.match(session, /Secure/);
  assert.match(session, /HttpOnly/);
  assert.match(session, /SameSite=Lax/);
  const signed = { Cookie: session.split(";")[0] };
  const response = await call("/dashboard","GET",signed);
  assert.equal(response.status,200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"),site);
  assert.equal(response.headers.get("Cache-Control"),"no-store");
  assert.doesNotMatch(await response.text(),/only-for-testing|fixture-only|token_hash/);
  assert.equal((await call("/courses","POST",{...signed,Origin:"https://other.example.test"})).status,403);
  assert.equal((await call("/courses","POST",{...signed,"X-Admin-Request":""})).status,403);
  assert.equal((await call("/logout","POST",signed)).status,200);
  assert.equal((await call("/dashboard","GET",signed)).status,401);
  const again = await complete(callback,oauth);
  const second = again.headers.getSetCookie().find(item => item.startsWith("__Host-lelexia-session="));
  await db.prepare("UPDATE admin_sessions SET expires=0").run();
  assert.equal((await call("/dashboard","GET",{Cookie:second.split(";")[0]})).status,401);
});
