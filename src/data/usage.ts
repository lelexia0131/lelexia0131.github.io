export type Metric = number | null;
export type BucketUsage = { bucketBytes: Metric; objectCount: Metric; storageSource: "objects" | "analytics" | null };

export interface UsageReport {
  configured: boolean;
  checkedAt: string;
  dayStart: string;
  monthStart: string;
  d1: { rowsRead: Metric; rowsWritten: Metric; accountBytes: Metric; databaseBytes: Metric };
  r2: BucketUsage & { standardBytes: Metric; classA: Metric; classB: Metric };
  workerRequests: Metric;
}
