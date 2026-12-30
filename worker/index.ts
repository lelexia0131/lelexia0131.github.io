import { projects } from "../src/data/projects";
import { downloadable } from "./access";

interface Env {
  DB: D1Database;
  FILES: R2Bucket;
}

interface Resource {
  id: string;
  name: string;
  type: string;
  subtype: string | null;
  bytes: number;
  pages: number;
  views: number;
  downloads: number;
  viewOnly: boolean;
  labels?: string[];
}

async function courses(db: D1Database) {
  const { results } = await db.prepare(`
    SELECT c.slug, c.name AS courseName, r.id, r.name, r.type, r.subtype, r.bytes, r.pages, p.labels,
           COALESCE(v.views, 0) AS views, COALESCE(d.downloads, 0) AS downloads
    FROM courses c JOIN resources r ON r.course = c.slug
    LEFT JOIN page_labels p ON p.resource_id = r.id
    LEFT JOIN file_views v ON v.id = r.id
    LEFT JOIN file_downloads d ON d.id = r.id
    ORDER BY c.position, c.slug, r.position, r.id
  `).all<Omit<Resource, "viewOnly" | "labels"> & { slug: string; courseName: string; labels: string | null }>();
  const list = new Map<string, { slug: string; name: string; files: Resource[] }>();
  for (const { slug, courseName, labels, ...file } of results) {
    if (!list.has(slug)) list.set(slug, { slug, name: courseName, files: [] });
    list.get(slug)!.files.push({
      ...file, viewOnly: !downloadable(file.type), labels: labels ? JSON.parse(labels) : undefined,
    });
  }
  return Response.json([...list.values()]);
}

function parseRange(value: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  const offset = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return offset <= end ? { offset, length: end - offset + 1 } : null;
}

async function material(request: Request, env: Env, id: string, download: boolean, page?: string) {
  const file = await env.DB.prepare("SELECT name, type, bytes, pages FROM resources WHERE id = ?")
    .bind(id).first<Pick<Resource, "name" | "type" | "bytes" | "pages">>();
  if (!file) return new Response(null, { status: 404 });
  if (!downloadable(file.type)) {
    if (download || !page) return new Response(null, { status: 403 });
    if (Number(page) > file.pages) return new Response(null, { status: 404 });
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
  if (page) return new Response(null, { status: 404 });
  const value = request.headers.get("Range");
  const range = value === null ? undefined : parseRange(value, file.bytes);
  if (range === null) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${file.bytes}` } });
  }

  const key = `${id}.pdf`;
  const object: { size: number; body?: ReadableStream } | null = request.method === "HEAD"
    ? await env.FILES.head(key)
    : await env.FILES.get(key, { range });
  if (!object) return new Response(null, { status: 404 });
  if (object.size !== file.bytes) return new Response(null, { status: 503 });

  const filename = encodeURIComponent(`${file.name}.pdf`).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16));
  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Content-Type": "application/pdf",
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${key}"; filename*=UTF-8''${filename}`,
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

async function releaseDownloads(db: D1Database) {
  const current = projects.find(project => project.slug === "fiverealms")?.release;
  const asset = current?.packages.find(pkg => pkg.platform === "Windows")?.file;
  if (!current || !asset) return;
  const cached = await db.prepare(`
    SELECT downloads, updated_at > unixepoch() - 3600 AS fresh FROM release_cache WHERE asset = ?
  `).bind(asset).first<{ downloads: number; fresh: number }>();
  if (cached?.fresh) return cached.downloads;
  const response = await fetch(`https://api.github.com/repos/lelexia0131/FiveRealms/releases/tags/v${current.version}`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "Lelexia-Blog" },
    signal: AbortSignal.timeout(3000),
  }).catch(() => null);
  if (!response || response.status >= 500 || response.status === 403 || response.status === 429) {
    return cached?.downloads;
  }
  if (!response.ok) return;
  const release = await response.json<{
    draft: boolean;
    prerelease: boolean;
    assets: { name: string; download_count: number }[];
  }>();
  if (release.draft || release.prerelease) return;
  const count = release.assets.find(item => item.name === asset)?.download_count;
  if (count === undefined || !Number.isSafeInteger(count) || count < 0) return;
  await db.prepare(`
    INSERT OR REPLACE INTO release_cache (asset, downloads, updated_at) VALUES (?, ?, unixepoch())
  `).bind(asset, count).run();
  return count;
}

async function route(request: Request, env: Env) {
  const { pathname, searchParams } = new URL(request.url);
  const { method } = request;
  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: {
      "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Range",
    } });
  }
  if (pathname === "/api/courses" && method === "GET") return courses(env.DB);
  const visit = /^\/api\/files\/([\w-]+)\/view$/.exec(pathname);
  if (visit && method === "POST") {
    const row = await env.DB.prepare(`
      INSERT INTO file_views (id, views) SELECT id, 1 FROM resources WHERE id = ?
      ON CONFLICT(id) DO UPDATE SET views = views + 1
      RETURNING views
    `).bind(visit[1]).first<{ views: number }>();
    return row ? Response.json(row) : new Response(null, { status: 404 });
  }
  const file = /^\/api\/files\/([\w-]+)(?:\/pages\/([1-9]\d*))?$/.exec(pathname);
  if (file && (method === "GET" || method === "HEAD")) {
    return material(request, env, file[1], searchParams.get("download") === "1", file[2]);
  }

  const metric = /^\/api\/(visit|like)\/(site|fiverealms|wildgrid)$/.exec(pathname);
  if (!metric || (metric[1] === "like" && metric[2] === "site")) return new Response(null, { status: 404 });
  if (method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const [, action, slug] = metric;
  const column = action === "like" ? "likes" : "views";
  const totals = await env.DB.prepare(`
    INSERT INTO metrics (slug, ${column}) VALUES (?, 1)
    ON CONFLICT(slug) DO UPDATE SET ${column} = ${column} + 1
    RETURNING views, likes
  `).bind(slug).first<{ views: number; likes: number }>();
  if (!totals) return new Response(null, { status: 503 });
  if (action === "like") return Response.json({ likes: totals.likes });
  if (slug === "site") return Response.json({ views: totals.views });
  const downloads = slug === "fiverealms" ? await releaseDownloads(env.DB).catch(() => undefined) : undefined;
  return Response.json({ ...totals, downloads });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (origin && origin !== "https://blog.lelexia.ccwu.cc" && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      return new Response(null, { status: 403 });
    }
    const response = await route(request, env).catch(() => new Response(null, { status: 503 }));
    if (origin) response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Access-Control-Expose-Headers", "Content-Disposition, Content-Range, Accept-Ranges, X-Downloads");
    response.headers.set("Vary", "Origin");
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("X-Content-Type-Options", "nosniff");
    return response;
  },
} satisfies ExportedHandler<Env>;
