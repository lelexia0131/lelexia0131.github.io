const origin = document.body.hasAttribute("data-isolated-preview") ? "" : import.meta.env.VITE_API_ORIGIN?.replace(/\/$/, "");
const local = ["localhost", "127.0.0.1"].includes(location.hostname);
export const api = origin ? `${origin}/api` : local ? "/api" : "";

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function request<T>(path: string, method = "GET", data?: unknown): Promise<T> {
  if (!api) throw new Error("服务尚未配置。");
  const response = await fetch(api + path, {
    method, credentials: "omit", referrerPolicy: "no-referrer",
    ...(data !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new ApiError(response.status, result?.error ?? "请求失败，请稍后重试。");
  }
  return response.json();
}
