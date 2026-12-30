import type { AdminMessage, GuestbookSettings, MessageStats } from "../src/data/community";
import { hasFields } from "../src/data/content";
import { error, pagination, readBody } from "./community";

export interface MessageEnv {
  DB: D1Database;
  ADMIN_ORIGIN?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
}

interface SettingsRow {
  enabled: number;
  moderation: number;
  likes_enabled: number;
  max_length: number;
  cooldown: number;
  prompt: string;
  salt: string;
}

function settings(db: D1Database) {
  return db.prepare("SELECT * FROM guestbook_settings WHERE id = 1").first<SettingsRow>();
}

async function readSettings(env: MessageEnv) {
  const row = (await settings(env.DB))!;
  return Response.json({
    enabled: !!row.enabled, moderation: !!row.moderation, likesEnabled: !!row.likes_enabled,
    maxLength: row.max_length, cooldown: row.cooldown, prompt: row.prompt,
    turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? "",
  } satisfies GuestbookSettings);
}

async function saveSettings(request: Request, env: MessageEnv) {
  const data = await readBody(request, 4096);
  const { enabled, moderation, likesEnabled, maxLength, cooldown, prompt } = data;
  if (!hasFields(data, ["enabled", "moderation", "likesEnabled", "maxLength", "cooldown", "prompt"]) ||
    typeof enabled !== "boolean" || typeof moderation !== "boolean" || typeof likesEnabled !== "boolean" ||
    typeof maxLength !== "number" || !Number.isInteger(maxLength) || maxLength < 1 || maxLength > 2000 ||
    typeof cooldown !== "number" || !Number.isInteger(cooldown) || cooldown < 0 || cooldown > 3600 ||
    typeof prompt !== "string" || [...prompt].length > 200 || /[\p{Cc}\p{Cs}]/u.test(prompt)) {
    return error("请检查留言字数（1–2000）、冷却时间（0–3600 秒）和提示语（最多 200 字）。");
  }
  await env.DB.prepare(`UPDATE guestbook_settings SET enabled = ?, moderation = ?, likes_enabled = ?,
    max_length = ?, cooldown = ?, prompt = ? WHERE id = 1`)
    .bind(+enabled, +moderation, +likesEnabled, maxLength, cooldown, prompt.trim()).run();
  return readSettings(env);
}

function validBody(text: unknown, limit: number): text is string {
  return typeof text === "string" && [...text].length <= limit && /[^\s\p{Cf}]/u.test(text)
    && !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\p{Cs}\p{Bidi_Control}]/u.test(text);
}

async function verify(request: Request, env: MessageEnv, token: unknown) {
  const { TURNSTILE_SECRET: secret, TURNSTILE_SITE_KEY: key } = env;
  if (!secret && !key) return true;
  if (!secret || !key || !token || typeof token !== "string" || token.length > 2048) return false;
  try {
    const host = new URL(env.ADMIN_ORIGIN ?? request.headers.get("Origin")!).hostname;
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", body: new URLSearchParams({ secret, response: token }),
      redirect: "manual", signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return false;
    const result = await response.json<{ success: boolean; hostname: string; action: string }>();
    return result.success === true && result.hostname === host && result.action === "guestbook";
  } catch { return false; }
}

async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

// One guarded insert reserves the slot even for concurrent requests. Never attach a visitor key to a message.
async function allowWrite(db: D1Database, request: Request, row: SettingsRow, body?: string) {
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  const visitor = await digest([row.salt, body ? "submit" : "like", ip].join(":"));
  const hash = body ? await digest(visitor + body.normalize("NFKC").replace(/[\s\p{Cf}]+/gu, "")) : null;
  const [, result] = await db.batch([
    db.prepare("DELETE FROM guestbook_activity WHERE created_at <= unixepoch() - 3600"),
    db.prepare(`INSERT INTO guestbook_activity(visitor, body_hash) SELECT ?, ?
      WHERE (SELECT count(*) FROM guestbook_activity WHERE visitor = ? AND created_at > unixepoch() - 60) < ?
      AND (? IS NULL OR NOT EXISTS (SELECT 1 FROM guestbook_activity WHERE visitor = ?
        AND (created_at > unixepoch() - ? OR (body_hash = ? AND created_at > unixepoch() - 300))))`)
      .bind(visitor, hash, visitor, body ? 10 : 60, hash, visitor, row.cooldown, hash),
  ]);
  return result.meta.changes === 1;
}

const throttled = () => error("提交过于频繁或内容重复，请稍后再试。", 429);
const missing = () => error("留言不存在。", 404);
const ok = () => Response.json({ ok: true });

async function submit(request: Request, env: MessageEnv) {
  const data = await readBody(request, 16384);
  const { nickname = "", body, isPrivate = false, turnstileToken } = data;
  if (Object.keys(data).some(key => !["nickname", "body", "isPrivate", "turnstileToken"].includes(key))
    || typeof isPrivate !== "boolean" || typeof nickname !== "string" || [...nickname].length > 20
    || /[<>\p{Cc}\p{Cs}\p{Cf}]/u.test(nickname)) return error("请检查留言信息，昵称最多 20 字。");
  const name = nickname.normalize("NFKD").replace(/[\s\p{P}\p{S}\p{M}]/gu, "");
  if (/lelexia|站主|博主|管理员|管理員|^admin$/i.test(name)) return error("请使用其他昵称。");
  const row = (await settings(env.DB))!;
  if (!row.enabled) return error("留言功能暂时关闭。", 403);
  if (!validBody(body, row.max_length)) return error(`请输入 1–${row.max_length} 字的有效留言。`);
  if (!await verify(request, env, turnstileToken)) return error("验证未通过，请重新验证。", 403);
  if (!await allowWrite(env.DB, request, row, body)) return throttled();
  const result = await env.DB.prepare(`INSERT INTO messages(nickname, body, is_private, moderation)
    SELECT ?, ?, ?, CASE WHEN moderation = 1 THEN 'pending' ELSE 'approved' END
    FROM guestbook_settings WHERE enabled = 1 AND max_length >= ? RETURNING moderation`)
    .bind(nickname.trim() || "匿名访客", body, +isPrivate, [...body].length).first<string>("moderation");
  if (!result) return error("留言设置已更改，请刷新后重试。", 409);
  return Response.json({ pending: result === "pending" }, { status: 201 });
}

const likes = "(SELECT count(*) FROM message_likes WHERE message_id = m.id)";

async function like(request: Request, env: MessageEnv, id: number) {
  const { token, liked } = await readBody(request, 512);
  if (typeof token !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(token)
    || typeof liked !== "boolean") return error("点赞请求无效。");
  const row = (await settings(env.DB))!;
  if (!row.likes_enabled) return error("点赞功能暂时关闭。", 403);
  if (!await allowWrite(env.DB, request, row)) return throttled();
  const hash = await digest(id + ":" + token.toLowerCase());
  const visible = "FROM public_messages m WHERE m.id = ? AND (SELECT likes_enabled FROM guestbook_settings) = 1";
  const [, count] = await env.DB.batch([
    liked ? env.DB.prepare(`INSERT OR IGNORE INTO message_likes SELECT m.id, ? ${visible}`).bind(hash, id)
      : env.DB.prepare(`DELETE FROM message_likes WHERE token_hash = ? AND message_id IN (SELECT m.id ${visible})`).bind(hash, id),
    env.DB.prepare(`SELECT ${likes} AS likes ${visible}`).bind(id),
  ]);
  return count.results.length ? Response.json(count.results[0]) : missing();
}

export function messageStats(db: D1Database) {
  return db.prepare(`SELECT count(*) AS total,
    count(*) FILTER (WHERE created_at >= unixepoch('now', '+8 hours', 'start of day', '-8 hours')) AS today,
    count(*) FILTER (WHERE is_read = 0) AS unread,
    count(*) FILTER (WHERE moderation = 'pending') AS pending FROM messages`).first<MessageStats>();
}

const filters: Record<string, string> = {
  all: "1", unread: "is_read = 0", read: "is_read = 1",
  pending: "moderation = 'pending'", approved: "moderation = 'approved'", rejected: "moderation = 'rejected'",
  public: "id IN (SELECT id FROM public_messages)", hidden: "hidden = 1", private: "is_private = 1",
  replied: "is_private = 0 AND EXISTS (SELECT 1 FROM message_replies WHERE message_id = m.id)",
};

interface Row {
  id: number; nickname: string; body: string; created_at: number; pinned: number; likes: number;
  reply: string | null; updated_at: number;
  is_private: number; is_read: number; hidden: number; moderation: AdminMessage["moderation"];
}

async function list(request: Request, db: D1Database, admin: boolean) {
  const params = new URL(request.url).searchParams;
  const { limit, offset } = pagination(params);
  const args: (string | number)[] = [];
  const where: string[] = [];
  if (admin) {
    const status = params.get("status") || "all";
    const q = params.get("q")?.trim();
    if (!Object.hasOwn(filters, status) || (q && [...q].length > 100)) return error("请检查筛选条件。");
    where.push(filters[status]);
    if (q) {
      where.push("(instr(lower(m.nickname), lower(?)) OR instr(lower(m.body), lower(?)))");
      args.push(q, q);
    }
    for (const key of ["from", "to"]) {
      const value = params.get(key);
      if (!value) continue;
      if (!/^\d{1,12}$/.test(value)) return error("请检查时间范围。");
      where.push(key === "from" ? "created_at >= ?" : "created_at < ?");
      args.push(Number(value));
    }
  }
  const sort = params.get("sort");
  const order = admin ? "m.created_at DESC, m.id DESC" : "m.pinned DESC, " + (sort === "oldest"
    ? "m.created_at, m.id" : (sort === "likes" ? "likes DESC, " : "") + "m.created_at DESC, m.id DESC");
  const source = admin ? "messages" : "public_messages";
  const condition = where.length ? "WHERE " + where.join(" AND ") : "";
  const [rows, count] = await db.batch([
    db.prepare(`SELECT m.*, r.body AS reply, r.updated_at, ${likes} AS likes FROM ${source} m
      LEFT JOIN message_replies r ON r.message_id = m.id ${condition} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .bind(...args, limit, offset),
    db.prepare(`SELECT count(*) AS total FROM ${source} m ${condition}`).bind(...args),
  ]);
  const items = (rows.results as Row[]).map(row => ({
    id: row.id, nickname: row.nickname, body: row.body, createdAt: row.created_at, pinned: !!row.pinned,
    likes: row.likes, reply: row.reply ? { body: row.reply, updatedAt: row.updated_at } : null,
    ...(admin && { isPrivate: !!row.is_private, read: !!row.is_read, hidden: !!row.hidden, moderation: row.moderation }),
  }));
  const { total } = count.results[0] as { total: number };
  return Response.json({ items, pageSize: limit, total, ...(admin && { stats: await messageStats(db) }) });
}

const actions: Record<string, string> = {
  read: "is_read = 1", unread: "is_read = 0", approve: "moderation = 'approved'", reject: "moderation = 'rejected'",
  hide: "hidden = 1", restore: "hidden = 0", pin: "pinned = 1", unpin: "pinned = 0",
};

async function manage(request: Request, db: D1Database) {
  const { action, ids } = await readBody(request, 4096);
  if (action === "readAll") {
    await db.prepare("UPDATE messages SET is_read = 1 WHERE is_read = 0").run();
    return ok();
  }
  if (!Array.isArray(ids) || !ids.length || ids.length > 50 || ids.some(id => !Number.isSafeInteger(id) || id <= 0)
    || typeof action !== "string" || (action !== "delete" && !Object.hasOwn(actions, action))) return error("请检查所选留言和操作。");
  const sql = action === "delete" ? "DELETE FROM messages" : "UPDATE messages SET " + actions[action];
  const condition = action === "pin" ? " AND is_private = 0" : "";
  const result = await db.prepare(`${sql} WHERE id IN (${ids.map(() => "?").join(",")})${condition}`).bind(...ids).run();
  if (action === "pin" && !result.meta.changes) return error("没有可置顶的非私密留言。", 409);
  return result.meta.changes ? ok() : missing();
}

export async function publicMessages(request: Request, env: MessageEnv, path: string) {
  if (request.method === "GET") {
    if (path === "/guestbook/settings") return readSettings(env);
    if (path === "/messages") return list(request, env.DB, false);
  }
  if (request.method === "POST") {
    if (path === "/messages") return submit(request, env);
    const match = /^\/messages\/([1-9]\d{0,14})\/like$/.exec(path);
    if (match) return like(request, env, Number(match[1]));
  }
  return missing();
}

export async function adminMessages(request: Request, env: MessageEnv, path: string) {
  const { method } = request;
  if (path === "/guestbook/settings") {
    if (method === "GET") return readSettings(env);
    if (method === "PUT") return saveSettings(request, env);
  }
  if (path === "/messages") {
    if (method === "GET") return list(request, env.DB, true);
    if (method === "POST") return manage(request, env.DB);
  }
  const match = /^\/messages\/([1-9]\d{0,14})\/reply$/.exec(path);
  if (!match) return missing();
  if (method === "PUT") {
    const { body } = await readBody(request, 16384);
    if (!validBody(body, 2000)) return error("请输入 1–2000 字的有效内容。");
    const result = await env.DB.prepare(`INSERT INTO message_replies(message_id, body)
      SELECT id, ? FROM messages WHERE id = ? ON CONFLICT(message_id)
      DO UPDATE SET body = excluded.body, updated_at = unixepoch()`).bind(body, match[1]).run();
    return result.meta.changes ? ok() : missing();
  }
  if (method === "DELETE") {
    const result = await env.DB.prepare("DELETE FROM message_replies WHERE message_id = ?").bind(match[1]).run();
    return result.meta.changes ? ok() : missing();
  }
  return missing();
}
