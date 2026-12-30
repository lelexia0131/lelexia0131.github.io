export function error(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

export function pagination(params: URLSearchParams) {
  const page = params.get("page") ?? "1";
  if (!/^[1-9]\d{0,6}$/.test(page)) throw error("页码无效。");
  const limit = 10;
  return { limit, offset: (Number(page) - 1) * limit };
}

// Enforce the byte limit even when the client streams without a Content-Length.
export async function readBody(request: Request, maxBytes = 32768): Promise<Record<string, unknown>> {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw error("请使用 JSON 格式。", 415);
  }
  if (Number(request.headers.get("Content-Length")) > maxBytes) throw error("提交内容过大。", 413);
  if (!request.body) throw error("请输入内容。");
  const reader = request.body.getReader();
  const bytes = new Uint8Array(maxBytes);
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (size + value.length > maxBytes) {
      void reader.cancel();
      throw error("提交内容过大。", 413);
    }
    bytes.set(value, size);
    size += value.length;
  }
  try {
    const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)));
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch { /* Invalid UTF-8 or JSON. */ }
  throw error("请检查提交格式。");
}
