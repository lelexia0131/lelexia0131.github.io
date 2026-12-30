const { PI, sin, cos, hypot } = Math;
const steps = 56;
const strands = 72;

// Sample a trefoil and wind the strands twice around its moving normal frame.
function makeMesh() {
  return Array.from({ length: steps * 6 + 1 }, (_, i) => {
    const t = i * PI / (3 * steps);
    const x = sin(t) + 2 * sin(2 * t);
    const y = cos(t) - 2 * cos(2 * t);
    const z = -1.28 * sin(3 * t);
    const dx = cos(t) + 4 * cos(2 * t);
    const dy = -sin(t) + 4 * sin(2 * t);
    const dz = -3.84 * cos(3 * t);
    const flat = hypot(dx, dy);
    const length = hypot(flat, dz);
    const row = new Float32Array((strands + 1) * 3);
    for (let j = 0; j <= strands; j++) {
      const angle = j * 2 * PI / strands + 2 * t;
      const r = j === strands ? 0 : 0.79;
      const u = r * cos(angle);
      const v = r * sin(angle) / length;
      row[3 * j] = x - (dy * u + dx * dz * v) / flat;
      row[3 * j + 1] = y + (dx * u - dy * dz * v) / flat;
      row[3 * j + 2] = z + flat * v;
    }
    return row;
  });
}

export function drawKnot(canvas: HTMLCanvasElement, paused: boolean, pose: { time: number; x: number; y: number }) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const mesh = makeMesh();
  const projected = mesh.map(() => new Float32Array((strands + 1) * 2));
  let targetX = pose.x, targetY = pose.y;
  let frame = 0, previous = 0;

  function render(c: CanvasRenderingContext2D) {
    const time = pose.time * 0.00032;
    const a = 0.34 + 0.12 * sin(time) + pose.y;
    const b = -0.18 + 0.16 * sin(time * 0.8) + pose.x;
    const angle = 1.07 + 0.17 * sin(time * 0.72);
    const sa = sin(a), ca = cos(a), sb = sin(b), cb = cos(b);
    for (let i = 0; i < mesh.length; i++) {
      const row = mesh[i], out = projected[i];
      for (let j = 0; j <= strands; j++) {
        const x = row[j * 3], y = row[j * 3 + 1], z = row[j * 3 + 2];
        out[2 * j] = x * cb + z * sb;
        out[2 * j + 1] = y * ca + (x * sb - z * cb) * sa;
      }
    }

    const scale = canvas.width / 8.35;
    c.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
    c.clearRect(-4.2, -4.2, 8.4, 8.4);
    const dark = document.documentElement.dataset.theme === "dark";
    const ink = c.createLinearGradient(-3, -1, 3, 1);
    ink.addColorStop(0, dark ? "#91c7ff" : "#589aff");
    ink.addColorStop(0.52, dark ? "#668dff" : "#0c39ec");
    ink.addColorStop(1, dark ? "#aa89ff" : "#7139f6");
    c.rotate(angle);

    function path(start: number, end: number, strand: number) {
      c.beginPath();
      for (let i = start; i <= end; i++) {
        const row = projected[i];
        c.lineTo(row[2 * strand], row[2 * strand + 1]);
      }
      c.stroke();
    }

    // Alternate rear and front arcs. A soft mask separates the crossings.
    for (let pass = 0; pass < 2; pass++) {
      for (let arc = pass; arc < 6; arc += 2) {
        const start = arc * steps;
        const end = start + steps;
        if (pass) {
          const mid = projected[start + steps / 2];
          const x = mid[2 * strands], y = mid[2 * strands + 1];
          const mask = c.createRadialGradient(x, y, 1.1, x, y, 2.3);
          mask.addColorStop(0, "#000");
          mask.addColorStop(1, "transparent");
          c.globalCompositeOperation = "destination-out";
          c.strokeStyle = mask;
          c.globalAlpha = 0.8;
          c.lineWidth = 1.58;
          c.lineCap = "round";
          path(start, end, strands);
          c.lineCap = "butt";
          c.globalCompositeOperation = "source-over";
        }
        c.lineWidth = 0.0145;
        c.strokeStyle = ink;
        c.globalAlpha = pass ? 0.76 : 0.66;
        for (let j = 0; j < strands; j++) path(start, end, j);
      }
    }
  }

  function animate(now: number) {
    const delta = now - previous;
    if (delta >= 1000 / 30 - 1) {
      if (previous) pose.time += Math.min(delta, 65);
      previous = now;
      pose.x += (targetX - pose.x) * 0.1;
      pose.y += (targetY - pose.y) * 0.1;
      render(ctx!);
    }
    frame = requestAnimationFrame(animate);
  }
  function resume() {
    cancelAnimationFrame(frame);
    previous = 0;
    if (!paused && !document.hidden) frame = requestAnimationFrame(animate);
  }
  function move(event: PointerEvent) {
    if (event.pointerType !== "mouse") return;
    targetX = (event.clientX / innerWidth - 0.5) * 0.38;
    targetY = (event.clientY / innerHeight - 0.5) * 0.34;
  }
  const resize = new ResizeObserver(() => {
    const size = Math.min(1400, Math.ceil(canvas.clientWidth * Math.max(1.6, devicePixelRatio)));
    canvas.width = canvas.height = size;
    render(ctx);
  });
  const theme = new MutationObserver(() => render(ctx));
  resize.observe(canvas);
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  if (!paused) window.addEventListener("pointermove", move);
  document.addEventListener("visibilitychange", resume);
  resume();
  return () => {
    cancelAnimationFrame(frame);
    resize.disconnect();
    theme.disconnect();
    window.removeEventListener("pointermove", move);
    document.removeEventListener("visibilitychange", resume);
  };
}
