import type { PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { Material } from "../data/courses";
import { adminRequest } from "./client";

type Details = Pick<Material, "name" | "type" | "subtype" | "viewOnly"> & { course: string; hidden: boolean };
type Progress = (message: string) => void;

async function uploadPreviews(path: string, pdf: PDFDocumentProxy, progress: Progress) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  for (let n = 1; n <= pdf.numPages; n++) {
    progress(`正在生成并上传预览 · ${n} / ${pdf.numPages} 页`);
    const page = await pdf.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(1800 / base.width, 2600 / base.height) });
    const height = Math.ceil(viewport.height);
    canvas.width = Math.ceil(viewport.width);
    canvas.height = height + 84;
    await page.render({ canvas, viewport }).promise;
    page.cleanup();
    ctx.fillStyle = "#f4f6fc";
    ctx.fillRect(0, height, canvas.width, 84);
    ctx.fillStyle = "#485977";
    ctx.font = "26px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("版权归原作者所有 · 仅供学习，未经许可不得转载或传播", canvas.width / 2, height + 51, canvas.width * .94);
    const image = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", .9));
    if (image?.type !== "image/webp") throw new Error("浏览器无法生成 WebP 预览，请使用支持该格式的浏览器。");
    if (image.size > 4 * 1024 * 1024) throw new Error(`第 ${n} 页预览超过 4 MB，请压缩后重试。`);
    await adminRequest(`${path}/pages/${n}`, { method: "PUT", headers: { "Content-Type": image.type }, body: image });
  }
}

export async function saveMaterial(details: Details, file: Material | undefined, upload: File | undefined, progress: Progress) {
  const path = `/files/${encodeURIComponent(file?.id ?? "")}`;
  const needPreviews = details.viewOnly && !file?.viewOnly && !file?.hasPreviews;
  const needPdf = !details.viewOnly && (!file || (file.viewOnly && !file.hasPdf));
  const patch = () => adminRequest(path, { method: "PATCH", body: JSON.stringify(details) });
  if (file && !needPreviews && !needPdf) return patch();

  progress("正在检查 PDF…");
  const source = file && needPreviews ? await adminRequest<Blob>(path + "/pdf") : upload;
  if (!source || !source.size) throw new Error("请选择有效的 PDF 文件。");
  if (source.size > 25 * 1024 * 1024) throw new Error("PDF 不能超过 25 MB。");
  if (await source.slice(0, 5).text() !== "%PDF-") throw new Error("请选择 PDF 格式的文件。");
  const { getDocument, GlobalWorkerOptions } = await import("pdfjs-dist");
  GlobalWorkerOptions.workerSrc = workerUrl;
  const task = getDocument({
    data: await source.arrayBuffer(), isEvalSupported: false, stopAtErrors: true,
    cMapUrl: "/pdfjs/cmaps/", cMapPacked: true, standardFontDataUrl: "/pdfjs/standard_fonts/",
  });
  let draft: string | undefined;
  try {
    const pdf = await task.promise.catch(() => { throw new Error("无法读取 PDF，请检查文件是否完整、未加密。"); });
    if (pdf.numPages < 1 || pdf.numPages > 500) throw new Error("PDF 页数需在 1 至 500 页之间。");
    if (file && file.pages !== pdf.numPages) throw new Error(`PDF 为 ${pdf.numPages} 页，与现有资料的 ${file.pages} 页不符。`);
    if (!file) {
      const { id } = await adminRequest<{ id: string }>("/files", {
        method: "POST", body: JSON.stringify({ ...details, pages: pdf.numPages }),
      });
      draft = `/files/${encodeURIComponent(id)}`;
    }
    if (needPreviews) {
      await uploadPreviews(draft ?? path, pdf, progress);
    } else {
      progress("正在上传 PDF…");
      await adminRequest((draft ?? path) + "/pdf", {
        method: "PUT", headers: { "Content-Type": "application/pdf" }, body: source,
      });
    }
    progress("正在保存资料…");
    if (draft) await adminRequest(draft + "/publish", { method: "POST" });
    else await patch();
  } catch (error) {
    if (draft) await adminRequest(draft + "?draft=1", { method: "DELETE" }).catch(() => {});
    throw error;
  } finally {
    void task.destroy();
  }
}
