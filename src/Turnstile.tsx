import { useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (element: HTMLElement, options: Record<string, unknown>) => string;
      remove: (id: string) => void;
    };
  }
}

export default function Turnstile({ sitekey, onToken }: { sitekey: string; onToken: (value: string) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (failed) return;
    const element = container.current!;
    let widget: string | undefined;
    const clear = () => onToken("");
    function fail() {
      clear();
      setFailed(true);
    }
    function render() {
      try {
        widget = window.turnstile!.render(element, {
          sitekey, action: "guestbook", theme: document.documentElement.dataset.theme,
          size: element.clientWidth < 300 ? "compact" : "normal",
          callback: onToken, "expired-callback": clear, "timeout-callback": clear, "error-callback": fail,
        });
      } catch { fail(); }
    }
    const src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    const script = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`) ?? document.createElement("script");
    if (window.turnstile) render();
    else {
      script.addEventListener("load", render);
      script.addEventListener("error", fail);
      if (!script.isConnected) {
        script.src = src;
        script.onerror = () => script.remove();
        document.head.append(script);
      }
    }
    return () => {
      script.removeEventListener("load", render);
      script.removeEventListener("error", fail);
      if (widget) window.turnstile?.remove(widget);
    };
  }, [sitekey, onToken, failed]);

  return <div ref={container} className="gb-check">
    {failed && <p role="alert">验证加载失败，<button type="button" onClick={() => setFailed(false)}>重新验证</button></p>}
  </div>;
}
