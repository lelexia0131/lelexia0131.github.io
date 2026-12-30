import { AlertTriangle, Cloud, Database, HardDrive, Info, Zap } from "lucide-react";
import type { UsageReport } from "../data/usage";
import "./cloud-usage.css";

export type CloudData = UsageReport & { snapshot?: boolean };
const GB = 1_000_000_000;
const limits = {
  gbMonths: 10, classA: 1_000_000, classB: 10_000_000,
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
  if (!bytes) return value.toLocaleString("zh-CN", { maximumFractionDigits: 6 });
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
    r2: quota("全账户标准存储" + (r2.accountSource === "analytics" ? "（估算）" : ""), r2.standardBytes, limits.gbMonths * GB, true),
    bill: quota("本账期标准存储", r2.billing?.status === "ready" ? r2.billing.gbMonths : null, limits.gbMonths),
    a: quota("A 类操作", r2.classA, limits.classA),
    b: quota("B 类操作", r2.classB, limits.classB),
    db: quota("本站数据库", d1.databaseBytes, limits.database, true),
    account: quota("全账户数据库存储" + (d1.accountSource === "analytics" ? "（估算）" : ""), d1.accountBytes, limits.account, true),
    reads: quota("读取行数", d1.rowsRead, limits.reads),
    writes: quota("写入行数", d1.rowsWritten, limits.writes),
    worker: quota("Workers 请求", workerRequests, limits.workers),
  };
}

export function QuotaAlert({ data }: { data: CloudData }) {
  const m = measures(data);
  const high = Object.values(m).filter(item => (item.ratio ?? 0) >= .8);
  if (!high.length) return null;
  const max = Math.max(...high.map(item => item.ratio!));
  return <div className={`quota-alert ${max >= .95 ? "danger" : "warn"}`} role="alert">
    <AlertTriangle size={20} />
    <div><strong>{max >= 1 ? "已达到参考额度" : max >= .95 ? "用量接近上限" : "用量已达预警线"}</strong>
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

function Meter({ item, period, unit = "" }: { item: Quota; period: string; unit?: string }) {
  const { label, ratio, value, limit, bytes, state } = item;
  return <div className={`meter ${state}`}>
    <div><span>{label}<small>{period}</small></span><strong>{percentage(ratio)}</strong></div>
    <div className="track" aria-hidden="true">
      {ratio !== null && ratio > 0 && <i style={{ width: Math.min(100, ratio * 100) + "%" }} />}
    </div>
    <div className="meter-values">
      <span><b>{format(value, bytes)}</b> / {format(limit, bytes)}{unit}</span>
      {value !== null && <span>{value > limit ? "超出" : "剩余"}{bytes ? "约" : ""} {format(Math.abs(limit - value), bytes)}{unit}</span>}
    </div>
  </div>;
}

export default function CloudUsage({ data }: { data: CloudData }) {
  const m = measures(data);
  const { r2 } = data;
  const date = new Date(data.checkedAt);
  const missing = Object.values(m).some(item => item !== m.bill && item.value === null);
  const detail = r2.objectCount === null ? "本站对象数暂不可用" :
    `本站文件 ${format(r2.bucketBytes, true)} · ${r2.objectCount.toLocaleString()} 个对象`;
  const bill = r2.billing;
  const billingDetail = bill?.status === "ready" ? `${bill.start} 起，计量至 ${bill.through.slice(0, 10)}（UTC）`
    : bill?.status === "pending" ? "等待 Cloudflare 发布本账期用量"
    : bill?.status === "unavailable" ? "账期接口暂不可用，请检查账单读取权限"
    : data.snapshot ? "本地快照不读取账单" : "尚未连接账单接口";
  const estimated = r2.accountSource === "analytics" || data.d1.accountSource === "analytics";
  return <div className="usage">
    <div className="usage-meta">
      <span><Cloud size={17} />{data.snapshot ? "Cloudflare 只读快照" : "Cloudflare 账户用量"}</span>
      <time dateTime={data.checkedAt}>更新于 {date.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })}（北京时间）</time>
    </div>
    <QuotaAlert data={data} />
    {!data.configured ? <p className="usage-note">尚未配置 Cloudflare 分析凭据，无法读取用量。</p>
      : missing && <p className="usage-note">部分数据暂不可用，请检查分析权限或等待统计更新。</p>}
    <div className="usage-grid">
      <section className="usage-panel r2-panel">
        <h2><HardDrive size={21} />R2 对象存储</h2>
        <Storage item={m.r2} detail={detail} />
        {m.bill.value !== null
          ? <Meter item={m.bill} period={billingDetail} unit=" GB·月" />
          : <div className="billing-pending">
              <span>本账期标准存储</span><strong>— / 10 GB·月</strong>
              <p>{billingDetail}</p>
            </div>}
        <Meter item={m.a} period="本月" />
        <Meter item={m.b} period="本月" />
      </section>
      <section className="usage-panel d1-panel">
        <h2><Database size={21} />D1 数据库</h2>
        <Storage item={m.account} detail={m.account.value === null ? "账户容量暂不可用" : `账户剩余约 ${format(Math.max(0, m.account.limit - m.account.value), true)}`} />
        <Meter item={m.db} period="当前" />
        <Meter item={m.reads} period="今日" />
        <Meter item={m.writes} period="今日" />
      </section>
    </div>
    <section className="usage-panel workers-panel">
      <h2><Zap size={20} />Workers</h2>
      <Meter item={m.worker} period="今日" />
    </section>
    <div className="usage-explanation">
      <Info size={17} /><div>
        <p>R2 圆环按 10 GB 对照当前占用，包含元数据。计费用量按账期内每日峰值平均，以 Cloudflare 账单为准。</p>
        <p>{estimated && "容量估算仅含近 24 小时内有上报的资源。"}R2 操作按 UTC 自然月统计，D1 与 Workers 按 UTC 日统计。用量达 80% 预警、95% 紧急提醒。</p>
      </div>
    </div>
  </div>;
}
