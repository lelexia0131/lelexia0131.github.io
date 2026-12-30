import { announcementScopes, announcementStatuses, announcementTypes, safeLink } from "../src/data/community";
import { hasFields } from "../src/data/content";
import { error, pagination, readBody } from "./community";

const columns = "id, title, type, important, scopes, publish_at AS publishAt, end_at AS endAt, version";
const status = `CASE WHEN state <> 'published' THEN state
  WHEN publish_at > unixepoch() THEN 'scheduled'
  WHEN end_at <= unixepoch() THEN 'expired'
  ELSE 'published' END`;

function format(row: Record<string, unknown>) {
  return { ...row, important: !!row.important, scopes: JSON.parse(row.scopes as string) };
}

export async function publicAnnouncements(db: D1Database, url: URL) {
  const scope = url.searchParams.get("scope");
  if (scope && !Object.hasOwn(announcementScopes, scope)) return error("栏目无效。");
  const where = `(? IS NULL OR EXISTS (SELECT 1 FROM json_each(scopes) WHERE value IN ('all', ?)))`;
  if (url.pathname === "/api/announcements") {
    const { results } = await db.prepare(`
      SELECT ${columns}, substr(body, 1, 160) AS summary FROM active_announcements
      WHERE ${where} ORDER BY publish_at DESC, id DESC
    `).bind(scope, scope).all();
    return Response.json({ items: results.map(format), now: Date.now() });
  }
  const match = /^\/api\/announcements\/([1-9]\d{0,14})$/.exec(url.pathname);
  const row = match && await db.prepare(`SELECT ${columns}, body, link FROM active_announcements
    WHERE id = ? AND ${where}`).bind(match[1], scope, scope).first();
  return row ? Response.json(format(row)) : error("公告已下架。", 404);
}

function validTime(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 946684800 && value <= 253402300799;
}

async function list(db: D1Database, params: URLSearchParams) {
  const { limit, offset } = pagination(params);
  const query = params.get("q")?.trim() ?? "";
  const type = params.get("type") || "all";
  const filter = params.get("status") || "all";
  const from = Number(params.get("from") || 0);
  const to = Number(params.get("to") || 253402300800);
  if (Array.from(query).length > 100 || !Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from >= to
    || (type !== "all" && !Object.hasOwn(announcementTypes, type))
    || (filter !== "all" && !Object.hasOwn(announcementStatuses, filter))) return error("请检查筛选条件。");
  const where = `FROM announcements
    WHERE (? = 'all' OR type = ?) AND (? = 'all' OR ${status} = ?)
      AND coalesce(publish_at, created_at) >= ? AND coalesce(publish_at, created_at) < ?
      AND (instr(lower(title), lower(?)) OR instr(lower(body), lower(?)))`;
  const args = [type, type, filter, filter, from, to, query, query];
  const [rows, count] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT ${columns}, body, link, created_at AS createdAt, ${status} AS status
      ${where} ORDER BY coalesce(publish_at, created_at) DESC, id DESC LIMIT ? OFFSET ?`).bind(...args, limit, offset),
    db.prepare(`SELECT count(*) AS total ${where}`).bind(...args),
  ]);
  return Response.json({ items: rows.results.map(format), total: count.results[0].total, pageSize: limit });
}

function text(value: unknown, limit: number): value is string {
  return typeof value === "string" && Array.from(value).length <= limit
    && !/[\0-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069\p{Cs}]/u.test(value);
}

async function save(request: Request, db: D1Database, id?: string) {
  const input = await readBody(request);
  const { title, body, type, important, scopes, link, publishAt, endAt, action } = input;
  if (!hasFields(input, ["title", "body", "type", "important", "scopes", "link", "publishAt", "endAt", "action"])
    || !text(title, 80) || !title.trim() || /[\t\n]/.test(title)
    || !text(body, 5000) || (action === "publish" && !/[^\s\p{Cf}]/u.test(body))
    || (action !== "draft" && action !== "publish")
    || typeof type !== "string" || !Object.hasOwn(announcementTypes, type) || typeof important !== "boolean"
    || !Array.isArray(scopes) || !scopes.length || new Set(scopes).size !== scopes.length
    || scopes.some(scope => typeof scope !== "string" || !Object.hasOwn(announcementScopes, scope))
    || (scopes.includes("all") && scopes.length > 1)) return error("请检查标题、正文、类型和展示范围。");
  if (typeof link !== "string" || (link && !safeLink(link))) return error("仅支持 HTTPS 和站内链接。");
  const now = Math.floor(Date.now() / 1000);
  const start = publishAt ?? (action === "publish" ? now : null);
  if ((start !== null && !validTime(start)) || (endAt !== null && (!validTime(endAt)
    || endAt <= (start ?? now) || (action === "publish" && endAt <= now)))) {
    return error("请检查发布时间，结束时间须晚于发布时间且尚未过期。");
  }
  const publish = action === "publish";
  if (publish && publishAt !== null && Number(publishAt) <= now) {
    const current = id && await db.prepare("SELECT publish_at FROM active_announcements WHERE id = ?")
      .bind(id).first<number>("publish_at");
    if (current !== publishAt) return error("定时发布请选择未来的时间。");
  }
  const args = [title.trim(), /[^\s\p{Cf}]/u.test(body) ? body : "", type, +important,
    JSON.stringify(scopes), link, start, endAt, publish ? "published" : "draft"];
  // An ordinary edit retains read receipts. A new publication starts a new batch.
  const result = id
    ? await db.prepare(`UPDATE announcements SET title=?, body=?, type=?, important=?, scopes=?, link=?,
        publish_at=?, end_at=?, state=?, version=version + CASE WHEN ? AND (state <> 'published'
          OR publish_at <> ? OR end_at <= unixepoch()) THEN 1 ELSE 0 END WHERE id=?`)
      .bind(...args, +publish, start, id).run()
    : await db.prepare(`INSERT INTO announcements(title, body, type, important, scopes, link, publish_at, end_at, state, version)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(...args, +publish).run();
  return result.meta.changes ? Response.json({ ok: true }) : error("公告不存在。", 404);
}

export async function adminAnnouncements(request: Request, db: D1Database, path: string) {
  const { method } = request;
  if (path === "/announcements") {
    if (method === "GET") return list(db, new URL(request.url).searchParams);
    if (method === "POST") return save(request, db);
    return error("不支持此操作。", 405);
  }
  const id = /^\/announcements\/([1-9]\d{0,14})$/.exec(path)?.[1];
  if (!id) return error("公告不存在。", 404);
  if (method === "PUT") return save(request, db, id);
  if (method === "DELETE") {
    const result = await db.prepare("DELETE FROM announcements WHERE id = ?").bind(id).run();
    return result.meta.changes ? Response.json({ ok: true }) : error("公告不存在。", 404);
  }
  if (method !== "PATCH") return error("不支持此操作。", 405);
  const data = await readBody(request, 1024);
  if (!hasFields(data, ["action"]) || (data.action !== "publish" && data.action !== "withdraw")) return error("操作无效。");
  const sql = data.action === "withdraw"
    ? "UPDATE announcements SET state = 'withdrawn' WHERE id = ? AND state = 'published'"
    : `UPDATE announcements SET state = 'published', publish_at = unixepoch(), version = version + 1,
        end_at = CASE WHEN end_at > unixepoch() THEN end_at END WHERE id = ? AND length(trim(body)) > 0`;
  const result = await db.prepare(sql).bind(id).run();
  return result.meta.changes ? Response.json({ ok: true }) : error("请检查公告状态及正文。", 409);
}
