import { useEffect, useState } from "react";
import { CheckCheck, Heart, LockKeyhole, NotebookPen, Pin, Reply, Settings2, Trash2 } from "lucide-react";
import type { AdminMessage, GuestbookSettings, MessageStats, Page } from "../data/community";
import Markdown from "../Markdown";
import { adminRequest } from "./client";
import { Dialog, Filters, Time, useList } from "./Management";

const statuses = {
  unread: "未读", read: "已读", pending: "待审核", approved: "已通过", rejected: "已拒绝",
  public: "已公开", hidden: "已隐藏", private: "私密", replied: "已回复",
};
const actions = {
  read: "标为已读", unread: "标为未读", readAll: "全部标为已读", approve: "通过", reject: "拒绝",
  hide: "隐藏", restore: "恢复", pin: "置顶", unpin: "取消置顶", delete: "删除",
};

function Settings({ initial, close, saved }: {
  initial: GuestbookSettings; close: () => void; saved: (message: string) => void;
}) {
  const [settings, setSettings] = useState(initial);
  const { enabled, moderation, likesEnabled, maxLength, cooldown, prompt } = settings;
  const switches = [["enabled", "开放留言"], ["moderation", "新留言需审核"], ["likesEnabled", "允许点赞"]] as const;
  return <Dialog title="留言板设置" label="保存设置" close={close} submit={async () => {
    await adminRequest("/guestbook/settings", {
      method: "PUT", body: JSON.stringify({ enabled, moderation, likesEnabled, maxLength, cooldown, prompt }),
    });
    saved("留言板设置已更新");
  }}>
    <div className="management-checks">
      {switches.map(([key, name]) => <label key={key} className="rm-check">
        <input type="checkbox" checked={settings[key]} onChange={e => setSettings({ ...settings, [key]: e.target.checked })} />{name}
      </label>)}
    </div>
    <div className="rm-pair">
      <label className="rm-field">字数上限（1–2000）
        <input type="number" required min={1} max={2000} defaultValue={initial.maxLength}
          onChange={e => setSettings({ ...settings, maxLength: e.target.valueAsNumber })} />
      </label>
      <label className="rm-field">冷却时间（秒）
        <input type="number" required min={0} max={3600} defaultValue={initial.cooldown}
          onChange={e => setSettings({ ...settings, cooldown: e.target.valueAsNumber })} />
      </label>
    </div>
    <label className="rm-field">顶部提示语
      <input value={prompt} placeholder="选填，最多 200 字" onChange={e => setSettings({ ...settings, prompt: e.target.value })} />
    </label>
  </Dialog>;
}

function ReplyEditor({ item, close, saved }: { item: AdminMessage; close: () => void; saved: (text: string) => void }) {
  const [body, setBody] = useState(item.reply?.body ?? "");
  const label = item.isPrivate ? "内部备注" : "站主回复";
  return <Dialog title={item.isPrivate ? "内部备注" : item.reply ? "编辑回复" : "回复留言"} close={close}
    label={item.isPrivate ? "保存备注" : item.reply ? "保存修改" : "保存回复"}
    submit={async () => {
      await adminRequest(`/messages/${item.id}/reply`, { method: "PUT", body: JSON.stringify({ body }) });
      saved(label + "已保存");
    }}>
    <strong>{item.nickname}</strong>
    <div className="message-original"><Markdown>{item.body}</Markdown></div>
    {item.isPrivate && <p className="rm-hint">仅站主可见。审核通过后，留言和备注仍保持私密。</p>}
    <label className="rm-field">{label}
      <textarea required rows={5} value={body} onChange={e => setBody(e.target.value)} placeholder="支持 Markdown" />
    </label>
    <p className="rm-hint">{[...body].length} / 2000</p>
  </Dialog>;
}

function Text({ body }: { body: string }) {
  const [expanded, setExpanded] = useState(false);
  const long = body.length > 300 || body.split("\n").length > 8;
  return <>
    {long && !expanded ? <p>{[...body].slice(0, 160).join("")}…</p> : <Markdown>{body}</Markdown>}
    {long && <button className="management-action" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? "收起" : "查看全文"}</button>}
  </>;
}

export default function Messages({ refreshKey, onStats }: {
  refreshKey: number; onStats: (stats: MessageStats) => void;
}) {
  const { top, data, filters, feedback, pager, saved, list, busy, run, confirm } =
    useList<Page<AdminMessage> & { stats: MessageStats }>("/messages", refreshKey);
  const [selected, select] = useState<number[]>([]);
  const [settings, setSettings] = useState<GuestbookSettings>();
  const [reply, setReply] = useState<AdminMessage>();
  const count = selected.length;
  useEffect(() => { select([]); }, [data]);
  useEffect(() => { if (data) onStats(data.stats); }, [data, onStats]);

  function change(action: keyof typeof actions, ids: number[], batch = false) {
    const all = action === "readAll";
    const title = (batch ? "批量" : "") + actions[action];
    async function submit() {
      await adminRequest("/messages", { method: "POST", body: JSON.stringify({ action, ids }) });
      saved(all ? "全部留言已读" : `${ids.length} 条留言已${actions[action]}`);
    }
    if (all || batch || action === "delete") {
      const text = all ? "所有未读留言都会标为已读，包括当前筛选范围外的留言。"
        : `确认${actions[action]}选中的 ${ids.length} 条留言？` + (action === "delete" ? "关联内容也会一并删除，无法恢复。" : "");
      confirm({ title, text, danger: action === "delete", submit });
    } else void run(submit);
  }

  return <div className="rm" ref={top}>
    <Filters {...filters} placeholder="搜索昵称或留言正文" statuses={statuses}>
      <button className="rm-button rm-primary" aria-disabled={busy} onClick={() => void run(async () =>
        setSettings(await adminRequest<GuestbookSettings>("/guestbook/settings")))}>
        <Settings2 size={17} />留言板设置
      </button>
    </Filters>
    {feedback}
    <div {...list} aria-label="留言列表">
      {data && <div className="management-actions message-tools">
        <label className="rm-check">
          <input type="checkbox" checked={count > 0 && count === data.items.length} disabled={!data.items.length}
            onChange={e => select(e.target.checked ? data.items.map(item => item.id) : [])} />
          {count ? `已选 ${count} 条` : "全选本页"}
        </label>
        {count ? (["approve", "reject", "hide", "delete"] as const).map(action =>
          <button key={action} className={action === "delete" ? "rm-error" : ""}
            onClick={() => change(action, selected, true)}>批量{actions[action]}</button>)
          : <button disabled={!data.stats.unread} onClick={() => change("readAll", [])}><CheckCheck size={17} />全部标为已读</button>}
      </div>}
      {data?.items.map(item => {
        const { id, nickname, pinned, moderation, hidden, isPrivate, read } = item;
        const entry = isPrivate ? "备注" : "回复";
        const checked = selected.includes(id);
        const action = (name: keyof typeof actions) =>
          <button onClick={() => change(name, [id])}>{actions[name]}</button>;
        return <article key={id} className="management-row message-record" aria-label={nickname}>
          <header>
            <label className="rm-check">
              <input type="checkbox" aria-label={`选择 ${nickname} 的留言`} checked={checked}
                onChange={() => select(checked ? selected.filter(i => i !== id) : [...selected, id])} />
              <strong>{nickname}</strong>
            </label>
            {!read && <span className="rm-state rm-live">未读</span>}
            {!isPrivate && pinned && <span><Pin size={15} />置顶</span>}
            {isPrivate && <span><LockKeyhole size={15} />私密</span>}
            {hidden && <span>已隐藏</span>}
            <span className={moderation === "pending" ? "management-tag" : ""}>
              {moderation === "approved" && !hidden && !isPrivate ? "已公开" : statuses[moderation]}
            </span>
            <span className="message-meta">
              <Time at={item.createdAt} />
              <span title="点赞数"><Heart size={15} />{item.likes}</span>
            </span>
          </header>
          <div className="message-content">
            <Text body={item.body} />
            {item.reply && <div className="message-reply">
              <div>
                {isPrivate ? <LockKeyhole size={16} /> : <img src="/favicon.svg?v=7f7a8734" width="18" height="18" alt="" />}
                <strong>{isPrivate ? "内部备注" : "Lelexia · 站主"}</strong> <Time at={item.reply.updatedAt} />
              </div>
              <Text body={item.reply.body} />
            </div>}
          </div>
          <div className="management-actions">
            {action(read ? "unread" : "read")}
            {moderation !== "approved" && action("approve")}
            {moderation !== "rejected" && action("reject")}
            <button className="management-action" onClick={() => setReply(item)}>
              {isPrivate ? <NotebookPen size={15} /> : <Reply size={15} />}
              {item.reply ? "编辑" + entry : isPrivate ? "内部备注" : "回复"}
            </button>
            {item.reply && <button className="rm-error" onClick={() => confirm({
              title: "删除" + entry, danger: true, text: `确认删除「${nickname}」留言的${entry}？删除后无法恢复。`, submit: async () => {
                await adminRequest(`/messages/${id}/reply`, { method: "DELETE" });
                saved(isPrivate ? "内部备注已删除" : "站主回复已删除");
              },
            })}>删除{entry}</button>}
            {!isPrivate && action(pinned ? "unpin" : "pin")}
            {action(hidden ? "restore" : "hide")}
            <button className="rm-error" onClick={() => change("delete", [id])}>
              <Trash2 size={15} />删除
            </button>
          </div>
        </article>;
      })}
      {pager}
    </div>
    {settings && <Settings initial={settings} close={() => setSettings(undefined)} saved={saved} />}
    {reply && <ReplyEditor item={reply} close={() => setReply(undefined)} saved={saved} />}
  </div>;
}
