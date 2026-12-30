import type { BucketUsage, Metric, UsageReport } from "../src/data/usage";

export interface UsageEnv {
  CF_ACCOUNT_ID?: string;
  CF_ANALYTICS_TOKEN?: string;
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

export async function usage(env: UsageEnv): Promise<UsageReport> {
  const checkedAt = new Date().toISOString();
  const dayStart = checkedAt.slice(0, 10) + "T00:00:00.000Z";
  const monthStart = checkedAt.slice(0, 7) + "-01T00:00:00.000Z";
  const account = env.CF_ACCOUNT_ID;
  const token = env.CF_ANALYTICS_TOKEN;
  const report: UsageReport = {
    configured: !!(account && token), checkedAt, dayStart, monthStart,
    d1: { rowsRead: null, rowsWritten: null, accountBytes: null, databaseBytes: null },
    r2: { ...missingBucket, standardBytes: null, classA: null, classB: null },
    workerRequests: null,
  };
  if (!account || !token) return report;

  async function read<T>(path: string, body?: string) {
    try {
      const r = await fetch(endpoint + path, {
        method: body ? "POST" : "GET", body, redirect: "manual", signal: AbortSignal.timeout(5000),
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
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
  async function graph<T>(dataset: string, start: string, fields: string, snapshot?: { key: string; value: string }) {
    const filter = snapshot ? `, ${snapshot.key}: $target` : "";
    const order = snapshot ? ", orderBy: [datetime_DESC]" : "";
    const query = `query Usage($account: string!, $start: Time!, $end: Time!${snapshot ? ", $target: string!" : ""}) {
      viewer { accounts(filter: { accountTag: $account }) {
        ${dataset}(limit: ${snapshot ? 1 : 10000}, filter: { datetime_geq: $start, datetime_leq: $end${filter} }${order}) {
          ${fields}
        }
      } }
    }`;
    const variables = { account, start, end: checkedAt, target: snapshot?.value };
    const response = await read<{ data: { viewer: { accounts: Record<string, T[]>[] } } }>(
      "/graphql", JSON.stringify({ query, variables }),
    );
    const accounts = response?.data?.viewer?.accounts;
    const rows = accounts?.length === 1 ? accounts[0]?.[dataset] : null;
    return Array.isArray(rows) && rows.length ? rows : null;
  }

  const [daily, workers, ops, databases, sizes, snapshot] = await Promise.all([
    graph<{ sum: { rowsRead: number; rowsWritten: number } }>("d1AnalyticsAdaptiveGroups", dayStart, "sum { rowsRead rowsWritten }"),
    graph<{ sum: { requests: number } }>("workersInvocationsAdaptive", dayStart, "sum { requests }"),
    graph<Operation>("r2OperationsAdaptiveGroups", monthStart,
      "dimensions { actionType storageClass responseStatusCode } sum { requests }"),
    read<{ result: Database[]; result_info: { total_count: number } }>(rest + "d1/database?fields=uuid,file_size&per_page=1000"),
    read<{ result: R2Metrics }>(rest + "r2/metrics"),
    env.CF_R2_BUCKET && graph<{ max: { payloadSize: number; objectCount: number } }>("r2StorageAdaptiveGroups", recent,
      "dimensions { datetime } max { payloadSize objectCount }", { key: 'storageClass: "Standard", bucketName', value: env.CF_R2_BUCKET }),
  ]);

  if (daily?.length === 1) {
    report.d1.rowsRead = metric(daily[0]?.sum?.rowsRead);
    report.d1.rowsWritten = metric(daily[0]?.sum?.rowsWritten);
  }
  if (workers?.length === 1) report.workerRequests = metric(workers[0]?.sum?.requests);
  Object.assign(report.r2, operations(ops));

  const dbs = databases?.result;
  if (Array.isArray(dbs) && dbs.length && dbs.every(db => db?.uuid && metric(db.file_size) !== null)) {
    if (dbs.length === databases?.result_info?.total_count && new Set(dbs.map(db => db.uuid)).size === dbs.length) {
      report.d1.accountBytes = metric(dbs.reduce((sum, db) => sum + db.file_size, 0));
    }
    report.d1.databaseBytes = metric(dbs.find(db => db.uuid === env.CF_D1_ID)?.file_size);
  }
  if (env.CF_D1_ID && report.d1.databaseBytes === null) {
    const latest = await graph<{ max: { databaseSizeBytes: number } }>("d1StorageAdaptiveGroups", recent,
      "dimensions { datetime } max { databaseSizeBytes }", { key: "databaseId", value: env.CF_D1_ID });
    report.d1.databaseBytes = metric(latest?.[0]?.max?.databaseSizeBytes);
  }

  const sample = snapshot ? snapshot[0]?.max : null;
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
    }
  }
  return report;
}
