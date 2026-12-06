import { useEffect, useRef } from "react";

/** A thin line of paint that creeps down from the edge of a brush stroke. */
interface Drip {
  x: number;
  y0: number;      // where it starts, on the stroke's lower edge
  len: number;     // current length
  max: number;     // length at which it stops
  speed: number;   // px per second at the start; it slows as it dries
  w: number;       // width at the top
  phase: number;
  age: number;     // seconds since it stopped growing (0 while moving)
  fade: number;    // seconds a finished drip lingers before fading away
}

const GLYPH = "流"; // "flow" (nagare / ryū)
const FONT_STACK =
  '"Yu Mincho", "YuMincho", "Hiragino Mincho ProN", "Noto Serif JP", "Noto Serif CJK JP", "MS Mincho", "SimSun", serif';
const MAX_DRIPS = 60;

const cssRgb = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
const cssNum = (name: string, fallback: number) => {
  const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  return Number.isFinite(v) ? v : fallback;
};

/**
 * Sumi-e background: a pale paper field with the brush character 流 ("flow") in soft ink,
 * whose lower edges slowly shed thin drips of paint that creep downward, slow, and fade.
 * Moving the cursor near the lettering coaxes new drips from the nearest edge.
 * Colours come from --fx-paper, --fx-ink and --fx-ink-alpha, so it follows the theme.
 */
export default function SumiField({ enabled }: { enabled: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !enabled) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let w = 0, h = 0, dpr = 1, raf = 0, last = performance.now();
    let paper: HTMLCanvasElement | null = null;
    let glyph: HTMLCanvasElement | null = null;
    let edges: [number, number][] = [];
    let drips: Drip[] = [];
    let spawnClock = 0, cursorClock = 0;
    const cursor = { x: -9999, y: -9999, on: false };
    let paperRgb = "246,245,242", ink = "30,30,38", inkA = 0.16;
    let resizeTimer = 0;

    const readColors = () => {
      paperRgb = cssRgb("--fx-paper", paperRgb);
      ink = cssRgb("--fx-ink", ink);
      inkA = cssNum("--fx-ink-alpha", inkA);
    };

    const layer = (W: number, H: number) => {
      const c = document.createElement("canvas");
      c.width = W; c.height = H;
      return c;
    };

    /** Pre-render the paper and the lettering; only drips move per frame. */
    const build = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = window.innerWidth;
      h = window.innerHeight;
      const W = Math.round(w * dpr), H = Math.round(h * dpr);
      canvas.width = W; canvas.height = H;

      // Paper: flat colour, faint grain, soft vignette.
      paper = layer(W, H);
      const pc = paper.getContext("2d")!;
      pc.fillStyle = `rgb(${paperRgb})`;
      pc.fillRect(0, 0, W, H);
      for (let i = 0, n = (w * h) / 45; i < n; i++) {
        pc.fillStyle = `rgba(${ink},${(0.015 + Math.random() * 0.03).toFixed(3)})`;
        const s = (0.5 + Math.random() * 1.1) * dpr;
        pc.fillRect(Math.random() * W, Math.random() * H, s, s);
      }
      pc.lineWidth = dpr * 0.6;
      for (let i = 0; i < 70; i++) {
        pc.strokeStyle = `rgba(${ink},${(0.012 + Math.random() * 0.018).toFixed(3)})`;
        const x = Math.random() * W, y = Math.random() * H, a = Math.random() * Math.PI;
        const L = (14 + Math.random() * 40) * dpr;
        pc.beginPath();
        pc.moveTo(x, y);
        pc.quadraticCurveTo(x + Math.cos(a) * L * 0.5, y + Math.sin(a) * L * 0.5 + 3 * dpr, x + Math.cos(a) * L, y + Math.sin(a) * L);
        pc.stroke();
      }
      const vg = pc.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
      vg.addColorStop(0, `rgba(${ink},0)`);
      vg.addColorStop(1, `rgba(${ink},0.05)`);
      pc.fillStyle = vg;
      pc.fillRect(0, 0, W, H);

      // The character, drawn solid; its opacity is applied when composited.
      glyph = layer(W, H);
      const gc = glyph.getContext("2d")!;
      const fs = Math.min(h * 0.92, w * 0.5) * dpr;
      gc.font = `900 ${fs}px ${FONT_STACK}`;
      gc.textAlign = "center";
      gc.textBaseline = "middle";
      gc.fillStyle = `rgb(${ink})`;
      gc.strokeStyle = `rgb(${ink})`;
      gc.lineJoin = "round";
      gc.lineWidth = fs * 0.034; // thickens the strokes for a bolder, brushier weight
      const cx = w * 0.32 * dpr, cy = h * 0.54 * dpr;
      gc.shadowColor = `rgba(${ink},0.9)`;
      gc.shadowBlur = fs * 0.016;          // slight bleed into the paper
      gc.fillText(GLYPH, cx, cy);
      gc.strokeText(GLYPH, cx, cy);
      gc.shadowBlur = 0;
      // Dry-brush grain: scratch tiny gaps into the ink.
      gc.globalCompositeOperation = "destination-out";
      for (let i = 0, n = (fs * fs) / 90; i < n; i++) {
        gc.fillStyle = `rgba(0,0,0,${(0.25 + Math.random() * 0.5).toFixed(2)})`;
        const s = (0.5 + Math.random() * 1.6) * dpr;
        gc.fillRect(cx + (Math.random() - 0.5) * fs * 1.1, cy + (Math.random() - 0.5) * fs * 1.1, s, s * (1 + Math.random() * 2));
      }
      gc.globalCompositeOperation = "source-over";

      // Find the lower edge of the ink: pixels with ink above and paper below.
      edges = [];
      const data = gc.getImageData(0, 0, W, H).data;
      const step = Math.max(2, Math.round(3 * dpr));
      for (let x = 0; x < W; x += step) {
        for (let y = 0; y < H - 2; y++) {
          const a = data[(y * W + x) * 4 + 3];
          const b = data[((y + 1) * W + x) * 4 + 3];
          if (a > 150 && b <= 150) edges.push([x / dpr, (y + 1) / dpr]);
        }
      }
      drips = [];
    };

    const spawn = (e: [number, number]) => {
      if (drips.length >= MAX_DRIPS) return;
      drips.push({
        x: e[0] + (Math.random() - 0.5) * 1.5,
        y0: e[1] - 1,
        len: 0,
        max: 40 + Math.random() * 210,
        speed: 8 + Math.random() * 14,
        w: 3 + Math.random() * 5,
        phase: Math.random() * 6.28,
        age: 0,
        fade: 9 + Math.random() * 10,
      });
    };

    const onMove = (e: PointerEvent) => { cursor.x = e.clientX; cursor.y = e.clientY; cursor.on = true; };
    const onLeave = () => { cursor.on = false; };

    const step = (t: number) => {
      raf = requestAnimationFrame(step);
      if (document.hidden || !paper || !glyph) { last = t; return; }
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(paper, 0, 0);
      ctx.globalAlpha = inkA;
      ctx.drawImage(glyph, 0, 0);
      ctx.globalAlpha = 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // New drips: now and then from anywhere on the lower edge, and near the cursor.
      spawnClock += dt;
      if (spawnClock > 0.55 && edges.length) {
        spawnClock = 0;
        spawn(edges[Math.floor(Math.random() * edges.length)]);
      }
      cursorClock += dt;
      if (cursor.on && cursorClock > 0.22 && edges.length) {
        cursorClock = 0;
        let best: [number, number] | null = null, bd = 110;
        for (let i = 0; i < 120; i++) {
          const e = edges[Math.floor(Math.random() * edges.length)];
          const d = Math.hypot(e[0] - cursor.x, e[1] - cursor.y);
          if (d < bd) { bd = d; best = e; }
        }
        if (best) spawn(best);
      }

      const dripA = Math.min(1, inkA * 1.08); // wet paint, barely darker than the lettering
      for (let i = drips.length - 1; i >= 0; i--) {
        const d = drips[i];
        if (d.len < d.max) {
          // Slows as it dries.
          d.len += d.speed * (0.2 + 0.8 * (1 - d.len / d.max)) * dt;
        } else {
          d.age += dt;
          if (d.age > d.fade) { drips.splice(i, 1); continue; }
        }
        const life = d.len < d.max ? 1 : 1 - d.age / d.fade;
        const a = dripA * life;
        const x = d.x + Math.sin(d.len * 0.05 + d.phase) * 0.6;
        const y1 = d.y0 + d.len;
        ctx.fillStyle = `rgba(${ink},${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(x - d.w / 2, d.y0);
        ctx.lineTo(x + d.w / 2, d.y0);
        ctx.lineTo(x + d.w * 0.22, y1);
        ctx.lineTo(x - d.w * 0.22, y1);
        ctx.closePath();
        ctx.fill();
        // bead of paint at the tip
        ctx.beginPath();
        ctx.arc(x, y1, d.w * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const rebuild = () => { readColors(); build(); };
    const onResize = () => { window.clearTimeout(resizeTimer); resizeTimer = window.setTimeout(rebuild, 150); };

    rebuild();
    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    window.addEventListener("blur", onLeave);
    const mo = new MutationObserver(rebuild);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    raf = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(resizeTimer);
      mo.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("blur", onLeave);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [enabled]);

  return <canvas ref={ref} className="fx-canvas" aria-hidden="true" />;
}
