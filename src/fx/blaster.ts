/**
 * The moving parts of the Blaster background: drifting targets, the ship's shots and the
 * debris of anything it destroys. No drawing here, so it can be tested on its own.
 */
export interface Target {
  x: number; y: number; vx: number; vy: number; r: number; hp: number; flash: number;
  /** Rocks only: how far out each corner of the jagged outline sits, as a share of r. */
  corners?: number[];
  angle?: number;
  spin?: number;
}
export interface Shot { x: number; y: number; vx: number; vy: number; life: number }
export interface Spark { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number }
export interface Ring { x: number; y: number; r: number; life: number }

export interface World {
  w: number;
  h: number;
  targets: Target[];
  shots: Shot[];
  sparks: Spark[];
  rings: Ring[];
  /** Seconds until the ship may fire again. */
  reload: number;
  /** Seconds until a destroyed target is replaced. */
  respawn: number;
}

export interface Ship { x: number; y: number }

export const FIRE_RADIUS = 160;
export const SHOT_SPEED = 560;
export const SHOT_GAP = 0.07;
export const HITS = 5;
/** Rocks are twice the size of a dot and take more hitting. */
export const ROCK_HITS = 9;
const ROCK_SHARE = 0.35;
export const RING_LIFE = 0.35;
const RESPAWN_GAP = 0.9;

export const targetCount = (w: number, h: number) => Math.min(40, Math.max(8, Math.round((w * h) / 42000)));

/** A new target, anywhere in the window or just outside an edge and drifting in. */
export function makeTarget(w: number, h: number, anywhere: boolean, rand: () => number = Math.random): Target {
  const rock = rand() < ROCK_SHARE;
  const r = (3.5 + rand() * 3) * (rock ? 2 : 1);
  const speed = 6 + rand() * 12;
  let x = rand() * w;
  let y = rand() * h;
  let angle = rand() * Math.PI * 2;
  if (!anywhere) {
    const edge = Math.floor(rand() * 4);
    if (edge === 0) { y = -r; angle = Math.PI * (0.2 + rand() * 0.6); }
    else if (edge === 1) { x = w + r; angle = Math.PI * (0.7 + rand() * 0.6); }
    else if (edge === 2) { y = h + r; angle = Math.PI * (1.2 + rand() * 0.6); }
    else { x = -r; angle = Math.PI * (-0.3 + rand() * 0.6); }
  }
  const target: Target = { x, y, r, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, hp: HITS, flash: 0 };
  if (rock) {
    target.hp = ROCK_HITS;
    // Corners alternate roughly out and in, which keeps every rock jagged.
    const count = 9 + Math.floor(rand() * 4);
    target.corners = Array.from({ length: count }, (_, i) => (i % 2 ? 0.52 : 1) + rand() * 0.32);
    target.angle = rand() * Math.PI * 2;
    target.spin = (rand() - 0.5) * 1.2;
  }
  return target;
}

export function createWorld(w: number, h: number): World {
  const targets = Array.from({ length: targetCount(w, h) }, () => makeTarget(w, h, true));
  return { w, h, targets, shots: [], sparks: [], rings: [], reload: 0, respawn: RESPAWN_GAP };
}

export function resizeWorld(world: World, w: number, h: number): void {
  world.w = w;
  world.h = h;
  const want = targetCount(w, h);
  while (world.targets.length < want) world.targets.push(makeTarget(w, h, true));
  world.targets.length = want;
}

/** The closest target within range of the ship, if any. */
export function aim(world: World, ship: Ship): Target | null {
  let best: Target | null = null;
  let bestD = FIRE_RADIUS;
  for (const t of world.targets) {
    const d = Math.hypot(t.x - ship.x, t.y - ship.y);
    if (d < bestD) { best = t; bestD = d; }
  }
  return best;
}

function explode(world: World, t: Target, rand: () => number): void {
  const pieces = t.corners ? 28 : 16;
  for (let i = 0; i < pieces; i++) {
    const a = (i / pieces) * Math.PI * 2 + rand() * 0.4;
    const v = 40 + rand() * 130;
    const life = 0.35 + rand() * 0.45;
    world.sparks.push({ x: t.x, y: t.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 0.8 + rand() * 1.6, life, max: life });
  }
  world.rings.push({ x: t.x, y: t.y, r: t.r, life: RING_LIFE });
}

/** Advances everything by dt seconds. Returns the target being fired at, for the ship to face. */
export function update(world: World, ship: Ship | null, dt: number, rand: () => number = Math.random): Target | null {
  const { w, h } = world;

  for (const t of world.targets) {
    t.x += t.vx * dt;
    t.y += t.vy * dt;
    t.flash = Math.max(0, t.flash - dt);
    if (t.spin) t.angle = (t.angle ?? 0) + t.spin * dt;
    // Off one side, back on the other.
    const m = t.r + 4;
    if (t.x < -m) t.x = w + m; else if (t.x > w + m) t.x = -m;
    if (t.y < -m) t.y = h + m; else if (t.y > h + m) t.y = -m;
  }

  const locked = ship ? aim(world, ship) : null;
  world.reload = Math.max(0, world.reload - dt);
  if (ship && locked && world.reload === 0) {
    const a = Math.atan2(locked.y - ship.y, locked.x - ship.x);
    world.shots.push({
      x: ship.x + Math.cos(a) * 12,
      y: ship.y + Math.sin(a) * 12,
      vx: Math.cos(a) * SHOT_SPEED,
      vy: Math.sin(a) * SHOT_SPEED,
      life: (FIRE_RADIUS * 1.3) / SHOT_SPEED,
    });
    world.reload = SHOT_GAP;
  }

  world.shots = world.shots.filter((s) => {
    const px = s.x, py = s.y;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.life -= dt;
    // Test the whole stretch flown this frame, so a fast shot cannot skip over a target.
    const dx = s.x - px, dy = s.y - py;
    const len2 = dx * dx + dy * dy || 1;
    const hit = world.targets.find((t) => {
      const u = Math.max(0, Math.min(1, ((t.x - px) * dx + (t.y - py) * dy) / len2));
      return Math.hypot(px + dx * u - t.x, py + dy * u - t.y) <= t.r + 2;
    });
    if (!hit) return s.life > 0;
    hit.hp -= 1;
    hit.flash = 0.08;
    if (hit.hp <= 0) {
      explode(world, hit, rand);
      world.targets.splice(world.targets.indexOf(hit), 1);
      world.respawn = RESPAWN_GAP;
    }
    return false;
  });

  world.sparks = world.sparks.filter((p) => {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 1 - 2.2 * dt;
    p.vy *= 1 - 2.2 * dt;
    p.life -= dt;
    return p.life > 0;
  });
  world.rings = world.rings.filter((ring) => {
    ring.r += 90 * dt;
    ring.life -= dt;
    return ring.life > 0;
  });

  if (world.targets.length < targetCount(w, h)) {
    world.respawn -= dt;
    if (world.respawn <= 0) {
      world.targets.push(makeTarget(w, h, false, rand));
      world.respawn = RESPAWN_GAP;
    }
  }
  return locked && world.targets.includes(locked) ? locked : null;
}
