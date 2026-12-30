import { useState } from "react";
import { Download } from "lucide-react";
import { fileUrl, type Material, type UpdateCount } from "./data/courses";

export default function MaterialDownload({ file, update, compact = false }: {
  file: Material; update: UpdateCount; compact?: boolean;
}) {
  const [status, setStatus] = useState<"idle" | "pending" | "error">("idle");
  if (file.viewOnly) return null;
  const url = fileUrl(file, true);
  const name = file.name + ".pdf";

  async function save(event: React.MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    if (status === "pending") return;
    setStatus("pending");
    try {
      const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" });
      if (!response.ok) throw new Error("下载失败");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      const count = response.headers.get("X-Downloads");
      if (count !== null) update(file.id, { downloads: Number(count) });
      setStatus("idle");
    } catch {
      setStatus("error");
    }
  }

  return <>
    <a className={compact ? "icon" : undefined} href={url} download={name} onClick={save}
      aria-busy={status === "pending"} aria-label={compact ? "下载文件" : `下载${file.name}`}>
      <Download size={17} />{!compact && "下载"}
    </a>
    {status === "error" && <span role="alert">下载失败，请重试</span>}
  </>;
}
