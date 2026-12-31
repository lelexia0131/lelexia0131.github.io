import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { ArrowRight, Pause, Play } from "lucide-react";
import { Link } from "react-router-dom";
import { Footer, Title } from "./Shared";
import { profile, validProfile } from "./data/content";
import { useContent } from "./data/useContent";
import { homeMotion } from "./homeMotion";
import "./home.css";

const reduced = matchMedia("(prefers-reduced-motion: reduce)");

export default function Home({ initial, replay }: { initial: boolean; replay: RefObject<(() => void) | null> }) {
  const { home } = useContent("profile", profile, validProfile);
  const canvas = useRef<HTMLCanvasElement>(null);
  const motion = useRef<ReturnType<typeof homeMotion>>(undefined);
  const [quiet, setQuiet] = useState(reduced.matches);
  const [manual, setManual] = useState(() => {
    try { return localStorage.getItem("art-paused") === "true"; } catch { return false; }
  });
  const paused = quiet || manual;

  useEffect(() => {
    const sync = () => setQuiet(reduced.matches);
    reduced.addEventListener("change", sync);
    return () => reduced.removeEventListener("change", sync);
  }, []);
  useLayoutEffect(() => {
    const controller = homeMotion(canvas.current!, initial, paused);
    motion.current = controller;
    replay.current = controller?.play ?? null;
    return () => {
      controller?.destroy();
      replay.current = null;
    };
  }, [initial, replay]);
  useLayoutEffect(() => motion.current?.pause(paused), [paused]);

  return <>
    <Title />
    <section className="shell hero">
      <div className="intro">
        <p className="greeting"><span>你好，我是</span></p>
        <h1 aria-label="Lelexia">{"Lelexia".split("").map((letter, index) =>
          <span key={index} style={{ animationDelay: 3030 + index * 34 + "ms" }}>{letter}</span>
        )}</h1>
        <p className="blurb">{home.split("\n").map((line, index) =>
          <span key={index}><span style={{ animationDelay: 3420 + index * 71 + "ms" }}>{line || "\u00a0"}</span></span>
        )}</p>
        <Link to="/about" className="button" onPointerEnter={event => {
          const button = event.currentTarget;
          const rect = button.getBoundingClientRect();
          button.style.setProperty("--entry", `${event.clientX - rect.left}px ${event.clientY - rect.top}px`);
        }}>关于我 <ArrowRight size={19} /></Link>
      </div>
      <div className="sculpture">
        <canvas ref={canvas} role="img" aria-label="蓝色空间曲线动画，可拖动旋转" />
      </div>
    </section>
    <Footer>
      <button className="icon art-control" disabled={quiet}
        aria-label={quiet ? "已按系统设置减少动态效果" : paused ? "播放动画" : "暂停动画"}
        onClick={() => {
          setManual(!manual);
          try { localStorage.setItem("art-paused", String(!manual)); } catch { /* Session only. */ }
        }}>
        {paused ? <Play size={15} fill="currentColor" /> : <Pause size={15} fill="currentColor" />}
      </button>
    </Footer>
  </>;
}
