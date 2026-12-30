import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Menu, Monitor, Moon, Sun, X } from "lucide-react";
import { Link, Navigate, NavLink, Route, Routes, useLocation } from "react-router-dom";
import Home from "./Home";
import AnnouncementCenter from "./AnnouncementCenter";
import { NotFound } from "./Shared";

const Works = lazy(() => import("./Works"));
const Resources = lazy(() => import("./Resources"));
const Guestbook = lazy(() => import("./Guestbook"));
const About = lazy(() => import("./About"));
const Admin = lazy(() => import("./admin/Admin"));

const links = [["/", "首页"], ["/works", "作品"], ["/resources", "资源"], ["/guestbook", "留言板"], ["/about", "关于"]];
const themes = [
  { id: "light", name: "浅色模式", Icon: Sun },
  { id: "dark", name: "深色模式", Icon: Moon },
  { id: "system", name: "跟随系统", Icon: Monitor },
];

function ThemeSwitch() {
  const [preference, setPreference] = useState(document.documentElement.dataset.preference);

  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    function apply() {
      const root = document.documentElement;
      root.dataset.preference = preference;
      root.dataset.theme = preference === "system" ? (media.matches ? "dark" : "light") : preference;
    }
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [preference]);

  return <div className="themes" role="group" aria-label="主题">
    {themes.map(({ id, name, Icon }) => (
      <button key={id} aria-pressed={preference === id} aria-label={name} title={name}
        onClick={() => {
          setPreference(id);
          try { localStorage.setItem("theme", id); } catch { /* Storage may be disabled. */ }
        }}>
        <Icon size={17} />
      </button>
    ))}
  </div>;
}

function Header() {
  const [open, setOpen] = useState(false);
  const [community, setCommunity] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);
  const { pathname } = useLocation();

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      if (!header.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        menu.current?.focus();
      }
    }
    document.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [open]);

  return <header className="site-header" ref={header}>
    <div className="shell header-inner">
      <Link className="brand" to="/" onClick={() => setOpen(false)}>
        <img src="/favicon.svg?v=7f7a8734" alt="" width="35" height="35" />Lelexia
      </Link>
      <AnnouncementCenter onOpen={() => setOpen(false)} onAvailable={setCommunity} />
      <ThemeSwitch />
      <button ref={menu} className="menu icon" aria-expanded={open} aria-controls="nav"
        aria-label={open ? "关闭导航" : "打开导航"} onClick={() => setOpen(!open)}>
        {open ? <X /> : <Menu />}
      </button>
      <nav aria-label="主导航" id="nav" className={open ? "open" : ""}>
        {links.map(([to, label]) => (community || to !== "/guestbook") && <NavLink key={to} to={to} end={to === "/"}
          onClick={() => setOpen(false)}>{label}</NavLink>)}
      </nav>
    </div>
  </header>;
}

export default function App() {
  const { pathname } = useLocation();
  const [entering, setEntering] = useState(() => !pathname.startsWith("/admin") && !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const main = useRef<HTMLElement>(null);
  const previous = useRef(pathname);
  useEffect(() => {
    if (previous.current !== pathname) {
      window.scrollTo({ top: 0, behavior: "instant" });
      main.current?.focus({ preventScroll: true });
      previous.current = pathname;
    }
  }, [pathname]);

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    return <Suspense fallback={<p className="shell loading" role="status">加载中…</p>}>
      <Admin theme={<ThemeSwitch />} />
    </Suspense>;
  }

  return <>
    {entering && <div aria-hidden="true" className="entrance" onAnimationEnd={event => {
      if (event.target === event.currentTarget) setEntering(false);
    }}>
      <img src="/favicon.svg?v=7f7a8734" alt="" width="76" height="76" />
    </div>}
    <a className="skip" href="#main-content" onClick={(event) => {
      event.preventDefault();
      main.current?.focus();
    }}>跳转到正文</a>
    <Header />
    <main id="main-content" ref={main} tabIndex={-1}>
      <Suspense fallback={<p className="shell loading" role="status">加载中…</p>}>
        <div key={pathname} className="route">
          <Routes>
            <Route index element={<Home />} />
            <Route path="works/:slug?" element={<Works />} />
            <Route path="resources/:slug?" element={<Resources />} />
            <Route path="guestbook" element={<Guestbook />} />
            <Route path="articles/*" element={<Navigate to="/resources" replace />} />
            <Route path="about" element={<About />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </div>
      </Suspense>
    </main>
  </>;
}
