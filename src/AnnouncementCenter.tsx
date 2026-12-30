import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Bell, BookOpen, CheckCheck, ChevronRight, Gamepad2, Megaphone, Wrench, X } from "lucide-react";
import { useLocation } from "react-router-dom";
import { api, ApiError, request } from "./api";
import { announcementScopes, announcementTypes, safeLink, type Announcement } from "./data/community";
import "./announcement-center.css";

const Markdown = lazy(() => import("./Markdown"));
type Summary = Omit<Announcement, "link" | "body"> & { summary: string };
const icons = { notice: Megaphone, resources: BookOpen, works: Gamepad2, maintenance: Wrench };
const batch = (item: Summary | Announcement) => item.id + ":" + item.version;

function receipts(key: string): Set<string> {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(stored)) return new Set(stored);
  } catch { /* Keep receipts in memory when storage is disabled. */ }
  return new Set();
}

function useReceipts(key: string) {
  const [values, setValues] = useState(() => receipts(key));
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === key || !event.key) setValues(receipts(key));
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);
  function add(items: (Summary | Announcement)[]) {
    const next = new Set([...values, ...receipts(key), ...items.map(batch)]);
    setValues(next);
    try { localStorage.setItem(key, JSON.stringify([...next])); } catch { /* In-memory only. */ }
  }
  return { has: (item: Summary) => values.has(batch(item)), add };
}

function Metadata({ item }: { item: Summary | Announcement }) {
  const date = new Date(item.publishAt * 1000);
  return <span className="notice-meta">
    {announcementTypes[item.type]}
    {item.important && <strong>重要</strong>}
    <time dateTime={date.toISOString()}>{date.toLocaleString("zh-CN", {
      timeZone: "Asia/Shanghai", dateStyle: "medium", timeStyle: "short", hour12: false,
    })}</time>
  </span>;
}

function Detail({ item, close }: { item: Announcement; close: () => void }) {
  return <article className="notice-detail">
    <Metadata item={item} />
    <h3>{item.title}</h3>
    <Suspense fallback={<p role="status">加载中…</p>}><Markdown>{item.body}</Markdown></Suspense>
    {safeLink(item.link) && <a href={item.link} rel="noreferrer" onClick={close}>
      相关链接 <ArrowRight size={17} />
    </a>}
  </article>;
}

export default function AnnouncementCenter({ onOpen, onAvailable }: {
  onOpen: () => void; onAvailable: (available: boolean) => void;
}) {
  const { pathname } = useLocation();
  const section = pathname.split("/")[1].toLowerCase() || "home";
  const scope = Object.hasOwn(announcementScopes, section) ? section : "all";
  const [items, setItems] = useState<Summary[]>();
  const [failed, setFailed] = useState(false);
  const [selected, select] = useState<string>();
  const [detail, setDetail] = useState<Announcement>();
  const [detailError, setDetailError] = useState(false);
  const [index, setIndex] = useState(0);
  const read = useReceipts("announcements:read");
  const closed = useReceipts("announcements:closed");
  const markRead = useEffectEvent((item: Summary) => {
    if (!read.has(item)) read.add([item]);
  });
  const dialog = useRef<HTMLDialogElement>(null);
  const bell = useRef<HTMLButtonElement>(null);
  const lastRequest = useRef(0);
  const serverOffset = useRef(0);

  // Fetch small summaries once across routes. Request the full body only on demand.
  const refresh = useCallback(async (interval: number) => {
    if (!api || Date.now() - lastRequest.current < interval) return;
    const started = lastRequest.current = Date.now();
    try {
      const data = await request<{ items: Summary[]; now: number }>("/announcements");
      if (started !== lastRequest.current) return;
      serverOffset.current = data.now - Date.now();
      onAvailable(true);
      setFailed(false);
      setItems(data.items);
    } catch (reason) {
      if (started === lastRequest.current) {
        // Pages can be released before the Worker supports either community feature.
        const missing = reason instanceof ApiError && reason.status === 404;
        onAvailable(!missing);
        setItems(undefined);
        setFailed(!missing);
      }
    }
  }, [onAvailable]);
  useEffect(() => {
    dialog.current?.close();
    setIndex(0);
    void refresh(30000);
    const focus = () => void refresh(5000);
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [pathname, refresh]);

  useEffect(() => {
    if (!items?.length) return;
    const expiry = Math.min(...items.map(item => item.endAt ? item.endAt * 1000 : Infinity));
    if (!Number.isFinite(expiry)) return;
    const delay = expiry - Date.now() - serverOffset.current;
    const timer = setTimeout(() => {
      setItems(current => current?.filter(item => !item.endAt || item.endAt * 1000 > Date.now() + serverOffset.current));
    }, Math.min(2147483647, Math.max(0, delay)));
    return () => clearTimeout(timer);
  }, [items]);

  const visible = (items ?? []).filter(item => item.scopes.includes("all") || item.scopes.some(s => s === scope));
  const unread = visible.filter(item => !read.has(item));
  const banners = visible.filter(item => item.important && !closed.has(item));
  const banner = banners.length ? banners[index % banners.length] : undefined;
  const BannerIcon = banner && icons[banner.type];
  const active = visible.find(item => batch(item) === selected);

  function open() {
    onOpen();
    dialog.current?.showModal();
    void refresh(5000);
  }
  function show(item: Summary) {
    if (!dialog.current?.open) open();
    select(batch(item));
    setDetail(undefined);
    setDetailError(false);
  }
  // Refresh an open detail too, including edits that keep the same publication version.
  useEffect(() => {
    if (!active) return;
    let current = true;
    void request<Announcement>("/announcements/" + active.id + "?scope=" + scope).then(result => {
      if (!current) return;
      if (batch(result) !== batch(active)) throw new Error();
      setDetail(result);
      setDetailError(false);
      markRead(active);
    }).catch(() => {
      if (!current) return;
      setDetailError(true);
    });
    return () => { current = false; };
  }, [active, scope]);
  function back() {
    if (detailError) void refresh(0);
    setDetailError(false);
    select(undefined);
    setDetail(undefined);
  }
  useEffect(() => {
    if (dialog.current?.open) dialog.current.querySelector<HTMLElement>(".notice-head button")?.focus();
  }, [selected]);

  function panel() {
    if (failed) return <p className="notice-state" role="alert">
      公告加载失败。<button onClick={() => void refresh(0)}>重新加载</button>
    </p>;
    if (selected) {
      if (!active || detailError) return <p className="notice-state" role="alert">公告已更新或暂时无法查看，请返回重试。</p>;
      return detail ? <Detail item={detail} close={() => dialog.current?.close()} />
        : <p className="notice-state" role="status">正在加载公告…</p>;
    }
    if (!visible.length) return <p className="notice-state" role="status">{!items && api ? "正在加载公告…" : "暂无公告"}</p>;
    return visible.map(item => {
      const Icon = icons[item.type];
      const summary = item.summary.trim().split(/\n\s*\n/)[0].replace(/[*_`>#]/g, "").replace(/\s+/g, " ");
      return <button key={batch(item)} className="notice-item" onClick={() => show(item)}>
        <span className="notice-symbol"><Icon size={20} />{!read.has(item) && <i role="img" aria-label="未读" />}</span>
        <span>
          <Metadata item={item} />
          <strong>{item.title}</strong>
          <span className="notice-summary">{summary}</span>
        </span>
      </button>;
    });
  }

  if (!items && !failed) return null;
  return <>
    <button ref={bell} className="notice-bell icon" aria-haspopup="dialog"
      aria-label={unread.length ? `公告中心，${unread.length} 条未读` : "公告中心"} onClick={open}>
      <Bell size={20} />{!!unread.length && <i />}
    </button>
    {banner && BannerIcon && <div className="notice-banner" role="region" aria-label="重要公告">
      <BannerIcon size={19} /><strong>{announcementTypes[banner.type]}</strong>
      <span title={banner.title}>{banner.title}</span>
      <button className="notice-more" onClick={() => show(banner)}>查看详情 <ArrowRight size={16} /></button>
      {banners.length > 1 && <button aria-label="下一条重要公告" onClick={() => setIndex(index + 1)}>
        {index % banners.length + 1}/{banners.length} <ChevronRight size={16} />
      </button>}
      <button aria-label="关闭横幅" onClick={() => { closed.add([banner]); setIndex(0); }}><X size={18} /></button>
    </div>}
    <dialog ref={dialog} className="notice-panel" aria-labelledby="notice-title" onClose={() => {
      back();
      bell.current?.focus({ preventScroll: true });
    }} onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
      <div>
        <div className="notice-head">
          {selected && <button aria-label="返回公告中心" onClick={back}><ArrowLeft size={20} /></button>}
          <h2 id="notice-title">{selected ? "公告详情" : "公告中心"}</h2>
          {!selected && !!unread.length && <button className="notice-read" onClick={() => read.add(visible)}>
            <CheckCheck size={17} />全部标为已读
          </button>}
          <button aria-label="关闭公告面板" onClick={() => dialog.current?.close()}><X size={20} /></button>
        </div>
        <div className="notice-scroll" key={selected}>{panel()}</div>
      </div>
    </dialog>
  </>;
}
