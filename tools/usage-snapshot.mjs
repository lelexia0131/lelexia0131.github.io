// Explicit, read-only local command. The isolated preview never receives Wrangler credentials.
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { usage } from "../worker/usage.ts";

function wrangler(...args) {
  return JSON.parse(execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", ...args, "--json"], {
    encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  }));
}

const { accounts } = wrangler("whoami");
if (accounts.length !== 1) throw new Error("请先选择博客所属的 Cloudflare 账户。");
const account = accounts[0].id;
const { token } = wrangler("auth", "token");
const config = JSON.parse(await readFile("wrangler.production.jsonc", "utf8"));
const bucket = config.r2_buckets.find(item => item.binding === "FILES").bucket_name;
const database = config.d1_databases.find(item => item.binding === "DB").database_id;
const report = await usage({
  CF_ACCOUNT_ID: account, CF_ANALYTICS_TOKEN: token, CF_D1_ID: database, CF_R2_BUCKET: bucket,
  FILES: {
    async list({ limit, cursor }) {
      const params = new URLSearchParams({ per_page: String(limit) });
      if (cursor) params.set("cursor", cursor);
      const response = await fetch(
        "https://api.cloudflare.com/client/v4/accounts/" + account + "/r2/buckets/" + encodeURIComponent(bucket) + "/objects?" + params,
        { headers: { Authorization: "Bearer " + token }, redirect: "error", signal: AbortSignal.timeout(10000) },
      );
      if (!response.ok) throw new Error("R2 清单暂不可用");
      const { result, result_info } = await response.json();
      return {
        objects: result.map(item => ({ size: item.size, storageClass: item.storage_class })),
        cursor: result_info?.cursor, truncated: !!result_info?.cursor,
      };
    },
  },
});
const snapshot = JSON.stringify({ ...report, snapshot: true }, null, 2);
if ([account, token, database].some(value => snapshot.includes(value))) throw new Error("拒绝写入未脱敏数据");
if ([report.d1.rowsRead, report.r2.classA, report.workerRequests, report.r2.bucketBytes].every(v => v === null)) {
  throw new Error("用量暂不可用，保留上一次快照。");
}
await mkdir(".tmp", { recursive: true });
await writeFile(".tmp/admin-usage.json", snapshot);
console.log("已保存 Cloudflare 只读用量快照", report.checkedAt);
