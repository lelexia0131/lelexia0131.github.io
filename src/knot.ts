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

// Adapted from Lelexia-Intro-v2. Coordinates are in camera units, including
// the two measured DOM destinations. The same projected rows survive docking.
type Point = [number, number];
const total = steps * 6;
const tau = PI * 2;
const foldColors = ["#1e35c5", "#738aff"];
const mix = (a: number, b: number, u: number) => a + (b - a) * u;
const sat = (v: number) => Math.min(1, Math.max(v, 0));
const smooth = (u: number) => u * u * (3 - 2 * u);

function bez(x1: number, y1: number, x2: number, y2: number) {
  return (x: number) => {
    if (x <= 0 || x >= 1) return x;
    let v = x;
    for (let i = 0; i < 6; i++) {
      const z = 1 - v,
        dx = 3 * z * z * x1 + 6 * z * v * (x2 - x1) + 3 * v * v * (1 - x2);
      v = sat(v - (3 * v * z * z * x1 + 3 * v * v * z * x2 + v * v * v - x) / Math.max(.001, dx));
    }
    return 3 * v * (1 - v) ** 2 * y1 + 3 * v * v * (1 - v) * y2 + v ** 3;
  };
}
const glide = bez(.5, .02, .16, 1);
const drag = bez(.67, 0, .24, 1);
const wrapCurve = bez(.49, 0, .24, 1);
const expandCurve = bez(.4, .02, .26, 1);
const settleCurve = bez(.44, .03, .19, 1);
const trailCurve = bez(.37, .1, .22, 1);
export const sweep = bez(.28, .12, .4, .98);

export function createKnot(ctx: CanvasRenderingContext2D) {
  let c: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D = ctx;
  let glow: CanvasRenderingContext2D | null = null;
  let lights: CanvasRenderingContext2D | null = null;
  const mesh = makeMesh();
  const projected = mesh.map(() => new Float32Array((strands + 1) * 2));
  const ring = Array.from({ length: strands }, (_, j) => [cos(j * tau / strands), sin(j * tau / strands)]);
  ring.push([0, 0]);
  const view = { width: 0, height: 0, logoX: 0, logoY: 0, unit: 1, x: 0, y: 0, scale: 1 };
  const pose = { pitch: 0, yaw: 0, hover: 0, x: 0, y: 0, signal: -100, held: 0 };
  let t = 0, dark = false, stride = 1;
  const q = (start: number, duration: number, curve = smooth) => curve(sat((t - start) / duration));

  function rasterLayer(width: number, height: number) {
    const layer = document.createElement("canvas");
    layer.width = width;
    layer.height = height;
    return layer.getContext("2d", { willReadFrequently: true });
  }

  // Rasterize the changing clips and radial gradients at full resolution.
  // The visible canvas keeps its accelerated path for the 72 strands.
  function paintLights<T>(draw: () => T) {
    const { width, height } = ctx.canvas;
    if (!lights || lights.canvas.width !== width || lights.canvas.height !== height) {
      lights = rasterLayer(width, height);
    }
    if (!lights) return draw();
    c = lights;
    c.setTransform(ctx.getTransform());
    c.clearRect(0, 0, view.width, view.height);
    const result = draw();
    c = ctx;
    c.drawImage(lights.canvas, 0, 0, view.width, view.height);
    return result;
  }

  function group(a: number, f: () => void, x = 0, y = 0) {
    if (a <= 0) return;
    c.save();
    c.globalAlpha *= a;
    c.translate(x, y);
    f();
    c.restore();
  }
  function circ(x: number, y: number, r: number, fill: string) {
    c.beginPath();
    c.arc(x, y, r, 0, tau);
    c.fillStyle = fill;
    c.fill();
  }
  function line(points: Point[], color: string, width: number) {
    c.lineCap = "round";
    c.lineJoin = "round";
    c.lineWidth = width;
    c.strokeStyle = color;
    c.beginPath();
    for (const point of points) c.lineTo(...point);
    c.stroke();
  }
  function grad(x: number, y: number, X: number, Y: number, colors: string[]) {
    const g = c.createLinearGradient(x, y, X, Y);
    colors.forEach((s, i) => g.addColorStop(i / (colors.length - 1), s));
    return g;
  }
  function halo(x: number, y: number, rx: number, ry: number, rgb: string, alpha: number) {
    if (alpha < .0001) return;
    group(alpha, () => {
      c.scale(rx, ry);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
      for (const [f, a] of [[0, 1], [.22, .8], [.64, .25], [1, 0]]) g.addColorStop(f, "rgba(" + rgb + "," + a + ")");
      c.fillStyle = g;
      c.fillRect(-1, -1, 2, 2);
    }, x, y);
  }
  function flare(x: number, y: number, amt: number, length = 100) {
    if (amt < .002) return;
    group(amt, () => {
      c.rotate(-.13);
      halo(0, 0, 53, 39, "68,120,255", .42);
      halo(0, 0, length, 2, "125,203,255", .94);
      halo(0, 0, 24, 10, "184,230,255", 1);
      halo(0, 0, 11, 11, "255,255,255", 1);
      halo(0, 0, length * .57, .82, "255,255,255", 1);
      circ(0, 0, 2, "white");
    }, x, y);
  }
  function poly(ps: Point[], fill: CanvasGradient | string | null, stroke?: string, w = 1) {
    c.beginPath();
    for (const v of ps) c.lineTo(...v);
    c.closePath();
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (stroke) {
      c.lineWidth = w;
      c.strokeStyle = stroke;
      c.stroke();
    }
  }
  // 两片蓝色折面和高光面共享镜头与投影，线束从最后一片的尖端起飞。
  function logo(): Point {
    const dock = q(1.35, 1.12, drag),
      reveal = q(.04, .97, bez(.32, .75, .29, 1)),
      zoom = 1 - q(0, 1.035, bez(.31, .47, .22, 1));
    const unit = mix(5.02, view.unit, dock) + zoom * 45 * Math.min(1, view.width / 785),
      ax = .39 * (1 - reveal),
      ay = -.46 * (1 - reveal),
      spin = -.39 * (1 - reveal) - .055 * sin(dock * PI),
      fold = 1 - q(.06, .77, glide);
    const X = mix(view.width / 2, view.logoX, dock) - 16 * sin(PI * dock),
      Y = mix(view.height * .4875, view.logoY, dock) + 44 * sin(dock * PI);
    function p(x: number, y: number, panel = 0, z = 0): Point {
      if (panel) {
        const h = y - 28, v = fold * 1.12;
        z += h * sin(v) - (panel === 1 ? 3.3 : 8.3) * fold;
        y = 28 + h * cos(v) + (panel === 1 ? 3.4 : -2) * fold;
        x += (panel === 1 ? 2 : 8) * fold;
      }
      x -= 17.5 - 2 * zoom;
      y -= 18 + 4.2 * zoom;
      const u = x * cos(ay) + z * sin(ay),
        v = y * cos(ax) - (z * cos(ay) - x * sin(ay)) * sin(ax),
        d = (z * cos(ay) - x * sin(ay)) * cos(ax) + y * sin(ax);
      const f = unit * 65 / (65 - d);
      return [X + (u * cos(spin) - v * sin(spin)) * f, Y + (u * sin(spin) + v * cos(spin)) * f];
    }
    const A = (x: number, y: number) => p(x, y, 0),
      B = (x: number, y: number) => p(x, y, 1),
      C = (x: number, y: number) => p(x, y, 2);
    const a = [A(2, 28), A(12, 3), A(22, 3), A(12, 28)],
      b = [B(2, 28), B(12, 28), B(22, 16), B(33, 16), B(19, 33), B(7, 33)],
      d = [C(12, 28), C(22, 16), C(33, 16), C(19, 23)];
    const z = .74 * fold + .29 * (1 - dock);
    const edge = (a: Point, b: Point, x: Point, y: Point) => poly([a, b, x, y], grad(...a, ...b, ["#192677", "#304fda", "#b8d9ff", "#284acb"]));
    const shadowAmt = 1 - dock;
    halo(X + 6, Y + unit * 18, unit * 17, unit * 1.25, "39,73,190", .14 * shadowAmt);
    halo(X + 7, Y + unit * 18, unit * 11, unit * .5, "39,53,132", .15 * shadowAmt);
    edge(a[2], a[3], p(12, 28, 0, -z), p(22, 3, 0, -z));
    const matchIcon = q(2, .47);
    poly(a, grad(...a[0], ...a[2], ["#182daf", "#344fe8", "#5376ff", "#98beff"]));
    group(1 - dock, () => {
      c.clip();
      const [x, y] = A(12, mix(-2, 40, q(-.14, 1.18)));
      c.fillStyle = grad(x - 3 * unit, y - 6 * unit, x + 3 * unit, y + 6 * unit, ["#d7faff00", "#ace8ff42", "#ffffff94", "#c3eaff28", "#d7faff00"]);
      c.fillRect(0, 0, view.width, view.height);
    });
    poly(a, null, "rgba(231,249,255," + .76 * (1 - dock) + ")", Math.max(.1, unit * .08));
    edge(b[3], b[4], p(19, 33, 1, -z), p(33, 16, 1, -z));
    edge(b[4], b[5], p(7, 33, 1, -z), p(19, 33, 1, -z));
    poly(b, grad(...b[0], ...b[3], ["#2848fb", "#497aff", "#253fdc", "#395dff", "#8fb9ff"]));
    group(.8 * (1 - dock), () => {
      c.clip();
      const [x, y] = B(-15 + 60 * q(.32, 1.28), 22);
      c.fillStyle = grad(x - 5 * unit, y - 4 * unit, x + 5 * unit, y + 4 * unit, ["#d7faff00", "#ace8ff42", "#e7fbffbf", "#663aff26", "#d7faff00"]);
      c.fillRect(0, 0, view.width, view.height);
    });
    poly(b, null, "rgba(200,228,255," + .64 * (1 - dock) + ")", .07 * unit);
    poly(d, grad(...d[0], ...d[2], ["#608eff", "#b8deff", "#b1ceff", "#8faeff"]));
    group(1 - dock, () => {
      line([d[0], d[1], d[2]], "rgba(255,255,255,.74)", unit * .095);
      line([d[0], d[3], d[2]], "#cbe6ff", unit * .066);
    });
    // Match the favicon's exact fills just before the real image takes over.
    group(matchIcon, () => {
      poly(a, grad(...A(2, 24.25), ...A(22, 6.75), foldColors));
      poly(b, "#395eff");
      poly(d, "#94aeff");
    });
    const s = q(.77, .52, bez(.35, .3, .58, 1)),
      dot = s < .64 ? B(12 + s / .64 * 10, 28 - s / .64 * 12) : B(22 + (s - .64) / .36 * 11, 16);
    flare(...dot, q(.72, .19) * (1 - q(1.31, .23)), unit * 24);
    return b[3];
  }
  function backdrop() {
    if (t >= 3.96) {
      glow = null;
      return;
    }
    // Only the soft light can be sampled at lower resolution.
    if (!glow) {
      glow = rasterLayer(640, 360);
      if (!glow) return;
      glow.scale(.5, .5);
    }
    c = glow;
    c.clearRect(0, 0, 1280, 720);
    const a = 1 - q(2.63, 1.32);
    const b = q(1.1, .96) * (1 - q(2.3, 1.5));
    if (dark) {
      halo(940, 100, 740, 580, "45,88,208", .23 * a);
      halo(240, 670, 760, 560, "82,67,191", .2 * a);
      halo(820, 409, 600, 368, "62,121,238", .16 * b);
    } else {
      halo(210 + 480 * q(.2, 2.7), 100, 950, 760, "255,255,255", a);
      halo(1030 - 370 * q(0, 2.7), 60, 660, 560, "177,207,255", (.42 - .26 * q(.0, 1.2) + .19 * b) * a);
      halo(60 + 130 * q(0, 2), 700, 830, 620, "177,179,253", (.3 - .11 * q(0, 1.8) + .12 * b) * a);
      halo(1320 - 110 * q(0, 2), 680, 560, 410, "175,151,252", .18 * a);
      halo(620, 340, 480, 520, "255,255,255", .92 * (1 - q(1.02, .68)));
      halo(820, 409, 600, 368, "130,192,255", .34 * b);
      halo(458, 200, 580, 390, "158,135,253", .18 * b);
    }
    c = ctx;
    c.drawImage(glow.canvas, 0, 0, view.width, view.height);
  }

  // Preserve continuity from the lit facet through the open surface to the closed knot.
  function wave(ax: number, ay: number) {
    const { width: W, height: H } = view;
    const wrap = q(1.92, 1.44, wrapCurve);
    const expand = q(1.235, .80, expandCurve);
    const detach = q(1.52, .57, glide);
    const settle = q(2.13, 1.89, settleCurve);
    const u = t - 1.235;
    const xt = mix(ax, -W * .234375, detach);
    const w = (W * 1.2421875 - xt) * expand;
    const cx = mix(W * .4625, view.x, settle);
    const cy = mix(H * .518, view.y, settle);
    const scale = mix(209, view.scale, settle) + view.scale * .074 * pose.hover;
    const time = t - 3.53 - pose.held;
    const a = .31 + pose.pitch + .078 * sin(time * 1.16) + .41 * (1 - settle);
    const b = -.147 + pose.yaw + .18 * sin(time * 1.32) - .44 * (1 - settle);
    const roll = 1.05 + .095 * sin(time * 1.14) - 1.68 * (1 - settle);
    const sa = sin(a), ca = cos(a), sb = sin(b), cb = cos(b), cr = cos(roll), sr = sin(roll);
    const gate = sin(PI * wrap);
    const openWidth = q(1.27, .75);
    const amp = 150 + 85 * sin(3.72 * u - .76);
    for (let i = 0; i <= total; i += stride) {
      const row = mesh[(i + steps * 5) % total], dest = projected[i];
      const s = i / total;
      const X = xt + w * s;
      const dist = (X - xt) * 1280 / W;
      const theta = (X * 1280 / W - 507) * .0044 + u * 3.88 - 1.54;
      const f = mix(sat(1 - Math.exp(-dist / 177)), 1, detach);
      const centerY = (363 + amp * cos(theta) + 43 * sin(1.6 * theta - .6 * u)) * H / 720;
      const Y = mix(ay, centerY, f) - 169 * (1 - detach) * sin(sat(dist / 810) * PI) * (1 - openWidth);
      const wide = (86 + 102 * openWidth) * f * (.2 + .8 * sat(dist / 220));
      const twist = s * 9.48 - u * 4.2 + .37;
      const ct = cos(twist), st = sin(twist), dy = sin(theta) * .74;
      const width = .36 + .62 * (.5 + .5 * cos(theta * 1.66 + u));
      const bend = gate * sin(s * 6 + 2 * u);
      const lift = 26 * cos(5 * s), drift = 35 * cos(7 * s + u);
      for (let j = 0; j <= strands; j++) {
        const x = row[3 * j], y = row[3 * j + 1], z = row[3 * j + 2];
        const xx = x * cb + z * sb, yy = y * ca + (x * sb - z * cb) * sa;
        const fov = scale * (1 + .053 * (y * sa - (x * sb - z * cb) * ca) * (1 - settle));
        const px = cx + fov * (xx * cr - yy * sr), py = cy + fov * (xx * sr + yy * cr);
        if (wrap === 1) {
          dest[2 * j] = px;
          dest[2 * j + 1] = py;
          continue;
        }
        const ex = ring[j][0] * ct - ring[j][1] * st;
        const ey = ring[j][1] * ct + ring[j][0] * st;
        const wx = X + wide * (ey * .48 + ex * dy * .47) - 40 * ey * expand * (1 - s) * f;
        const wy = Y + wide * (ex * width + ey * .36) * H / 720;
        dest[2 * j] = mix(wx, px, wrap) + bend * (42 * ex + 40 * ey);
        dest[2 * j + 1] = mix(wy, py, wrap) + gate * (lift * ey + drift);
      }
    }
    const guide = mix(0, cx - 3.2 * scale, wrap), range = mix(W, scale * 6.4, wrap);
    const gr1 = grad(guide, cy - 113, guide + range, cy + 76, dark
      ? ["#72dbff", "#769eff", "#847bff", "#c185ff"]
      : ["#53bfff", "#216cff", "#292feb", "#283bfa", "#803fff", "#9e50fe"]);
    const gr2 = grad(guide, cy - 148, guide + range, cy + 140, dark
      ? ["#bddfff", "#56caff", "#7091ff", "#9894ff"]
      : ["#4d91ff", "#38b9ff", "#135aff", "#627afe", "#394dff", "#6344ff"]);
    const gr3 = grad(guide, cy - 54, guide + range, cy + 106, dark
      ? ["#629bff", "#9f7eff", "#547dff", "#dda8ff"]
      : ["#537eff", "#3855ff", "#822aff", "#3040d6", "#1678ff", "#b25ffe"]);
    function path(start: number, end: number, j: number) {
      c.beginPath();
      for (let i = start; i <= end; i += stride) {
        const p = projected[i];
        c.lineTo(p[2 * j], p[2 * j + 1]);
      }
      c.stroke();
    }
    const spec = 1 - q(2.77, .93);
    c.lineCap = "round";
    c.lineJoin = "round";
    c.globalAlpha = 1;
    const opacity = q(1.235, .1);
    for (let pass = 0; pass < 2; pass++) for (let arc = 1 - pass; arc < 6; arc += 2) {
      const start = arc * steps,
        end = start + steps;
      if (pass && wrap > .62) {
        const mid = projected[start + steps / 2],
          x = mid[2 * strands],
          y = mid[2 * strands + 1];
        const mask = c.createRadialGradient(x, y, scale * 1.1, x, y, scale * 2.25);
        mask.addColorStop(0, "#000");
        mask.addColorStop(1, "transparent");
        c.globalAlpha = .81 * q(2.46, .69);
        c.lineWidth = scale * 1.57;
        c.globalCompositeOperation = "destination-out";
        c.strokeStyle = mask;
        path(start, end, strands);
        c.globalCompositeOperation = "source-over";
      }
      for (let j = 0; j < strands; j++) {
        const waveTint = .5 + .5 * cos(j / strands * tau + u * 3);
        c.strokeStyle = j < 27 ? gr1 : j < 51 ? gr2 : gr3;
        c.globalAlpha = opacity * mix(.42 + .45 * waveTint, pass ? .78 : .64, settle);
        c.lineWidth = mix(.92 * view.scale / 62, 1.25 + .29 * cos(.2 * j + u * 6), spec) + .61 * gate;
        if (j % 17 === 0) {
          c.lineWidth += .85 * spec;
          c.globalAlpha = mix(c.globalAlpha, .95 * opacity, spec);
        }
        path(start, end, j);
      }
      if (spec > .01) {
        c.globalAlpha = .9 * spec * opacity;
        c.strokeStyle = "#dcfbff";
        c.lineWidth = 1.2;
        for (const j of [4, 22, 47, 69]) path(start, end, j);
      }
    }
    c.globalAlpha = 1;
    if (t < 1.94) paintLights(() => {
      const v = projected[total];
      for (let j = 0; j < strands; j += 4) flare(v[j * 2], v[j * 2 + 1], opacity * .39, 22);
      flare(v[16], v[17], .95 * opacity, 87);
    });
  }

  // Warm the gradient strokes, crossing mask, title sweep and favicon before first paint.
  // At 2.81 s the strands cross and the bright leading edge has already passed.
  function prepare() {
    if (!view.width || !view.height || !window.OffscreenCanvas?.prototype.transferToImageBitmap) return;
    const probe = new OffscreenCanvas(384, 216);
    const surface = probe.getContext("2d");
    if (!surface) return;
    c = surface;
    c.scale(probe.width / view.width, probe.height / view.height);
    t = 2.81;
    wave(0, 0);
    c.fillStyle = grad(10, 30, 200, 140, ["#10121b", "#3155e7", "#8ab3ff", "#3155e7", "#10121b"]);
    c.fillRect(4, 40, 220, 120);
    poly([[2, 28], [12, 3], [22, 3], [12, 28]], grad(2, 24, 22, 7, foldColors));
    c = ctx;
    t = 0;
    probe.transferToImageBitmap().close();
  }

  function dots() {
    if (t < 2.97) return;
    c.save();
    c.translate(view.x, view.y);
    c.scale(view.scale / 62, view.scale / 62);
    const active = pose.hover;
    const reveal = q(2.97, .82);
    group(1, () => {
      c.fillStyle = dark ? "#94acff" : "#6682e7";
      for (let a = -12; a <= 12; a++) for (let b = -12; b <= 12; b++) {
        const d = hypot(a, b);
        if (d >= 12) continue;
        const x = a * 22, y = b * 22;
        const ux = x - pose.x, uy = y - pose.y;
        const h = (1 - sat(hypot(ux, uy) / 170)) ** 2 * active;
        c.globalAlpha = reveal * Math.min(1, (.22 + 1.4 * h) * (1 - d / 12));
        c.beginPath();
        c.arc(x - ux * h * .25, y - uy * h * .25, 1 + h, 0, tau);
        c.fill();
      }
    });
    halo(-18, -15, 232, 235, dark ? "59,110,237" : "163,214,255", .26 * active);
    halo(57, 26, 193, 224, dark ? "87,61,190" : "177,154,255", .2 * active);
    c.restore();
  }

  function signal() {
    const startTime = pose.signal;
    const v = q(startTime, 1.64, trailCurve),
      strength = q(startTime - .03, .22) - q(startTime + 1.21, .49);
    if (strength < .0001) return;
    const shift = total * (.65 + v * 1.05);
    for (const j of [1, 7, 12, 17, 23, 29, 35, 41, 47, 53, 59, 65, 71]) {
      const i = Math.round((shift - 1.36 * j) / stride) * stride;
      for (let l = 0; l < 6; l++) {
        group(strength * (6 - l) * .118, () => {
          c.beginPath();
          for (let a = 0; a < 11; a += stride) {
            const p = projected[(i - l * 10 - a + total * 2) % total];
            c.lineTo(p[j * 2], p[j * 2 + 1]);
          }
          c.strokeStyle = l % 2 === 0 ? "#c4f8ff" : "#edfbff";
          c.lineWidth = 1.8 - l * .13;
          c.lineCap = "round";
          c.stroke();
        });
      }
      const p = projected[(i + total) % total],
        x = p[j * 2],
        y = p[j * 2 + 1];
      group(strength, () => {
        halo(x, y, 19, 19, "63,135,255", .62);
        halo(x, y, 8, 8, "192,246,255", .82);
        circ(x, y, 1.75, "white");
      });
    }
  }
  function render(seconds: number, low: boolean) {
    t = seconds;
    dark = document.documentElement.dataset.theme === "dark";
    stride = low ? 2 : 1;
    c.clearRect(0, 0, view.width, view.height);
    const tip = t < 2.47 ? paintLights(logo) : [0, 0];
    if (t >= 2.47) lights = null;
    if (t >= 1.235) wave(tip[0], tip[1]);
    signal();
    c.globalCompositeOperation = "destination-over";
    dots();
    backdrop();
    c.globalCompositeOperation = "source-over";
  }
  return { view, pose, prepare, render };
}
