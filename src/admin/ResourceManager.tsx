import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ChevronLeft, ChevronRight, Download, FileCode, FileText, FileUp, LockKeyhole,
  PencilLine, Plus, Search, Trash2, Upload, X,
} from "lucide-react";
import { categories, homeworkTypes, type Course, type Material } from "../data/courses";
import { adminRequest } from "./client";
import { saveMaterial } from "./upload";
import "./resource-manager.css";

type Editor = { course: string; file?: Material; creatingCourse?: boolean };
const pageSize = 12;

function ResourceDialog({ editor, courses, close, saved }: {
  editor: Editor; courses: Course[]; close: () => void; saved: (message: string, filter?: string) => void;
}) {
  const { file, creatingCourse } = editor;
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(file?.name ?? "");
  const [course, setCourse] = useState(editor.course);
  const [type, setType] = useState<Material["type"]>(file?.type ?? "作业");
  const [subtype, setSubtype] = useState(file?.subtype ?? homeworkTypes[0]);
  const [viewOnly, setViewOnly] = useState(file?.viewOnly ?? true);
  const [hidden, setHidden] = useState(file?.hidden ?? false);
  const [upload, setUpload] = useState<File>();
  const [approved, setApproved] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const opening = file?.viewOnly && !viewOnly;
  const needsPdf = !creatingCourse && (!file || (opening && !file.hasPdf));
  const confirmRights = !creatingCourse && (!file || opening);
  const title = deleting ? "删除资料" : creatingCourse ? "新建学科" : file ? "编辑资料" : "上传资料";

  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (progress) return;
    setError("");
    setProgress("正在保存…");
    try {
      if (deleting && file) {
        await adminRequest(`/files/${encodeURIComponent(file.id)}`, { method: "DELETE" });
        saved("资料已删除");
        return;
      }
      const trimmed = name.trim();
      if (!trimmed || /[\\/\u0000-\u001f\u007f]/.test(trimmed)) throw new Error("名称不能为空或包含斜杠、反斜杠及控制字符。");
      if (creatingCourse) {
        const { slug } = await adminRequest<{ slug: string }>("/courses", { method: "POST", body: JSON.stringify({ name: trimmed }) });
        saved(`已新建学科「${trimmed}」`, slug);
        return;
      }
      if (confirmRights && !approved) throw new Error("请先确认资料已脱敏，并有权分享。");
      await saveMaterial({
        name: trimmed, course, type, subtype: type === "作业" ? subtype : null, viewOnly, hidden,
      }, file, upload, setProgress);
      saved(file ? "资料已更新" : "资料已上传", !file || file && course !== editor.course ? course : undefined);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存失败，请稍后重试。");
      setProgress("");
    }
  }

  return <dialog ref={dialog} className="rm-dialog" aria-labelledby="rm-title"
    onCancel={e => { if (progress) e.preventDefault(); else close(); }}>
    <form onSubmit={submit}>
      <header>
        <h2 id="rm-title">{title}</h2>
        <button type="button" className="rm-icon" onClick={close} disabled={!!progress} aria-label="关闭"><X size={20} /></button>
      </header>
      <fieldset disabled={!!progress}>
        {deleting ? <p>确认删除「{file?.name}」及其文件和预览？删除后无法恢复。</p> : <>
          <label className="rm-field">{creatingCourse ? "学科名称" : "资料名称"}
            <input required autoFocus maxLength={creatingCourse ? 60 : 120} value={name}
              placeholder={creatingCourse ? "输入学科名称" : "输入公开展示的名称"} onChange={e => setName(e.target.value)} />
          </label>
          {!creatingCourse && <>
            <label className="rm-field">所属学科
              <select required value={course} onChange={e => setCourse(e.target.value)}>
                {courses.map(c => <option key={c.slug} value={c.slug}>{c.name}</option>)}
              </select>
            </label>
            <div className="rm-pair">
              <label className="rm-field">资料分类
                <select value={type} onChange={e => {
                  const next = e.target.value as Material["type"];
                  setType(next);
                  if (next === "作业" || !file) setViewOnly(next === "作业");
                  setApproved(false);
                }}>
                  {categories.map(t => <option key={t}>{t}</option>)}
                </select>
              </label>
              {type === "作业" && <label className="rm-field">作业类型
                <select value={subtype} onChange={e => setSubtype(e.target.value as typeof subtype)}>
                  {homeworkTypes.map(t => <option key={t}>{t}</option>)}
                </select>
              </label>}
            </div>
            <div className="rm-pair">
              <label className="rm-check"><input type="checkbox" checked={!hidden} onChange={e => setHidden(!e.target.checked)} />上架展示</label>
              <label className="rm-check"><input type="checkbox" checked={!viewOnly} onChange={e => {
                setViewOnly(!e.target.checked);
                setApproved(false);
                if (file) setUpload(undefined);
              }} />允许下载 PDF</label>
            </div>
            {needsPdf && <label className="rm-file">
              <FileUp size={22} />
              <span>{upload ? upload.name : file ? "补充已审核的 PDF" : "选择已脱敏的 PDF"}
                <small>{file ? `需与当前 ${file.pages} 页资料一致` : "最多 500 页"} · 不超过 25 MB</small>
              </span>
              <input type="file" required accept=".pdf,application/pdf" onChange={e => {
                setUpload(e.target.files?.[0]);
                setApproved(false);
              }} />
            </label>}
            {!file && viewOnly && <p className="rm-hint">在浏览器内生成带版权提示的逐页预览，仅上传图片，原 PDF 留在本机。</p>}
            {file && !file.viewOnly && viewOnly && <p className="rm-hint">关闭下载后，访客仅能浏览预览图。已上传的 PDF 将保留在后台。</p>}
            {confirmRights && <label className="rm-check rm-rights">
              <input type="checkbox" required checked={approved} onChange={e => setApproved(e.target.checked)} />
              {viewOnly ? "我已检查名称和每一页，确认资料已脱敏并有权在线展示。" : "我已检查名称、正文、图片和元数据，确认资料已脱敏并有权提供 PDF 下载。"}
            </label>}
          </>}
        </>}
      </fieldset>
      {progress && <p className="rm-hint" role="status">{progress}</p>}
      {error && <p className="rm-error" role="alert">{error}</p>}
      <footer>
        {file && !deleting && <button type="button" className="rm-remove" disabled={!!progress}
          onClick={() => { setDeleting(true); setError(""); }}><Trash2 size={16} />删除</button>}
        <button className="rm-button" type="button" disabled={!!progress} onClick={() => {
          if (!deleting) return close();
          setDeleting(false);
          setError("");
        }}>取消</button>
        <button type="submit" className={deleting ? "rm-button rm-danger" : "rm-button rm-primary"}
          disabled={!!progress || (!deleting && ((needsPdf && !upload) || (confirmRights && !approved)))}>
          {deleting ? "确认删除" : creatingCourse ? "创建学科" : file ? "保存修改" : "确认上传"}
        </button>
      </footer>
    </form>
  </dialog>;
}

export default function ResourceManager({ courses, onRefresh }: { courses: Course[]; onRefresh: () => Promise<void> }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<Editor>();
  const [message, setMessage] = useState("");
  const top = useRef<HTMLDivElement>(null);
  const search = query.trim().normalize("NFKC").toLowerCase();
  const rows = courses.filter(c => !filter || c.slug === filter).flatMap(course =>
    course.files.filter(file => [file.name, course.name, file.type, file.subtype].join(" ").normalize("NFKC").toLowerCase().includes(search))
      .map(file => ({ course, file })));
  const pages = Math.ceil(rows.length / pageSize) || 1;
  const current = Math.min(pages, page);
  const start = (current - 1) * pageSize;

  async function saved(text: string, nextFilter?: string) {
    setEditor(undefined);
    try {
      await onRefresh();
      if (nextFilter) { setFilter(nextFilter); setQuery(""); setPage(1); }
      setMessage(text);
    } catch {
      setMessage(`${text}，但列表刷新失败，请刷新页面。`);
    }
  }

  return <div className="rm" ref={top}>
    <div className="rm-tools">
      <label className="rm-search">
        <Search size={18} />
        <input type="search" placeholder="搜索资料、学科或分类" aria-label="搜索资料" value={query}
          onChange={e => { setQuery(e.target.value); setPage(1); }} />
      </label>
      <select value={filter} aria-label="按学科筛选" onChange={e => { setFilter(e.target.value); setPage(1); }}>
        <option value="">全部学科</option>
        {courses.map(c => <option key={c.slug} value={c.slug}>{c.name}</option>)}
      </select>
      <button type="button" className="rm-button" onClick={() => setEditor({ course: "", creatingCourse: true })}><Plus size={17} />新建学科</button>
      <button type="button" className="rm-button rm-primary" disabled={!courses.length}
        onClick={() => setEditor({ course: filter || courses[0].slug })}><Upload size={17} />上传资料</button>
    </div>
    {message && <div role="status" className="rm-message">{message}<button className="rm-icon" aria-label="关闭提示" onClick={() => setMessage("")}><X size={16} /></button></div>}
    <div className="rm-list">
      <table aria-label="课程资料列表">
        <thead><tr>
          <th>资料名称 / 类型</th><th>学科</th><th>可见性</th><th>下载权限</th>
          <th>浏览</th><th>下载</th><th>点赞</th><th>操作</th>
        </tr></thead>
        <tbody>{rows.slice(start, start + pageSize).map(({ course, file }) => <tr key={file.id}>
          <td><div className="rm-title">
            {file.labels ? <FileCode size={20} /> : <FileText size={20} />}
            <div>{file.name}<small>{file.type}{file.subtype && ` · ${file.subtype}`} · {file.pages} 页</small></div>
          </div></td>
          <td>{course.name}</td>
          <td><span className={file.hidden ? "rm-state" : "rm-state rm-live"}>{file.hidden ? "已下架" : "已上架"}</span></td>
          <td><span className="rm-access">{file.viewOnly ? <><LockKeyhole size={14} />只读</> : <><Download size={14} />可下载</>}</span></td>
          <td data-label="浏览">{file.views.toLocaleString()}</td>
          <td data-label="下载">{file.downloads.toLocaleString()}</td>
          <td data-label="点赞">{file.likes.toLocaleString()}</td>
          <td><button className="rm-edit" aria-label={`编辑 ${file.name}`} onClick={() => setEditor({ course: course.slug, file })}>
            <PencilLine size={15} />编辑
          </button></td>
        </tr>)}</tbody>
      </table>
      {rows.length ? <div className="rm-pages">
        <span>共 {rows.length} 份资料</span>
        <button className="rm-icon" aria-label="上一页" disabled={current === 1}
          onClick={() => { setPage(current - 1); top.current?.scrollIntoView(); }}><ChevronLeft size={18} /></button>
        {current} / {pages}
        <button className="rm-icon" aria-label="下一页" disabled={current === pages}
          onClick={() => { setPage(current + 1); top.current?.scrollIntoView(); }}><ChevronRight size={18} /></button>
      </div> : <p role="status">{!courses.length ? "请先新建学科，再上传资料" : search ? "没有匹配的资料" : "该学科暂无资料"}</p>}
    </div>
    {editor && <ResourceDialog editor={editor} courses={courses} close={() => setEditor(undefined)} saved={saved} />}
  </div>;
}
