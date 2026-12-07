import { useEffect, useRef } from "react";
import { createWorld, resizeWorld, RING_LIFE, Target, update, World } from "./blaster";

/** The bare window background. Only here is the ship in view, so only here does it replace the pointer. */
const BARE = "html, body, #root, .shell, .titlebar, .tabs, .toolbar, .search-wrap, .panels, .rail-col, .status";

/**
 * The Blaster background: the pointer is a small ship that shoots any dot it gets close to.
 * Like the other backgrounds it sits behind the panels.
 */
export default function BlasterField({ enabled }: { enabled: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !enabled) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const root = document.documentElement;
    let raf = 0, last = performance.now();
    let world: World | null = null;
    const pointer = { x: 0, y: 0, on: false };
    const ship = { x: 0, y: 0, angle: -Math.PI / 2, thrust: 0 };
    let dot = "120,126,150", dotA = 0.7, accent = "#4f46e5";

    const readColors = () => {
      const css = getComputedStyle(root);
      dot = css.getPropertyValue("--fx-dot").trim() || dot;
      dotA = parseFloat(css.getPropertyValue("--fx-dot-alpha")) || dotA;
      accent = css.getPropertyValue("--accent").trim() || accent;
    };

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = window.innerWidth, h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (world) resizeWorld(world, w, h);
      else world = createWorld(w, h);
    };

    const onMove = (e: PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      root.classList.toggle("ship-cursor", e.target instanceof Element && e.target.matches(BARE));
      if (!pointer.on) { ship.x = e.clientX; ship.y = e.clientY; }
      pointer.on = true;
    };
    const onLeave = () => {
      pointer.on = false;
      root.classList.remove("ship-cursor");
    };

    const circle = (x: number, y: number, r: number) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };

    /** A rock is only its jagged outline. */
    const outline = ({ x, y, r, corners = [], angle = 0 }: Target) => {
      ctx.beginPath();
      corners.forEach((out, i) => {
        const a = angle + (i / corners.length) * Math.PI * 2;
        const px = x + Math.cos(a) * r * out, py = y + Math.sin(a) * r * out;
        if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      });
      ctx.closePath();
      ctx.stroke();
    };

    const drawShip = () => {
      ctx.save();
      ctx.translate(ship.x, ship.y);
      ctx.rotate(ship.angle);
      if (ship.thrust > 0.15) {
        ctx.fillStyle = "#f59e0b";
        ctx.globalAlpha = Math.min(1, ship.thrust);
        ctx.beginPath();
        ctx.moveTo(-6, -3);
        ctx.lineTo(-9 - ship.thrust * 7 - Math.random() * 3, 0);
        ctx.lineTo(-6, 3);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      // A swept-wing dart, nose to the right.
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(1, 3.5);
      ctx.lineTo(-8, 9);
      ctx.lineTo(-5, 2.5);
      ctx.lineTo(-5, -2.5);
      ctx.lineTo(-8, -9);
      ctx.lineTo(1, -3.5);
      ctx.closePath();
      ctx.fillStyle = accent;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = `rgba(${dot},0.9)`;
      ctx.stroke();
      ctx.restore();
    };

    const step = (t: number) => {
      raf = requestAnimationFrame(step);
      if (!world || document.hidden) { last = t; return; }
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;

      // The ship follows the pointer closely.
      const k = Math.min(1, dt * 18);
      const mx = (pointer.x - ship.x) * k;
      const my = (pointer.y - ship.y) * k;
      ship.x += mx;
      ship.y += my;

      const locked = update(world, pointer.on ? ship : null, dt);

      // Face the target while firing, otherwise the way it is flying.
      const speed = Math.hypot(mx, my) / (dt || 1);
      ship.thrust += (Math.min(1, speed / 500) - ship.thrust) * Math.min(1, dt * 10);
      let want: number | null = null;
      if (locked) want = Math.atan2(locked.y - ship.y, locked.x - ship.x);
      else if (speed > 40) want = Math.atan2(my, mx);
      if (want !== null) {
        const turn = Math.atan2(Math.sin(want - ship.angle), Math.cos(want - ship.angle));
        ship.angle += turn * Math.min(1, dt * (locked ? 30 : 12));
      }

      ctx.clearRect(0, 0, world.w, world.h);

      // A hit one lights up.
      ctx.lineWidth = 1.5;
      ctx.lineJoin = "round";
      for (const target of world.targets) {
        const colour = target.flash > 0 ? accent : `rgba(${dot},${(dotA * 0.8).toFixed(3)})`;
        ctx.fillStyle = colour;
        ctx.strokeStyle = colour;
        if (target.corners) outline(target);
        else circle(target.x, target.y, target.r);
      }
      ctx.fillStyle = accent;
      for (const s of world.shots) circle(s.x, s.y, 2);
      for (const p of world.sparks) {
        ctx.globalAlpha = p.life / p.max;
        circle(p.x, p.y, p.r);
      }
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      for (const ring of world.rings) {
        ctx.globalAlpha = ring.life / RING_LIFE;
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      if (pointer.on) drawShip();
    };

    readColors();
    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onMove, { passive: true });
    root.addEventListener("pointerleave", onLeave);
    window.addEventListener("blur", onLeave);
    const mo = new MutationObserver(readColors);
    mo.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    raf = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("blur", onLeave);
      root.classList.remove("ship-cursor");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [enabled]);

  return <canvas ref={ref} className="fx-canvas" aria-hidden="true" />;
}
