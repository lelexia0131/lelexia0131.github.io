import { useEffect, useState } from "react";
import { api, request } from "../api";

export function useContent<T>(section: "profile" | "projects", fallback: T, valid: (value: unknown) => value is T) {
  const [content, setContent] = useState(fallback);
  useEffect(() => {
    if (!api) return;
    let active = true;
    void request<unknown>("/content/" + section).then(value => {
      if (active && valid(value)) setContent(value);
    }).catch(() => {});
    return () => { active = false; };
  }, [section, valid]);
  return content;
}
