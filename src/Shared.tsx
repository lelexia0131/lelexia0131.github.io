import { useEffect } from "react";
import { ArrowLeft, ArrowRight, ArrowUp } from "lucide-react";
import { Link } from "react-router-dom";

export function Title({ name }: { name?: string }) {
  useEffect(() => {
    document.title = name ? `${name} · Lelexia` : "Lelexia 的个人主页";
  }, [name]);
  return null;
}

export function Footer({ children }: { children?: React.ReactNode }) {
  return <footer className="shell site-footer">
    <span>© {new Date().getFullYear()} Lelexia</span>
    {children ?? <button className="to-top" onClick={() => {
      window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
      document.querySelector("main")?.focus({ preventScroll: true });
    }}>回到顶部 <ArrowUp size={16} /></button>}
  </footer>;
}

export function Back({ to, children }: { to: string; children: React.ReactNode }) {
  return <Link className="back" to={to}><ArrowLeft size={17} />{children}</Link>;
}

export function NotFound() {
  return <>
    <Title name="页面未找到" />
    <section className="shell missing">
      <h1>404</h1>
      <p>找不到这个页面，可能是地址有误。</p>
      <Link to="/" className="button">回到首页 <ArrowRight size={19} /></Link>
    </section>
    <Footer />
  </>;
}
