import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Download, Expand, Eye, X, ZoomIn, ZoomOut } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { projects as defaults, validProjects, type Project } from "./data/projects";
import { useContent } from "./data/useContent";
import { Back, Footer, NotFound, Title } from "./Shared";
import { api, request } from "./api";
import LikeButton from "./LikeButton";
import { animateViewer, useWorkMotion } from "./workMotion";
import "./works.css";

function Portfolio({ projects }: { projects: Project[] }) {
  const section = useWorkMotion();
  return <>
    <Title name="作品" />
    <section ref={section} className="shell content" style={{ overflowWrap: "anywhere" }}>
      <h1 className="page-title">作品</h1>
      <div className="portfolio">
        {projects.map((project) => {
          const cover = project.screenshots[0];
          return <article key={project.slug} className="work">
            <div className="cover" data-work={project.slug}>
              <img src={cover.src} width={cover.width} height={cover.height} alt={cover.caption} decoding="async" />
            </div>
            <Link className="work-heading" to={`/works/${project.slug}`}>
              <img src={project.icon} width="54" height="54" alt="" />
              <div><h2>{project.name}</h2><span>{project.englishName}</span></div>
              <ArrowRight size={24} />
            </Link>
            <div className="work-meta">
              <span>{project.genre}</span>
              {project.kind === "website"
                ? <a href={project.url} target="_blank" rel="noopener noreferrer" aria-label={`打开${project.name}（新标签页）`}>
                    打开网站 <ArrowUpRight size={16} />
                  </a>
                : <span>{project.kind === "download" ? project.release.packages.map(p => p.platform).join(" / ") : project.status}</span>}
            </div>
          </article>;
        })}
      </div>
    </section>
    <Footer />
  </>;
}

function useGallery(project: Project) {
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const origin = useRef<HTMLButtonElement>(null);
  const moving = useRef<Animation>(undefined);
  const drag = useRef({ x: 0, y: 0, left: 0, top: 0 });
  const count = project.screenshots.length;
  const shot = project.screenshots[index];
  useLayoutEffect(() => () => moving.current?.finish(), []);

  function open(button: HTMLButtonElement, number: number) {
    const viewer = dialog.current!;
    flushSync(() => setIndex(number));
    origin.current = button;
    button.dataset.expanded = "";
    viewer.showModal();
    moving.current = animateViewer(viewer, button, false);
  }
  function close() {
    const viewer = dialog.current!;
    if (viewer.classList.contains("closing")) return;
    viewer.classList.add("closing");
    const button = origin.current!;
    if (moving.current?.playState === "running") moving.current.reverse();
    else moving.current = animateViewer(viewer, button, true);
    function done() {
      viewer.close();
      viewer.classList.remove("closing");
      delete button.dataset.expanded;
      button.focus({ preventScroll: true });
    }
    if (moving.current) void moving.current.finished.then(done);
    else done();
  }
  function step(delta: number) {
    if (count < 2 || dialog.current?.classList.contains("closing")) return;
    moving.current?.finish();
    setZoom(false);
    const next = (index + count + delta) % count;
    const stills = origin.current?.closest(".game-stills");
    if (dialog.current?.open && stills) {
      delete origin.current!.dataset.expanded;
      origin.current = stills.querySelectorAll("button")[next];
      origin.current.dataset.expanded = "";
      origin.current.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
    setIndex(next);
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

  return {
    gallery: <figure onKeyDown={onKey} className="gallery">
      <button className="enlarge" data-work={project.slug} aria-label={`放大查看${shot.caption}`} onClick={e => open(e.currentTarget, index)}>
        <img src={shot.src} alt={shot.caption} width={shot.width} height={shot.height} />
        <span><Expand size={19} /></span>
      </button>
      <figcaption>{controls}</figcaption>
    </figure>,
    viewer: <dialog className="viewer" ref={dialog} aria-label={`${project.name}截图预览`} onKeyDown={onKey} onClose={() => setZoom(false)}
      onCancel={event => { event.preventDefault(); close(); }}
      onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div className="viewer-actions">
        <button className="icon" aria-label={zoom ? "适应屏幕" : "放大细节"} onClick={() => {
          moving.current?.finish();
          setZoom(!zoom);
        }}>
          {zoom ? <ZoomOut size={21} /> : <ZoomIn size={21} />}
        </button>
        <button className="icon" aria-label="关闭大图" onClick={close}><X size={22} /></button>
      </div>
      <div className={zoom ? "pan zoomed" : "pan"} tabIndex={zoom ? 0 : undefined}
        onPointerDown={event => {
          if (event.button !== 0 || !event.isPrimary) return;
          const pan = event.currentTarget;
          drag.current = { x: event.clientX, y: event.clientY, left: pan.scrollLeft, top: pan.scrollTop };
          pan.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          if (!zoom || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const { x, y, left, top } = drag.current;
          event.currentTarget.scrollTo(left + x - event.clientX, top + y - event.clientY);
        }}
        onPointerUp={event => {
          if (zoom || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const distance = drag.current.x - event.clientX;
          if (Math.abs(distance) > 50) step(Math.sign(distance));
        }}>
        <img draggable={false} src={shot.src} width={shot.width} height={shot.height} alt={shot.caption} />
      </div>
      {controls}
    </dialog>,
    stills: project.slug === "wildgrid" && <div className="game-stills">
      {project.screenshots.map((still, i) => <figure key={still.src}>
        <button aria-label={`放大${still.caption}`} onClick={e => open(e.currentTarget, i)}>
          <img src={still.src} alt={still.caption} width={still.width} height={still.height} loading="lazy" />
        </button>
        <figcaption>{still.caption}</figcaption>
      </figure>)}
    </div>,
  };
}

interface Stats {
  views: number;
  likes: number;
  downloads?: number;
}

function WorkStats({ project }: { project: Project }) {
  const slug = project.slug;
  const [stats, setStats] = useState<Stats>();
  const visited = useRef(false);
  useEffect(() => {
    if (!api || visited.current) return;
    visited.current = true;
    void request<Stats>(`/visit/${slug}`, "POST").then(setStats).catch(() => {});
  }, [slug]);

  if (!stats) return api ? <div className="work-stats" aria-hidden="true" /> : null;
  return <div className="work-stats">
    <span><Eye size={17} />{stats.views} 次浏览</span>
    {project.kind === "download" && stats.downloads !== undefined &&
      <span title={`v${project.release.version} 安装包`}><Download size={16} />{stats.downloads} 次下载</span>}
    <LikeButton target={{ project: slug }} initial={stats.likes} />
  </div>;
}

function Detail({ project }: { project: Project }) {
  const section = useWorkMotion(project.slug);
  const { gallery, viewer, stills } = useGallery(project);
  const release = project.release;
  const action = project.kind === "website" ? "打开网站" : "前往 GitHub 下载";
  return <>
    <Title name={project.name} />
    <article ref={section} className="shell content detail" style={{ overflowWrap: "anywhere" }}>
      <Back to="/works">全部作品</Back>
      <div className="showcase">
        <header>
          <div className={project.kind === "website" ? "work-heading website-heading" : "work-heading"}>
            <img src={project.icon} alt="" width="76" height="76" />
            <div><h1>{project.name}</h1><span>{project.englishName}</span></div>
          </div>
          <h2>{project.genre}</h2>
          <p style={{ whiteSpace: "pre-line" }}>{project.description}</p>
          {project.kind === "showcase"
            ? <span className="status">{project.status}</span>
            : <a className="button" href={project.kind === "website" ? project.url : project.release.url}
                target="_blank" rel="noopener noreferrer" aria-label={`${action}（在新标签页打开）`}>
                {action} <ArrowUpRight size={19} />
              </a>}
          <WorkStats project={project} />
        </header>
        {gallery}
      </div>
      {viewer}
      <section className="detail-section">
        <h2>{project.kind === "website" ? "主要功能" : "核心玩法"}</h2>
        <div>
          <div className="features">{project.features.map((feature, index) =>
            <div key={index}><h3>{feature.title}</h3><p style={{ whiteSpace: "pre-line" }}>{feature.description}</p></div>
          )}</div>
          {stills}
        </div>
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
  const projects = useContent("projects", defaults, validProjects);
  if (!slug) return <Portfolio projects={projects} />;
  const project = projects.find(item => item.slug === slug);
  return project ? <Detail project={project} /> : <NotFound />;
}
