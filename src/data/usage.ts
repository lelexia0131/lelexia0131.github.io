export type Metric = number | null;
export type BucketUsage = { bucketBytes: Metric; objectCount: Metric; storageSource: "objects" | "analytics" | null };
type AccountSource = "api" | "analytics" | null;
export type R2Billing =
  | { status: "ready"; gbMonths: number; start: string; through: string }
  | { status: "unconfigured" | "unavailable" | "pending" };

export interface UsageReport {
  configured: boolean;
  checkedAt: string;
  dayStart: string;
  monthStart: string;
  d1: { rowsRead: Metric; rowsWritten: Metric; accountBytes: Metric; accountSource: AccountSource; databaseBytes: Metric };
  r2: BucketUsage & { standardBytes: Metric; accountSource: AccountSource; classA: Metric; classB: Metric; billing: R2Billing };
  workerRequests: Metric;
}
