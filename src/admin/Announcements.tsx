import { useState } from "react";
import { ArrowUpRight, Megaphone, PencilLine, Plus, Trash2 } from "lucide-react";
import {
  announcementScopes, announcementStatuses, announcementTypes, safeLink,
  type AdminAnnouncement, type AnnouncementInput, type Page,
} from "../data/community";
import Markdown from "../Markdown";
import { adminRequest } from "./client";
import { beijing, Dialog, Filters, Time, timestamp, useList } from "./Management";

function Preview({ title, body, type, important, link }: Pick<AnnouncementInput, "title" | "body" | "type" | "important" | "link">) {
  return <div className="announcement-preview">
    <div><Megaphone size={17} />{announcementTypes[type]}{important && <strong>重要</strong>}</div>
    <h3>{title || "公告标题"}</h3>
    {body ? <Markdown>{body}</Markdown> : <p className="rm-hint">填写正文后可实时预览</p>}
    {safeLink(link) && <a href={link} target="_blank" rel="noopener noreferrer">相关链接 <ArrowUpRight size={16} /></a>}
  </div>;
}

function Editor({ item, close, saved }: {
  item: AdminAnnouncement | null; close: () => void; saved: (text: string) => void;
}) {
  const [title, setTitle] = useState(item?.title ?? "");
  const [body, setBody] = useState(item?.body ?? "");
  const [link, setLink] = useState(item?.link ?? "");
  const [type, setType] = useState(item?.type ?? "notice");
  const [important, setImportant] = useState(item?.important ?? false);
  const [scopes, setScopes] = useState<AnnouncementInput["scopes"]>(item?.scopes ?? ["all"]);
  const published = item?.status === "published";
  const scheduled = item?.status === "scheduled" || (item?.status === "draft" && item.publishAt);
  const [mode, setMode] = useState(published ? "keep" : scheduled ? "schedule" : "now");
  const [start, setStart] = useState(item?.publishAt ? beijing(item.publishAt) : "");
  const [end, setEnd] = useState(item?.endAt && item.status !== "expired" ? beijing(item.endAt) : "");
  const [permanent, setPermanent] = useState(!end);

  async function submit(draft: boolean) {
    if (!scopes.length) throw new Error("请选择展示范围。");
    if ([...title].length > 80 || [...body].length > 5000) throw new Error("标题最多 80 字，正文最多 5000 字。");
    if (!draft && !body.trim()) throw new Error("发布前请填写公告正文。");
    if (link.trim() && !safeLink(link.trim())) throw new Error("请使用 HTTPS 地址或以 #/ 开头的站内链接。");
    const publishAt = mode === "keep" ? item!.publishAt : mode === "schedule" ? timestamp(start) : null;
    const endAt = permanent ? null : timestamp(end);
    if (mode === "schedule" && (!publishAt || publishAt <= Date.now() / 1000)) throw new Error("请选择未来的发布时间。");
    if (!permanent && (!endAt || endAt <= (publishAt ?? Date.now() / 1000))) throw new Error("结束时间须晚于发布时间。");
    const data: AnnouncementInput = { title, body, type, important, link: link.trim(), scopes, publishAt, endAt };
    await adminRequest(item ? "/announcements/" + item.id : "/announcements", {
      method: item ? "PUT" : "POST", body: JSON.stringify({ ...data, action: draft ? "draft" : "publish" }),
    });
    saved(draft ? "草稿已保存" : mode === "schedule" ? "已设置定时发布" : published ? "公告已更新" : "公告已发布");
  }

  return <Dialog wide title={item ? "编辑公告" : "新建公告"} close={close} submit={submit}
    draft={!published && item?.status !== "scheduled"} label={mode === "keep" ? "保存修改" : mode === "schedule" ? "定时发布" : "立即发布"}>
    <div className="announcement-layout">
      <div>
        <label className="rm-field">公告标题
          <input required value={title} onChange={e => setTitle(e.target.value)} placeholder="最多 80 字" />
        </label>
        <label className="rm-field">正文（Markdown）
          <textarea rows={6} value={body} onChange={e => setBody(e.target.value)} placeholder="输入公告内容" />
        </label>
        <div className="rm-hint">{[...body].length} / 5000</div>
        <div className="rm-pair">
          <label className="rm-field">公告类型
            <select value={type} onChange={e => setType(e.target.value as typeof type)}>
              {Object.entries(announcementTypes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
          <label className="rm-field">重要程度
            <select value={important ? "important" : "normal"} onChange={e => setImportant(e.target.value === "important")}>
              <option value="normal">普通公告</option><option value="important">重要公告</option>
            </select>
          </label>
        </div>
        <label className="rm-field">关联链接（选填）
          <input value={link} onChange={e => setLink(e.target.value)} placeholder="https:// 或 #/ 开头的地址" maxLength={1024} />
        </label>
      </div>
      <Preview title={title} body={body} type={type} important={important} link={link.trim()} />
    </div>
    <div>
      <strong id="announcement-scopes">展示范围</strong>
      <div className="management-checks" role="group" aria-labelledby="announcement-scopes">
        {(Object.keys(announcementScopes) as (keyof typeof announcementScopes)[]).map(scope =>
          <label key={scope} className="rm-check">
            <input type="checkbox" checked={scopes.includes(scope)} onChange={e => setScopes(!e.target.checked
              ? scopes.filter(s => s !== scope) : scope === "all" ? ["all"] : [...scopes.filter(s => s !== "all"), scope])} />
            {announcementScopes[scope]}
          </label>)}
      </div>
    </div>
    <div className="rm-pair announcement-time">
      <div className="rm-field">
        <label className="rm-field">发布时间（北京时间）
          <select value={mode} onChange={e => setMode(e.target.value)}>
            {published && <option value="keep">保留原发布时间</option>}
            <option value="now">立即发布</option><option value="schedule">定时发布</option>
          </select>
        </label>
        {mode === "schedule" && <input type="datetime-local" aria-label="定时发布时间" required
          value={start} onChange={e => setStart(e.target.value)} />}
      </div>
      <div className="rm-field">
        <label className="rm-field">结束时间（北京时间）
          <select value={permanent ? "forever" : "until"} onChange={e => setPermanent(e.target.value === "forever")}>
            <option value="forever">永久有效</option><option value="until">定时下架</option>
          </select>
        </label>
        {!permanent && <input type="datetime-local" aria-label="定时下架时间" required
          value={end} onChange={e => setEnd(e.target.value)} />}
      </div>
    </div>
  </Dialog>;
}

export default function Announcements({ refreshKey }: { refreshKey: number }) {
  const { top, data, filters, feedback, pager, saved, confirm, list } = useList<Page<AdminAnnouncement>>("/announcements", refreshKey);
  const [editor, setEditor] = useState<AdminAnnouncement | null>();
  const [preview, setPreview] = useState<AdminAnnouncement>();

  function change(item: AdminAnnouncement, action: "withdraw" | "publish" | "delete") {
    const remove = action === "delete", withdraw = action === "withdraw";
    const title = remove ? "删除公告" : withdraw ? "撤回公告" : item.status === "scheduled" || item.status === "draft" ? "立即发布" : "重新发布";
    const detail = remove ? "删除后无法恢复。" : withdraw ? "访客将无法查看这条公告。"
      : item.endAt && item.endAt <= Date.now() / 1000 ? "发布后永久有效。如需设置结束时间，请先编辑。" : "发布后会提醒所选范围的访客。";
    confirm({ title, danger: remove, text: `「${item.title}」${detail}`, submit: async () => {
      await adminRequest("/announcements/" + item.id, remove ? { method: "DELETE" }
        : { method: "PATCH", body: JSON.stringify({ action }) });
      saved(remove ? "公告已删除" : withdraw ? "公告已撤回" : "公告已发布");
    } });
  }

  return <div className="rm" ref={top}>
    <Filters {...filters} placeholder="搜索公告标题或正文" statuses={announcementStatuses} types={announcementTypes}>
      <button className="rm-button rm-primary" onClick={() => setEditor(null)}><Plus size={18} />新建公告</button>
    </Filters>
    {feedback}
    <div {...list}>
      {!!data?.items.length && <table aria-label="公告列表" className="announcement-table">
        <thead><tr><th>公告 / 展示范围</th><th>状态</th><th>有效期（北京时间）</th><th>操作</th></tr></thead>
        <tbody>{data.items.map(item => {
          const { status } = item;
          const active = status === "published" || status === "scheduled";
          return <tr key={item.id}>
            <td>
              <button className="announcement-name" onClick={() => setPreview(item)}>{item.title}</button>
              <div>{item.important && <span className="management-tag">重要</span>}
                {announcementTypes[item.type]} · {item.scopes.map(s => announcementScopes[s]).join("、")}
              </div>
            </td>
            <td><span className={active ? "rm-state rm-live" : "rm-state"}>{announcementStatuses[status]}</span></td>
            <td>
              {item.publishAt ? <Time at={item.publishAt} /> : <>创建于 <Time at={item.createdAt} /></>}
              <div>{item.endAt ? <>至 <Time at={item.endAt} /></> : "永久有效"}</div>
            </td>
            <td><div className="management-actions">
              <button onClick={() => setPreview(item)}>预览</button>
              <button className="management-action" onClick={() => setEditor(item)}><PencilLine size={15} />编辑</button>
              {status !== "published" && !!item.body && <button onClick={() => change(item, "publish")}>
                {status === "withdrawn" || status === "expired" ? "重新发布" : "立即发布"}
              </button>}
              {active && <button onClick={() => change(item, "withdraw")}>撤回</button>}
              <button className="rm-error" onClick={() => change(item, "delete")} aria-label={`删除公告「${item.title}」`} title="删除公告">
                <Trash2 size={16} />
              </button>
            </div></td>
          </tr>;
        })}</tbody>
      </table>}
      {pager}
    </div>
    {editor !== undefined && <Editor item={editor} close={() => setEditor(undefined)} saved={saved} />}
    {preview && <Dialog title="公告预览" close={() => setPreview(undefined)}><Preview {...preview} /></Dialog>}
  </div>;
}
