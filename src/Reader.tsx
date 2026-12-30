import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, Minus, Plus, X } from "lucide-react";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { fileUrl, type Material, type UpdateCount } from "./data/courses";
import { request } from "./api";
import MaterialDownload from "./MaterialDownload";
import LikeButton from "./LikeButton";
import "./reader.css";

GlobalWorkerOptions.workerSrc = workerUrl;

export default function Reader({ file, onClose, update }: { file: Material; onClose: () => void; update: UpdateCount }) {
  const viewed = useRef(false);
  const modal = useRef<HTMLDialogElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState<number | undefined>(() =>
    file.labels && matchMedia("(max-width: 540px)").matches ? 225 : undefined);
  const [width, setWidth] = useState(0);
  const [error, setError] = useState(false);
  const total = pdf?.numPages ?? file.pages;

  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(paper.current!);
    const task = file.viewOnly ? null : getDocument({
      url: fileUrl(file), isEvalSupported: false,
      cMapUrl: "/pdfjs/cmaps/", cMapPacked: true,
      standardFontDataUrl: "/pdfjs/standard_fonts/",
    });
    let active = true;
    task?.promise.then(doc => {
      if (active) setPdf(doc);
    }).catch(() => { if (active) setError(true); });
    return () => {
      active = false;
      dialog.close();
      observer.disconnect();
      void task?.destroy();
    };
  }, [file]);

  useEffect(() => {
    if (!width || (!pdf && !file.viewOnly)) return;
    let active = true;
    const controller = new AbortController();
    let render: RenderTask | undefined;
    const container = paper.current!;
    const imageWidth = Math.round(Math.min(width, file.labels ? 1060 : 920) * (zoom ?? 100) / 100) + "px";
    const current = container.querySelector("canvas");
    if (file.viewOnly && current?.dataset.page === String(page)) {
      current.style.width = imageWidth;
      setError(false);
      return;
    }
    async function draw() {
      const canvas = document.createElement("canvas");
      canvas.role = "img";
      canvas.setAttribute("aria-label", `第 ${page} 页，共 ${total} 页`);
      if (file.viewOnly) {
        const result = await fetch(`${fileUrl(file)}/pages/${page}`, { signal: controller.signal, credentials: "omit" });
        if (!result.ok) throw new Error("预览失败");
        const image = await createImageBitmap(await result.blob());
        canvas.width = image.width;
        canvas.height = image.height;
        canvas.getContext("2d")!.drawImage(image, 0, 0);
        image.close();
        canvas.dataset.page = String(page);
        canvas.style.width = imageWidth;
        return canvas;
      }
      const sheet = await pdf!.getPage(page);
      if (!active) return;
      const base = sheet.getViewport({ scale: 1 });
      if (!zoom) {
        setZoom(width < 600 && base.width > base.height ? 200 : 100);
        return;
      }
      const cssWidth = Math.round(Math.min(width, base.width * 1.5) * zoom / 100);
      const pixels = Math.min(cssWidth * Math.max(2, devicePixelRatio), 2600);
      const viewport = sheet.getViewport({ scale: pixels / base.width });
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      canvas.style.width = cssWidth + "px";
      render = sheet.render({ canvas, viewport });
      await render.promise;
      return canvas;
    }
    setError(false);
    draw().then(canvas => {
      if (!active || !canvas) return;
      container.replaceChildren(canvas);
      container.scrollTo(0, 0);
      if (!viewed.current) {
        viewed.current = true;
        void request<{ views: number }>(`/files/${file.id}/view`, "POST")
          .then(({ views }) => update(file.id, { views })).catch(() => {});
      }
    }).catch(() => { if (active) setError(true); });
    return () => {
      active = false;
      controller.abort();
      render?.cancel();
    };
  }, [file, pdf, page, width, zoom, total, update]);

  function step(delta: number) {
    setPage(p => Math.max(1, Math.min(p + delta, total)));
  }
  const scale = zoom ?? 100;
  return <dialog className={file.viewOnly ? "reader restricted" : "reader"} ref={modal} aria-labelledby="reader-title" onCancel={onClose}
    onKeyDown={event => {
      if (event.target instanceof HTMLSelectElement || (zoom && zoom > 100)) return;
      if (event.key === "ArrowRight") step(1);
      if (event.key === "ArrowLeft") step(-1);
    }}>
    <header>
      <div className="reader-heading">
        <h2 id="reader-title">{file.name}</h2>
        {file.viewOnly && <div className="reader-rights">版权归原作者所有 · 仅限在线学习，未经许可不得转载或传播</div>}
      </div>
      <LikeButton target={{ file: file.id }} initial={file.likes} onLike={likes => update(file.id, { likes })} />
      {!file.viewOnly && <>
        <a className="icon" href={fileUrl(file)} target="_blank" rel="noopener noreferrer" aria-label="在新标签页打开原文件" title="打开原文件"><ArrowUpRight size={19} /></a>
        <MaterialDownload file={file} update={update} compact />
      </>}
      <button className="icon" aria-label="关闭预览" onClick={onClose}><X size={20} /></button>
    </header>
    <div className="paper" ref={paper} tabIndex={0} role="region" aria-label="文档内容"
      onContextMenu={event => { if (file.viewOnly) event.preventDefault(); }} />
    {error && <p role="alert">预览失败，请{file.viewOnly ? "重新打开预览" : <a href={fileUrl(file)} target="_blank" rel="noopener noreferrer">打开原文件</a>}。</p>}
    {!file.viewOnly && !pdf && !error && <p role="status">正在加载文档…</p>}
    <footer>
      {file.labels && <select className="code-index" aria-label="源码文件" value={page} onChange={e => setPage(Number(e.target.value))}>
        {file.labels.map((title, i) => <option key={i} value={i + 1}>{title}</option>)}
      </select>}
      <button className="icon" aria-label="上一页" disabled={page === 1} onClick={() => step(-1)}><ChevronLeft /></button>
      <select aria-label="页码" value={page} onChange={e => setPage(Number(e.target.value))}>
        {Array.from({ length: total }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
      </select>
      <span>/ {total}</span>
      <button className="icon" aria-label="下一页" disabled={page === total} onClick={() => step(1)}><ChevronRight /></button>
      <button className="icon" aria-label="缩小" disabled={scale === 75} onClick={() => setZoom(scale - 25)}><Minus size={18} /></button>
      <button className="reset-zoom" title="适应宽度" onClick={() => setZoom(100)}>{scale}%</button>
      <button className="icon" aria-label="放大" disabled={scale === 300} onClick={() => setZoom(scale + 25)}><Plus size={18} /></button>
    </footer>
  </dialog>;
}
