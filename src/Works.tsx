import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Download, Expand, Eye, Heart, X, ZoomIn, ZoomOut } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { projects, type Project } from "./data/projects";
import { Back, Footer, NotFound, Title } from "./Shared";
import { api, request } from "./api";
import "./works.css";

function Portfolio() {
  return <>
    <Title name="作品" />
    <section className="shell content">
      <h1 className="page-title">作品</h1>
      <div className="portfolio">
        {projects.map((project) => {
          const cover = project.screenshots[0];
          return <Link key={project.slug} className="work" to={`/works/${project.slug}`}>
            <div className="cover">
              <img src={cover.src} width={cover.width} height={cover.height} alt={cover.caption} decoding="async" />
            </div>
            <div className="work-heading">
              <img src={project.icon} width="54" height="54" alt="" />
              <div><h2>{project.name}</h2><span>{project.englishName}</span></div>
              <ArrowRight size={24} />
            </div>
            <div className="work-meta">
              <span>{project.genre}</span>
              <span>{project.kind === "download" ? project.release.packages.map(p => p.platform).join(" / ") : project.status}</span>
            </div>
          </Link>;
        })}
      </div>
    </section>
    <Footer />
  </>;
}

function Gallery({ project }: { project: Project }) {
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const count = project.screenshots.length;
  const shot = project.screenshots[index];
  function step(delta: number) {
    if (count < 2) return;
    setZoom(false);
    setIndex(i => (i + count + delta) % count);
  }
  function onKey(event: React.KeyboardEvent) {
    if (zoom && event.target === dialog.current?.querySelector(".pan")) return;
    if (event.key === "ArrowRight") step(1);
    if (event.key === "ArrowLeft") step(-1);
  }
  const controls = <div className="caption">
    <span aria-live="polite">{shot.caption}</span>
    {count > 1 && <>
      <span>{index + 1} / {count}</span>
      <button className="icon" aria-label="上一张截图" onClick={() => step(-1)}><ChevronLeft size={19} /></button>
      <button className="icon" aria-label="下一张截图" onClick={() => step(1)}><ChevronRight size={19} /></button>
    </>}
  </div>;

  return <>
    <figure onKeyDown={onKey} className="gallery">
      <button className="enlarge" aria-label={`放大查看${shot.caption}`} onClick={() => dialog.current?.showModal()}>
        <img src={shot.src} alt={shot.caption} width={shot.width} height={shot.height} />
        <span><Expand size={19} /></span>
      </button>
      <figcaption>{controls}</figcaption>
    </figure>
    <dialog className="viewer" ref={dialog} aria-label={`${project.name}截图预览`} onKeyDown={onKey} onClose={() => setZoom(false)}
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="viewer-actions">
        <button className="icon" aria-label={zoom ? "适应屏幕" : "放大细节"} onClick={() => setZoom(!zoom)}>
          {zoom ? <ZoomOut size={21} /> : <ZoomIn size={21} />}
        </button>
        <button className="icon" aria-label="关闭大图" onClick={() => dialog.current?.close()}><X size={22} /></button>
      </div>
      <div className={zoom ? "pan zoomed" : "pan"} tabIndex={zoom ? 0 : undefined}>
        <img src={shot.src} alt={shot.caption} />
      </div>
      {controls}
    </dialog>
  </>;
}

interface Stats {
  views: number;
  likes: number;
  downloads?: number;
}

function WorkStats({ project }: { project: Project }) {
  const slug = project.slug;
  const key = `liked:${slug}`;
  const [stats, setStats] = useState<Stats>();
  const [liked, setLiked] = useState(() => {
    try { return localStorage.getItem(key) === "yes"; } catch { return false; }
  });
  const [status, setStatus] = useState<"idle" | "saving" | "error">("idle");
  const visited = useRef(false);
  useEffect(() => {
    if (!api || visited.current) return;
    visited.current = true;
    void request<Stats>(`/visit/${slug}`, "POST").then(setStats).catch(() => {});
  }, [slug]);

  async function like() {
    setStatus("saving");
    try {
      const { likes } = await request<{ likes: number }>(`/like/${slug}`, "POST");
      setStats(current => current && { ...current, likes });
      setLiked(true);
      setStatus("idle");
      try { localStorage.setItem(key, "yes"); } catch { /* Session only. */ }
    } catch {
      setStatus("error");
    }
  }
  if (!stats) return null;
  return <div className="work-stats">
    <span><Eye size={17} />{stats.views} 次浏览</span>
    {project.kind === "download" && stats.downloads !== undefined &&
      <span title={`v${project.release.version} 安装包`}><Download size={16} />{stats.downloads} 次下载</span>}
    <button className={liked ? "liked" : ""} disabled={liked || status === "saving"} onClick={like}
      aria-label={`${liked ? "已点赞" : "点赞"}，共 ${stats.likes} 个赞`}>
      <Heart size={17} fill={liked ? "currentColor" : "none"} />{stats.likes}
    </button>
    {status === "error" && <span role="alert">点赞失败，请重试</span>}
  </div>;
}

function Detail({ project }: { project: Project }) {
  const release = project.release;
  return <>
    <Title name={project.name} />
    <article className="shell content detail">
      <Back to="/works">全部作品</Back>
      <div className="showcase">
        <header>
          <div className="work-heading">
            <img src={project.icon} alt="" width="76" height="76" />
            <div><h1>{project.name}</h1><span>{project.englishName}</span></div>
          </div>
          <h2>{project.genre}</h2>
          <p>{project.description}</p>
          {project.kind === "download"
            ? <a className="button" href={project.release.url} target="_blank" rel="noopener noreferrer"
                aria-label="前往 GitHub 下载（在新标签页打开）">前往 GitHub 下载 <ArrowUpRight size={19} /></a>
            : <span className="status">{project.status}</span>}
          <WorkStats project={project} />
        </header>
        <Gallery project={project} />
      </div>
      <section className="detail-section">
        <h2>核心玩法</h2>
        <div className="features">{project.features.map(feature =>
          <div key={feature.title}><h3>{feature.title}</h3><p>{feature.description}</p></div>
        )}</div>
      </section>
      {release && <section className="detail-section">
        <h2>版本更新</h2>
        <div className="release">
          <h3>v{release.version} <time dateTime={release.date}>{release.date}</time></h3>
          <ul>{release.changes.map(line => <li key={line}>{line}</li>)}</ul>
          {release.packages.map(pkg => <p key={pkg.file}>{pkg.platform} 安装包 <code>{pkg.file}</code></p>)}
        </div>
      </section>}
    </article>
    <Footer />
  </>;
}

export default function Works() {
  const { slug } = useParams();
  if (!slug) return <Portfolio />;
  const project = projects.find(item => item.slug === slug);
  return project ? <Detail project={project} /> : <NotFound />;
}
