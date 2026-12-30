import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import {
  ArrowUpRight, Atom, BookOpen, Boxes, CircuitBoard,
  Dices, FileCode, FileText, FlaskConical, Grid2X2, Network, Search,
  Cpu, Wheat, Lightbulb, ScrollText, BookMarked, Scale, LibraryBig, Eye,
} from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api, request } from "./api";
import { categories, homeworkTypes, type Course, type Material, type UpdateCount } from "./data/courses";
import MaterialDownload from "./MaterialDownload";
import { Back, Footer, NotFound, Title } from "./Shared";
import "./resources.css";

const Reader = lazy(() => import("./Reader"));
const subjects: Record<string, typeof BookOpen> = {
  probability: Dices, "physics-2": Atom, "physics-lab": FlaskConical, foundations: Boxes,
  advanced: Network, organization: CircuitBoard, linear: Grid2X2,
  food: Wheat, digital: Cpu, entrepreneurship: Lightbulb, song: ScrollText,
  ethics: Scale, marx: BookMarked, "modern-history": LibraryBig,
};

function Subject({ course, query }: { course: Course; query: string }) {
  const Icon = subjects[course.slug] ?? BookOpen;
  const types = categories.filter(type => course.files.some(file => file.type === type));
  return <Link className="course-tile" to={{ pathname: `/resources/${course.slug}`, search: query }}>
    <Icon size={29} />
    <div>
      <h2>{course.name}</h2>
      <p>{types.join(" · ")}</p>
    </div>
    <ArrowUpRight size={19} />
  </Link>;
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

function CourseFiles({ course }: { course: Course }) {
  const [params, setParams] = useSearchParams();
  const type = categories.find(t => t === params.get("type"));
  const subtype = type === "作业" && homeworkTypes.find(t => t === params.get("subtype"));
  const [preview, setPreview] = useState<Material>();
  const [files, setFiles] = useState(course.files);
  const update = useCallback<UpdateCount>((id, change) => {
    setFiles(items => items.map(file => file.id === id ? { ...file, ...change } : file));
  }, []);
  const visible = files.filter(file =>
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
    <h1 className="page-title">{course.name}</h1>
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
  const [params, setParams] = useSearchParams();
  const [courses, setCourses] = useState<Course[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!api) return;
    let active = true;
    request<Course[]>("/courses").then(data => {
      if (active) setCourses(data.filter(c => c.files.length > 0));
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  const course = courses?.find(c => c.slug === slug);
  if (slug && courses && !course) return <NotFound />;
  const query = params.get("q") ?? "";
  const search = query.trim().normalize("NFKC").toLowerCase();
  const matches = courses?.filter(c => c.name.normalize("NFKC").toLowerCase().includes(search));

  return <>
    <Title name={course?.name ?? "课程资源"} />
    <section className="shell content library">
      {course ? <CourseFiles course={course} /> : <>
        <div className="library-heading">
          <h1 className="page-title">课程资源</h1>
          <label className="search">
            <Search size={18} />
            <input type="search" aria-label="搜索学科" placeholder="搜索学科" value={query}
              onChange={e => setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })} />
          </label>
        </div>
        {matches?.length ? <div className="subjects">
          {matches.map(item => <Subject key={item.slug} course={item} query={params.toString()} />)}
        </div> : <p className="empty" role="status">
          {failed ? "暂时无法加载资料，请稍后重试" : !api || courses?.length === 0 ? "资料整理中，陆续更新"
            : !courses ? "正在加载学科…" : "没有找到匹配的学科"}
        </p>}
      </>}
    </section>
    <Footer />
  </>;
}
