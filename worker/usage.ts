import type { BucketUsage, Metric, R2Billing, UsageReport } from "../src/data/usage";

export interface UsageEnv {
  CF_ACCOUNT_ID?: string;
  CF_ANALYTICS_TOKEN?: string;
  CF_BILLING_TOKEN?: string;
  CF_D1_ID?: string;
  CF_R2_BUCKET?: string;
  FILES?: R2Bucket;
}

const endpoint = "https://api.cloudflare.com/client/v4";
const missingBucket: BucketUsage = { bucketBytes: null, objectCount: null, storageSource: null };
const metric = (n: unknown): Metric => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;

// Account-wide Standard requests in the current UTC calendar month, not invoice units.
// https://developers.cloudflare.com/r2/pricing/
const classA = new Set(["ListBuckets", "PutBucket", "ListObjects", "PutObject", "CopyObject",
  "CompleteMultipartUpload", "CreateMultipartUpload", "LifecycleStorageTierTransition", "ListMultipartUploads",
  "UploadPart", "UploadPartCopy", "ListParts", "PutBucketEncryption", "PutBucketCors", "PutBucketLifecycleConfiguration"]);
const classB = new Set(["HeadBucket", "HeadObject", "GetObject", "UsageSummary",
  "GetBucketEncryption", "GetBucketLocation", "GetBucketCors", "GetBucketLifecycleConfiguration"]);

type Operation = {
  dimensions: { actionType: string; storageClass: string; responseStatusCode: number };
  sum: { requests: number };
};

function operations(rows: Operation[] | null) {
  if (!rows?.length || rows.length >= 10000) return null;
  let a = 0, b = 0, seen = false;
  for (const row of rows) {
    const d = row?.dimensions;
    const count = metric(row?.sum?.requests);
    if (count === null || !d?.actionType || !d.storageClass || metric(d.responseStatusCode) === null) return null;
    if (d.storageClass !== "Standard" || [401, 403].includes(d.responseStatusCode)) continue;
    if (classA.has(d.actionType)) a += count;
    else if (classB.has(d.actionType)) b += count;
    else continue;
    seen = true;
  }
  return seen ? { classA: metric(a), classB: metric(b) } : null;
}

// Only consult the site's private bucket when the analytics snapshot is missing or lagging.
async function listBucket(bucket: R2Bucket): Promise<BucketUsage> {
  let cursor: string | undefined;
  let bucketBytes = 0, objectCount = 0;
  for (let i = 0; i < 5; i++) {
    const result = await bucket.list({ limit: 1000, cursor });
    for (const item of result.objects) {
      if (!item.storageClass || metric(item.size) === null) return missingBucket;
      if (item.storageClass !== "Standard") continue;
      bucketBytes += item.size;
      objectCount++;
    }
    if (!result.truncated) return { bucketBytes, objectCount, storageSource: "objects" };
    if (!result.cursor || result.cursor === cursor) break;
    cursor = result.cursor;
  }
  return missingBucket;
}

type Storage = { payloadSize: number; metadataSize: number };
type R2Metrics = { standard: { published: Storage; uploaded: Storage } };
type Database = { uuid: string; file_size: number };
type Sample<T> = { dimensions: { datetime: string; bucketName?: string; databaseId?: string }; max: T };

// Storage is a gauge. Sum only the last sample for each resource, never a series of snapshots.
function latest<T>(rows: Sample<T>[] | null, key: "bucketName" | "databaseId") {
  if (!rows?.length || rows.length >= 10000) return null;
  const resources = new Map<string, Sample<T>>();
  for (const row of rows) {
    const id = row?.dimensions?.[key];
    if (!id || !row.max || !Number.isFinite(Date.parse(row.dimensions.datetime))) return null;
    const last = resources.get(id);
    if (!last || Date.parse(row.dimensions.datetime) > Date.parse(last.dimensions.datetime)) resources.set(id, row);
  }
  return resources;
}

type Charge = {
  ServiceFamilyName: string; ServiceName: string; ChargeCategory: string; ConsumedUnit: string;
  ConsumedQuantity: number; BillingPeriodStart: string; ChargePeriodEnd: string;
};

function storageBill(rows: Charge[] | undefined): R2Billing {
  if (!Array.isArray(rows)) return { status: "unavailable" };
  const storage = rows.filter(row => row?.ChargeCategory === "Usage"
    && /\bR2\b/i.test(row.ServiceFamilyName + " " + row.ServiceName)
    && /storage/i.test(row.ServiceName) && !/infrequent|\bIA\b/i.test(row.ServiceName)
    && /^GB[ -]?months?$/i.test(row.ConsumedUnit));
  if (!storage.length) return { status: "pending" };
  const start = storage[0].BillingPeriodStart;
  let gbMonths = 0, through = 0;
  for (const row of storage) {
    const end = Date.parse(row.ChargePeriodEnd);
    if (row.BillingPeriodStart !== start || !(end > Date.parse(start))
      || !Number.isFinite(row.ConsumedQuantity) || row.ConsumedQuantity < 0) return { status: "unavailable" };
    gbMonths += row.ConsumedQuantity;
    through = Math.max(through, end);
  }
  return { status: "ready", start: start.slice(0, 10), through: new Date(through).toISOString(), gbMonths };
}

export async function usage(env: UsageEnv): Promise<UsageReport> {
  const checkedAt = new Date().toISOString();
  const dayStart = checkedAt.slice(0, 10) + "T00:00:00.000Z";
  const monthStart = checkedAt.slice(0, 7) + "-01T00:00:00.000Z";
  const account = env.CF_ACCOUNT_ID;
  const token = env.CF_ANALYTICS_TOKEN;
  const report: UsageReport = {
    configured: !!(account && token), checkedAt, dayStart, monthStart,
    d1: { rowsRead: null, rowsWritten: null, accountBytes: null, accountSource: null, databaseBytes: null },
    r2: { ...missingBucket, standardBytes: null, accountSource: null, classA: null, classB: null, billing: { status: "unconfigured" } },
    workerRequests: null,
  };
  if (!account || !token) return report;

  async function read<T>(path: string, body?: string, credential = token) {
    try {
      const r = await fetch(endpoint + path, {
        method: body ? "POST" : "GET", body, redirect: "manual", signal: AbortSignal.timeout(5000),
        headers: { Authorization: "Bearer " + credential, "Content-Type": "application/json" },
      });
      if (!r.ok) return null;
      const json = await r.json<T & { success?: boolean; errors?: unknown[] }>();
      if (json.errors?.length || json.success === false || (!body && json.success !== true)) return null;
      return json;
    } catch {
      return null;
    }
  }

  const rest = "/accounts/" + encodeURIComponent(account) + "/";
  const recent = new Date(Date.parse(checkedAt) - 24 * 3600000).toISOString();
  async function graph<T>(dataset: string, start: string, fields: string) {
    const filter = dataset === "r2StorageAdaptiveGroups" ? ', storageClass: "Standard"' : "";
    const query = `query Usage($account: string!, $start: Time!, $end: Time!) {
      viewer { accounts(filter: { accountTag: $account }) {
        ${dataset}(limit: 10000, filter: { datetime_geq: $start, datetime_leq: $end${filter} }) {
          ${fields}
        }
      } }
    }`;
    const variables = { account, start, end: checkedAt };
    const response = await read<{ data: { viewer: { accounts: Record<string, T[]>[] } } }>(
      "/graphql", JSON.stringify({ query, variables }),
    );
    const accounts = response?.data?.viewer?.accounts;
    const rows = accounts?.length === 1 ? accounts[0]?.[dataset] : null;
    return Array.isArray(rows) && rows.length ? rows : null;
  }

  const [daily, workers, ops, databases, sizes, snapshots] = await Promise.all([
    graph<{ sum: { rowsRead: number; rowsWritten: number } }>("d1AnalyticsAdaptiveGroups", dayStart, "sum { rowsRead rowsWritten }"),
    graph<{ sum: { requests: number } }>("workersInvocationsAdaptive", dayStart, "sum { requests }"),
    graph<Operation>("r2OperationsAdaptiveGroups", monthStart,
      "dimensions { actionType storageClass responseStatusCode } sum { requests }"),
    read<{ result: Database[]; result_info: { total_count: number } }>(rest + "d1/database?fields=uuid,file_size&per_page=1000"),
    read<{ result: R2Metrics }>(rest + "r2/metrics"),
    graph<Sample<Storage & { objectCount: number }>>("r2StorageAdaptiveGroups", recent,
      "dimensions { bucketName datetime } max { payloadSize metadataSize objectCount }"),
  ]);
  if (env.CF_BILLING_TOKEN) {
    const bill = await read<{ result: Charge[] }>(rest + "billable-usage", undefined, env.CF_BILLING_TOKEN);
    report.r2.billing = storageBill(bill?.result);
  }

  if (daily?.length === 1) {
    report.d1.rowsRead = metric(daily[0]?.sum?.rowsRead);
    report.d1.rowsWritten = metric(daily[0]?.sum?.rowsWritten);
  }
  if (workers?.length === 1) report.workerRequests = metric(workers[0]?.sum?.requests);
  Object.assign(report.r2, operations(ops));

  const dbs = databases?.result;
  if (Array.isArray(dbs) && dbs.length && dbs.every(db => db?.uuid && metric(db.file_size) !== null)) {
    report.d1.databaseBytes = metric(dbs.find(db => db.uuid === env.CF_D1_ID)?.file_size);
    if (report.d1.databaseBytes !== null && dbs.length === databases?.result_info?.total_count
      && new Set(dbs.map(db => db.uuid)).size === dbs.length) {
      report.d1.accountBytes = metric(dbs.reduce((sum, db) => sum + db.file_size, 0));
      report.d1.accountSource = "api";
    }
  }
  if (env.CF_D1_ID && report.d1.accountBytes === null) {
    const samples = latest(await graph<Sample<{ databaseSizeBytes: number }>>("d1StorageAdaptiveGroups", recent,
      "dimensions { databaseId datetime } max { databaseSizeBytes }"), "databaseId");
    report.d1.databaseBytes ??= metric(samples?.get(env.CF_D1_ID)?.max.databaseSizeBytes);
    if (samples?.has(env.CF_D1_ID)) {
      const values = Array.from(samples.values(), row => row.max.databaseSizeBytes);
      if (values.every(n => metric(n) !== null)) {
        report.d1.accountBytes = metric(values.reduce((sum, n) => sum + n, 0));
        report.d1.accountSource = "analytics";
      }
    }
  }

  const buckets = latest(snapshots, "bucketName");
  const sample = env.CF_R2_BUCKET ? buckets?.get(env.CF_R2_BUCKET)?.max : null;
  if (metric(sample?.payloadSize) !== null && metric(sample?.objectCount) && sample) {
    Object.assign(report.r2, { bucketBytes: sample.payloadSize, objectCount: sample.objectCount, storageSource: "analytics" });
  } else if (env.FILES) {
    Object.assign(report.r2, await listBucket(env.FILES).catch(() => missingBucket));
  }

  // Never use a bucket as the account total, or a current snapshot as GB-month usage.
  const s = sizes?.result?.standard;
  const parts = [s?.published?.payloadSize, s?.published?.metadataSize, s?.uploaded?.payloadSize, s?.uploaded?.metadataSize];
  if (parts.every(n => metric(n) !== null)) {
    const bytes = parts.reduce<number>((sum, n) => sum + Number(n), 0);
    if (bytes >= (report.r2.bucketBytes ?? 0) && (bytes > 0 || report.r2.objectCount === 0)) {
      report.r2.standardBytes = metric(bytes);
      report.r2.accountSource = "api";
    }
  }
  if (report.r2.standardBytes === null && buckets && sample) {
    const values = Array.from(buckets.values(), row => [row.max.payloadSize, row.max.metadataSize]).flat();
    if (values.every(n => metric(n) !== null)) {
      const bytes = metric(values.reduce((sum, n) => sum + n, 0));
      if (bytes !== null && bytes >= (report.r2.bucketBytes ?? 0)) {
        report.r2.standardBytes = bytes;
        report.r2.accountSource = "analytics";
      }
    }
  }
  return report;
}
