import { useState } from "react";
import { Heart } from "lucide-react";
import { request } from "./api";

export default function LikeButton({ target, initial, onLike }: {
  target: { project: string } | { file: string };
  initial: number;
  onLike?: (likes: number) => void;
}) {
  const key = "liked:" + ("file" in target ? "file:" + target.file : target.project);
  const [liked, setLiked] = useState(() => {
    try { return localStorage.getItem(key) === "yes"; } catch { return false; }
  });
  const [count, setCount] = useState(initial);
  const [status, setStatus] = useState<"idle" | "saving" | "error">("idle");

  async function like() {
    setStatus("saving");
    try {
      const path = "file" in target ? `/files/${target.file}/like` : `/like/${target.project}`;
      const { likes } = await request<{ likes: number }>(path, "POST");
      setCount(likes);
      onLike?.(likes);
      setLiked(true);
      setStatus("idle");
      try { localStorage.setItem(key, "yes"); } catch { /* Storage may be disabled. */ }
    } catch {
      setStatus("error");
    }
  }

  return <>
    <button className={liked ? "like-button liked" : "like-button"} disabled={liked || status === "saving"} onClick={like}
      aria-label={`${liked ? "已点赞" : "点赞"}，共 ${count} 个赞`}>
      <Heart size={17} fill={liked ? "currentColor" : "none"} />{count}
    </button>
    {status === "error" && <span role="alert">点赞失败，请重试</span>}
  </>;
}
