import { useLayoutEffect, useRef } from "react";
import { duration } from "./motion";

function motionEnabled() {
  return !!Element.prototype.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Measure the whole photograph, including pixels hidden by the crop or zoom viewport.
function measure(frame: HTMLElement) {
  const image = frame.querySelector("img")!;
  const box = frame.getBoundingClientRect();
  const rect = image.getBoundingClientRect();
  const ratio = Number(image.getAttribute("width")) / Number(image.getAttribute("height"));
  const width = Math.max(rect.width, rect.height * ratio);
  const height = width / ratio;
  const x = rect.left + (rect.width - width) / 2;
  const y = rect.top + (rect.height - height) * .56;
  const crop = [box.top - y, x + width - box.right, y + height - box.bottom, box.left - x];
  const radius = parseFloat(getComputedStyle(frame).borderRadius);
  return {
    frame, image, width, height,
    visible: width > 0 && box.bottom > (document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0)
      && box.top < innerHeight,
    keyframe(base: number) {
      const scale = width / base;
      const inset = crop.map(n => Math.max(0, n) / scale + "px").join(" ");
      return {
        transform: `translate(${x}px, ${y}px) scale(${scale})`,
        clipPath: `inset(${inset} round ${radius / scale}px)`,
      };
    },
  };
}

function transfer(host: HTMLElement, from: ReturnType<typeof measure>, to: ReturnType<typeof measure>) {
  if (!motionEnabled() || !from.visible || !to.visible || !from.image.naturalWidth ||
    from.image.src !== to.image.src || from.image.currentSrc !== from.image.src) return;
  const copy = from.image.cloneNode() as HTMLImageElement;
  copy.alt = "";
  copy.className = "moving-shot";
  copy.style.width = to.width + "px";
  copy.style.height = to.height + "px";
  host.append(copy);
  from.frame.dataset.transfer = to.frame.dataset.transfer = "";
  const animation = copy.animate([from.keyframe(to.width), to.keyframe(to.width)], {
    duration: duration("shared"),
    easing: getComputedStyle(host).getPropertyValue("--motion-ease"),
  });
  const startY = scrollY;
  const finish = () => animation.finish();
  const scroll = () => { if (scrollY !== startY) finish(); };
  void animation.finished.then(() => {
    copy.remove();
    delete from.frame.dataset.transfer;
    delete to.frame.dataset.transfer;
    to.frame.removeEventListener("click", finish);
    window.removeEventListener("resize", finish);
    window.removeEventListener("scroll", scroll);
  });
  to.frame.addEventListener("click", finish);
  window.addEventListener("resize", finish);
  window.addEventListener("scroll", scroll);
  return animation;
}

// The route is keyed by pathname. Hand off the outgoing geometry during the same React commit.
let last: { section: HTMLElement; top: number; shot: ReturnType<typeof measure> } | undefined;
let listY: number | undefined;

export function useWorkMotion(slug?: string) {
  const ref = useRef<HTMLElement>(null);
  const active = useRef<Animation>(undefined);
  useLayoutEffect(() => {
    const section = ref.current!;
    const previous = last;
    last = undefined;
    if (previous) {
      const { section: old, top, shot } = previous;
      if (!slug) window.scrollTo({ top: listY, behavior: "instant" });
      const target = section.querySelector<HTMLElement>(slug ? ".enlarge" : `[data-work="${shot.frame.dataset.work}"]`);
      if (target && !old.querySelector("dialog[open]") && target.querySelector("img")?.src === shot.image.src && motionEnabled()) {
        section.dataset.shared = "works";
        const layer = document.createElement("div");
        layer.className = "work-crossing";
        layer.inert = true;
        section.parentElement!.append(layer);
        active.current = transfer(layer, shot, measure(target));
        if (active.current) {
          old.classList.add("work-exit");
          old.style.top = top + "px";
          layer.append(old);
          old.animate([{ opacity: 1 }, { opacity: 0 }], 160).onfinish = () => old.remove();
          void active.current.finished.then(() => layer.remove());
        } else {
          layer.remove();
          delete section.dataset.shared;
        }
      }
    }
    return () => {
      const next = /^#\/works(?:\/([\w-]+))?\/?(?:\?|$)/.exec(location.hash);
      if (!next) listY = undefined;
      if (next && next[1] === slug) return;
      active.current?.finish();
      if (!next || (slug && (next[1] || listY === undefined))) return;
      if (!slug) listY = window.scrollY;
      const source = section.querySelector<HTMLElement>(`[data-work="${slug ?? next[1]}"]`);
      if (!source) return;
      last = { section, top: section.getBoundingClientRect().top, shot: measure(source) };
      queueMicrotask(() => { last = undefined; });
    };
  }, [slug]);
  return ref;
}

export function animateViewer(viewer: HTMLDialogElement, small: HTMLElement, closing: boolean) {
  const a = measure(small);
  const b = measure(viewer.querySelector<HTMLElement>(".pan")!);
  return transfer(viewer, closing ? b : a, closing ? a : b);
}
