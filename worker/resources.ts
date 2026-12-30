import { downloadable } from "./access";

interface Env {
  DB: D1Database;
  FILES: R2Bucket;
}

interface FileInfo {
  id: string;
  name: string;
  type: string;
  subtype: string | null;
  bytes: number;
  pages: number;
}

interface Access {
  status: "draft" | "ready" | "deleting" | null;
  hidden: number;
  view_only: number;
  has_previews: number;
  pdf_key: string | null;
}

interface Totals {
  views: number;
  downloads: number;
  likes: number;
}

type Course = {
  slug: string;
  name: string;
  files: (FileInfo & Totals & {
    labels?: string[];
    viewOnly: boolean;
    hidden?: boolean;
    hasPdf?: boolean;
    hasPreviews?: boolean;
  })[];
};

const columns = `r.id, r.name, r.type, r.subtype, r.bytes, r.pages,
  a.status, a.hidden, a.view_only, a.has_previews, a.pdf_key`;

// Only untouched legacy files use the type-based rule.
function access(row: FileInfo & Access) {
  const legacy = row.status === null;
  const viewOnly = legacy ? !downloadable(row.type) : !!row.view_only;
  return {
    hidden: !!row.hidden, viewOnly,
    hasPreviews: legacy ? viewOnly : !!row.has_previews,
    pdfKey: legacy && !viewOnly ? row.id + ".pdf" : row.pdf_key,
  };
}

export async function courseList(db: D1Database, admin = false): Promise<Course[]> {
  const { results } = await db.prepare(`
    SELECT c.slug, c.name AS courseName, ${columns}, p.labels,
           COALESCE(v.views, 0) AS views, COALESCE(d.downloads, 0) AS downloads, COALESCE(l.likes, 0) AS likes
    FROM courses c LEFT JOIN resources r ON r.course = c.slug
    LEFT JOIN resource_access a ON a.id = r.id
    LEFT JOIN page_labels p ON p.resource_id = r.id
    LEFT JOIN file_views v ON v.id = r.id
    LEFT JOIN file_downloads d ON d.id = r.id
    LEFT JOIN file_likes l ON l.id = r.id
    ORDER BY c.position, c.slug, r.position, r.id
  `).all<FileInfo & Access & Totals & { slug: string; courseName: string; labels: string | null }>();
  const list = new Map<string, Course>();
  for (const row of results) {
    const { slug, courseName, id, name, type, subtype, bytes, pages, views, downloads, likes, labels } = row;
    if (!list.has(slug)) list.set(slug, { slug, name: courseName, files: [] });
    if (!id || (row.status && row.status !== "ready") || (!admin && row.hidden)) continue;
    const { viewOnly, hidden, pdfKey, hasPreviews } = access(row);
    list.get(slug)!.files.push({
      id, name, type, subtype, bytes, pages, views, downloads, likes, viewOnly,
      labels: viewOnly && labels ? JSON.parse(labels) : undefined,
      ...(admin && { hidden, hasPdf: !!pdfKey, hasPreviews }),
    });
  }
  return [...list.values()].filter(course => admin || course.files.length);
}

function lookup(db: D1Database, id: string) {
  return db.prepare(`SELECT ${columns}, r.course FROM resources r
    LEFT JOIN resource_access a ON a.id = r.id WHERE r.id = ?`)
    .bind(id).first<FileInfo & Access & { course: string }>();
}

function parseRange(value: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  const offset = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return offset <= end ? { offset, length: end - offset + 1 } : null;
}

export async function getMaterial(request: Request, env: Env, id: string, download: boolean, page?: string) {
  const file = await lookup(env.DB, id);
  if (!file || file.hidden || (file.status && file.status !== "ready")) return fail(404);
  const { viewOnly, pdfKey } = access(file);
  if (viewOnly) {
    if (download || !page) return fail(403);
    if (!/^[1-9]\d*$/.test(page) || Number(page) > file.pages) return fail(404);
    const key = `previews/${id}/${page}.webp`;
    const image: { size: number; body?: ReadableStream } | null = request.method === "HEAD"
      ? await env.FILES.head(key) : await env.FILES.get(key);
    if (!image) return new Response(null, { status: 404 });
    return new Response(image.body, { headers: {
      "Content-Type": "image/webp",
      "Content-Length": String(image.size),
      "Content-Disposition": "inline",
      "X-Robots-Tag": "noindex, noarchive, noimageindex",
    } });
  }
  if (page || !pdfKey) return fail(404);
  const value = request.headers.get("Range");
  const range = value === null ? undefined : parseRange(value, file.bytes);
  if (range === null) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${file.bytes}` } });
  }

  const object: { size: number; body?: ReadableStream } | null = request.method === "HEAD"
    ? await env.FILES.head(pdfKey)
    : await env.FILES.get(pdfKey, { range });
  if (!object) return new Response(null, { status: 404 });
  if (object.size !== file.bytes) return new Response(null, { status: 503 });

  const filename = encodeURIComponent(`${file.name}.pdf`).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16));
  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Content-Type": "application/pdf",
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${id}.pdf"; filename*=UTF-8''${filename}`,
    "Content-Length": String(range?.length ?? file.bytes),
  });
  if (range) headers.set("Content-Range", `bytes ${range.offset}-${range.offset + range.length - 1}/${file.bytes}`);
  // A resumed transfer must not count as another download.
  if (download && request.method === "GET" && !range?.offset) {
    const count = await env.DB.prepare(`
      INSERT INTO file_downloads (id, downloads) VALUES (?, 1)
      ON CONFLICT(id) DO UPDATE SET downloads = downloads + 1
      RETURNING downloads
    `).bind(id).first<number>("downloads").catch(() => null);
    if (count !== null) headers.set("X-Downloads", String(count));
  }
  return new Response(object.body, { status: range ? 206 : 200, headers });
}

const fail = (status: number, error?: string) => error
  ? Response.json({ error }, { status })
  : new Response(null, { status });
const ok = () => Response.json({ ok: true });

function validName(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max &&
    !/[\p{Cc}\p{Cf}\p{Cs}/\\]/u.test(value);
}

type Form = Record<string, unknown>;

async function form(request: Request): Promise<Form | null> {
  if (Number(request.headers.get("Content-Length")) > 8192) return null;
  const value = await request.json<Form>().catch(() => null);
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function fields(data: Form) {
  const { course, name, type, viewOnly, hidden } = data;
  const subtype = type === "作业" ? data.subtype : null;
  if (!validName(name, 120) || typeof course !== "string" || !/^[\w-]{1,80}$/.test(course) ||
      typeof type !== "string" || !["历年试卷", "模拟试卷", "作业", "复习资料", "其它"].includes(type) ||
      (type === "作业" && (typeof subtype !== "string" || !["作业题", "实验", "Project", "其它"].includes(subtype))) ||
      typeof viewOnly !== "boolean" || typeof hidden !== "boolean") return null;
  return { course, name: name.trim(), type, subtype, viewOnly, hidden };
}

async function create(request: Request, db: D1Database, path: string) {
  const body = await form(request);
  if (!body) return fail(400, "请检查提交内容");
  if (path === "/courses") {
    if (!validName(body.name, 60)) return fail(400, "请输入有效的学科名称");
    const name = body.name.trim();
    const slug = "course-" + crypto.randomUUID();
    const row = await db.prepare(`INSERT INTO courses(slug, name, position)
      SELECT ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM courses)
      WHERE NOT EXISTS (SELECT 1 FROM courses WHERE name = ?) RETURNING slug`).bind(slug, name, name).first();
    return row ? Response.json({ slug }, { status: 201 }) : fail(409, "已有同名学科");
  }
  const input = fields(body);
  const pages = body.pages;
  if (!input || typeof pages !== "number" || !Number.isInteger(pages) || pages < 1 || pages > 500) {
    return fail(400, "请检查资料信息和页数（1–500）");
  }
  if (!await db.prepare("SELECT slug FROM courses WHERE slug = ?").bind(input.course).first()) return fail(400, "学科不存在");
  const id = "file-" + crypto.randomUUID();
  // The existing schema requires positive bytes. Drafts are invisible until publish sets the actual size.
  await db.batch([
    db.prepare(`INSERT INTO resources(id, course, name, type, subtype, bytes, pages, position)
      SELECT ?, ?, ?, ?, ?, 1, ?, COALESCE(MAX(position), -1) + 1 FROM resources WHERE course = ?`)
      .bind(id, input.course, input.name, input.type, input.subtype, pages, input.course),
    db.prepare(`INSERT INTO resource_access(id, status, hidden, view_only, has_previews)
      VALUES (?, 'draft', ?, ?, 0)`).bind(id, +input.hidden, +input.viewOnly),
  ]);
  return Response.json({ id }, { status: 201 });
}

async function upload(request: Request, env: Env, key: string, pdf: boolean) {
  const mime = pdf ? "application/pdf" : "image/webp";
  const size = Number(request.headers.get("Content-Length"));
  if (request.headers.get("Content-Type")?.split(";")[0] !== mime) return fail(415, "文件格式不匹配");
  if (!Number.isInteger(size) || size <= 0 || size > (pdf ? 25 : 4) * 1048576) return fail(413, "请检查文件大小");
  const bytes = new Uint8Array(await request.arrayBuffer());
  const text = new TextDecoder();
  const valid = pdf
    ? text.decode(bytes.subarray(0, 5)) === "%PDF-" && text.decode(bytes.subarray(-1024)).includes("%%EOF")
    : bytes.length > 20 && text.decode(bytes.subarray(0, 4)) === "RIFF" &&
      new DataView(bytes.buffer).getUint32(4, true) === size - 8 &&
      /^WEBPVP8[ XL]$/.test(text.decode(bytes.subarray(8, 16)));
  if (!valid || size !== bytes.length) return fail(400, "文件损坏或格式不匹配");
  const saved = await env.FILES.put(key, bytes, {
    onlyIf: { etagDoesNotMatch: "*" }, httpMetadata: { contentType: mime },
  });
  if (!saved) {
    // Repeating a failed upload can reuse an identical page, never overwrite an object.
    const previous = await env.FILES.get(key);
    if (!previous || previous.size !== size || !(await previous.bytes()).every((v, i) => v === bytes[i])) {
      return fail(409, "已有不同内容，不能覆盖");
    }
  }
  return null;
}

async function previewBytes(bucket: R2Bucket, id: string, pages: number) {
  const prefix = `previews/${id}/`;
  const { objects } = await bucket.list({ prefix, limit: 1000 });
  const sizes = new Map(objects.map(item => [item.key, item.size]));
  let total = 0;
  for (let n = 1; n <= pages; n++) {
    const bytes = sizes.get(`${prefix}${n}.webp`);
    if (!bytes) return 0;
    total += bytes;
  }
  return total;
}

// The caller must authenticate the owner before dispatching here.
export async function adminResources(request: Request, env: Env, path: string): Promise<Response> {
  const { DB, FILES } = env;
  const { method } = request;
  if (path === "/courses" && method === "GET") return Response.json(await courseList(DB, true));
  if ((path === "/courses" || path === "/files") && method === "POST") return create(request, DB, path);

  const match = /^\/files\/([\w-]+)(?:\/(pdf|publish|pages\/([1-9]\d*)))?$/.exec(path);
  if (!match) return fail(404, "资料不存在");
  const [, id, action, page] = match;
  const file = await lookup(DB, id);
  if (!file || (file.status === "deleting" && method !== "DELETE")) return fail(404, "资料不存在");
  const { pdfKey, hasPreviews, hidden, viewOnly } = access(file);
  const draft = file.status === "draft";

  if (method === "GET" && action === "pdf") {
    const pdf = pdfKey && await FILES.get(pdfKey);
    if (!pdf) return fail(404, "没有可用的 PDF");
    return new Response(pdf.body, { headers: {
      "Content-Type": "application/pdf", "Content-Disposition": "attachment", "Cache-Control": "no-store",
    } });
  }

  const publish = method === "POST" && action === "publish";
  const edit = method === "PATCH" && !action;
  const remove = method === "DELETE" && !action;
  const put = method === "PUT" && (action === "pdf" || !!page);
  if (!publish && !edit && !remove && !put) return fail(405, "不支持该操作");
  if ((publish || edit) && publish !== draft) return fail(409, "请检查发布状态");

  if (!file.status) {
    await DB.prepare(`INSERT OR IGNORE INTO resource_access(id, status, hidden, view_only, has_previews, pdf_key)
      VALUES (?, 'ready', 0, ?, ?, ?)`).bind(id, +viewOnly, +hasPreviews, pdfKey).run();
  }

  if (remove) {
    const draftOnly = new URL(request.url).searchParams.get("draft") === "1";
    const row = await DB.prepare(`UPDATE resource_access SET status = 'deleting'
      WHERE id = ? AND (? = 0 OR status = 'draft') RETURNING id`).bind(id, +draftOnly).first();
    if (!row) return fail(409, "已发布资料不能按草稿清除");
    // Hide first. If storage is unavailable the owner can retry the same DELETE.
    const keys = Array.from({ length: file.pages }, (_, i) => `previews/${id}/${i + 1}.webp`);
    await FILES.delete([id + ".pdf", `approved/${id}.pdf`, ...keys]);
    await DB.batch([
      DB.prepare("DELETE FROM resources WHERE id = ?").bind(id),
      DB.prepare("DELETE FROM file_views WHERE id = ?").bind(id),
      DB.prepare("DELETE FROM file_downloads WHERE id = ?").bind(id),
      DB.prepare("DELETE FROM file_likes WHERE id = ?").bind(id),
    ]);
    return ok();
  }

  if (put && action === "pdf") {
    if (pdfKey || (draft && viewOnly)) return fail(409, "只读草稿不接收 PDF，已有文件不可替换");
    // A file converted from preview-only must never gain access to a stale legacy PDF.
    const key = draft ? id + ".pdf" : `approved/${id}.pdf`;
    const error = await upload(request, env, key, true);
    if (error) return error;
    await DB.prepare("UPDATE resource_access SET pdf_key = ? WHERE id = ? AND pdf_key IS NULL")
      .bind(key, id).run();
    return ok();
  }
  if (put && page) {
    if (Number(page) > file.pages) return fail(400, "页码超出范围");
    if (hasPreviews || (draft && !viewOnly)) return fail(409, "不能覆盖已发布预览或向下载草稿添加页面");
    return await upload(request, env, `previews/${id}/${page}.webp`, false) ?? ok();
  }

  const changes = publish ? {} : await form(request);
  const input = changes && fields({ ...file, hidden, viewOnly, ...changes });
  if (!input) return fail(400, "请检查资料信息");
  if (input.course !== file.course && !await DB.prepare("SELECT slug FROM courses WHERE slug = ?").bind(input.course).first()) {
    return fail(400, "学科不存在");
  }
  let bytes = file.bytes;
  if (publish || input.viewOnly !== viewOnly) {
    if (input.viewOnly) {
      bytes = await previewBytes(FILES, id, file.pages);
      if (!bytes) return fail(409, "请先上传所有预览页");
    } else {
      const pdf = pdfKey && await FILES.head(pdfKey);
      if (!pdf) return fail(409, "请先上传审核通过的 PDF");
      bytes = pdf.size;
    }
  }
  const [state] = await DB.batch([
    DB.prepare(`UPDATE resource_access SET status = 'ready', hidden = ?, view_only = ?, has_previews = ?
      WHERE id = ? AND status = ? RETURNING id`)
      .bind(+input.hidden, +input.viewOnly, +(hasPreviews || input.viewOnly), id, draft ? "draft" : "ready"),
    DB.prepare(`UPDATE resources SET name = ?, course = ?, type = ?, subtype = ?, bytes = ?
      WHERE id = ? AND EXISTS(SELECT 1 FROM resource_access WHERE id = ? AND status = 'ready')`)
      .bind(input.name, input.course, input.type, input.subtype, bytes, id, id),
  ]);
  return state.results.length ? ok() : fail(409, "发布状态已改变，请刷新列表");
}
