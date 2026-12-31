import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowUpRight, Atom, BookOpen, Boxes, CircuitBoard,
  Dices, FileCode, FileText, FlaskConical, Grid2X2, Network, Search,
  Cpu, Wheat, Lightbulb, ScrollText, BookMarked, Scale, LibraryBig, Eye,
} from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api, request } from "./api";
import { categories, homeworkTypes, type Course, type Material, type UpdateCount } from "./data/courses";
import MaterialDownload from "./MaterialDownload";
import { duration } from "./motion";
import { Back, Footer, NotFound, Title } from "./Shared";
import "./resources.css";

const Reader = lazy(() => import("./Reader"));
const subjects: Record<string, typeof BookOpen> = {
  probability: Dices, "physics-2": Atom, "physics-lab": FlaskConical, foundations: Boxes,
  advanced: Network, organization: CircuitBoard, linear: Grid2X2,
  food: Wheat, digital: Cpu, entrepreneurship: Lightbulb, song: ScrollText,
  ethics: Scale, marx: BookMarked, "modern-history": LibraryBig,
};

function CourseSearch() {
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const [text, setText] = useState(query);
  const composing = useRef(false);
  useLayoutEffect(() => setText(query), [query]);
  function search(value: string) {
    setText(value);
    if (!composing.current && value !== query) setParams(value ? { q: value } : {}, { replace: true });
  }
  return <div className="library-heading">
    <h1 className="page-title">课程资源</h1>
    <label className="search">
      <Search size={18} />
      <input type="search" aria-label="搜索学科" placeholder="搜索学科" value={text}
        onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={e => { composing.current = false; search(e.currentTarget.value); }}
        onChange={e => search(e.target.value)} />
    </label>
  </div>;
}

function CourseGrid({ courses, query, onOpen }: {
  courses: Course[]; query: string; onOpen: (tile: HTMLElement, slug: string) => void;
}) {
  const search = query.trim().normalize("NFKC").toLowerCase();
  const params = query ? new URLSearchParams({ q: query }).toString() : "";
  const [shown, setShown] = useState(search);
  const grid = useRef<HTMLDivElement>(null);
  const before = useRef<Map<Element, DOMRect>>(null);
  const matches = (course: Course, value: string) => course.name.normalize("NFKC").toLowerCase().includes(value);
  const visible = courses.filter(course => matches(course, shown));

  // Let departing tiles fade, then measure the current (possibly moving) positions before reflow.
  useLayoutEffect(() => {
    if (shown === search) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !Element.prototype.animate) {
      setShown(search);
      return;
    }
    const list = grid.current!;
    function swap() {
      before.current = new Map(Array.from(list.children, tile => [tile, tile.getBoundingClientRect()]));
      setShown(search);
    }
    if (!list.querySelector("[inert]")) return swap();
    const timer = setTimeout(swap, duration("press"));
    return () => clearTimeout(timer);
  }, [shown, search]);

  useLayoutEffect(() => {
    const positions = before.current;
    if (!positions) return;
    const style = getComputedStyle(grid.current!);
    const timing = { duration: duration("page"), easing: style.getPropertyValue("--motion-ease") };
    const animations = Array.from(grid.current!.children, tile => {
      const from = positions.get(tile);
      if (!from) return tile.animate({ opacity: [0, 1] }, timing);
      const to = tile.getBoundingClientRect();
      return tile.animate({ translate: [`${from.x - to.x}px ${from.y - to.y}px`, "0 0"] }, timing);
    });
    before.current = null;
    return () => animations.forEach(animation => animation.cancel());
  }, [shown]);

  return <>
    <div className="subjects" ref={grid}>
      {visible.map(course => {
        const Icon = subjects[course.slug] ?? BookOpen;
        const types = categories.filter(type => course.files.some(file => file.type === type));
        return <Link key={course.slug} className="course-tile" inert={!matches(course, search)}
          to={{ pathname: `/resources/${course.slug}`, search: params }}
          onClick={e => {
            if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) onOpen(e.currentTarget, course.slug);
          }}>
          <Icon size={29} />
          <div>
            <h2>{course.name}</h2>
            <p>{types.join(" · ")}</p>
          </div>
          <ArrowUpRight size={19} />
        </Link>;
      })}
    </div>
    {!visible.length && <p className="empty" role="status">没有找到匹配的学科</p>}
  </>;
}

function CourseLoading({ detail }: { detail: boolean }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 180);
    return () => clearTimeout(timer);
  }, []);
  if (!slow) return null;
  return <div role="status" aria-label="正在加载资料" className="course-loading">
    {detail && <div aria-hidden="true" className="course-placeholder">
      <div className="page-title" />
      <div className="categories">{["", ...categories].map(type => <i key={type} />)}</div>
    </div>}
    <div className={detail ? "rows" : "subjects"} aria-hidden="true">
      {Array.from({ length: 6 }, (_, i) => <div key={i} className={detail ? "file-row" : "course-tile"}>
        <i /><div><h2 /><p /></div>
      </div>)}
    </div>
  </div>;
}

function FileRow({ file, preview, update }: { file: Material; preview: () => void; update: UpdateCount }) {
  const size = file.bytes < 1048576 ? `${Math.ceil(file.bytes / 1024)} KB` : `${(file.bytes / 1048576).toFixed(1)} MB`;
  const topic = file.name.indexOf("　") + 1;
  return <li className="file-row">
    {file.labels ? <FileCode size={22} /> : <FileText size={22} />}
    <div>
      <h2>{file.viewOnly
        ? <>{topic > 0 && <span className="task-heading">{file.name.slice(0, topic)}</span>}{file.name.slice(topic)}</>
        : <button className="file-name" onClick={preview}>{file.name}</button>}
      </h2>
      <p className="file-info">
        <span>{file.subtype ?? file.type} · {file.pages} 页 · {file.viewOnly ? "仅限在线浏览" : `PDF · ${size}`}</span>
        <span className="file-counts">{file.views} 次浏览{!file.viewOnly && ` · ${file.downloads} 次下载`}</span>
        <span>{file.likes} 个赞</span>
      </p>
    </div>
    <div className="file-actions">
      <button className="preview-file" onClick={preview} aria-label={`预览${file.name}`}><Eye size={17} />预览</button>
      {!file.viewOnly && <MaterialDownload file={file} update={update} />}
    </div>
  </li>;
}

function CourseFiles({ course, update }: { course: Course; update: UpdateCount }) {
  const [params, setParams] = useSearchParams();
  const type = categories.find(t => t === params.get("type"));
  const subtype = type === "作业" && homeworkTypes.find(t => t === params.get("subtype"));
  const [preview, setPreview] = useState<Material>();
  const Icon = subjects[course.slug] ?? BookOpen;
  const visible = course.files.filter(file =>
    (!type || type === file.type) && (!subtype || subtype === file.subtype)
  );
  const query = params.get("q");
  const back = query ? "/resources?" + new URLSearchParams({ q: query }) : "/resources";

  function filter(category?: string, homework?: string) {
    const next = new URLSearchParams();
    if (query) next.set("q", query);
    if (category) next.set("type", category);
    if (homework) next.set("subtype", homework);
    setParams(next, { replace: true });
  }

  return <>
    <Back to={back}>全部学科</Back>
    <h1 className="page-title course-title"><Icon /><span>{course.name}</span></h1>
    <div role="group" aria-label="资料分类" className="categories">
      {["", ...categories].map(c => <button key={c} aria-pressed={c === (type ?? "")}
        onClick={() => filter(c)}>{c || "全部"}</button>)}
    </div>
    {type === "作业" && <div className="homework" role="group" aria-label="作业分类">
      {["", ...homeworkTypes].map(h => <button key={h} aria-pressed={h === (subtype || "")}
        onClick={() => filter(type, h)}>{h || "全部作业"}</button>)}
    </div>}
    {visible.some(file => file.viewOnly) && <p className="rights">个人作业仅供在线学习。版权归原作者所有，未经许可请勿转载或传播。</p>}
    {visible.length
      ? <ul className="rows">{visible.map(file =>
          <FileRow key={file.id} file={file} preview={() => setPreview(file)} update={update} />)}</ul>
      : <p role="status" className="empty">{course.files.length ? "该分类暂时没有资料" : "资料整理中，陆续更新"}</p>}
    {preview && <Suspense fallback={<p role="status">正在打开预览…</p>}>
      <Reader file={preview} update={update} onClose={() => setPreview(undefined)} />
    </Suspense>}
  </>;
}

export default function Resources() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const query = params.get("q") ?? "";
  const [courses, setCourses] = useState<Course[]>();
  const [failed, setFailed] = useState(false);
  const section = useRef<HTMLElement>(null);
  const origin = useRef<{ slug: string; query: string; top: number; icon: DOMRect; title: DOMRect; font: number }>(null);
  const update = useCallback<UpdateCount>((id, change) => {
    setCourses(items => items?.map(item => item.slug !== slug ? item : {
      ...item, files: item.files.map(file => file.id === id ? { ...file, ...change } : file),
    }));
  }, [slug]);

  useEffect(() => {
    if (!api || failed) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      request<Course[]>("/courses").then(data => {
        if (active) setCourses(data.filter(c => c.files.length > 0));
      }).catch(() => { if (active) setFailed(true); });
    });
    return () => { active = false; };
  }, [failed]);

  function remember(tile: HTMLElement, slug: string) {
    const title = tile.querySelector("h2")!;
    origin.current = {
      slug, query, top: window.scrollY,
      icon: tile.querySelector("svg")!.getBoundingClientRect(),
      title: title.getBoundingClientRect(), font: parseFloat(getComputedStyle(title).fontSize),
    };
  }

  useLayoutEffect(() => {
    const from = origin.current;
    if (!from || !section.current) return;
    if (from.query !== query) {
      origin.current = null;
      return;
    }
    if (!slug) {
      window.scrollTo({ top: from.top, behavior: "instant" });
      return;
    }
    if (from.slug !== slug || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    section.current.dataset.shared = "resource";
    section.current.querySelectorAll<HTMLElement>(".course-title > *").forEach((part, index) => {
      const start = index ? from.title : from.icon;
      const end = part.getBoundingClientRect();
      const scale = index ? from.font / parseFloat(getComputedStyle(part).fontSize) : start.height / end.height;
      part.style.setProperty("--course-from", `translate(${start.x - end.x}px, ${start.y - end.y}px) scale(${scale})`);
    });
  }, [slug, query]);

  const course = courses?.find(c => c.slug === slug);
  if (slug && courses && !course) return <NotFound />;
  return <>
    <Title name={course?.name ?? "课程资源"} />
    <section className="shell content library" ref={section}>
      {!slug && <CourseSearch />}
      {course ? <CourseFiles key={course.slug} course={course} update={update} />
        : failed ? <p className="empty" role="alert">暂时无法加载资料。<button onClick={() => setFailed(false)}>重新加载</button></p>
        : !api || courses?.length === 0 ? <p className="empty" role="status">资料整理中，陆续更新</p>
        : !courses ? <CourseLoading detail={!!slug} />
        : <CourseGrid courses={courses} query={query} onOpen={remember} />}
    </section>
    <Footer />
  </>;
}
