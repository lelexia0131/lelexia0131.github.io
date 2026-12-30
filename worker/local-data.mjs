import { readFile, readdir } from "node:fs/promises";
import { catalog } from "./catalog.mjs";
import { downloadable } from "./access.ts";

export async function migrate(DB) {
  for (const file of ["schema", "resources", "content", "auth", "messages", "announcements"]) {
    const sql = await readFile(new URL(file + ".sql", import.meta.url), "utf8");
    await DB.batch(sql.split(";").filter(s => s.trim()).map(s => DB.prepare(s)));
  }
}

// Loading reviewed local materials must not reset edits made in the admin panel.
export async function seedCatalog(DB, FILES) {
  const existing = new Set((await DB.prepare("SELECT id FROM resources").all()).results.map(row => row.id));
  const statements = [];
  let count = 0;
  for (const [position, course] of catalog.entries()) {
    statements.push(DB.prepare("INSERT OR IGNORE INTO courses (slug, name, position) VALUES (?, ?, ?)")
      .bind(course.slug, course.name, position));
    const files = course.files.toSorted((a, b) => (b.order ?? 0) - (a.order ?? 0));
    for (const [index, file] of files.entries()) {
      const id = `${course.slug}-${file.id}`;
      if (existing.has(id)) continue;
      const name = [file.prefix, course.name, file.title].filter(Boolean).join(" ");
      let bytes = 0;
      let pages = file.pages;
      let labels;
      if (!downloadable(file.type)) {
        const dir = new URL(`../materials/readonly/${id}/`, import.meta.url);
        const entries = await readdir(dir);
        pages = entries.filter(name => /^[1-9]\d*\.webp$/.test(name)).length;
        if (!pages) throw new Error(`Missing preview pages for ${id}`);
        if (entries.includes("index.json")) {
          labels = JSON.parse(await readFile(new URL("index.json", dir), "utf8"));
          if (labels.length !== pages) throw new Error(`Page index mismatch for ${id}`);
        }
        for (let page = 1; page <= pages; page++) {
          const image = await readFile(new URL(`${page}.webp`, dir));
          if (image.toString("ascii", 8, 12) !== "WEBP") throw new Error(`Invalid image for ${id}`);
          await FILES.put(`previews/${id}/${page}.webp`, image, { httpMetadata: { contentType: "image/webp" } });
          bytes += image.length;
        }
      } else {
        const pdf = await readFile(new URL(`../materials/${id}.pdf`, import.meta.url));
        await FILES.put(`${id}.pdf`, pdf, { httpMetadata: { contentType: "application/pdf" } });
        bytes = pdf.length;
      }
      statements.push(DB.prepare("INSERT INTO resources (id, course, name, type, subtype, bytes, pages, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(id, course.slug, name, file.type, file.subtype ?? null, bytes, pages, index));
      if (labels) statements.push(DB.prepare("INSERT INTO page_labels VALUES (?, ?)").bind(id, JSON.stringify(labels)));
      count++;
    }
  }
  if (statements.length) await DB.batch(statements);
  return count;
}
