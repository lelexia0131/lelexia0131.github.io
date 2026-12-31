import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Menu, Monitor, Moon, Sun, X } from "lucide-react";
import { Link, Navigate, NavLink, Route, Routes, useLocation } from "react-router-dom";
import Home from "./Home";
import { duration } from "./motion";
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
  const transition = useRef<ViewTransition | null>(null);

  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    function apply() {
      const root = document.documentElement;
      if (root.dataset.preference === "system") root.dataset.theme = media.matches ? "dark" : "light";
    }
    apply();
    media.addEventListener("change", apply);
    return () => {
      media.removeEventListener("change", apply);
      transition.current?.skipTransition();
    };
  }, []);

  function select(id: string, button: HTMLButtonElement) {
    const root = document.documentElement;
    transition.current?.skipTransition();
    root.dataset.preference = id;
    setPreference(id);
    try { localStorage.setItem("theme", id); } catch { /* Storage may be disabled. */ }
    const theme = id === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : id;
    if (theme === root.dataset.theme) return;
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      root.dataset.theme = theme;
      return;
    }
    const rect = button.getBoundingClientRect();
    const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.style.setProperty("--theme-origin", `${x}px ${y}px`);
    root.style.setProperty("--theme-radius", radius + "px");
    transition.current = document.startViewTransition(() => {
      if (root.dataset.preference === id) root.dataset.theme = theme;
    });
    // Rapid changes intentionally skip the previous snapshot before it is ready.
    void transition.current.ready.catch(() => {});
  }

  return <div className="themes" role="group" aria-label="主题">
    {themes.map(({ id, name, Icon }) => (
      <button key={id} aria-pressed={preference === id} aria-label={name} title={name}
        onClick={event => select(id, event.currentTarget)}>
        <Icon size={17} />
      </button>
    ))}
  </div>;
}

function Header({ replay }: { replay: () => void }) {
  const [open, setOpen] = useState(false);
  const [community, setCommunity] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);
  const nav = useRef<HTMLElement>(null);
  const { pathname } = useLocation();

  useLayoutEffect(() => {
    const bar = header.current!;
    function scroll() {
      bar.style.setProperty("--frost", String(Math.min(1, Math.max(0, scrollY / 80))));
    }
    const size = new ResizeObserver(() => {
      document.documentElement.style.setProperty("--header-height", bar.offsetHeight + "px");
    });
    size.observe(bar);
    scroll();
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", scroll);
      document.documentElement.style.removeProperty("--header-height");
      size.disconnect();
    };
  }, []);
  useLayoutEffect(() => {
    const list = nav.current!;
    const line = list.querySelector<HTMLElement>(".nav-line")!;
    const active = list.querySelector<HTMLElement>(".active");
    line.hidden = !active;
    if (!active) return;
    function align() {
      const x = active!.offsetLeft + active!.offsetWidth / 2 - line.offsetWidth / 2;
      if (line.style.transform === `translateX(${x}px)`) return;
      const from = line.getBoundingClientRect().left - list.getBoundingClientRect().left;
      const moved = line.style.transform && Math.abs(x - from) > .5;
      line.style.transform = `translateX(${x}px)`;
      if (moved && line.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        line.getAnimations().forEach(animation => animation.cancel());
        line.animate([
          { transform: `translateX(${from}px)` },
          { transform: `translateX(${from + (x - from) * .48}px) scaleX(1.9)`, offset: .38 },
          { transform: line.style.transform },
        ], { duration: duration("nav"), easing: "ease-in-out" });
      }
    }
    align();
    const resize = new ResizeObserver(align);
    resize.observe(list);
    for (const link of list.querySelectorAll("a")) resize.observe(link);
    return () => resize.disconnect();
  }, [pathname, community]);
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
      <Link className="brand" to="/" aria-label={pathname === "/" ? "Lelexia，重播开场" : "Lelexia"} onClick={event => {
        setOpen(false);
        if (pathname === "/" && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
          event.preventDefault();
          replay();
        }
      }}>
        <img src="/favicon.svg?v=7f7a8734" alt="" width="35" height="35" />{pathname !== "/" && "Lelexia"}
      </Link>
      <AnnouncementCenter onOpen={() => setOpen(false)} onAvailable={setCommunity} />
      <ThemeSwitch />
      <button ref={menu} className="menu icon" aria-expanded={open} aria-controls="nav"
        aria-label={open ? "关闭导航" : "打开导航"} onClick={() => setOpen(!open)}>
        {open ? <X /> : <Menu />}
      </button>
      <nav ref={nav} aria-label="主导航" id="nav" className={open ? "open" : ""}>
        {links.map(([to, label]) => (community || to !== "/guestbook") && <NavLink key={to} to={to} end={to === "/"}
          onClick={() => setOpen(false)}>{label}</NavLink>)}
        <span aria-hidden="true" className="nav-line" />
      </nav>
    </div>
  </header>;
}

// Restore the list in the new route's layout effect, after this default reset.
function ScrollReset() {
  const { pathname } = useLocation();
  const previous = useRef(pathname);
  useLayoutEffect(() => {
    const old = history.scrollRestoration;
    history.scrollRestoration = "manual";
    return () => { history.scrollRestoration = old; };
  }, []);
  useLayoutEffect(() => {
    if (previous.current !== pathname) {
      window.scrollTo({ top: 0, behavior: "instant" });
      document.querySelector("main")?.focus({ preventScroll: true });
      previous.current = pathname;
    }
  }, [pathname]);
  return null;
}

export default function App() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const replay = useRef<() => void>(null);
  const [initialHome, setInitialHome] = useState(() => pathname === "/" &&
    (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming)?.type !== "back_forward");
  useLayoutEffect(() => {
    if (pathname !== "/") setInitialHome(false);
  }, [pathname]);

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    return <Suspense fallback={<p className="shell loading" role="status">加载中…</p>}>
      <Admin theme={<ThemeSwitch />} />
    </Suspense>;
  }

  return <>
    <a className="skip" href="#main-content" onClick={(event) => {
      event.preventDefault();
      main.current?.focus();
    }}>跳转到正文</a>
    <Header replay={() => replay.current?.()} />
    <main id="main-content" ref={main} tabIndex={-1}>
      <ScrollReset />
      <Suspense fallback={<p className="shell loading" role="status">加载中…</p>}>
        <div key={pathname.startsWith("/resources/") ? "/resources" : pathname}
          className={initialHome && pathname === "/" ? "route initial-home" : "route"}>
          <Routes>
            <Route index element={<Home replay={replay} initial={initialHome} />} />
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
