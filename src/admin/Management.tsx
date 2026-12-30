import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import type { Page } from "../data/community";
import { adminRequest } from "./client";
import "./resource-manager.css";
import "./management.css";

export function beijing(seconds: number) {
  return new Date((seconds + 8 * 3600) * 1000).toISOString().slice(0, 16);
}

export function timestamp(value: string) {
  return Date.parse(value + "+08:00") / 1000;
}

export function Time({ at }: { at: number }) {
  return <time dateTime={new Date(at * 1000).toISOString()} title="北京时间 UTC+8">{beijing(at).replace("T", " ")}</time>;
}

export function Dialog({ title, close, children, submit, label, danger, draft, wide }: {
  title: string; close: () => void; children: ReactNode; submit?: (draft: boolean) => Promise<void>;
  label?: string; danger?: boolean; draft?: boolean; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return <dialog ref={ref} className={"rm-dialog management-dialog" + (wide ? " announcement-editor" : "")} aria-labelledby="management-title"
    onCancel={e => { if (busy) e.preventDefault(); else close(); }}>
    <form onSubmit={async e => {
      e.preventDefault();
      if (busy || !submit) return;
      setBusy(true);
      setError("");
      try {
        await submit((e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "draft");
        close();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "操作失败，请重试。");
        setBusy(false);
      }
    }}>
      <header>
        <h2 id="management-title">{title}</h2>
        <button type="button" aria-label="关闭" className="rm-icon" disabled={busy} onClick={close}><X size={20} /></button>
      </header>
      <fieldset disabled={busy}>{children}</fieldset>
      {error && <p role="alert">{error}</p>}
      {submit && <footer>
        <button type="button" className="rm-button" onClick={close} disabled={busy}>取消</button>
        {draft && <button className="rm-button" disabled={busy} value="draft">保存草稿</button>}
        <button className={danger ? "rm-button rm-danger" : "rm-button rm-primary"} disabled={busy}>{busy ? "提交中…" : label}</button>
      </footer>}
    </form>
  </dialog>;
}

const empty = { q: "", type: "all", status: "all", from: "", to: "" };
type Filters = typeof empty;

export function Filters({ values, update, placeholder, statuses, types, children }: {
  values: Filters; update: (values: Filters) => void; placeholder: string; statuses: Record<string, string>;
  types?: Record<string, string>; children: ReactNode;
}) {
  function field(key: keyof Filters) {
    return { value: values[key], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      update({ ...values, [key]: e.target.value }) };
  }
  return <div className="rm-tools management-filters">
    <label className="rm-search">
      <Search size={18} />
      <input type="search" {...field("q")} maxLength={100} placeholder={placeholder} aria-label={placeholder} />
    </label>
    {types && <select aria-label="公告类型筛选" {...field("type")}>
      <option value="all">全部类型</option>
      {Object.entries(types).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>}
    <select aria-label="状态筛选" {...field("status")}>
      <option value="all">全部状态</option>
      {Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
    <div className="management-dates rm-field" title="北京时间 UTC+8">
      <input type="date" aria-label="开始日期（北京时间）" {...field("from")} max={values.to} />
      至
      <input type="date" aria-label="结束日期（北京时间）" {...field("to")} min={values.from} />
    </div>
    {children}
  </div>;
}

type Confirmation = { title: string; text: string; danger?: boolean; submit: () => Promise<void> };

export function useList<T extends Page<unknown>>(path: string, refreshKey: number) {
  const top = useRef<HTMLDivElement>(null);
  const [values, setValues] = useState(empty);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const busy = loading || saving;
  const [confirmation, confirm] = useState<Confirmation>();
  const pages = data ? Math.ceil(data.total / data.pageSize) : 0;
  function update(next: Filters) {
    setValues(next);
    setPage(1);
    setMessage("");
  }
  useEffect(() => {
    const controller = new AbortController();
    const { q, status, type, from, to } = values;
    const params = new URLSearchParams({ status, page: String(page) });
    if (type !== "all") params.set("type", type);
    if (q.trim()) params.set("q", q.trim());
    if (from) params.set("from", String(timestamp(from + "T00:00")));
    if (to) params.set("to", String(timestamp(to + "T00:00") + 86400));
    setError("");
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const next = await adminRequest<T>(path + "?" + params, { signal: controller.signal });
        if (controller.signal.aborted) return;
        const last = Math.ceil(next.total / next.pageSize) || 1;
        if (page > last) setPage(last);
        else { setData(next); setLoading(false); }
      } catch (reason) {
        if (controller.signal.aborted) return;
        setLoading(false);
        setData(undefined);
        setError(reason instanceof Error ? reason.message : "加载失败，请刷新。");
      }
    }, q ? 250 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [values, page, refreshKey, revision, path]);

  function saved(text: string) {
    setMessage(text);
    setLoading(true);
    setRevision(n => n + 1);
  }
  async function run(task: () => Promise<void>) {
    if (busy) return;
    setSaving(true);
    setError("");
    setMessage("");
    try { await task(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "操作失败，请重试。"); }
    finally { setSaving(false); }
  }
  function go(next: number) {
    setPage(next);
    top.current?.scrollIntoView();
  }
  const feedback = <>
    {error && <p role="alert">{error}</p>}
    {message && <div role="status" className="rm-message">{message}
      <button className="rm-icon" aria-label="关闭提示" onClick={() => setMessage("")}><X size={16} /></button>
    </div>}
    {confirmation && <Dialog title={confirmation.title} close={() => confirm(undefined)} submit={confirmation.submit}
      label={"确认" + confirmation.title} danger={confirmation.danger}><p>{confirmation.text}</p></Dialog>}
  </>;
  const pager = data?.total ? <div className="rm-pages">
    <span>共 {data.total} 条</span>
    <button className="rm-icon" aria-label="上一页" disabled={page === 1} onClick={() => go(page - 1)}><ChevronLeft size={18} /></button>
    {page} / {pages}
    <button className="rm-icon" aria-label="下一页" disabled={page === pages} onClick={() => go(page + 1)}><ChevronRight size={18} /></button>
  </div> : <p role="status">{error ? "请刷新后重试" : !data ? "加载中…" : "暂无符合条件的记录"}</p>;
  // Keep keyboard focus in the current row while refreshing, including after a dialog closes.
  const list = {
    className: "rm-list management-list", role: "group", "aria-busy": busy, "aria-disabled": busy,
    onClickCapture(event: React.MouseEvent) {
      if (busy) { event.preventDefault(); event.stopPropagation(); }
    },
  };
  return { top, data, filters: { values, update }, feedback, pager, saved, list, busy, run, confirm };
}
