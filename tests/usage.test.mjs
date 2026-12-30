import { test } from "node:test";
import assert from "node:assert/strict";
import { usage } from "../worker/usage.ts";

test("Cloudflare usage stays private, excludes rejected operations and handles delayed totals", async t => {
  const failed = new Set();
  const data = {
    d1AnalyticsAdaptiveGroups: [{ sum: { rowsRead: 5000, rowsWritten: 123 } }],
    workersInvocationsAdaptive: [{ sum: { requests: 52 } }],
    r2StorageAdaptiveGroups: [],
    r2OperationsAdaptiveGroups: [
      ["PutObject", 200, 15], ["GetObject", 200, 3002], ["GetObject", 403, 9], ["DeleteObject", 200, 17],
    ].map(([actionType, responseStatusCode, requests]) => ({
      dimensions: { actionType, responseStatusCode, storageClass: "Standard" }, sum: { requests },
    })),
  };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(new URL(url).origin, "https://api.cloudflare.com");
    if (url.endsWith("/graphql")) {
      const { query } = JSON.parse(init.body);
      const dataset = Object.keys(data).find(k => query.includes(k));
      if (!dataset || failed.has(dataset)) return new Response(null, { status: 403 });
      return Response.json({ data: { viewer: { accounts: [{ [dataset]: data[dataset] }] } } });
    }
    if (url.includes("/d1/database")) return Response.json({
      success: true, result_info: { total_count: 2 },
      result: [{ uuid: "test-db", file_size: 65536 }, { uuid: "other", file_size: 1024 }],
    });
    const empty = { metadataSize: 0, payloadSize: 0, objects: 0 };
    return Response.json({ success: true, result: { standard: { published: empty, uploaded: empty } } });
  });
  const env = {
    CF_ACCOUNT_ID: "test-account", CF_ANALYTICS_TOKEN: "test-scope", CF_D1_ID: "test-db", CF_R2_BUCKET: "test-bucket",
    FILES: { async list() { return { truncated: false, objects: [{ storageClass: "Standard", size: 20000000 }] }; } },
  };
  const result = await usage(env);
  assert.equal(result.d1.databaseBytes, 65536);
  assert.equal(result.d1.accountBytes, 66560);
  assert.equal(result.d1.rowsWritten, 123);
  assert.equal(result.r2.bucketBytes, 20000000);
  assert.equal(result.r2.standardBytes, null);
  assert.equal(result.r2.classA, 15);
  assert.equal(result.r2.classB, 3002);
  assert.equal(result.workerRequests, 52);
  assert.doesNotMatch(JSON.stringify(result), /test-account|test-scope|test-db|test-bucket/);
  failed.add("d1AnalyticsAdaptiveGroups");
  assert.equal((await usage(env)).d1.rowsRead, null);
  assert.equal((await usage({})).configured, false);
});
