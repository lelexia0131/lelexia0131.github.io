import { createHash, randomUUID } from "node:crypto";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { migrate } from "../worker/local-data.mjs";

const bundle = await build({ entryPoints: ["worker/index.ts"], bundle: true, write: false, format: "esm" });
const site = "https://blog.example.test";
const api = "https://backend.example.test/api";

export async function preview(t, bindings = {}, outboundService = () => new Response(null, { status: 503 })) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    host: "127.0.0.1", compatibilityDate: "2026-10-01", modules: true,
    script: bundle.outputFiles[0].text, d1Databases: ["DB"], r2Buckets: ["FILES"],
    bindings: {
      ADMIN_ORIGIN: site, ADMIN_CALLBACK_URL: api + "/admin/callback", ADMIN_GITHUB_ID: "99",
      GITHUB_CLIENT_ID: "fixture", GITHUB_CLIENT_SECRET: "fixture-only", ...bindings,
    },
    outboundService,
  }));
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  await migrate(db);
  const token = randomUUID();
  await db.prepare("INSERT INTO admin_sessions VALUES (?, '99', unixepoch() + 600)")
    .bind(createHash("sha256").update(token).digest("base64url")).run();
  const call = owner => (path, method = "GET", data, extraHeaders = {}) => mf.dispatchFetch(
    api + (owner ? "/admin" : "") + path, {
      method, body: JSON.stringify(data), redirect: "manual",
      headers: {
        Origin: site, "Content-Type": "application/json",
        ...(owner && { "X-Admin-Request": "1", Cookie: "__Host-lelexia-session=" + token }),
        ...extraHeaders,
      },
    });
  return { db, admin: call(true), visitor: call(false) };
}
