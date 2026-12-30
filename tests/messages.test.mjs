import { test } from "node:test";
import assert from "node:assert/strict";
import { preview } from "./community.mjs";
import { migrate } from "../worker/local-data.mjs";

const config = "/guestbook/settings";
const defaults = { enabled: true, moderation: true, likesEnabled: true, maxLength: 2000, cooldown: 30, prompt: "" };

async function json(request, status = 200) {
  const response = await request;
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}

test("only an authenticated owner can read private messages, reply and moderate", async t => {
  const { visitor, admin, db } = await preview(t);
  const list = (query = "") => json(visitor("/messages" + query));
  const inbox = (query = "") => json(admin("/messages" + query));
  const act = (action, ids = []) => json(admin("/messages", "POST", { action, ids }));
  const like = (id, liked) => visitor(`/messages/${id}/like`, "POST", { token, liked });
  const token = crypto.randomUUID();
  for (const [path, method] of [["/messages", "GET"], ["/messages", "POST"], ["/messages/1/reply", "PUT"],
    ["/messages/1/reply", "DELETE"], [config, "GET"], [config, "PUT"]]) {
    const denied = await visitor("/admin" + path, method, undefined, { "X-Admin-Request": "1" });
    assert.equal(denied.status, 401);
  }
  assert.equal((await admin(config, "PUT", defaults, { Origin: "https://other.example.test" })).status, 403);
  assert.equal((await admin(config, "PUT", defaults, { "X-Admin-Request": "" })).status, 403);
  assert.deepEqual(await json(visitor(config)), { ...defaults, turnstileSiteKey: "" });
  assert.deepEqual(await json(visitor("/messages", "POST", { body: "**匿名**" }), 201), { pending: true });
  assert.equal((await visitor("/messages", "POST", { body: "冷却中" })).status, 429);
  await json(admin(config, "PUT", { ...defaults, cooldown: 0 }));
  await json(visitor("/messages", "POST", { body: "仅站主可阅", nickname: "保密", isPrivate: true }), 201);
  assert.deepEqual(await list(), { items: [], total: 0, pageSize: 10 });
  const { items: [secret, first], stats } = await inbox();
  assert.deepEqual(stats, { total: 2, today: 2, unread: 2, pending: 2 });
  assert.deepEqual((await json(admin("/dashboard"))).messages, stats);
  assert.equal(first.nickname, "匿名访客");
  assert.equal(secret.isPrivate, true);
  assert.equal((await like(first.id, true)).status, 404);
  const ids = [secret.id, first.id];
  await act("hide", ids);
  await act("approve", ids);
  await act("read", [first.id]);
  assert.equal((await inbox("?status=hidden")).total, 2);
  assert.equal((await list()).total, 0);
  assert.equal((await like(first.id, true)).status, 404);
  await act("restore", ids);
  await act("pin", ids);
  const privateEntry = (await inbox("?status=private")).items[0];
  assert.equal(privateEntry.isPrivate, true);
  assert.equal(privateEntry.moderation, "approved");
  assert.equal(privateEntry.pinned, false);
  assert.equal((await admin("/messages", "POST", { action: "pin", ids: [secret.id] })).status, 409);
  for (const id of ids) await json(admin(`/messages/${id}/reply`, "PUT", { body: id === first.id ? "初稿" : "私人回复" }));
  const path = `/messages/${first.id}/reply`;
  await json(admin(path, "PUT", { body: "正式回复" }));
  assert.deepEqual((await inbox("?status=replied")).items.map(m => m.id), [first.id]);
  const visible = await list("?status=private&q=保密&admin=1");
  assert.equal(visible.total, 1);
  assert.deepEqual(visible.items.map(m => [m.body, m.reply.body, m.pinned]), [["**匿名**", "正式回复", true]]);
  assert.doesNotMatch(JSON.stringify(visible), /保密|仅站主可阅|私人回复|isPrivate|hidden|moderation|read|hash/);
  assert.equal((await like(secret.id, true)).status, 404);
  assert.equal((await inbox("?status=public")).total, 1);
  assert.equal((await inbox("?status=private")).items[0].reply.body, "私人回复");
  await act("reject", [secret.id]);
  await json(admin("/messages", "POST", { action: "approve", ids: [secret.id], isPrivate: false }));
  await json(admin(`/messages/${secret.id}/reply`, "PUT", { body: "更新后的内部备注" }));
  assert.equal((await inbox("?status=private")).items[0].reply.body, "更新后的内部备注");
  assert.deepEqual(await list(), visible);
  assert.equal((await inbox("?status=unread")).items[0].id, secret.id);
  await act("readAll");
  assert.equal((await inbox("?status=read")).stats.unread, 0);
  assert.equal((await json(admin("/dashboard"))).messages.unread, 0);
  await act("unread", [first.id]);
  await act("reject", [first.id]);
  assert.equal((await inbox("?status=rejected")).stats.unread, 1);
  assert.equal((await list()).total, 0);
  await act("approve", [first.id]);
  await json(admin(path, "DELETE"));
  assert.equal((await list()).items[0].reply, null);
  assert.deepEqual(await json(like(first.id, true)), { likes: 1 });
  assert.deepEqual(await json(like(first.id, true)), { likes: 1 });
  assert.deepEqual(await json(like(first.id, false)), { likes: 0 });
  await json(like(first.id, true));
  const open = { ...defaults, moderation: false, cooldown: 0, prompt: "欢迎" };
  await json(admin(config, "PUT", open));
  assert.deepEqual(await json(visitor("/messages", "POST", { nickname: "小夜", body: "新留言" }), 201), { pending: false });
  assert.equal((await list()).items[0].id, first.id);
  await act("unpin", [first.id]);
  assert.equal((await list()).items[0].nickname, "小夜");
  assert.equal((await list("?sort=oldest")).items[0].id, first.id);
  assert.equal((await list("?sort=likes")).items[0].id, first.id);
  await json(admin(config, "PUT", { ...open, enabled: false, likesEnabled: false }));
  await migrate(db);
  assert.equal((await json(visitor(config))).prompt, "欢迎");
  assert.equal((await visitor("/messages", "POST", { body: "关闭中" })).status, 403);
  assert.equal((await like(first.id, true)).status, 403);
  assert.equal((await list()).total, 2);
  assert.equal((await inbox("?q=夜")).total, 1);
  assert.equal((await inbox("?q=新留")).total, 1);
  assert.equal((await inbox("?q=" + encodeURIComponent("' OR 1=1 --"))).total, 0);
  const midnight = Math.floor((first.createdAt + 28800) / 86400) * 86400 - 28800;
  await db.prepare("UPDATE messages SET created_at = ? WHERE id = ?").bind(midnight - 1, first.id).run();
  const yesterday = await inbox(`?from=${midnight - 86400}&to=${midnight}`);
  assert.equal(yesterday.total, 1);
  assert.equal(yesterday.stats.today, 2);
  await act("delete", ids);
  assert.equal((await inbox()).total, 1);
  assert.equal(await db.prepare("SELECT count(*) FROM message_replies").first("count(*)"), 0);
  assert.equal(await db.prepare("SELECT count(*) FROM message_likes").first("count(*)"), 0);
});

test("guestbook validates input and enforces duplicate and burst limits even with no cooldown", async t => {
  const { visitor, admin, db } = await preview(t);
  const send = (message, headers) => visitor("/messages", "POST", message, headers);
  for (const message of [{ body: " \n\u200b" }, { body: "a\u0000b" }, { body: "👍".repeat(2001) },
    ...["站主", "Ｌｅｌｅｘｉａ", "le lexia", "🙂".repeat(21)].map(nickname => ({ nickname, body: "x" })),
    { body: "x", isPrivate: "0" }, { body: "x", pinned: true }, { body: "x", moderation: "approved" }, { body: "x", reply: "x" }]) {
    assert.equal((await send(message)).status, 400);
  }
  assert.equal((await send({ body: "x" }, { Origin: "https://other.example.test" })).status, 403);
  assert.equal((await send({ body: "x" }, { "Content-Type": "text/plain" })).status, 415);
  assert.equal((await send({ body: "x".repeat(17000) })).status, 413);
  for (const change of [{ cooldown: -1 }, { maxLength: 2001 }, { prompt: "x".repeat(201) }]) {
    assert.equal((await admin(config, "PUT", { ...defaults, ...change })).status, 400);
  }
  await json(admin(config, "PUT", { ...defaults, maxLength: 4, cooldown: 0, moderation: false }));
  assert.equal((await send({ body: "12345" })).status, 400);
  const results = await Promise.all([send({ body: "测 试" }), send({ body: "测试" })]);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 429]);
  await json(send({ body: "🙂".repeat(4), nickname: "☀".repeat(20) }), 201);
  for (let i = 1; i <= 8; i++) await json(send({ body: String(i) }), 201);
  assert.equal((await send({ body: "超出" })).status, 429);
  await db.prepare("UPDATE guestbook_activity SET created_at = unixepoch() - 3601").run();
  await json(send({ body: "测试" }), 201);
  const page = await json(visitor("/messages?page=2"));
  assert.equal(page.items.length, 1);
  assert.equal(page.total, 11);
  assert.equal((await json(admin("/messages?page=2"))).items.length, 1);
  assert.equal((await visitor("/messages?page=0")).status, 400);
  const { results: keys } = await db.prepare("SELECT visitor, body_hash FROM guestbook_activity").all();
  assert.equal(keys.length, 1);
  assert.doesNotMatch(JSON.stringify(keys), /127\.0\.0\.1|测试/);
});

test("Turnstile accepts only successful guestbook tokens for the site hostname", async t => {
  const { visitor } = await preview(t, { TURNSTILE_SITE_KEY: "public", TURNSTILE_SECRET: "private" }, async request => {
    assert.equal(request.url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
    const form = new URLSearchParams(await request.text());
    assert.equal(form.get("secret"), "private");
    const token = form.get("response");
    return Response.json({ success: token !== "invalid", action: token === "other" ? "login" : "guestbook",
      hostname: token === "wrong" ? "other.example.test" : "blog.example.test" });
  });
  assert.deepEqual(await json(visitor(config)), { ...defaults, turnstileSiteKey: "public" });
  const submit = turnstileToken => visitor("/messages", "POST", { body: "你好", turnstileToken });
  for (const token of ["", "invalid", "other", "wrong", "x".repeat(2049)]) assert.equal((await submit(token)).status, 403);
  await json(submit("valid"), 201);
});
