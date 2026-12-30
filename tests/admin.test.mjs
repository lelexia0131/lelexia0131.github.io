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
  const dashboard = await response.text();
  assert.doesNotMatch(dashboard,/only-for-testing|fixture-only|token_hash/);

  await t.test("legacy edits survive adding Score Radar, but writes require all projects and the official URL", async () => {
    const original = JSON.parse(dashboard).content;
    const legacy = structuredClone(original);
    legacy.projects = legacy.projects.slice(0, 2);
    legacy.profile.home = "更新的首页简介";
    legacy.profile.about = "更新的关于我";
    legacy.projects[0].description = "更新的卡牌游戏介绍";
    legacy.projects[1].name = "更新的野格";
    await db.prepare("INSERT INTO site_content (id, data) VALUES (1, ?)").bind(JSON.stringify(legacy)).run();
    const content = (await (await call("/dashboard", "GET", signed)).json()).content;
    assert.deepEqual(content.profile, legacy.profile);
    assert.deepEqual(content.projects.slice(0, 2), legacy.projects);
    assert.equal(content.projects.length, 3);
    const website = content.projects[2];
    assert.equal(website.slug, "score-radar");
    assert.equal(website.kind, "website");
    assert.equal(website.url, "https://score-analysis-system.pages.dev/");
    assert.ok(!("status" in website) && !("release" in website));
    const publicProjects = await mf.dispatchFetch("https://backend.example.test/api/content/projects");
    assert.deepEqual(await publicProjects.json(), content.projects);

    const save = data => mf.dispatchFetch(api + "/content", {
      method: "PUT", headers: { ...headers, ...signed, "Content-Type": "application/json" }, body: JSON.stringify(data),
    });
    assert.equal((await save(legacy)).status, 400);
    const invalid = structuredClone(content);
    invalid.projects[2].url = "https://other.example.test/";
    assert.equal((await save(invalid)).status, 400);
    const stored = () => db.prepare("SELECT data FROM site_content WHERE id = 1").first("data");
    assert.deepEqual(JSON.parse(await stored()), legacy);
    website.description = "更新的成绩分析网站介绍";
    assert.equal((await save(content)).status, 200);
    assert.deepEqual(JSON.parse(await stored()), content);
  });

  await t.test("Score Radar views and likes reach the dashboard without a download count", async () => {
    const post = path => mf.dispatchFetch("https://backend.example.test/api/" + path, { method: "POST" });
    assert.deepEqual(await (await post("visit/score-radar")).json(), { views: 1, likes: 0 });
    assert.deepEqual(await (await post("like/score-radar")).json(), { likes: 1 });
    assert.deepEqual(await (await post("visit/score-radar")).json(), { views: 2, likes: 1 });
    assert.equal((await post("like/unknown")).status, 404);
    const { projects } = await (await call("/dashboard", "GET", signed)).json();
    assert.deepEqual(projects.map(({ slug, views, likes }) => [slug, views, likes]),
      [["fiverealms", 0, 0], ["wildgrid", 0, 0], ["score-radar", 2, 1]]);
    assert.equal(projects[2].downloads, null);
  });
  assert.equal((await call("/courses","POST",{...signed,Origin:"https://other.example.test"})).status,403);
  assert.equal((await call("/courses","POST",{...signed,"X-Admin-Request":""})).status,403);
  assert.equal((await call("/logout","POST",signed)).status,200);
  assert.equal((await call("/dashboard","GET",signed)).status,401);
  const again = await complete(callback,oauth);
  const second = again.headers.getSetCookie().find(item => item.startsWith("__Host-lelexia-session="));
  await db.prepare("UPDATE admin_sessions SET expires=0").run();
  assert.equal((await call("/dashboard","GET",{Cookie:second.split(";")[0]})).status,401);
});
