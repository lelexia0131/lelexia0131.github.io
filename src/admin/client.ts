import { api } from "../api";

export async function adminRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!api) throw new Error("管理服务尚未配置。");
  const headers = new Headers(init.headers);
  headers.set("X-Admin-Request", "1");
  if (typeof init.body === "string") headers.set("Content-Type", "application/json");
  const res = await fetch(api + "/admin" + path, {
    ...init, headers, credentials: "include", cache: "no-store", referrerPolicy: "no-referrer",
  });
  if (res.status === 401) window.dispatchEvent(new Event("admin-session-ended"));
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error ?? "请求失败，请稍后重试。");
  }
  if (res.headers.get("Content-Type")?.startsWith("application/pdf")) return await res.blob() as T;
  return res.json();
}
