import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  ArrowLeft, ArrowRight, ArrowUpRight, ChartNoAxesColumn, Cloud, FolderOpen,
  LogOut, Megaphone, MessageSquare, RefreshCw, ShieldCheck, SquarePen,
} from "lucide-react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { api } from "../api";
import { Title } from "../Shared";
import type { Course } from "../data/courses";
import type { SiteContent } from "../data/content";
import type { MessageStats } from "../data/community";
import { adminRequest } from "./client";
import ResourceManager from "./ResourceManager";
import ContentEditor from "./ContentEditor";
import Messages from "./Messages";
import Announcements from "./Announcements";
import CloudUsage, { QuotaAlert, type CloudData } from "./CloudUsage";
import "./admin.css";

interface Dashboard {
  siteViews: number;
  messages?: MessageStats;
  courses: Course[];
  content: SiteContent;
  projects: { slug: string; name: string; views: number; downloads: number | null; likes: number }[];
}

const sections = [
  { path: "/admin", title: "数据概览", Icon: ChartNoAxesColumn },
  { path: "/admin/resources", title: "课程资料", Icon: FolderOpen },
  { path: "/admin/content", title: "个人与作品", Icon: SquarePen },
  { path: "/admin/messages", title: "留言管理", Icon: MessageSquare, community: true },
  { path: "/admin/announcements", title: "公告管理", Icon: Megaphone, community: true },
  { path: "/admin/cloudflare", title: "Cloudflare 用量", Icon: Cloud },
];
const preview = document.body.hasAttribute("data-isolated-preview");

function Overview({ data }: { data: Dashboard }) {
  const files = data.courses.flatMap(course => course.files);
  const groups: [string, number][][] = [[
    ["全站访问量", data.siteViews],
    ["资料浏览量", files.reduce((sum, item) => sum + item.views, 0)],
    ["资料下载量", files.reduce((sum, item) => sum + item.downloads, 0)],
    ["资料点赞量", files.reduce((sum, item) => sum + item.likes, 0)],
  ]];
  if (data.messages) {
    const { total, today, unread, pending } = data.messages;
    groups.push([["留言总数", total], ["今日新增留言", today], ["未读留言", unread], ["待审核留言", pending]]);
  }
  const popular = files.filter(item => item.views > 0)
    .sort((a, b) => b.views - a.views || b.likes - a.likes).slice(0, 5);

  return <>
    {groups.map(group => <dl key={group[0][0]} className="summary-counts">
      {group.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value.toLocaleString()}</dd></div>)}
    </dl>)}
    <section className="stats-section">
      <h2>作品统计</h2>
      <table>
        <thead><tr><th>作品</th><th>浏览</th><th>下载</th><th>点赞</th></tr></thead>
        <tbody>{data.projects.map(item => {
          const project = data.content.projects.find(p => p.slug === item.slug)!;
          return <tr key={item.slug}>
            <th scope="row"><div className="stat-work">
              <img src={project.icon} alt="" width="38" height="38" />
              <div>{item.name}<small>{project.release ? "v" + project.release.version : project.kind === "website" ? "网站" : "仅展示"}</small></div>
            </div></th>
            <td>{item.views.toLocaleString()}</td>
            <td>{project.release ? item.downloads?.toLocaleString() ?? "未同步" : "—"}</td>
            <td>{item.likes.toLocaleString()}</td>
          </tr>;
        })}</tbody>
      </table>
      <p>{preview ? "隔离预览仅统计本地访问，未联网同步 GitHub 下载量。" :
        "作品下载量取自 GitHub 当前正式版的 Windows 安装包，每小时更新。"}</p>
    </section>
    <section className="stats-section">
      <header><h2>资料浏览排行</h2><Link to="/admin/resources">全部资料 <ArrowRight size={16} /></Link></header>
      {popular.length ? <table>
        <thead><tr><th>资料</th><th>浏览</th><th>下载</th><th>点赞</th></tr></thead>
        <tbody>{popular.map(file =>
          <tr key={file.id}>
            <th scope="row">{file.name}</th>
            <td>{file.views.toLocaleString()}</td>
            <td>{file.downloads.toLocaleString()}</td>
            <td>{file.likes.toLocaleString()}</td>
          </tr>)}</tbody>
      </table> : <p>暂无资料浏览记录。</p>}
    </section>
  </>;
}

function Login({ error, configured }: { error: string; configured: boolean }) {
  return <main className="admin-login">
    <div className="gate">
      <img src="/favicon.svg?v=7f7a8734" width="54" height="54" alt="" />
      <h1>Lelexia 管理后台</h1>
      <p>{preview ? "本地隔离预览，使用模拟身份测试登录。" : "仅限站主使用 GitHub 账号登录。"}</p>
      {error && <p role="alert">{error}</p>}
      {configured && <a href={api + "/admin/login"} className="button">
        使用 GitHub 登录 <ArrowUpRight size={18} />
      </a>}
      <Link to="/" className="admin-return"><ArrowLeft size={16} />返回网站</Link>
    </div>
  </main>;
}

export default function Admin({ theme }: { theme: ReactNode }) {
  const { pathname, search } = useLocation();
  const [dashboard, setDashboard] = useState<Dashboard>();
  const [usage, setUsage] = useState<CloudData>();
  const [usageError, setUsageError] = useState(false);
  const [status, setStatus] = useState<"checking" | "guest" | "unavailable" | "ready">("checking");
  const [error, setError] = useState(search.includes("login=failed") ? "登录未完成，请确认使用站主账号后重试。" : "");
  const [busy, setBusy] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const available = sections.filter(item => !item.community || dashboard?.messages);
  const section = available.find(x => x.path === pathname) ?? sections[0];
  const updateStats = useCallback((messages: MessageStats) => {
    setDashboard(current => current && { ...current, messages });
  }, []);

  const refresh = useCallback(async () => {
    const data = await adminRequest<Dashboard>("/dashboard");
    setDashboard(data);
    setError("");
  }, []);
  const loadUsage = useCallback(async () => {
    setUsageError(false);
    try { setUsage(await adminRequest<CloudData>("/usage")); }
    catch { setUsageError(true); }
  }, []);
  useEffect(() => {
    if (status === "ready") void loadUsage();
    else setUsage(undefined);
  }, [status, loadUsage]);
  useEffect(() => {
    let active = true;
    const expired = () => {
      setDashboard(undefined);
      setStatus("guest");
      setError("登录已失效，请重新登录。");
    };
    window.addEventListener("admin-session-ended", expired);
    async function load() {
      try {
        const session = await adminRequest<{ authenticated: boolean; configured: boolean }>("/session");
        if (!active) return;
        if (!session.configured) {
          setStatus("unavailable");
          setError("此环境尚未配置 GitHub 登录。");
        } else if (!session.authenticated) {
          setStatus("guest");
        } else {
          const data = await adminRequest<Dashboard>("/dashboard");
          if (active) { setDashboard(data); setStatus("ready"); }
        }
      } catch {
        if (active) { setStatus("guest"); setError("无法连接管理服务，请刷新重试。"); }
      }
    }
    void load();
    return () => {
      active = false;
      window.removeEventListener("admin-session-ended", expired);
    };
  }, []);

  async function action(logout = false) {
    setBusy(true);
    try {
      if (logout) {
        await adminRequest("/logout", { method: "POST" });
        setDashboard(undefined);
        setStatus("guest");
        setError("");
      } else if (section === sections[0]) await Promise.all([refresh(), loadUsage()]);
      else if (section.path === "/admin/cloudflare") await loadUsage();
      else if (section.community) setRefreshKey(n => n + 1);
      else await refresh();
    } catch {
      setError(logout ? "未能退出，请重试。" : "未能刷新数据，请稍后重试。");
    } finally { setBusy(false); }
  }

  return <div className="admin">
    <Title name="管理后台" />
    {status === "checking" ? <p className="shell loading" role="status">正在验证登录状态…</p>
      : !dashboard || status !== "ready" ? <Login error={error} configured={status === "guest"} />
      : <div className="admin-frame">
        <aside>
          <Link to="/admin" className="brand"><img src="/favicon.svg?v=7f7a8734" alt="" width="33" height="33" />Lelexia</Link>
          <nav aria-label="后台导航">
            {available.map(({ path, title, Icon }) => <NavLink key={path} to={path} end>
              <Icon size={19} />{title}
              {path === "/admin/messages" && dashboard.messages && dashboard.messages.unread > 0 &&
                <span className="admin-unread" aria-label={dashboard.messages.unread + " 条未读"}>
                  {dashboard.messages.unread > 99 ? "99+" : dashboard.messages.unread}
                </span>}
            </NavLink>)}
          </nav>
          <div className="admin-links">
            <Link to="/" target="_blank" rel="noopener noreferrer">查看网站 <ArrowUpRight size={16} /></Link>
            <button disabled={busy} onClick={() => void action(true)}>退出登录 <LogOut size={16} /></button>
          </div>
        </aside>
        <main className="admin-body">
          <div className="admin-top">
            <span><ShieldCheck size={17} />{preview ? "本机隔离预览 · 模拟身份" : "站主管理"}</span>
            {theme}
          </div>
          <header className="admin-title">
            <h1>{section.title}</h1>
            {section !== sections[2] && <button disabled={busy} onClick={() => void action()}>
              <RefreshCw size={16} />{busy ? "刷新中…" : "刷新"}
            </button>}
          </header>
          {error && <p role="alert">{error}</p>}
          {section === sections[0] && usage && <QuotaAlert data={usage} />}
          {section === sections[0] && <Overview data={dashboard} />}
          {section === sections[1] && <ResourceManager courses={dashboard.courses} onRefresh={refresh} />}
          {section === sections[2] && <ContentEditor content={dashboard.content} onRefresh={refresh} />}
          {section.path === "/admin/messages" && <Messages refreshKey={refreshKey} onStats={updateStats} />}
          {section.path === "/admin/announcements" && <Announcements refreshKey={refreshKey} />}
          {section.path === "/admin/cloudflare" && <>
            {usageError && <p role="alert">无法更新用量，请稍后重试。</p>}
            {usage ? <CloudUsage data={usage} /> : !usageError && <p role="status">正在读取用量…</p>}
          </>}
        </main>
      </div>}
  </div>;
}
