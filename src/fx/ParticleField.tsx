import { useEffect, useRef } from "react";
import type { FxMode } from "./useFx";

interface Particle {
  x: number; y: number;
  r: number;      // radius px (dots, circles)
  len: number;    // squiggle length px (lines)
  amp: number;    // squiggle wave height px (lines)
  waves: number;  // squiggle wave count (lines)
  ang: number;    // squiggle tilt from vertical, radians (lines)
  vy: number;     // upward speed px/s (negative)
  sway: number;   // side-to-side speed
  phase: number;
  a: number;      // base opacity
}

const CURSOR_RADIUS = 190;   // items this close to the cursor react to it
const MAX_LINKS = 7;         // lines from the cursor (dots, circles)
const PAIR_RADIUS = 125;     // linked dots also join each other if this close
const GLOW_RADIUS = 300;
const BOLT_LINKS = 5;        // lightning bolts from the cursor (lines)
const BOLT_PAIR_RADIUS = 150; // squiggles this close to each other also get a bolt
const BOLT_FLICKER_MS = 90;   // bolts re-roll their shape this often

const cssRgb = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
const cssNum = (name: string, fallback: number) => {
  const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  return Number.isFinite(v) ? v : fallback;
};

/** Small seeded random generator, so a bolt keeps its shape between flickers. */
const rng = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Jagged lightning path from (x1,y1) to (x2,y2) by repeated midpoint displacement. */
const jag = (x1: number, y1: number, x2: number, y2: number, rand: () => number, depth = 4) => {
  let pts: [number, number][] = [[x1, y1], [x2, y2]];
  let disp = Math.hypot(x2 - x1, y2 - y1) * 0.16;
  for (let d = 0; d < depth; d++) {
    const next: [number, number][] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const dx = bx - ax, dy = by - ay;
      const len = Math.hypot(dx, dy) || 1;
      const o = (rand() - 0.5) * 2 * disp;
      next.push(pts[i], [(ax + bx) / 2 - (dy / len) * o, (ay + by) / 2 + (dx / len) * o]);
    }
    next.push(pts[pts.length - 1]);
    pts = next;
    disp *= 0.55;
  }
  return pts;
};

/** How many items for the window area, per style. */
const density = (mode: FxMode, w: number, h: number) => {
  const area = w * h;
  if (mode === "circles") return Math.min(55, Math.round(area / 26000));
  if (mode === "lines") return Math.min(70, Math.round(area / 21000));
  return Math.min(170, Math.round(area / 9000));
};

/**
 * Animated window background behind the panels, in one of three styles:
 * - dots: dots drift up; the cursor links itself to the nearest ones, which join each other
 * - lines: small wiggly lines rise; around the cursor they are joined by larger lightning bolts
 * - circles: hollow rings float up; those near the cursor swell, brighten and link to it
 * All styles share a soft glow under the cursor. Colours come from the theme tokens.
 */
export default function ParticleField({ mode }: { mode: FxMode }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || mode === "off") return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let w = 0, h = 0, raf = 0, last = performance.now();
    let parts: Particle[] = [];
    const target = { x: -9999, y: -9999 };
    const cursor = { x: -9999, y: -9999, on: false };
    let dot = "120,126,150", glow = "255,255,255", glowA = 0.8, dotA = 0.55;

    const readColors = () => {
      dot = cssRgb("--fx-dot", dot);
      glow = cssRgb("--fx-glow", glow);
      glowA = cssNum("--fx-glow-alpha", glowA);
      dotA = cssNum("--fx-dot-alpha", dotA);
    };

    const make = (anywhere: boolean): Particle => {
      const circle = mode === "circles";
      const line = mode === "lines";
      const r = circle ? 6 + Math.random() * 24 : 1.1 + Math.random() * 1.7;
      const len = line ? 18 + Math.random() * 24 : 0;
      return {
        x: Math.random() * w,
        y: anywhere ? Math.random() * h : h + (circle ? r : len) + 12,
        r, len,
        amp: 2.6 + Math.random() * 2.6,
        waves: 2 + Math.floor(Math.random() * 3),
        ang: (Math.random() - 0.5) * 1.1,
        vy: -((circle ? 6 : line ? 8 : 8) + Math.random() * (line ? 16 : 14)),
        sway: 0.4 + Math.random() * 0.8,
        phase: Math.random() * Math.PI * 2,
        a: 0.6 + Math.random() * 0.4,
      };
    };

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const want = density(mode, w, h);
      while (parts.length < want) parts.push(make(true));
      parts.length = Math.min(parts.length, want);
    };

    const onMove = (e: PointerEvent) => {
      target.x = e.clientX;
      target.y = e.clientY;
      if (!cursor.on) { cursor.x = e.clientX; cursor.y = e.clientY; }
      cursor.on = true;
    };
    const onLeave = () => { cursor.on = false; };

    // Lightning: bolts from the cursor to the nearest squiggles, and between close squiggles.
    const strokePath = (pts: [number, number][], width: number, alpha: number, color = dot, blur = 0) => {
      ctx.lineWidth = width;
      ctx.strokeStyle = `rgba(${color},${Math.min(1, alpha).toFixed(3)})`;
      if (blur) {
        ctx.shadowColor = `rgba(${glow},${Math.min(1, alpha + 0.2).toFixed(3)})`;
        ctx.shadowBlur = blur;
      }
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      if (blur) { ctx.shadowBlur = 0; ctx.shadowColor = "transparent"; }
    };
    const bolt = (x1: number, y1: number, x2: number, y2: number, id: number, strength: number, frame: number, big: boolean) => {
      const rand = rng(frame * 7919 + id * 104729);
      const pts = jag(x1, y1, x2, y2, rand, big ? 4 : 3);
      // Bright glow along the edges: a wide pale halo, then the core with a blurred bright shadow.
      strokePath(pts, big ? 8 : 5, strength * 0.32, glow);
      strokePath(pts, big ? 4 : 3, strength * 0.5, glow);
      strokePath(pts, big ? 1.5 : 1, strength * (big ? 0.95 : 0.6), dot, big ? 14 : 8); // core
      if (big && rand() < 0.65) {
        // a short fork off the bolt
        const k = 1 + Math.floor(rand() * (pts.length * 0.6));
        const [bx, by] = pts[Math.min(k, pts.length - 2)];
        const ang = Math.atan2(y2 - y1, x2 - x1) + (rand() < 0.5 ? -1 : 1) * (0.5 + rand() * 0.6);
        const L = Math.hypot(x2 - x1, y2 - y1) * (0.18 + rand() * 0.2);
        strokePath(jag(bx, by, bx + Math.cos(ang) * L, by + Math.sin(ang) * L, rand, 2), 0.9, strength * 0.55, dot, 6);
      }
    };
    const drawLightning = (near: { p: Particle; d: number; f: number }[], t: number) => {
      const frame = Math.floor(t / BOLT_FLICKER_MS);
      near.forEach((n, i) => bolt(cursor.x, cursor.y, n.p.x, n.p.y, i, n.f, frame, true));
      let pairs = 0;
      for (let i = 0; i < near.length && pairs < 4; i++) {
        for (let j = i + 1; j < near.length && pairs < 4; j++) {
          const d = Math.hypot(near[i].p.x - near[j].p.x, near[i].p.y - near[j].p.y);
          if (d > BOLT_PAIR_RADIUS) continue;
          const strength = (1 - d / BOLT_PAIR_RADIUS) * Math.min(near[i].f, near[j].f) * 1.6;
          bolt(near[i].p.x, near[i].p.y, near[j].p.x, near[j].p.y, 100 + i * 10 + j, strength, frame, false);
          pairs++;
        }
      }
    };

    const step = (t: number) => {
      raf = requestAnimationFrame(step);
      if (document.hidden) { last = t; return; }
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      ctx.clearRect(0, 0, w, h);

      // Follow the pointer softly so the glow and lines feel fluid.
      const k = Math.min(1, dt * 14);
      cursor.x += (target.x - cursor.x) * k;
      cursor.y += (target.y - cursor.y) * k;

      if (cursor.on) {
        const g = ctx.createRadialGradient(cursor.x, cursor.y, 0, cursor.x, cursor.y, GLOW_RADIUS);
        // Smooth falloff so the lit area has no visible edge.
        g.addColorStop(0, `rgba(${glow},${glowA})`);
        g.addColorStop(0.45, `rgba(${glow},${(glowA * 0.5).toFixed(3)})`);
        g.addColorStop(1, `rgba(${glow},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(cursor.x - GLOW_RADIUS, cursor.y - GLOW_RADIUS, GLOW_RADIUS * 2, GLOW_RADIUS * 2);
      }

      const sec = t / 1000;
      ctx.lineWidth = 1;
      for (const p of parts) {
        p.y += p.vy * dt;
        p.x += Math.sin(sec * p.sway + p.phase) * 7 * dt;
        if (p.y < -(p.len + p.r * 2 + 12)) Object.assign(p, make(false));
        const twinkle = 0.75 + 0.25 * Math.sin(sec * p.sway * 2 + p.phase);
        const d = cursor.on ? Math.hypot(p.x - cursor.x, p.y - cursor.y) : Infinity;
        const f = d < CURSOR_RADIUS ? 1 - d / CURSOR_RADIUS : 0;

        if (mode === "circles") {
          const alpha = Math.min(1, p.a * dotA * 0.75 * twinkle + f * 0.4);
          ctx.strokeStyle = `rgba(${dot},${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * (1 + f * 0.25), 0, Math.PI * 2);
          ctx.stroke();
        } else if (mode === "lines") {
          // A small wiggly line: a sine wave along the particle's direction, tapered at both ends.
          const alpha = Math.min(1, p.a * dotA * 0.8 * twinkle + f * 0.35);
          const amp = p.amp * (1 + f * 0.8);
          const ph = sec * (2 + p.sway * 2) + p.phase;
          const dx = Math.sin(p.ang), dy = -Math.cos(p.ang);
          const nx = Math.cos(p.ang), ny = Math.sin(p.ang);
          ctx.strokeStyle = `rgba(${dot},${alpha.toFixed(3)})`;
          ctx.beginPath();
          for (let i = 0; i <= 12; i++) {
            const u = i / 12 - 0.5;
            const off = amp * Math.sin(Math.PI * 2 * p.waves * u + ph) * Math.cos(u * Math.PI * 0.9);
            const x = p.x + dx * u * p.len + nx * off;
            const y = p.y + dy * u * p.len + ny * off;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.stroke();
        } else {
          ctx.fillStyle = `rgba(${dot},${(p.a * dotA * twinkle).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (!cursor.on) return;
      const near: { p: Particle; d: number; f: number }[] = [];
      for (const p of parts) {
        const d = Math.hypot(p.x - cursor.x, p.y - cursor.y);
        if (d < CURSOR_RADIUS) near.push({ p, d, f: 1 - d / CURSOR_RADIUS });
      }
      near.sort((a, b) => a.d - b.d);
      near.length = Math.min(near.length, mode === "lines" ? BOLT_LINKS : MAX_LINKS);

      if (mode === "lines") {
        drawLightning(near, t);
        return;
      }

      for (const n of near) {
        ctx.strokeStyle = `rgba(${dot},${Math.min(1, n.f * 0.9).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(cursor.x, cursor.y);
        ctx.lineTo(n.p.x, n.p.y);
        ctx.stroke();
        if (mode === "dots") {
          // brighten the linked dot a little
          ctx.fillStyle = `rgba(${dot},${(n.f * 0.7).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(n.p.x, n.p.y, n.p.r + 0.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (mode !== "dots") return;
      for (let i = 0; i < near.length; i++) {
        for (let j = i + 1; j < near.length; j++) {
          const d = Math.hypot(near[i].p.x - near[j].p.x, near[i].p.y - near[j].p.y);
          if (d > PAIR_RADIUS) continue;
          const a = (1 - d / PAIR_RADIUS) * 0.5 * Math.min(near[i].f, near[j].f) * 1.8;
          ctx.strokeStyle = `rgba(${dot},${Math.min(a, 0.55).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(near[i].p.x, near[i].p.y);
          ctx.lineTo(near[j].p.x, near[j].p.y);
          ctx.stroke();
        }
      }
    };

    readColors();
    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    window.addEventListener("blur", onLeave);
    // Pick up theme changes.
    const mo = new MutationObserver(readColors);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    raf = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("blur", onLeave);
      ctx.clearRect(0, 0, w, h);
    };
  }, [mode]);

  return <canvas ref={ref} className="fx-canvas" aria-hidden="true" />;
}
