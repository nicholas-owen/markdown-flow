import { useEffect, useRef } from "react";

/**
 * Header artwork for the About dialog: brush strokes painted around a central mark, in a
 * cobalt, cyan and yellow poster palette. Every stroke starts as a point, is drawn out into a
 * long tapering sweep of bristles while it turns through 3D space (with perspective, so it
 * passes behind the mark and then across the front), holds for a moment, then wipes away from
 * its start and is painted again elsewhere. Warp lines rush outward and paint flecks drift.
 * `glyph` is the placeholder logo; it can be swapped for a real one later. With reduced
 * motion, or `animate={false}`, it draws one still frame.
 */

const C = {
  navy: "#06123a", deep: "#0a2478", blue: "#1946b8",
  cyan: "#3cc8e6", pale: "#a8eff6", mint: "#7dfcc0",
  yellow: "#f1e24a", cream: "#f8f0b4",
};
const FONT = '"Yu Mincho", "YuMincho", "Hiragino Mincho ProN", "Noto Serif JP", "Noto Serif CJK JP", "MS Mincho", "SimSun", serif';

/** How far the swirl is stretched sideways: the banner is wide, so strokes reach toward its ends. */
const SPREAD_X = 1.85;

/** How thick the lines of the big strokes are (1 = the original thickness). The others are unchanged. */
const BIG_THICKNESS = 1.5;

/** Overall pace. Raise for faster, lower for calmer. */
const SPEED = 2.4;

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
};
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const TAU = Math.PI * 2;
const easeOut = (x: number) => 1 - (1 - x) * (1 - x);
const easeIn = (x: number) => x * x;

// Tiny 3D helpers: 3x3 rotation matrices stored row-major, vectors as [x, y, z].
type V = [number, number, number];
type M = number[];
const rotX = (a: number): M => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)];
const rotY = (a: number): M => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];
const rotZ = (a: number): M => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
const mul = (a: M, b: M): M => {
  const o: M = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]);
  return o;
};
const apply = (m: M, v: V): V => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];

type Kind = "big" | "thin" | "flick";

interface Bristle { off: number; lift: number; tailJitter: number; headFrac: number; width: number; alpha: number; color: string }
interface Stroke {
  kind: Kind;
  r: number;                 // orbit radius
  base: M;                   // orientation of its plane
  ax: number; ay: number; f1: number; f2: number; p1: number; p2: number;  // plane wobble
  start: number;             // angle where the brush lands
  dir: 1 | -1;
  spin: number;              // extra turning of the whole stroke
  span: number;              // longest arc, radians
  grow: number; hold: number; fade: number;   // seconds (virtual) for each phase
  age: number;
  width: number;
  bristles: Bristle[];
}
interface Burst { a: number; r: number; speed: number; len: number; width: number; color: string }
interface Speck { x: number; y: number; r: number; vx: number; vy: number; phase: number; color: string }
interface Chunk { pts: [number, number][]; z: number; width: number; alpha: number; color: string }

export default function AboutArt({ glyph = "流", animate = true }: { glyph?: string; animate?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const wrap = canvas.parentElement as HTMLElement;
    const still = !animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let W = 0, H = 0, dpr = 1, raf = 0, last = performance.now(), t = 0, boost = 1, boostTo = 1;
    let R = 100;
    let bg: HTMLCanvasElement, mark: HTMLCanvasElement;
    let strokes: Stroke[] = [], bursts: Burst[] = [], specks: Speck[] = [];

    const layer = (w: number, h: number) => {
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
      return c;
    };

    /** A fresh stroke: where it lands, how it is tilted, how many bristles, how long it lives. */
    const makeStroke = (kind: Kind, ageFraction: number): Stroke => {
      const big = kind === "big", thin = kind === "thin";
      const r = R * (big ? rand(0.7, 1.45) : thin ? rand(0.6, 1.2) : rand(0.6, 1.7));
      const thick = r * (big ? rand(0.3, 0.46) : thin ? 0.14 : 0.02);
      const n: number = big ? 20 : thin ? 7 : 1;
      const palette = big ? [C.cyan, C.pale, C.mint, C.cyan] : thin ? [C.yellow, C.cream, C.yellow] : [pick([C.pale, C.pale, C.mint, C.yellow])];
      const bristles: Bristle[] = Array.from({ length: n }, (_, j) => {
        const k = n === 1 ? 0.5 : j / (n - 1);
        return {
          off: (k - 0.5) * thick + rand(-0.03, 0.03) * thick,
          lift: rand(-0.04, 0.04) * R,
          tailJitter: rand(0, big ? 0.22 : 0.08),
          headFrac: rand(0.72, 1),
          width: big ? rand(1.4, 3.8) : thin ? rand(1, 2.4) : rand(0.8, 2.2),
          alpha: rand(0.45, 1),
          color: palette[Math.min(palette.length - 1, Math.floor((k * 0.5 + Math.random() * 0.5) * palette.length))],
        };
      });
      const grow = big ? rand(2.2, 3.6) : thin ? rand(1.4, 2.4) : rand(0.5, 1.1);
      const hold = big ? rand(1.2, 2.6) : thin ? rand(0.8, 1.6) : rand(0.1, 0.5);
      const fade = big ? rand(1.4, 2.4) : thin ? rand(1, 1.6) : rand(0.4, 0.9);
      const s: Stroke = {
        kind, r,
        base: mul(rotZ(rand(0, TAU)), mul(rotY(rand(-1.5, 1.5)), rotX(rand(-1.5, 1.5)))),
        ax: rand(0.1, 0.5), ay: rand(0.1, 0.5), f1: rand(0.3, 0.9), f2: rand(0.3, 0.9), p1: rand(0, TAU), p2: rand(0, TAU),
        start: rand(0, TAU), dir: Math.random() < 0.7 ? 1 : -1,
        spin: rand(0.3, 1.2) * (Math.random() < 0.6 ? 1 : -1),
        span: big ? rand(3.6, 5.6) : thin ? rand(3, 5) : rand(0.7, 1.7),
        grow, hold, fade,
        age: ageFraction * (grow + hold + fade),
        width: big ? 1 : thin ? 1 : 1.2,
        bristles,
      };
      return s;
    };

    const build = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = wrap.clientWidth || 520;
      H = wrap.clientHeight || 200;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      R = Math.min(H * 0.5, W * 0.3);

      // Background: cobalt wash, soft light behind the mark, mottled speckle, dark vignette.
      bg = layer(W * dpr, H * dpr);
      const b = bg.getContext("2d")!;
      b.scale(dpr, dpr);
      const lg = b.createLinearGradient(0, 0, W, H);
      lg.addColorStop(0, C.navy); lg.addColorStop(0.5, C.deep); lg.addColorStop(1, "#071a5a");
      b.fillStyle = lg; b.fillRect(0, 0, W, H);
      const rg = b.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.45);
      rg.addColorStop(0, rgba(C.blue, 0.75)); rg.addColorStop(1, rgba(C.blue, 0));
      b.fillStyle = rg; b.fillRect(0, 0, W, H);
      for (let i = 0; i < 38; i++) {
        b.strokeStyle = rgba(i % 3 ? C.cyan : C.blue, rand(0.03, 0.08));
        b.lineWidth = rand(6, 22);
        const x = rand(-40, W), y = rand(0, H);
        b.beginPath(); b.moveTo(x, y); b.lineTo(x + rand(80, 200), y - rand(30, 90)); b.stroke();
      }
      for (let i = 0, n = (W * H) / 70; i < n; i++) {
        b.fillStyle = Math.random() < 0.55 ? rgba(C.navy, rand(0.15, 0.45)) : rgba(C.pale, rand(0.04, 0.2));
        const s = rand(0.4, 1.6);
        b.fillRect(Math.random() * W, Math.random() * H, s, s);
      }
      const vg = b.createRadialGradient(W / 2, H / 2, H * 0.5, W / 2, H / 2, W * 0.62);
      vg.addColorStop(0, "rgba(2,8,30,0)"); vg.addColorStop(1, "rgba(2,8,30,0.7)");
      b.fillStyle = vg; b.fillRect(0, 0, W, H);

      // The mark: cream character, cyan bloom, dry-brush grain scratched into it.
      const fs = H * 0.552; // character size: 20% larger than the original 0.46
      const ms = fs * 2;
      mark = layer(ms * dpr, ms * dpr);
      const m = mark.getContext("2d")!;
      m.scale(dpr, dpr);
      m.font = `900 ${fs}px ${FONT}`;
      m.textAlign = "center"; m.textBaseline = "middle";
      m.shadowColor = rgba(C.cyan, 0.9); m.shadowBlur = fs * 0.22;
      m.fillStyle = C.cream; m.strokeStyle = C.cream; m.lineWidth = fs * 0.02;
      m.fillText(glyph, ms / 2, ms / 2); m.strokeText(glyph, ms / 2, ms / 2);
      m.shadowBlur = 0;
      m.globalCompositeOperation = "destination-out";
      for (let i = 0, n = (fs * fs) / 55; i < n; i++) {
        m.fillStyle = `rgba(0,0,0,${rand(0.3, 0.8).toFixed(2)})`;
        const s = rand(0.5, 1.6);
        m.fillRect(ms / 2 + rand(-fs * 0.55, fs * 0.55), ms / 2 + rand(-fs * 0.55, fs * 0.55), s, s * rand(1, 2.6));
      }

      // Strokes begin at random points in their life, so the picture is always mid-painting.
      strokes = [
        ...Array.from({ length: 7 }, () => makeStroke("big", Math.random())),
        ...Array.from({ length: 5 }, () => makeStroke("thin", Math.random())),
        ...Array.from({ length: 70 }, () => makeStroke("flick", Math.random())),
      ];
      bursts = Array.from({ length: 56 }, () => ({
        a: rand(0, TAU), r: R * rand(0.35, 1.9), speed: rand(70, 200), len: rand(12, 46),
        width: rand(0.6, 1.8), color: Math.random() < 0.2 ? C.yellow : Math.random() < 0.35 ? C.mint : C.pale,
      }));
      specks = Array.from({ length: 50 }, () => ({
        x: rand(0, W), y: rand(0, H), r: rand(0.5, 2), vx: rand(-14, 14), vy: rand(-22, -5),
        phase: rand(0, TAU), color: Math.random() < 0.25 ? C.yellow : C.pale,
      }));
    };

    const draw = (dt: number) => {
      t += dt * SPEED;
      boost += (boostTo - boost) * Math.min(1, dt * 4);
      const step = dt * SPEED * boost;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(bg, 0, 0, W, H);
      const cx = W / 2, cy = H / 2;

      // bloom behind the mark
      ctx.globalCompositeOperation = "lighter";
      const pulse = 0.8 + 0.2 * Math.sin(t * 1.3);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, H * 0.55);
      g.addColorStop(0, rgba(C.cyan, 0.32 * pulse)); g.addColorStop(1, rgba(C.cyan, 0));
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = "source-over";

      // Warp lines: from the centre outward, fading in, then out.
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const p of bursts) {
        p.r += p.speed * step;
        if (p.r > R * 2) { p.r = R * rand(0.3, 0.55); p.a = rand(0, TAU); }
        const f = clamp((p.r - R * 0.3) / (R * 0.35)) * clamp(1 - (p.r - R * 1.3) / (R * 0.7));
        if (f <= 0) continue;
        const ca = Math.cos(p.a), sa = Math.sin(p.a);
        ctx.strokeStyle = rgba(p.color, 0.7 * f);
        ctx.lineWidth = p.width;
        ctx.beginPath();
        ctx.moveTo(cx + ca * p.r * 1.35, cy + sa * p.r * 0.9);
        ctx.lineTo(cx + ca * (p.r + p.len) * 1.35, cy + sa * (p.r + p.len) * 0.9);
        ctx.stroke();
      }

      // Brush strokes. The whole swirl turns as one shell (slow precession plus steady yaw);
      // each stroke then lives its own life: a point, drawn out, held, wiped, repainted.
      const shell = mul(rotZ(t * 0.35), mul(rotX(0.5 + 0.7 * Math.sin(t * 0.6)), rotY(t * 0.5)));
      const F = R * 3.4;                                   // camera distance
      const back: Chunk[] = [], front: Chunk[] = [];

      for (let si = 0; si < strokes.length; si++) {
        let s = strokes[si];
        s.age += step;
        s.start += s.spin * step * 0.6;
        if (s.age >= s.grow + s.hold + s.fade) { s = strokes[si] = makeStroke(s.kind, 0); }

        // how much of the arc is painted right now: from `tail` to `head`, in radians
        const a = s.age;
        const head = a < s.grow ? easeOut(a / s.grow) * s.span : s.span;
        const tail = a > s.grow + s.hold ? easeIn((a - s.grow - s.hold) / s.fade) * s.span : 0;
        const plane = mul(rotX(s.ax * Math.sin(s.f1 * t + s.p1)), mul(rotY(s.ay * Math.cos(s.f2 * t + s.p2)), s.base));
        const M3 = mul(shell, plane);

        for (const br of s.bristles) {
          const p0 = tail + br.tailJitter * (1 - tail / s.span);          // ragged start
          const p1 = tail + (head - tail) * br.headFrac;                  // ragged tip
          const project = (phi: number): [number, number, number, number] => {
            const th = s.start + s.dir * phi;
            const v = apply(M3, [(s.r + br.off) * Math.cos(th), (s.r + br.off) * Math.sin(th), br.lift]);
            const sc = F / (F - v[2]);
            return [cx + v[0] * sc * SPREAD_X, cy + v[1] * sc * 0.95, v[2], sc];
          };
          if (p1 - p0 < 0.04) {
            // Just landed: a single dab of paint.
            if (head < 0.35 && tail === 0) {
              const [x, y, z, sc] = project(0);
              (z >= 0 ? front : back).push({ pts: [[x, y], [x + 0.01, y]], z, width: br.width * (s.kind === "big" ? BIG_THICKNESS : 1) * 2.2 * sc, alpha: br.alpha, color: br.color });
            }
            continue;
          }
          // Walk the arc from where it landed to the tip, cutting it into three chunks that
          // get thinner and drier toward the tip, like a stroke being dragged and lifted.
          const N = Math.max(6, Math.ceil((p1 - p0) / 0.1));
          const pts: [number, number, number, number][] = [];
          for (let i = 0; i <= N; i++) pts.push(project(p0 + ((p1 - p0) * i) / N));
          const CH = 3;
          for (let c = 0; c < CH; c++) {
            const i0 = Math.floor((c * N) / CH), i1 = Math.floor(((c + 1) * N) / CH);
            const slice = pts.slice(i0, i1 + 1);
            if (slice.length < 2) continue;
            const mid = slice[Math.floor(slice.length / 2)];
            const taper = [1, 0.62, 0.3][c];
            const chunk: Chunk = {
              pts: slice.map((q) => [q[0], q[1]] as [number, number]),
              z: mid[2],
              width: br.width * taper * (s.kind === "big" ? 1.15 * BIG_THICKNESS : 1) * mid[3],
              alpha: br.alpha * [1, 0.85, 0.6][c] * clamp(0.25 + 0.75 * ((mid[2] + R * 1.4) / (R * 2.8))) * (mid[2] >= 0 ? 0.88 : 0.75),
              color: br.color,
            };
            (mid[2] >= 0 ? front : back).push(chunk);
          }
        }
      }

      const paint = (chunks: Chunk[]) => {
        for (const ch of chunks) {
          ctx.strokeStyle = rgba(ch.color, ch.alpha);
          ctx.lineWidth = Math.max(0.5, ch.width);
          ctx.beginPath();
          ctx.moveTo(ch.pts[0][0], ch.pts[0][1]);
          for (let i = 1; i < ch.pts.length; i++) ctx.lineTo(ch.pts[i][0], ch.pts[i][1]);
          ctx.stroke();
        }
      };
      paint(back);                                          // behind the mark

      // specks
      for (const p of specks) {
        p.x += p.vx * step; p.y += p.vy * step;
        if (p.y < -4) { p.y = H + 4; p.x = rand(0, W); }
        if (p.x < -4) p.x = W + 4; else if (p.x > W + 4) p.x = -4;
        ctx.fillStyle = rgba(p.color, 0.35 + 0.35 * Math.sin(t * 2 + p.phase));
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
      }

      // the mark, breathing slightly
      const sc = 1 + 0.02 * Math.sin(t * 1.3);
      const ms = mark.width / dpr;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(sc, sc);
      ctx.drawImage(mark, -ms / 2, -ms / 2, ms, ms);
      ctx.restore();

      paint(front);                                         // across the front of the mark
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden) { last = now; return; }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      draw(dt);
    };

    const start = () => {
      build();
      if (still) draw(0);
      else { last = performance.now(); raf = requestAnimationFrame(frame); }
    };
    start();

    let resizeTimer = 0;
    const ro = new ResizeObserver(() => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => { cancelAnimationFrame(raf); start(); }, 120);
    });
    ro.observe(wrap);
    const faster = () => { boostTo = 2; };
    const normal = () => { boostTo = 1; };
    wrap.addEventListener("pointerenter", faster);
    wrap.addEventListener("pointerleave", normal);

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(resizeTimer);
      ro.disconnect();
      wrap.removeEventListener("pointerenter", faster);
      wrap.removeEventListener("pointerleave", normal);
    };
  }, [glyph, animate]);

  return (
    <div className="about-art" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}
