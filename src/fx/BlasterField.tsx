import { useEffect, useRef, type MutableRefObject } from "react";
import { BARRIER_RADIUS, createWorld, GIANT_HITS, resizeWorld, RING_LIFE, setGame, SHIELDS, stock, Target, Ufo, update, World } from "./blaster";
import { NAME_LENGTH, Over, pressKey } from "./gameOver";
import type { PlayKeys } from "./usePlay";
import { Entry, KEEP, loadScores, NO_NAME, placeFor, recordScore, withScore } from "./scores";

/** The bare window background. Only here is the ship in view, so only here does it replace the pointer. */
const BARE = "html, body, #root, .shell, .titlebar, .tabs, .toolbar, .search-wrap, .panels, .rail-col, .status";

/**
 * The Blaster background: the pointer is a small ship that shoots any dot it gets close to.
 * Like the other backgrounds it sits behind the panels.
 */
export default function BlasterField({ enabled, game = false, keys }: {
  enabled: boolean;
  game?: boolean;
  /** Where to take keys from while a game is over. */
  keys?: MutableRefObject<PlayKeys | null>;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  // Read each frame, so starting a game does not rebuild the field or lose the ship.
  const gameRef = useRef(game);
  gameRef.current = game;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !enabled) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const root = document.documentElement;
    let raf = 0, last = performance.now();
    let world: World | null = null;
    let best = loadScores();
    // The game over screen, once the shields are gone.
    let over: Over | null = null;
    let overAt = 0;
    let saved = false;
    // A game's score goes in the table once: when initials are given, or when it is left.
    const endGame = () => {
      if (!world?.game || saved) return;
      saved = true;
      recordScore(world.score, over?.name);
      best = loadScores();
    };
    const newGame = (game: boolean) => {
      if (!world) return;
      endGame();
      best = loadScores();
      over = null;
      saved = false;
      root.classList.remove("game-over");
      setGame(world, game);
      stock(world);
    };
    const onKey: PlayKeys = (e) => {
      if (!over || !world || e.ctrlKey || e.metaKey || e.altKey) return false;
      const next = pressKey(over, e.key);
      over = next.over;
      if (next.act === "save") endGame();
      // A short pause first, so a key already on its way down does not skip the screen.
      else if (next.act === "restart" && performance.now() - overAt > 600) newGame(true);
      return next.used;
    };
    const pointer = { x: 0, y: 0, on: false };
    const ship = { x: 0, y: 0, angle: -Math.PI / 2, thrust: 0 };
    let dot = "120,126,150", dotA = 0.7, accent = "#4f46e5", paper = "#ffffff";

    const readColors = () => {
      const css = getComputedStyle(root);
      dot = css.getPropertyValue("--fx-dot").trim() || dot;
      dotA = parseFloat(css.getPropertyValue("--fx-dot-alpha")) || dotA;
      accent = css.getPropertyValue("--accent").trim() || accent;
      paper = css.getPropertyValue("--surface").trim() || paper;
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
    const outline = ({ x, y, r, corners = [], angle = 0, size, hp }: Target) => {
      ctx.beginPath();
      corners.forEach((out, i) => {
        const a = angle + (i / corners.length) * Math.PI * 2;
        const px = x + Math.cos(a) * r * out, py = y + Math.sin(a) * r * out;
        if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      });
      ctx.closePath();
      ctx.stroke();
      if (size !== "giant") return;
      // Cracks spread from the middle of a giant as it takes damage.
      const cracks = Math.floor((1 - hp / GIANT_HITS) * 7);
      for (let i = 0; i < cracks; i++) {
        const a = angle + i * 2.4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(a) * r * 0.35, y + Math.sin(a) * r * 0.35);
        ctx.lineTo(x + Math.cos(a + 0.35) * r * 0.7, y + Math.sin(a + 0.35) * r * 0.7);
        ctx.stroke();
      }
    };

    const oval = (x: number, y: number, rx: number, ry: number, from = 0, to = Math.PI * 2) => {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, from, to);
    };
    const drawUfo = ({ x, y, r, flash, age }: Ufo) => {
      ctx.lineWidth = 1.5;
      // All in the theme's purple; a hit turns it white for a moment.
      const edge = flash > 0 ? "#ffffff" : accent;
      ctx.strokeStyle = edge;
      // Glass dome, then the disc under it with three lights that take turns.
      ctx.fillStyle = edge;
      ctx.globalAlpha = 0.4;
      oval(x, y - r * 0.15, r * 0.5, r * 0.55, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
      oval(x, y + r * 0.1, r, r * 0.36);
      ctx.globalAlpha = 0.85;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
      const lit = Math.floor(age * 6) % 3;
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i === lit ? "#ffffff" : "#3b2f80";
        circle(x + (i - 1) * r * 0.5, y + r * 0.12, 1.8);
      }
    };

    /** The five best, with the game in progress shown where it would come. */
    const drawBest = (score: number, right: number, top: number) => {
      const mine = placeFor(best, score);
      const table = withScore(best, { name: "", score });
      ctx.textAlign = "right";
      ctx.font = "600 12px 'JetBrains Mono Variable', monospace";
      ctx.fillStyle = `rgba(${dot},0.9)`;
      ctx.fillText("HIGH SCORES", right, top);
      ctx.font = "500 14px 'JetBrains Mono Variable', monospace";
      for (let i = 0; i < KEEP; i++) {
        ctx.fillStyle = i === mine ? accent : `rgba(${dot},0.75)`;
        ctx.fillText(row(i, table[i]), right, top + 22 + i * 19);
      }
    };

    const row = (i: number, e?: Entry, name = e?.name ?? "") =>
      `${i + 1}. ${name.padEnd(NAME_LENGTH)} ${String(e?.score ?? NO_NAME).padStart(6)}`;

    /** Five wide, shallow blocks: purple, then amber and red as they run out. */
    const drawShields = (left: number, top: number, shields: number) => {
      const width = 40, height = 7, gap = 6;
      const x = left - (SHIELDS * width + (SHIELDS - 1) * gap) / 2;
      const colour = shields <= 1 ? "#ef4444" : shields <= 2 ? "#f59e0b" : accent;
      ctx.lineWidth = 1;
      for (let i = 0; i < SHIELDS; i++) {
        ctx.beginPath();
        ctx.rect(x + i * (width + gap), top, width, height);
        if (i < shields) { ctx.fillStyle = colour; ctx.fill(); }
        else { ctx.strokeStyle = `rgba(${dot},0.5)`; ctx.stroke(); }
      }
    };

    /** Game over, in the middle of the window, with this score's place in the table. */
    const drawOver = (score: number, w: number, h: number, t: number) => {
      const cx = w / 2, top = Math.max(120, h / 2 - 150);
      const mine = placeFor(best, score);
      // Until saved, show the table as it will be; afterwards it is already in there.
      const table = saved ? best : withScore(best, { name: over!.name, score });
      const shown = saved ? best.findIndex((e) => e.score === score && e.name === (over!.name || NO_NAME)) : mine;
      const line = (text: string, y: number, size: number, colour: string, weight = 600) => {
        ctx.font = `${weight} ${size}px 'JetBrains Mono Variable', monospace`;
        ctx.fillStyle = colour;
        ctx.fillText(text, cx, y);
      };
      // A solid card behind, so the faded page does not run through the words.
      ctx.beginPath();
      ctx.rect(cx - 200, top - 54, 400, 350);
      ctx.fillStyle = paper;
      ctx.globalAlpha = 0.92;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.textAlign = "center";
      line("GAME OVER", top, 40, accent, 700);
      line(`YOU SCORED ${score}`, top + 36, 18, `rgba(${dot},0.95)`);
      const blink = Math.floor(t / 400) % 2 === 0;
      for (let i = 0; i < KEEP; i++) {
        let name = table[i]?.name ?? "";
        // The initials being typed, with a flashing space for the next.
        if (i === shown && over!.entering) name = (over!.name + (blink ? "_" : " ") + "___").slice(0, NAME_LENGTH);
        line(row(i, table[i], name), top + 80 + i * 24, 17, i === shown ? accent : `rgba(${dot},0.75)`, 500);
      }
      if (over!.entering) line("TYPE YOUR INITIALS, THEN ENTER", top + 222, 13, accent);
      line("PRESS SPACE TO PLAY AGAIN", top + 254, 18, `rgba(${dot},0.95)`);
      line("Esc to leave", top + 278, 12, `rgba(${dot},0.7)`, 500);
    };

    /** A pulsing ring of light round the ship; it blinks fast when about to run out. */
    const drawBarrier = (left: number, t: number) => {
      if (left < 2.5 && Math.floor(t / 90) % 2) return;
      const pulse = 0.5 + 0.5 * Math.sin(t / 110);
      ctx.save();
      ctx.shadowColor = accent;
      ctx.shadowBlur = 10 + pulse * 18;
      ctx.beginPath();
      ctx.arc(ship.x, ship.y, BARRIER_RADIUS + pulse * 2, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.1 + pulse * 0.2;
      ctx.fill();
      ctx.globalAlpha = 0.55 + pulse * 0.45;
      ctx.lineWidth = 2;
      ctx.strokeStyle = accent;
      ctx.stroke();
      ctx.restore();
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

      if (world.game !== gameRef.current) newGame(gameRef.current);
      const locked = update(world, pointer.on ? ship : null, dt);
      if (world.game && world.over && !over) {
        // Only a score that makes the table is asked for initials.
        over = { name: "", entering: placeFor(best, world.score) >= 0 };
        overAt = t;
        root.classList.add("game-over");
      }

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

      if (world.ufo) drawUfo(world.ufo);
      // Missiles: an orange head with a short tail.
      ctx.strokeStyle = ctx.fillStyle = "#f97316";
      ctx.lineWidth = 2;
      for (const m of world.missiles) {
        ctx.beginPath();
        ctx.moveTo(m.x, m.y);
        ctx.lineTo(m.x - m.vx * 0.07, m.y - m.vy * 0.07);
        ctx.stroke();
        circle(m.x, m.y, 3);
      }
      // The ship flickers while it cannot be hurt, and is gone once wrecked.
      const flicker = world.game && world.safe > 0 && Math.floor(t / 90) % 2 === 0;
      const barrier = world.game && world.barrier > 0;
      if (pointer.on && !over && barrier) drawBarrier(world.barrier, t);
      if (pointer.on && !over && (barrier || !flicker)) drawShip();
      if (over) drawOver(world.score, world.w, world.h, t);
      else if (world.game) {
        ctx.font = "600 22px 'JetBrains Mono Variable', monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = accent;
        ctx.fillText(`SCORE ${world.score}`, world.w / 2, 38);
        drawShields(world.w / 2, 50, world.shields);
        drawBest(world.score, world.w - 28, 92);
      }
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

    window.addEventListener("pagehide", endGame);
    if (keys) keys.current = onKey;

    return () => {
      if (keys) keys.current = null;
      endGame();
      window.removeEventListener("pagehide", endGame);
      cancelAnimationFrame(raf);
      mo.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("blur", onLeave);
      root.classList.remove("ship-cursor", "game-over");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [enabled]);

  return <canvas ref={ref} className="fx-canvas" aria-hidden="true" />;
}
