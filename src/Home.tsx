import { useEffect, useRef, useState } from "react";
import { ArrowRight, Pause, Play } from "lucide-react";
import { Link } from "react-router-dom";
import { Footer, Title } from "./Shared";
import { drawKnot } from "./knot";
import "./home.css";

export default function Home() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [paused, setPaused] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const pose = useRef({ time: 0, x: 0, y: 0 });

  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setPaused(media.matches);
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  useEffect(() => drawKnot(canvas.current!, paused, pose.current), [paused]);

  return <>
    <Title />
    <section className="shell hero">
      <div className="intro">
        <p className="greeting">你好，我是</p>
        <h1>Lelexia</h1>
        <p className="blurb">一名正在努力学习的学生。<br />喜欢钻研数学与计算机难题，<br />也喜欢开发独立游戏。</p>
        <Link to="/about" className="button">关于我 <ArrowRight size={19} /></Link>
      </div>
      <div className="sculpture">
        <canvas ref={canvas} role="img" aria-label="蓝色空间曲线动画" />
      </div>
    </section>
    <Footer>
      <button className="icon art-control" aria-label={paused ? "播放动画" : "暂停动画"} onClick={() => setPaused(!paused)}>
        {paused ? <Play size={15} fill="currentColor" /> : <Pause size={15} fill="currentColor" />}
      </button>
    </Footer>
  </>;
}
