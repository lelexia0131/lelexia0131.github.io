import { hasFields, profile, validProfile, type SiteContent } from "../src/data/content";
import { projects, validProjects } from "../src/data/projects";

function valid(value: unknown): value is SiteContent {
  return hasFields(value, ["profile", "projects"]) && validProfile(value.profile) && validProjects(value.projects);
}

export async function readContent(db: D1Database): Promise<SiteContent> {
  try {
    const json = await db.prepare("SELECT data FROM site_content WHERE id = 1").first<string>("data");
    const value: unknown = json && JSON.parse(json);
    // Older saved profiles predate Score Radar. Validate the complete list before using it.
    if (hasFields(value, ["profile", "projects"]) && Array.isArray(value.projects) && value.projects.length === 2) {
      value.projects.push(projects[2]);
    }
    if (valid(value)) return value;
  } catch {
    // The public site can run before the content migration is installed.
  }
  return { profile, projects };
}

export async function publicContent(db: D1Database, path: string): Promise<Response> {
  if (path !== "/profile" && path !== "/projects") return new Response(null, { status: 404 });
  const content = await readContent(db);
  return Response.json(path === "/profile" ? content.profile : content.projects);
}

export async function saveContent(request: Request, db: D1Database): Promise<Response> {
  const value: unknown = await request.json().catch(() => null);
  if (!valid(value)) return Response.json({ error: "请检查简介、作品内容和发布信息。" }, { status: 400 });
  await db.prepare("INSERT INTO site_content (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data")
    .bind(JSON.stringify(value)).run();
  return Response.json(value);
}
