import { useState } from "react";
import { Save, Undo2, UserRound } from "lucide-react";
import { validProfile, type SiteContent } from "../data/content";
import { projects, releaseFiles, validProjects, type Project } from "../data/projects";
import { adminRequest } from "./client";
import "./content-editor.css";

interface FieldProps {
  label: string;
  value: string;
  limit: number;
  rows?: number;
  onChange: (value: string) => void;
}

function Field({ label, value, limit, rows, onChange }: FieldProps) {
  const props = { value, maxLength: limit, required: true,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value) };
  return <label>{label}{rows ? <textarea {...props} rows={rows} /> : <input {...props} />}</label>;
}

function ProjectForm({ project, update }: { project: Project; update: (next: Project) => void }) {
  const { release } = project;
  return <>
    <div className="editor-columns">
      <Field label="中文名" value={project.name} limit={18} onChange={name => update({ ...project, name })} />
      <Field label="英文名" value={project.englishName} limit={32} onChange={englishName => update({ ...project, englishName })} />
      <Field label="作品类型" value={project.genre} limit={32} onChange={genre => update({ ...project, genre })} />
      {project.kind === "showcase" && <Field label="展示状态" value={project.status} limit={32}
        onChange={status => update({ ...project, status })} />}
    </div>
    <Field label="作品简介" value={project.description} rows={3} limit={360}
      onChange={description => update({ ...project, description })} />
    <h3>{project.kind === "website" ? "主要功能" : "核心玩法"}</h3>
    {project.features.map((feature, index) => {
      function change(value: typeof feature) {
        const features = project.features.map((item, i) => i === index ? value : item);
        update({ ...project, features });
      }
      return <div className="editor-feature" key={index}>
        <Field label={"亮点 " + (index + 1)} value={feature.title} limit={36} onChange={title => change({ ...feature, title })} />
        <Field label={"亮点说明 " + (index + 1)} value={feature.description} rows={2} limit={180}
          onChange={description => change({ ...feature, description })} />
      </div>;
    })}
    {release && <>
      <h3>正式发布</h3>
      <div className="editor-columns">
        <Field label="版本号（如 1.3.2）" limit={17} value={release.version}
          onChange={version => update({ ...project, release: { ...release, version, ...releaseFiles(version) } })} />
        <label>发布日期<input type="date" required value={release.date}
          onChange={event => update({ ...project, release: { ...release, date: event.target.value } })} /></label>
      </div>
      <Field label="更新内容（每行一项，最多 12 项）" value={release.changes.join("\n")} limit={2891} rows={5}
        onChange={text => update({ ...project, release: { ...release, changes: text.split("\n") } })} />
      <div className="editor-release">
        <p>根据版本号生成以下信息，请在保存前核对正式发布页和安装包。</p>
        <code>{release.url}</code>
        <code>{release.packages[0].file}</code>
      </div>
    </>}
  </>;
}

interface Props {
  content: SiteContent;
  onRefresh: () => Promise<void>;
}

export default function ContentEditor({ content, onRefresh }: Props) {
  const [section, setSection] = useState("profile");
  const [draft, setDraft] = useState<SiteContent>();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const current = draft ?? content;
  const { profile } = current;
  const selected = current.projects.find(project => project.slug === section);

  function edit(value: SiteContent) {
    setDraft(value);
    setMessage("");
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving || !draft) return;
    if (!validProfile(draft.profile)) {
      setSection("profile");
      setMessage("请输入纯文本。首页简介最多 4 行，关于我最多 12 行。");
      return;
    }
    if (!validProjects(draft.projects)) {
      setMessage("请检查作品文字和版本信息。请勿填写链接、HTML 或野格下载信息，更新内容每行 1–240 字，不能重复。");
      return;
    }
    setSaving(true);
    setMessage("正在保存…");
    let saved = false;
    try {
      await adminRequest("/content", { method: "PUT", body: JSON.stringify(draft) });
      saved = true;
      await onRefresh();
      setDraft(undefined);
      setMessage("已保存。刷新公开页面即可查看。");
    } catch {
      setMessage(saved ? "内容已保存，后台刷新失败。请重新打开此页。" : "保存失败，请检查连接和登录状态后重试。");
    } finally {
      setSaving(false);
    }
  }

  return <form className="content-editor" onSubmit={save}>
    <div className="editor-switch" role="group" aria-label="编辑内容">
      <button type="button" aria-pressed={!selected} onClick={() => setSection("profile")}>
        <UserRound size={18} />个人介绍
      </button>
      {projects.map(item => <button type="button" key={item.slug} aria-pressed={section === item.slug}
        onClick={() => setSection(item.slug)}>
        <img src={item.icon} alt="" width="20" height="20" />{item.name}
      </button>)}
    </div>
    <fieldset disabled={saving}>
      {selected
        ? <ProjectForm key={selected.slug} project={selected} update={next => edit({
            ...current, projects: current.projects.map(item => item.slug === next.slug ? next : item),
          })} />
        : <div className="editor-columns">
            <Field label="首页简介" rows={5} value={profile.home} limit={96}
              onChange={home => edit({ ...current, profile: { ...profile, home } })} />
            <Field label="关于我" rows={5} value={profile.about} limit={450}
              onChange={about => edit({ ...current, profile: { ...profile, about } })} />
          </div>}
    </fieldset>
    <div className="editor-actions">
      <p role="status">{message || (draft ? "有尚未保存的更改" : "只填写可公开的纯文本。")}</p>
      <button type="button" disabled={!draft || saving} onClick={() => { setDraft(undefined); setMessage(""); }}>
        <Undo2 size={17} />撤销更改
      </button>
      <button type="submit" disabled={!draft || saving}><Save size={17} />保存更改</button>
    </div>
  </form>;
}
