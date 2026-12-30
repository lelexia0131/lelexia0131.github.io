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

test("account storage combines the latest sample per resource, never the historical peaks", async t => {
  const time = Date.now();
  const sample = (dimensions, max, age = 0) => ({
    dimensions: { ...dimensions, datetime: new Date(time - age).toISOString() }, max,
  });
  const buckets = [
    sample({ bucketName: "blog-bucket" }, { payloadSize: 700, metadataSize: 4, objectCount: 3 }, 120000),
    sample({ bucketName: "another-bucket" }, { payloadSize: 300, metadataSize: 8, objectCount: 6 }),
    sample({ bucketName: "blog-bucket" }, { payloadSize: 400, metadataSize: 7, objectCount: 2 }),
  ];
  const databases = [
    sample({ databaseId: "blog-db" }, { databaseSizeBytes: 90 }),
    sample({ databaseId: "another-db" }, { databaseSizeBytes: 200 }),
    sample({ databaseId: "blog-db" }, { databaseSizeBytes: 120 }, 60000),
  ];
  const env = { CF_ACCOUNT_ID: "account-id", CF_ANALYTICS_TOKEN: "analytics", CF_R2_BUCKET: "blog-bucket", CF_D1_ID: "blog-db" };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (!url.endsWith("/graphql")) return new Response(null, { status: 403 });
    const { query } = JSON.parse(options.body);
    assert.doesNotMatch(query, /bucketName:|databaseId:/);
    if (query.includes("r2StorageAdaptiveGroups")) assert.match(query, /storageClass: "Standard"/);
    return Response.json({ data: { viewer: { accounts: [{ r2StorageAdaptiveGroups: buckets, d1StorageAdaptiveGroups: databases }] } } });
  });
  const r = await usage(env);
  assert.equal(r.r2.standardBytes, 715);
  assert.equal(r.r2.bucketBytes, 400);
  assert.equal(r.r2.objectCount, 2);
  assert.equal(r.d1.accountBytes, 290);
  assert.equal(r.d1.databaseBytes, 90);
  assert.equal(r.d1.accountSource, "analytics");
  assert.equal(r.r2.accountSource, "analytics");
  assert.doesNotMatch(JSON.stringify(r), /blog-|another-|account-id/);
  buckets[1].max.metadataSize = null;
  databases.length = 0;
  const incomplete = await usage(env);
  assert.equal(incomplete.r2.standardBytes, null);
  assert.equal(incomplete.d1.accountBytes, null);
});

test("only explicit Standard R2 usage in GB-months enters the account billing quota", async t => {
  const env = { CF_ACCOUNT_ID: "account-id", CF_ANALYTICS_TOKEN: "analytics", CF_BILLING_TOKEN: "only-billing" };
  const first = {
    ServiceFamilyName: "R2", ServiceName: "R2 Standard Storage", ChargeCategory: "Usage",
    BillingPeriodStart: "2026-12-17T00:00:00Z", ConsumedUnit: "GB-months", ConsumedQuantity: 1.2,
    ChargePeriodEnd: "2026-12-18T00:00:00Z", BillingAccountName: "private", CumulatedPricingQuantity: 450,
  };
  let rows = [
    first, { ...first, ChargePeriodEnd: "2026-12-19T00:00:00Z", ConsumedQuantity: 0.5 },
    { ...first, ServiceName: "R2 Infrequent Access Storage" }, { ...first, ConsumedUnit: "Count" },
    { ...first, ServiceName: "Workers Standard", ServiceFamilyName: "Workers" },
  ];
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const isBilling = url === "https://api.cloudflare.com/client/v4/accounts/account-id/billable-usage";
    requests.push([isBilling, options.headers.Authorization]);
    if (!isBilling) return new Response(null, { status: 403 });
    return rows ? Response.json({ success: true, result: rows }) : new Response(null, { status: 403 });
  });
  const report = await usage(env);
  assert.equal(requests.filter(([billing]) => billing).length, 1);
  for (const [billing, auth] of requests) assert.equal(auth, billing ? "Bearer only-billing" : "Bearer analytics");
  assert.equal(report.r2.billing.gbMonths, 1.7);
  assert.equal(report.r2.billing.start, "2026-12-17");
  assert.doesNotMatch(JSON.stringify(report), /private|only-billing|CumulatedPricingQuantity/);
  rows = [];
  assert.equal((await usage(env)).r2.billing.status, "pending");
  rows = [{ ...first, ConsumedQuantity: 0 }];
  assert.equal((await usage(env)).r2.billing.gbMonths, 0);
  rows = null;
  assert.equal((await usage(env)).r2.billing.status, "unavailable");
  assert.equal((await usage({ ...env, CF_BILLING_TOKEN: undefined })).r2.billing.status, "unconfigured");
});
