import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { Footer, Title } from "./Shared";
import { profile, validProfile } from "./data/content";
import { useContent } from "./data/useContent";
import "./about.css";

function GoBoard() {
  const black = [[-2, 0], [-1, 0], [0, -1], [1, -1], [1, -2], [2, 0], [0, 2]];
  const white = [[-2, 1], [-1, 1], [-1, 2], [0, 0], [1, 0], [1, 1], [2, -2]];
  const board = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const svg = board.current!;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !window.IntersectionObserver) return;
    svg.classList.add("waiting");
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      svg.classList.replace("waiting", "placing");
      observer.disconnect();
    }, { threshold: .12 });
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);
  return <svg ref={board} className="board" viewBox="-232 -180 464 360" aria-hidden="true">
    <defs>
      <radialGradient id="dark-stone" cx=".32" cy=".22" r=".85">
        <stop stopColor="#50576d" />
        <stop offset=".62" stopColor="#202435" />
        <stop offset="1" stopColor="#090c15" />
      </radialGradient>
      <radialGradient id="light-stone" cx=".27" cy=".17" r=".87">
        <stop stopColor="white" /><stop offset=".55" stopColor="#f8faff" />
        <stop offset="1" stopColor="#bec8df" />
      </radialGradient>
      <radialGradient id="fade">
        <stop offset=".36" stopColor="white" /><stop offset="1" stopColor="white" stopOpacity="0" />
      </radialGradient>
      <mask id="edges"><ellipse rx="232" ry="178" fill="url(#fade)" /></mask>
    </defs>
    <g mask="url(#edges)">
      <g transform="matrix(32 19 -32 19 0 0)" stroke="currentColor" strokeWidth=".033">
        {Array.from({ length: 17 }, (_, i) => <path key={i} d={`M-8 ${i - 8}h16M${i - 8} -8v16`}
          style={{ animationDelay: Math.abs(i - 8) * 24 + "ms" }} />)}
      </g>
    </g>
    {[black, white].map((stones, i) => stones.map(([x, y], index) => {
      const last = x === 0 && y === 2;
      const delay = last ? 885 : 160 + i * 130 + Math.floor(index / 3) * 184 + (index % 3) * 30;
      return <g key={x + "," + y} transform={`translate(${(x - y) * 32} ${(x + y) * 19})`}
        style={{ "--drop": delay + "ms" } as CSSProperties}>
        <ellipse className="stone-shadow" cx="2" cy="4" rx="20" ry="13" fill="#06133829" />
        {last && <ellipse className="ripple" rx="23" ry="16" stroke="currentColor" fill="none" opacity="0" />}
        <g className="stone">
          <ellipse rx="19.5" ry="13.5" fill={i ? "#939fbd" : "#060916"} />
          <ellipse cy="-3" rx="19.5" ry="14" fill={i ? "url(#light-stone)" : "url(#dark-stone)"} />
          {last && <ellipse className="marker" cy="-3" rx="5" ry="3.5" fill="#91acff" />}
        </g>
      </g>;
    }))}
  </svg>;
}

export default function About() {
  const { about } = useContent("profile", profile, validProfile);
  return <>
    <Title name="关于" />
    <article className="shell content about">
      <div>
        <h1 className="page-title">关于我</h1>
        <p>你好，我是 Lelexia。</p>
        <p style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{about}</p>
        <h2>关于本站</h2>
        <p>这里展示我做的游戏和网页工具，也分享我整理的课程资料。历年试卷、模拟试卷和复习资料可下载，供个人学习使用。</p>
        <h3>版权与使用说明</h3>
        <p>个人报告、课程作业和实验源码仅供在线阅读。请独立完成作业，不要将这里的内容作为自己的成果提交。</p>
        <p>版权归原作者或相应权利人所有。未经许可，请勿转载、传播或用于商业用途。提供下载不代表授予转载许可。</p>
      </div>
      <GoBoard />
    </article>
    <Footer />
  </>;
}
