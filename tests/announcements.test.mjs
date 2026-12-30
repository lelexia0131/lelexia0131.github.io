import { test } from "node:test";
import assert from "node:assert/strict";
import { preview } from "./community.mjs";
import { migrate } from "../worker/local-data.mjs";

const notice = {
  title: "资源更新", body: "**公告正文**", type: "resources", important: true,
  scopes: ["resources", "guestbook"], link: "/#/resources", publishAt: null, endAt: null, action: "publish",
};

test("announcement visibility, schedule boundaries, filters and publication versions", async t => {
  const { db, visitor, admin } = await preview(t);
  const path = "/announcements";
  const feed = async (suffix = "") => (await (await visitor(path + suffix)).json()).items;
  const list = async (suffix = "") => (await admin(path + suffix)).json();
  const create = async fields => assert.equal((await admin(path, "POST", { ...notice, ...fields })).status, 200);
  const now = Math.floor(Date.now() / 1000);

  await create({ action: "draft", title: "草稿", body: "" });
  await create({ publishAt: now + 3600, endAt: now + 7200, title: "定时" });
  await create({});
  await create({ title: "普通", type: "notice", important: false, scopes: ["all"] });
  await migrate(db);
  assert.deepEqual((await feed()).map(n => n.title), ["普通", "资源更新"]);
  assert.deepEqual((await feed("?scope=home")).map(n => n.title), ["普通"]);
  for (const scope of ["resources", "guestbook"]) {
    const items = await feed("?scope=" + scope);
    assert.equal(items.length, 2);
    assert.equal(items[1].important, true);
    assert.equal(items[1].version, 1);
    assert.ok(!("body" in items[1]));
  }
  assert.equal((await visitor(path + "/3?scope=works")).status, 404);
  const detail = await (await visitor(path + "/3?scope=resources")).json();
  assert.equal(detail.body, notice.body);
  assert.equal(detail.link, notice.link);
  for (const id of [1, 2]) assert.equal((await visitor(path + "/" + id)).status, 404);
  assert.equal((await admin(path + "/1", "PATCH", { action: "publish" })).status, 409);
  assert.equal((await list("?q=公告正文&type=resources")).total, 2);
  assert.equal((await list("?q=草稿&status=draft")).total, 1);
  assert.equal((await list("?status=published")).total, 2);
  assert.equal((await list("?from=" + (now + 30) + "&to=" + (now + 4000))).items[0].status, "scheduled");
  assert.equal((await list("?q=" + encodeURIComponent("' OR 1=1 --"))).total, 0);

  // Change only the timestamps to cross both boundaries without an administrator request or a cron job.
  await db.prepare("UPDATE announcements SET publish_at=unixepoch() WHERE id=2").run();
  assert.equal((await visitor(path + "/2")).status, 200);
  await db.prepare("UPDATE announcements SET publish_at=unixepoch()-10, end_at=unixepoch() WHERE id=2").run();
  assert.equal((await visitor(path + "/2")).status, 404);
  assert.equal((await list("?status=expired")).total, 1);
  assert.equal((await feed()).length, 2);
  assert.equal((await admin(path + "/3", "PUT", { ...notice, title: "更新后", publishAt: detail.publishAt })).status, 200);
  assert.equal((await (await visitor(path + "/3")).json()).version, 1);
  assert.equal((await admin(path + "/3", "PATCH", { action: "withdraw" })).status, 200);
  assert.equal((await visitor(path + "/3")).status, 404);
  assert.equal((await list("?status=withdrawn")).total, 1);
  assert.deepEqual((await feed()).map(n => n.title), ["普通"]);
  for (const id of [2, 3]) {
    assert.equal((await admin(path + "/" + id, "PATCH", { action: "publish" })).status, 200);
    assert.equal((await (await visitor(path + "/" + id)).json()).version, 2);
  }
  assert.equal((await admin(path + "/3", "DELETE")).status, 200);
  assert.equal((await visitor(path + "/3")).status, 404);

  for (let i = 0; i < 8; i++) await create({ action: "draft", title: String(i) });
  assert.equal((await list("?page=2")).items.length, 1);
  assert.equal((await feed()).length, 2);
});

test("announcement writes require the owner, a valid origin and a validated body", async t => {
  const { visitor, admin } = await preview(t);
  for (const [path, method] of [["", "GET"], ["", "POST"], ["/1", "PUT"], ["/1", "PATCH"], ["/1", "DELETE"]]) {
    assert.equal((await visitor("/admin/announcements" + path, method, undefined, { "X-Admin-Request": "1" })).status, 401);
  }
  const post = (fields, headers) => admin("/announcements", "POST", { ...notice, ...fields }, headers);
  assert.equal((await post({}, { Origin: "https://elsewhere.example.test" })).status, 403);
  assert.equal((await post({}, { "X-Admin-Request": "" })).status, 403);
  assert.equal((await post({}, { "Content-Type": "text/plain" })).status, 415);
  assert.equal((await post({ body: "x".repeat(34000) })).status, 413);
  for (const fields of [
    { title: " " }, { body: " " }, { body: "字".repeat(5001) }, { endAt: 1000000000 }, { publishAt: 1000000000 },
    { type: "__proto__" }, { scopes: [] }, { scopes: ["all", "works"] }, { scopes: ["admin"] },
    { important: 1 }, { state: "published" }, { version: 999 }, { action: "override" },
    ...["javascript:alert(1)", "data:text/html,1", "//external", "https://a@b/"].map(link => ({ link })),
  ]) assert.equal((await post(fields)).status, 400);
  assert.equal((await post({ link: "https://example.org/path?x=1" })).status, 200);
});
