import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Eye, Heart, MessageCircle, PencilLine, Pin, Send, UserRound } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { api, ApiError, request } from "./api";
import type { GuestbookSettings, Message, Page } from "./data/community";
import Markdown from "./Markdown";
import { duration } from "./motion";
import { Footer, Title } from "./Shared";
import Turnstile from "./Turnstile";
import "./guestbook.css";

const trail = "M7 76C54 110 99 32 156 49C205 63 132 125 112 83C91 39 124 3 144 33C165 65 103 110 78 85C47 54 125 47 154 72Q181 94 216 67";

function PaperPlane({ sent }: { sent: number }) {
  return <div className="gb-flight" aria-hidden="true">
    <svg viewBox="0 0 330 120">
      <mask id="gb-trail">
        <path d={trail} className="gb-trace" pathLength="1" stroke="white" strokeWidth="5" fill="none" />
      </mask>
      <path d={trail} mask="url(#gb-trail)"
        stroke="currentColor" strokeDasharray="4 6" strokeLinecap="round" strokeWidth="1.7" fill="none" />
      <g className="gb-arrival" style={{ "--path": `path("${trail}")` } as CSSProperties}>
        <g key={sent} className={sent ? "gb-sent" : undefined}>
          <path d="M200 43 314 13 236 65Z" fill="#94aeff" />
          <path d="M236 65 314 13 242 96Z" fill="#253ecb" />
          <path d="M242 96 248 70 314 13Z" fill="#7898ff" />
          <path d="M248 70 314 13 282 89Z" fill="#395eff" />
        </g>
      </g>
    </svg>
  </div>;
}

function resizeContent(element: HTMLElement, change: () => void) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !element.animate) return change();
  const before = element.getBoundingClientRect().height;
  element.getAnimations().forEach(animation => animation.cancel());
  flushSync(change);
  const after = element.getBoundingClientRect().height;
  element.animate({ height: [before + "px", after + "px"], overflow: ["clip", "clip"] }, {
    duration: duration("nav"), easing: getComputedStyle(element).getPropertyValue("--motion-ease"),
  });
}

function Composer({ settings, sent }: { settings: GuestbookSettings; sent: (published: boolean) => void }) {
  const draft = useRef<HTMLDivElement>(null);
  const submitting = useRef(false);
  const [nickname, setNickname] = useState("");
  const [body, setBody] = useState("");
  const [isPrivate, setPrivate] = useState(false);
  const [preview, setPreview] = useState(false);
  const [token, setToken] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const count = [...body].length;
  const tooLong = count > settings.maxLength;
  const invalidName = [...nickname].length > 20;
  const disabled = sending || tooLong || invalidName || !body.trim() || (!!settings.turnstileSiteKey && !token);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || submitting.current) return;
    submitting.current = true;
    setSending(true);
    setError("");
    setSuccess("");
    try {
      const { pending } = await request<{ pending: boolean }>("/messages", "POST", { nickname, body, isPrivate, turnstileToken: token });
      setSuccess(isPrivate ? "私密留言已送达站主。" : pending ? "留言已提交，站主审核后公开。" : "留言已发布。");
      setPreview(false);
      setBody("");
      sent(!isPrivate && !pending);
    } catch (reason) {
      setError(reason instanceof Error && !(reason instanceof TypeError) ? reason.message : "发送失败，请检查网络后重试。");
    } finally {
      submitting.current = false;
      setToken("");
      setAttempt(n => n + 1);
      setSending(false);
    }
  }

  return <form className="gb-composer" onSubmit={submit} aria-label="写留言"
    onChange={() => { setError(""); setSuccess(""); }}
    onKeyDown={e => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
        e.preventDefault();
        e.currentTarget.requestSubmit();
      }
    }}>
    <div className="gb-top">
      <label className="gb-name">
        <UserRound size={18} />
        <input value={nickname} onChange={e => setNickname(e.target.value)} aria-label="昵称（选填，最多 20 个字符）"
          placeholder="昵称（选填）" autoComplete="off" aria-invalid={invalidName} readOnly={sending} />
      </label>
      <button type="button" className="gb-preview" disabled={tooLong} aria-pressed={preview}
        onClick={() => resizeContent(draft.current!, () => setPreview(!preview))}>
        {preview ? <><PencilLine size={17} />编辑</> : <><Eye size={18} />预览</>}
      </button>
    </div>
    {invalidName && <p role="alert">昵称最多 20 个字符。</p>}
    <div className="gb-editor" ref={draft}>
      {preview ? <div className="gb-draft" aria-label="留言预览" role="region">
        {body.trim() ? <Markdown>{body}</Markdown> : <p>写下留言后，就可以在这里预览。</p>}
      </div> : <textarea value={body} onChange={e => setBody(e.target.value)} aria-label="留言正文" aria-describedby="gb-count"
        readOnly={sending} aria-invalid={tooLong} rows={3} placeholder="写下你想说的话…" />}
    </div>
    <div className="gb-info">
      <span>支持 Markdown</span>
      <span id="gb-count" role={tooLong ? "alert" : undefined}>{tooLong && "已超出字数限制 "}{count} / {settings.maxLength}</span>
    </div>
    {settings.turnstileSiteKey && <Turnstile key={attempt} sitekey={settings.turnstileSiteKey} onToken={setToken} />}
    <div className="gb-actions">
      <label>
        <input type="checkbox" checked={isPrivate} onChange={e => setPrivate(e.target.checked)} disabled={sending} />
        仅站主可见
      </label>
      <span className="gb-shortcut">{/Mac/.test(navigator.platform) ? "⌘" : "Ctrl"} + Enter</span>
      <button className="button" type="submit" disabled={disabled} aria-busy={sending} aria-keyshortcuts="Control+Enter Meta+Enter">
        {sending ? "发送中…" : "发送留言"} <Send size={17} />
      </button>
    </div>
    {isPrivate && <p className="gb-privacy">提交后只有站主能查看，你将无法再次查看或收到私密回复。</p>}
    {error && <p role="alert">{error}</p>}
    {success && <p role="status">{success}</p>}
  </form>;
}

function Avatar({ id }: { id: number }) {
  const hue = [228, 263, 17, 204, 325, 247][id % 6];
  const pattern = Math.imul(id, 2654435761) >>> 28;
  return <svg aria-hidden="true" viewBox="0 0 44 44"
    style={{ color: `light-dark(hsl(${hue} 78% 57%), hsl(${hue} 92% 72%))` }}>
    <rect width="44" height="44" rx="13" fill="currentColor" opacity=".13" />
    {Array.from({ length: 4 }, (_, i) =>
      <g key={i} transform={`rotate(${i * 90} 22 22)`} fill="currentColor">
        <path d={pattern & 1 ? "M8 8h14v14Z" : "M22 22H8A14 14 0 0 1 22 8Z"} opacity=".55" />
        <path d={pattern & 2 ? "M8 22 22 8v14Z" : "M8 8h14L8 22Z"} />
        {pattern & 4 ? <circle cx="15" cy="15" r="4" fill="var(--surface)" /> : null}
      </g>)}
  </svg>;
}

function Timestamp({ seconds }: { seconds: number }) {
  const [showDate, setShowDate] = useState(false);
  const date = new Date(seconds * 1000);
  const full = date.toLocaleString("zh-CN", { hour12: false });
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000);
  const short = minutes < 1 ? "刚刚" : minutes < 60 ? minutes + " 分钟前" : minutes < 1440 ? Math.floor(minutes / 60) + " 小时前"
    : minutes < 10080 ? Math.floor(minutes / 1440) + " 天前" : date.toLocaleDateString("zh-CN");
  return <button title={full} aria-pressed={showDate} aria-label={showDate ? full + "，显示相对时间" : short + "，显示完整时间 " + full}
    onClick={() => setShowDate(!showDate)}>
    <time dateTime={date.toISOString()}>{showDate ? full : short}</time>
  </button>;
}

function Text({ body }: { body: string }) {
  const [expanded, setExpanded] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const excerpt = [...body].slice(0, 260).join("").split("\n").slice(0, 7).join("\n");
  return <>
    <div ref={content}><Markdown>{expanded ? body : excerpt}</Markdown></div>
    {excerpt !== body && <button className="gb-more" aria-expanded={expanded}
      onClick={() => resizeContent(content.current!, () => setExpanded(!expanded))}>
      {expanded ? <>收起 <ChevronUp size={16} /></> : <>展开全文 <ChevronDown size={16} /></>}
    </button>}
  </>;
}

const sessionLikes = new Map<string, string>();

function Like({ message }: { message: Message }) {
  const key = "liked:message:" + message.id;
  function readLike() {
    try { return sessionLikes.get(key) ?? localStorage.getItem(key) ?? ""; } catch { return ""; }
  }
  function remember(liked: boolean, token: string) {
    const value = (liked ? "1" : "0") + token;
    try { localStorage.setItem(key, value); sessionLikes.delete(key); } catch { sessionLikes.set(key, value); }
  }
  const [liked, setLiked] = useState(() => readLike().startsWith("1"));
  const [likes, setLikes] = useState(message.likes);
  const [previous, setPrevious] = useState<number>();
  const [state, setState] = useState<"idle" | "saving" | "error">("idle");
  const saving = useRef(false);

  async function toggle() {
    if (saving.current) return;
    saving.current = true;
    setState("saving");
    const next = !liked;
    try {
      // Keep this per-message token even if a response is lost after the server commits the like.
      const saved = readLike();
      const token = saved.slice(1) || crypto.randomUUID();
      if (!saved) remember(false, token);
      const value = await request<{ likes: number }>("/messages/" + message.id + "/like", "POST", { token, liked: next });
      setPrevious(likes);
      setLikes(value.likes);
      setLiked(next);
      remember(next, token);
      setState("idle");
    } catch { setState("error"); }
    finally { saving.current = false; }
  }

  return <div className="gb-like">
    <button aria-label={`${liked ? "取消点赞" : "点赞"}，共 ${likes} 个赞`} aria-pressed={liked} disabled={state === "saving"} onClick={toggle}>
      <Heart key={String(liked)} size={17} fill={liked ? "currentColor" : "none"} className={previous !== undefined ? "gb-pulse" : ""} />
      <span className="gb-count" aria-hidden="true"><span key={likes} data-previous={previous}>{likes}</span></span>
    </button>
    {state === "error" && <span role="alert">请重试</span>}
  </div>;
}

function Entry({ message, likesEnabled }: { message: Message; likesEnabled: boolean }) {
  const { nickname, createdAt, body, pinned, reply } = message;
  return <article className="gb-entry">
    <Avatar id={message.id} />
    <header>
      <h3>{nickname}</h3>
      {pinned && <span className="gb-pin"><Pin size={14} />置顶</span>}
      <Timestamp seconds={createdAt} />
      {likesEnabled ? <Like key={message.likes} message={message} />
        : <span className="gb-like" aria-label={`共 ${message.likes} 个赞`}><Heart size={17} />{message.likes}</span>}
    </header>
    <div className="gb-body">
      <Text body={body} />
      {reply && <div className="gb-reply">
        <header>
          <img src="/favicon.svg?v=7f7a8734" alt="" width="23" height="23" />
          <strong>Lelexia</strong><span>站主</span><Timestamp seconds={reply.updatedAt} />
        </header>
        <Text body={reply.body} />
      </div>}
    </div>
  </article>;
}

const sorts = [["latest", "最新"], ["oldest", "最早"], ["likes", "最多点赞"]];

export default function Guestbook() {
  const [settings, setSettings] = useState<GuestbookSettings>();
  const [messages, setMessages] = useState<Page<Message>>();
  const [failed, setFailed] = useState<"missing" | "network">();
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [sent, setSent] = useState(0);
  const [params, setParams] = useSearchParams();
  const sort = sorts.find(([value]) => params.get("sort") === value)?.[0] ?? "latest";
  const page = /^[1-9]\d{0,5}$/.test(params.get("page") ?? "") ? Number(params.get("page")) : 1;
  const feed = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!api) return;
    let active = true;
    setFailed(undefined);
    setLoading(true);
    // Let Strict Mode dispose of the initial effect before starting requests.
    queueMicrotask(async () => {
      if (!active) return;
      try {
        const [config, data] = await Promise.all([
          settings ?? request<GuestbookSettings>("/guestbook/settings"),
          request<Page<Message>>(`/messages?sort=${sort}&page=${page}`),
        ]);
        if (!active) return;
        const pages = Math.ceil(data.total / data.pageSize) || 1;
        if (page > pages) return setParams({ sort, page: String(pages) }, { replace: true });
        setSettings(config);
        setMessages(data);
      } catch (reason) {
        if (!active) return;
        setMessages(undefined);
        setFailed(reason instanceof ApiError && reason.status === 404 ? "missing" : "network");
      }
      setLoading(false);
    });
    return () => { active = false; };
  }, [sort, page, retry]);

  const pages = messages ? Math.ceil(messages.total / messages.pageSize) : 0;
  function changePage(n: number) {
    setParams({ sort, page: String(n) });
    feed.current?.focus({ preventScroll: true });
    feed.current?.scrollIntoView();
  }

  return <>
    <Title name="留言板" />
    <section className="shell content guestbook">
      <div className="gb-heading">
        <h1 className="page-title">留言板</h1>
        <p>欢迎留下你的足迹，分享想法、提出建议，或者只是打个招呼。</p>
        <PaperPlane sent={sent} />
      </div>
      {settings?.prompt && <p className="gb-prompt">{settings.prompt}</p>}
      {settings?.enabled ? <Composer settings={settings} sent={published => {
        setSent(n => n + 1);
        if (published) setRetry(n => n + 1);
      }} /> : settings && <p className="gb-prompt">暂时关闭留言，已有留言仍可浏览。</p>}
      {settings && <section className="gb-feed" ref={feed} tabIndex={-1} aria-label="公开留言">
        <div className="gb-toolbar">
          <h2>留言 {messages && <span>{messages.total}</span>}</h2>
          <div role="group" aria-label="留言排序">
            {sorts.map(([value, label]) => <button key={value} aria-pressed={sort === value}
              onClick={() => setParams({ sort: value })}>{label}</button>)}
          </div>
        </div>
        <div aria-busy={loading} inert={loading}>
          {messages?.items.map(item => <Entry key={item.id} message={item} likesEnabled={settings.likesEnabled} />)}
        </div>
        {messages && !messages.items.length && <p role="status" className="gb-state"><MessageCircle size={29} />
          {settings.enabled ? "还没有公开留言，来打个招呼吧。" : "暂无公开留言。"}
        </p>}
        {pages > 1 && <div className="gb-pages">
          <button className="icon" aria-label="上一页" disabled={page === 1 || loading} onClick={() => changePage(page - 1)}>
            <ChevronLeft size={19} />
          </button>
          {page} / {pages}
          <button className="icon" aria-label="下一页" disabled={page >= pages || loading} onClick={() => changePage(page + 1)}>
            <ChevronRight size={19} />
          </button>
        </div>}
      </section>}
      {!api || failed === "missing" ? <p className="gb-state" role="status">留言板暂未开放。</p>
        : failed ? <p className="gb-state" role="alert">暂时无法加载留言。<button onClick={() => setRetry(n => n + 1)}>重新加载</button></p>
        : loading && !messages && <p role="status" className="gb-state">正在加载留言…</p>}
    </section>
    <Footer />
  </>;
}
