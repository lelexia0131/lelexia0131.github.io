import { AlertTriangle, Cloud, Database, HardDrive, Info, Zap } from "lucide-react";
import type { UsageReport } from "../data/usage";
import "./cloud-usage.css";

export type CloudData = UsageReport & { snapshot?: boolean };
const GB = 1_000_000_000;
const limits = {
  bucket: 10 * GB, classA: 1_000_000, classB: 10_000_000,
  database: 500_000_000, account: 5 * GB, reads: 5_000_000, writes: 100_000, workers: 100_000,
};

function quota(label: string, value: number | null, limit: number, bytes = false) {
  const ratio = value === null ? null : value / limit;
  const state = ratio === null ? "unavailable" : ratio >= 1 ? "over" : ratio >= .95 ? "danger" : ratio >= .8 ? "warn" : "normal";
  return { label, value, limit, bytes, ratio, state };
}
type Quota = ReturnType<typeof quota>;

function format(value: number | null, bytes: boolean) {
  if (value === null) return "暂无数据";
  if (!bytes) return value.toLocaleString("zh-CN");
  const unit = value >= GB ? 3 : value >= 1e6 ? 2 : value >= 1e3 ? 1 : 0;
  return (value / 1000 ** unit).toLocaleString("zh-CN", { maximumFractionDigits: 2 }) + " " + ["B", "KB", "MB", "GB"][unit];
}

function percentage(ratio: number | null) {
  if (ratio === null) return "—";
  if (ratio > 0 && ratio < .0000001) return "<0.00001%";
  const digits = ratio > 0 && ratio < .001 ? 5 : 2;
  return (ratio * 100).toLocaleString("zh-CN", { maximumFractionDigits: digits }) + "%";
}

function measures({ d1, r2, workerRequests }: CloudData) {
  return {
    r2: quota(r2.standardBytes === null ? "本站桶存储" : "账户标准存储", r2.standardBytes ?? r2.bucketBytes, limits.bucket, true),
    a: quota("A 类操作", r2.classA, limits.classA),
    b: quota("B 类操作", r2.classB, limits.classB),
    db: quota("本站数据库", d1.databaseBytes, limits.database, true),
    account: quota("账户数据库总存储", d1.accountBytes, limits.account, true),
    reads: quota("读取行数", d1.rowsRead, limits.reads),
    writes: quota("写入行数", d1.rowsWritten, limits.writes),
    worker: quota("Workers 请求", workerRequests, limits.workers),
  };
}

export function QuotaAlert({ data }: { data: CloudData }) {
  const high = Object.values(measures(data)).filter(item => (item.ratio ?? 0) >= .8);
  if (!high.length) return null;
  const max = Math.max(...high.map(item => item.ratio!));
  return <div className={`quota-alert ${max >= .95 ? "danger" : "warn"}`} role="alert">
    <AlertTriangle size={20} />
    <div><strong>{max >= 1 ? "已达到参考额度" : max >= .95 ? "额度即将用尽" : "用量已达预警线"}</strong>
      <p>{high.map(item => item.label + " " + percentage(item.ratio)).join("，")}。请到 Cloudflare 核对用量和账单。</p>
    </div>
  </div>;
}

function Storage({ item, detail }: { item: Quota; detail: string }) {
  return <div className={`storage ${item.state}`}>
    <div className="storage-ring">
      <svg viewBox="0 0 104 104" aria-hidden="true">
        <circle cx="52" cy="52" r="46" />
        {item.ratio !== null && item.ratio > 0 && <circle cx="52" cy="52" r="46" pathLength={100}
          strokeDasharray={`${Math.min(100, item.ratio * 100)} 100`} transform="rotate(-90 52 52)" />}
      </svg>
      <strong>{percentage(item.ratio)}</strong>
    </div>
    <div>
      <span>{item.label}</span>
      <div className="storage-amount"><b>{format(item.value, true)}</b> <span>/ {format(item.limit, true)}</span></div>
      <p>{detail}</p>
    </div>
  </div>;
}

function Meter({ item, period }: { item: Quota; period: string }) {
  const { label, ratio, value, limit, bytes, state } = item;
  return <div className={`meter ${state}`}>
    <div><span>{label}<small>{period}</small></span><strong>{percentage(ratio)}</strong></div>
    <div className="track" aria-hidden="true">
      {ratio !== null && ratio > 0 && <i style={{ width: Math.min(100, ratio * 100) + "%" }} />}
    </div>
    <div className="meter-values">
      <span><b>{format(value, bytes)}</b> / {format(limit, bytes)}</span>
      {value !== null && <span>{value > limit ? "超出" : "剩余"}{bytes ? "约" : ""} {format(Math.abs(limit - value), bytes)}</span>}
    </div>
  </div>;
}

export default function CloudUsage({ data }: { data: CloudData }) {
  const m = measures(data);
  const { r2 } = data;
  const date = new Date(data.checkedAt);
  const missing = Object.values(m).some(item => item.value === null);
  const detail = r2.objectCount === null ? "本站对象数暂不可用" :
    `本站 ${r2.objectCount.toLocaleString()} 个对象${r2.standardBytes === null ? "" : " · " + format(r2.bucketBytes, true)}`;
  return <div className="usage">
    <div className="usage-meta">
      <span><Cloud size={17} />{data.snapshot ? "Cloudflare 只读快照" : "Cloudflare 账户用量"}</span>
      <time dateTime={data.checkedAt}>更新于 {date.toLocaleString("zh-CN", { hour12: false })}</time>
    </div>
    <QuotaAlert data={data} />
    {!data.configured ? <p className="usage-note">尚未配置 Cloudflare 分析凭据，无法读取用量。</p>
      : missing && <p className="usage-note">部分数据暂不可用，请检查分析权限或等待统计更新。</p>}
    <div className="usage-grid">
      <section className="usage-panel r2-panel">
        <h2><HardDrive size={21} />R2 对象存储</h2>
        <Storage item={m.r2} detail={detail} />
        <Meter item={m.a} period="本月" />
        <Meter item={m.b} period="本月" />
        <p className="usage-note">{r2.standardBytes === null && r2.bucketBytes !== null && "账户汇总未更新，当前仅显示本站桶。"}每月免费 10 GB·月，按每日存储峰值的平均值计费。当前占用仅供参考，操作数按 UTC 自然月汇总。</p>
      </section>
      <section className="usage-panel d1-panel">
        <h2><Database size={21} />D1 数据库</h2>
        <Storage item={m.db} detail={m.db.value === null ? "单库容量" : `单库剩余约 ${format(Math.max(0, m.db.limit - m.db.value), true)}`} />
        <Meter item={m.reads} period="今日" />
        <Meter item={m.writes} period="今日" />
        <Meter item={m.account} period="当前" />
      </section>
    </div>
    <section className="usage-panel workers-panel">
      <h2><Zap size={20} />Workers</h2>
      <Meter item={m.worker} period="今日" />
    </section>
    <div className="usage-explanation">
      <Info size={17} /><p>按免费额度提示，达到 80% 预警、95% 紧急提醒。D1 和 Workers 日额度在 UTC 00:00 重置。
        R2 按官方列出的标准存储操作类型统计，分析数据可能延迟。请以 Cloudflare 实际账单为准。</p>
    </div>
  </div>;
}
