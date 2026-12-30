export interface Page<T> {
  items: T[];
  total: number;
  pageSize: number;
}

export interface GuestbookSettings {
  enabled: boolean;
  moderation: boolean;
  likesEnabled: boolean;
  maxLength: number;
  cooldown: number;
  prompt: string;
  turnstileSiteKey: string;
}

export interface Message {
  id: number;
  nickname: string;
  body: string;
  createdAt: number;
  pinned: boolean;
  likes: number;
  reply: { body: string; updatedAt: number } | null;
}

export interface AdminMessage extends Message {
  isPrivate: boolean;
  hidden: boolean;
  read: boolean;
  moderation: "pending" | "approved" | "rejected";
}

export interface MessageStats {
  total: number;
  today: number;
  unread: number;
  pending: number;
}

export const announcementTypes = {
  notice: "普通通知", resources: "资源更新", works: "作品更新", maintenance: "网站维护",
};
export const announcementScopes = {
  all: "全站", home: "首页", works: "作品页", resources: "资源页", guestbook: "留言板", about: "关于页",
};
export const announcementStatuses = {
  draft: "草稿", scheduled: "待发布", published: "已发布", withdrawn: "已撤回", expired: "已过期",
};

export interface AnnouncementInput {
  title: string;
  body: string;
  type: keyof typeof announcementTypes;
  important: boolean;
  scopes: (keyof typeof announcementScopes)[];
  publishAt: number | null;
  endAt: number | null;
  link: string;
}

export interface AdminAnnouncement extends AnnouncementInput {
  id: number;
  version: number;
  createdAt: number;
  status: keyof typeof announcementStatuses;
}

export interface Announcement extends AnnouncementInput {
  id: number;
  version: number;
  publishAt: number;
}

export function safeLink(link: string) {
  if (!link || link.length > 1024 || /[\s\\\p{Cc}\p{Cf}]/u.test(link)) return false;
  if (/^\/?#\//.test(link)) return true;
  if (!/^https:\/\//i.test(link) || !URL.canParse(link)) return false;
  const url = new URL(link);
  return !url.username && !url.password;
}
