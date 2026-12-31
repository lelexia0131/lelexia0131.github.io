import { createKnot, sweep } from "./knot";

const duration = 4.22;
const diameter = 506;

export function homeMotion(canvas: HTMLCanvasElement, initial: boolean, paused: boolean) {
  const context = canvas.getContext("2d");
  if (!context) return;
  const ctx = context;
  const { view, pose, render, prepare } = createKnot(ctx);
  const root = document.getElementById("root")!;
  const logo = root.querySelector<HTMLElement>(".brand img")!;
  const target = canvas.parentElement!;
  const title = root.querySelector<HTMLElement>(".intro h1")!;
  const header = root.querySelector<HTMLElement>(".site-header")!;
  const listeners = new AbortController();
  const { signal } = listeners;
  let opening = false, visible = true, low = false, slow = 0;
  let time = duration, previous = 0, frame = 0, nextDraw = 0;
  let firstPaint: PerformanceObserver | undefined;
  let paintTimeout = 0;
  let inside = false, tiltX = 0, tiltY = 0, yaw = 0, pitch = 0;
  let vx = 0, vy = 0, pointer = -1, lastX = 0, lastY = 0, lastMove = 0;

  function measure() {
    const box = target.getBoundingClientRect();
    const width = opening ? innerWidth : box.width;
    const height = opening ? innerHeight : box.height;
    if (!width || !height) return;
    const unit = opening ? Math.min(height / 720, width / (height > width ? 660 : 1280)) : width / diameter;
    const dpr = Math.min(low ? 1 : Math.max(1.5, devicePixelRatio), (opening ? 2048 : 1380) / Math.max(width, height));
    view.width = width / unit;
    view.height = height / unit;
    view.scale = box.width / diameter * 62 / unit;
    view.x = ((opening ? box.left : 0) + box.width / 2) / unit;
    view.y = ((opening ? box.top : 0) + box.height / 2) / unit;
    if (opening) {
      const mark = logo.getBoundingClientRect();
      view.unit = mark.width / 36 / unit;
      view.logoX = mark.left / unit + view.unit * 17.5;
      view.logoY = (mark.top + mark.height / 2) / unit;
      for (const letter of title.querySelectorAll("span")) {
        letter.style.setProperty("--offset", letter.offsetLeft + "px");
      }
    }
    const w = Math.round(width * dpr), h = Math.round(height * dpr);
    if (firstPaint && canvas.width === w && canvas.height === h) return;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    ctx.setTransform(canvas.width / view.width, 0, 0, canvas.height / view.height, 0, 0);
    render(time, low);
  }

  function schedule() {
    cancelAnimationFrame(frame);
    previous = nextDraw = 0;
    if (!paused && (opening || visible) && !document.hidden) frame = requestAnimationFrame(tick);
  }

  function stopWaiting() {
    firstPaint?.disconnect();
    firstPaint = undefined;
    clearTimeout(paintTimeout);
  }

  function finish() {
    if (!opening) return;
    stopWaiting();
    opening = false;
    time = duration;
    delete root.dataset.opening;
    title.style.removeProperty("--sweep");
    measure();
    schedule();
  }

  function play(cold = false) {
    if (opening || paused) return;
    window.scrollTo({ top: 0, behavior: "instant" });
    target.closest(".route")?.getAnimations?.().forEach(animation => animation.finish());
    opening = true;
    root.dataset.opening = "fold";
    time = slow = tiltX = tiltY = yaw = pitch = vx = vy = 0;
    inside = false;
    pose.yaw = pose.pitch = pose.hover = pose.held = 0;
    pose.signal = -100;
    measure();
    if (cold && window.PerformanceObserver?.supportedEntryTypes?.includes("paint") &&
        !performance.getEntriesByName("first-contentful-paint").length) {
      // Draw the close-up immediately. Don't spend the camera's first frames
      // while the browser is still preparing its first paint.
      prepare();
      firstPaint = new PerformanceObserver(list => {
        if (list.getEntriesByName("first-contentful-paint").length) start();
      });
      firstPaint.observe({ type: "paint", buffered: true });
      paintTimeout = window.setTimeout(start, 1000);
      return;
    }
    start();
  }

  function start() {
    stopWaiting();
    if (!opening) return;
    schedule();
    previous = performance.now();
    // Give DOM masks and canvas projections the same start, including on a cold load.
    for (const animation of root.getAnimations?.({ subtree: true }) ?? []) {
      if (window.CSSAnimation && animation instanceof CSSAnimation && animation.animationName.startsWith("home-")) animation.startTime = previous;
    }
  }

  function tick(now: number) {
    if (now < previous || now < nextDraw - .5) {
      frame = requestAnimationFrame(tick);
      return;
    }
    nextDraw = (now - nextDraw > 1000 / 60 ? now : nextDraw) + 1000 / 60;
    const dt = previous ? (now - previous) / 1000 : 0;
    previous = now;
    if (!low) {
      slow = dt > .026 ? slow + 1 : Math.max(0, slow - 1);
      if (slow >= 7) {
        low = true;
        measure();
      }
    }
    if (opening) {
      time += dt;
      if (time >= duration) return finish();
      if (time >= 2.47 && root.dataset.opening === "fold") root.dataset.opening = "docked";
      if (time >= 3.08) {
        const slit = sweep((time - 3.08) / 1.14);
        title.style.setProperty("--sweep", (-.91 + 5.32 * slit) + "em");
      }
    } else {
      const delta = Math.min(.1, dt);
      time += delta;
      if (pointer !== -1) pose.held += delta;
      else {
        const decay = Math.exp(-6 * delta);
        yaw += vx * (1 - decay) / 6;
        pitch += vy * (1 - decay) / 6;
        vx *= decay;
        vy *= decay;
        const smooth = 1 - Math.exp(-8 * delta);
        pose.hover += (Number(inside) - pose.hover) * smooth;
        tiltX += ((inside ? pose.x * .0016 : 0) - tiltX) * smooth;
        tiltY += ((inside ? pose.y * .0014 : 0) - tiltY) * smooth;
      }
      pose.yaw = yaw + tiltX;
      pose.pitch = pitch + tiltY;
    }
    render(time, low);
    frame = requestAnimationFrame(tick);
  }

  function move(event: PointerEvent) {
    if (paused || opening || (pointer !== -1 && event.pointerId !== pointer)) return;
    const box = canvas.getBoundingClientRect();
    const scale = diameter / box.width;
    pose.x = (event.clientX - box.left) * scale - diameter / 2;
    pose.y = (event.clientY - box.top) * scale - diameter / 2;
    const near = Math.hypot(pose.x, pose.y) < 226;
    if (!inside && near && pointer === -1) pose.signal = time;
    inside = near;
    if (pointer === -1) return;
    const dx = (event.clientX - lastX) * scale * .007;
    const dy = (event.clientY - lastY) * scale * .007;
    const dt = Math.max(.008, (event.timeStamp - lastMove) / 1000);
    vx = Math.max(-4, Math.min(4, dx / dt));
    vy = Math.max(-4, Math.min(4, dy / dt));
    yaw += dx;
    pitch += dy;
    lastX = event.clientX;
    lastY = event.clientY;
    lastMove = event.timeStamp;
  }
  function release(event?: PointerEvent) {
    if (pointer === -1 || (event && event.pointerId !== pointer)) return;
    if (event?.type !== "pointerup" || event.timeStamp - lastMove > 80) vx = vy = 0;
    if (event?.pointerType !== "mouse") inside = false;
    if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
    pointer = -1;
  }
  canvas.addEventListener("pointermove", move, { signal });
  canvas.addEventListener("pointerleave", () => { inside = false; }, { signal });
  canvas.addEventListener("pointerdown", event => {
    if (paused || opening || !event.isPrimary || event.button !== 0) return;
    move(event);
    if (!inside) return;
    pointer = event.pointerId;
    canvas.setPointerCapture(pointer);
    vx = vy = 0;
    lastX = event.clientX;
    lastY = event.clientY;
    lastMove = event.timeStamp;
  }, { signal });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
    canvas.addEventListener(name, release, { signal });
  }
  window.addEventListener("blur", () => { release(); inside = false; }, { signal });
  window.addEventListener("pointerdown", event => {
    if (!(event.target as Element).closest(".brand")) finish();
  }, { signal, capture: true });
  window.addEventListener("focusin", event => {
    if (!(event.target as Element).closest(".brand") || (event.target as Element).matches(":focus-visible")) finish();
  }, { signal });
  window.addEventListener("keydown", event => {
    if (["Escape", "Tab", " ", "ArrowDown", "ArrowUp", "PageUp", "PageDown", "Home", "End"].includes(event.key)) finish();
  }, { signal });
  window.addEventListener("wheel", finish, { signal, passive: true });
  window.addEventListener("touchmove", finish, { signal, passive: true });
  window.addEventListener("pagehide", finish, { signal });
  window.addEventListener("resize", measure, { signal });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) finish();
    schedule();
  }, { signal });
  const theme = new MutationObserver(() => render(time, low));
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  const size = new ResizeObserver(measure);
  for (const el of [target, header, title, title.parentElement!]) size.observe(el);
  const viewport = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!opening) schedule();
  });
  viewport.observe(target);
  if (initial && !paused) play(true);
  else {
    measure();
    schedule();
  }
  return {
    play,
    pause(value: boolean) {
      if (paused === value) return;
      paused = value;
      if (paused) {
        release();
        finish();
      }
      schedule();
    },
    destroy() {
      stopWaiting();
      cancelAnimationFrame(frame);
      delete root.dataset.opening;
      theme.disconnect();
      size.disconnect();
      viewport.disconnect();
      listeners.abort();
    },
  };
}
