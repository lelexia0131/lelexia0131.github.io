import { authorize, type AuthEnv } from "./auth";
import { adminAnnouncements, publicAnnouncements } from "./announcements";
import { adminMessages, messageStats, publicMessages, type MessageEnv } from "./messages";
import { readContent, saveContent, publicContent } from "./content";
import { adminResources, courseList, getMaterial } from "./resources";
import { usage, type UsageEnv } from "./usage";

interface Env extends AuthEnv, UsageEnv, MessageEnv {
  FILES: R2Bucket;
}

async function releaseDownloads(db: D1Database) {
  const current = (await readContent(db)).projects.find(project => project.slug === "fiverealms")?.release;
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

async function admin(request: Request, env: Env, path: string) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: {
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Admin-Request",
    } });
  }
  const response = await authorize(request, env, path);
  if (response) return response;
  if (path.startsWith("/announcements")) return adminAnnouncements(request, env.DB, path);
  if (path.startsWith("/messages") || path === "/guestbook/settings") return adminMessages(request, env, path);
  if (path === "/usage" && request.method === "GET") return Response.json(await usage(env));
  if (path === "/dashboard" && request.method === "GET") {
    const [courses, content, metrics, downloads, messages] = await Promise.all([
      courseList(env.DB, true), readContent(env.DB),
      env.DB.prepare("SELECT slug, views, likes FROM metrics").all<{ slug: string; views: number; likes: number }>(),
      releaseDownloads(env.DB).catch(() => undefined),
      messageStats(env.DB),
    ]);
    const counts = new Map(metrics.results.map(m => [m.slug, m]));
    const projects = content.projects.map(p => ({
      slug: p.slug, name: p.name, views: counts.get(p.slug)?.views ?? 0, likes: counts.get(p.slug)?.likes ?? 0,
      downloads: p.slug === "fiverealms" ? downloads ?? null : null,
    }));
    return Response.json({ siteViews: counts.get("site")?.views ?? 0, projects, courses, content, messages });
  }
  if (path === "/content" && request.method === "PUT") return saveContent(request, env.DB);
  return adminResources(request, env, path);
}

async function route(request: Request, env: Env) {
  const url = new URL(request.url);
  const { pathname, searchParams } = url;
  const { method } = request;
  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: {
      "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Range",
    } });
  }
  if (pathname.startsWith("/api/announcements") && method === "GET") return publicAnnouncements(env.DB, url);
  if (pathname.startsWith("/api/messages") || pathname === "/api/guestbook/settings") {
    const origin = request.headers.get("Origin");
    if (method === "POST" && (!origin || (env.ADMIN_ORIGIN && origin !== env.ADMIN_ORIGIN))) {
      return new Response(null, { status: 403 });
    }
    return publicMessages(request, env, pathname.slice(4));
  }
  if (pathname === "/api/courses" && method === "GET") return Response.json(await courseList(env.DB));
  if (pathname.startsWith("/api/content/") && method === "GET") return publicContent(env.DB, pathname.slice(12));
  const like = /^\/api\/files\/([\w-]+)\/like$/.exec(pathname);
  if (like && method === "POST") {
    const row = await env.DB.prepare(`
      INSERT INTO file_likes (id, likes) SELECT id, 1 FROM visible_resources WHERE id = ?
      ON CONFLICT(id) DO UPDATE SET likes = likes + 1
      RETURNING likes
    `).bind(like[1]).first<{ likes: number }>();
    return row ? Response.json(row) : new Response(null, { status: 404 });
  }
  const visit = /^\/api\/files\/([\w-]+)\/view$/.exec(pathname);
  if (visit && method === "POST") {
    const row = await env.DB.prepare(`
      INSERT INTO file_views (id, views) SELECT id, 1 FROM visible_resources WHERE id = ?
      ON CONFLICT(id) DO UPDATE SET views = views + 1
      RETURNING views
    `).bind(visit[1]).first<{ views: number }>();
    return row ? Response.json(row) : new Response(null, { status: 404 });
  }
  const file = /^\/api\/files\/([\w-]+)(?:\/pages\/([1-9]\d*))?$/.exec(pathname);
  if (file && (method === "GET" || method === "HEAD")) {
    return getMaterial(request, env, file[1], searchParams.get("download") === "1", file[2]);
  }

  const metric = /^\/api\/(visit|like)\/(site|fiverealms|wildgrid|score-radar)$/.exec(pathname);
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
    const path = new URL(request.url).pathname;
    if (path.startsWith("/api/admin/")) {
      if (origin && origin !== env.ADMIN_ORIGIN) return new Response(null, { status: 403 });
      const result = await admin(request, env, path.slice("/api/admin".length))
        .catch(reason => reason instanceof Response ? reason : Response.json({ error: "管理服务暂时不可用。" }, { status: 503 }));
      if (origin) {
        result.headers.set("Access-Control-Allow-Origin", origin);
        result.headers.set("Access-Control-Allow-Credentials", "true");
      }
      result.headers.set("Vary", "Origin");
      result.headers.set("Cache-Control", "no-store");
      result.headers.set("X-Content-Type-Options", "nosniff");
      result.headers.set("Referrer-Policy", "no-referrer");
      return result;
    }
    if (origin && origin !== env.ADMIN_ORIGIN && origin !== "https://blog.lelexia.ccwu.cc"
      && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      return new Response(null, { status: 403 });
    }
    const response = await route(request, env).catch(reason => reason instanceof Response ? reason : new Response(null, { status: 503 }));
    if (origin) response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Access-Control-Expose-Headers", "Content-Disposition, Content-Range, Accept-Ranges, X-Downloads");
    response.headers.set("Vary", "Origin");
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("X-Content-Type-Options", "nosniff");
    return response;
  },
} satisfies ExportedHandler<Env>;
