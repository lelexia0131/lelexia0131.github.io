const origin = document.body.hasAttribute("data-isolated-preview") ? "" : import.meta.env.VITE_API_ORIGIN?.replace(/\/$/, "");
const local = ["localhost", "127.0.0.1"].includes(location.hostname);
export const api = origin ? `${origin}/api` : local ? "/api" : "";

export async function request<T>(path: string, method = "GET"): Promise<T> {
  const response = await fetch(api + path, { method, credentials: "omit", referrerPolicy: "no-referrer" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}
