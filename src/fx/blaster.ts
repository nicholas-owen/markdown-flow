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
  /** Giants, and the middle rocks they break into. In a game every rock but a giant breaks into dots. */
  size?: "giant" | "mid";
  /** Just broken off: the barrier leaves it alone for a moment, so rocks break a stage at a time. */
  fresh?: number;
}
/** The visitor in play mode: crosses from one side to the other, bobbing as it goes. */
export interface Ufo extends Target {
  /** The height it bobs around, and how long it has been flying. */
  baseY: number;
  age: number;
  swing: number;
  rate: number;
  /** Seconds until it next fires. */
  fireIn: number;
}
/** Fired by the saucer. It flies straight, so it can be dodged. */
export interface Missile { x: number; y: number; vx: number; vy: number }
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
  /** Play mode: points are counted and the saucer visits. */
  game: boolean;
  score: number;
  ufo: Ufo | null;
  /** Seconds until the saucer next appears. */
  ufoIn: number;
  shields: number;
  /** Seconds left in which a crash does no harm: after a hit, and at the start. */
  safe: number;
  /** The shields are gone. */
  over: boolean;
  missiles: Missile[];
  /** Seconds until a new giant drifts in. */
  giantIn: number;
  /** Seconds left of the barrier won by destroying the saucer. */
  barrier: number;
}

export interface Ship { x: number; y: number }

export const FIRE_RADIUS = 160;
export const SHOT_SPEED = 560;
export const SHOT_GAP = 0.07;
export const HITS = 5;
/** Rocks are twice the size of a dot and take more hitting. */
export const ROCK_HITS = 14;
const ROCK_SHARE = 0.35;
export const GIANT_HITS = 24;
const GIANT_RADIUS = 30;
const MAX_GIANTS = 2;
const GIANT_WAIT = [12, 22] as const;
/** How many pieces a rock breaks into in a game. */
export const PIECES = 3;
export const MISSILE_SPEED = 150;
/** The furthest off its aim a missile goes, in radians either way. */
const MISSILE_SPREAD = 0.3;
const MISSILE_GAP = [1.3, 2.6] as const;
const MISSILE_RADIUS = 3;
const between = ([a, b]: readonly [number, number], rand: () => number) => a + rand() * (b - a);
export const SHIELDS = 5;
export const SHIP_RADIUS = 8;
/** Shields lost by flying into each. */
export const DAMAGE = { dot: 1, rock: 2, ufo: 2, giant: 3, missile: 1 };
export const SAFE_AFTER_HIT = 1.2;
const SAFE_AT_START = 1.5;
export const BARRIER_TIME = 10;
export const BARRIER_RADIUS = 20;
const FRESH = 0.45;
export const POINTS = { dot: 50, rock: 200, ufo: 1000, giant: 500 };
export const UFO_HITS = 8;
export const UFO_RADIUS = 18;
/** Seconds between saucers: somewhere in this range. */
const UFO_WAIT = [9, 24] as const;
const ufoWait = (rand: () => number) => UFO_WAIT[0] + rand() * (UFO_WAIT[1] - UFO_WAIT[0]);

/** Just off one side, heading for the other. */
export function makeUfo(w: number, h: number, rand: () => number = Math.random): Ufo {
  const fromLeft = rand() < 0.5;
  const baseY = h * (0.15 + rand() * 0.7);
  const speed = w / (6 + rand() * 4);
  return {
    x: fromLeft ? -UFO_RADIUS : w + UFO_RADIUS, y: baseY, vx: fromLeft ? speed : -speed, vy: 0,
    r: UFO_RADIUS, hp: UFO_HITS, flash: 0,
    baseY, age: 0, swing: Math.min(h * 0.14, 30 + rand() * 70), rate: 1.2 + rand() * 1.4,
    fireIn: 1,
  };
}

/** Starts or ends a game: either way the score and the saucer are cleared. */
export function setGame(world: World, game: boolean, rand: () => number = Math.random): void {
  world.game = game;
  world.score = 0;
  world.ufo = null;
  world.ufoIn = ufoWait(rand);
  world.shields = SHIELDS;
  world.safe = SAFE_AT_START;
  world.over = false;
  world.shots = [];
  world.missiles = [];
  world.giantIn = between(GIANT_WAIT, rand);
  world.barrier = 0;
}

/** How many of each a game keeps in play: twice the background's dots, and its rocks. */
export function gameCounts(w: number, h: number): { dots: number; rocks: number } {
  const total = targetCount(w, h);
  const rocks = Math.round(total * ROCK_SHARE);
  return { dots: (total - rocks) * 2, rocks };
}

/** Fills the window afresh for a game (with one or two giants), or for the plain background. */
export function stock(world: World, rand: () => number = Math.random): void {
  const { w, h } = world;
  const make = (n: number, kind?: Kind) => Array.from({ length: n }, () => makeTarget(w, h, true, rand, kind));
  if (!world.game) {
    world.targets = make(targetCount(w, h));
    return;
  }
  const { dots, rocks } = gameCounts(w, h);
  world.targets = [...make(dots, "dot"), ...make(rocks, "rock"), ...make(1 + Math.floor(rand() * MAX_GIANTS), "giant")];
}

/** Replaces what has been destroyed, a little at a time, from the edges. */
function replenish(world: World, dt: number, rand: () => number): void {
  const { w, h, targets } = world;
  let wanted: Kind | undefined;
  let short: boolean;
  if (world.game) {
    const { dots, rocks } = gameCounts(w, h);
    if (targets.filter((t) => !t.corners).length < dots) wanted = "dot";
    else if (targets.filter((t) => t.corners && !t.size).length < rocks) wanted = "rock";
    short = !!wanted;
    // Giants come on their own, slower, clock.
    if (targets.filter((t) => t.size === "giant").length < MAX_GIANTS) {
      world.giantIn -= dt;
      if (world.giantIn <= 0) {
        targets.push(makeTarget(w, h, false, rand, "giant"));
        world.giantIn = between(GIANT_WAIT, rand);
      }
    }
  } else short = targets.length < targetCount(w, h);
  if (!short) return;
  world.respawn -= dt;
  if (world.respawn <= 0) {
    targets.push(makeTarget(w, h, false, rand, wanted));
    world.respawn = RESPAWN_GAP;
  }
}

/** Blows something up. In a game a rock leaves pieces: a giant three rocks, a rock three dots. */
function destroy(world: World, hit: Target, rand: () => number): void {
  explode(world, hit, rand);
  if (hit === world.ufo) {
    world.ufo = null;
    world.ufoIn = ufoWait(rand);
    return;
  }
  world.targets.splice(world.targets.indexOf(hit), 1);
  world.respawn = RESPAWN_GAP;
  if (!world.game || !hit.corners) return;
  const turn = rand() * Math.PI * 2;
  for (let i = 0; i < PIECES; i++) {
    const a = turn + (i / PIECES) * Math.PI * 2;
    const piece = makeTarget(world.w, world.h, true, rand, hit.size === "giant" ? "mid" : "dot");
    const speed = 30 + rand() * 30;
    piece.x = hit.x + Math.cos(a) * hit.r * 0.7;
    piece.y = hit.y + Math.sin(a) * hit.r * 0.7;
    piece.vx = Math.cos(a) * speed;
    piece.vy = Math.sin(a) * speed;
    piece.fresh = FRESH;
    world.targets.push(piece);
  }
}

/** Destroying something yourself: the points for it, and for the saucer the barrier. */
function takeOut(world: World, hit: Target, rand: () => number): void {
  if (world.game) {
    const saucer = hit === world.ufo;
    world.score += saucer ? POINTS.ufo : hit.size === "giant" ? POINTS.giant : hit.corners ? POINTS.rock : POINTS.dot;
    if (saucer) world.barrier = BARRIER_TIME;
  }
  destroy(world, hit, rand);
}

/** With the barrier up, whatever the ship flies into is destroyed, or broken a stage down. */
function ram(world: World, ship: Ship, rand: () => number): void {
  const things = world.ufo ? [world.ufo, ...world.targets] : world.targets;
  const hits = things.filter((t) => !t.fresh && Math.hypot(t.x - ship.x, t.y - ship.y) <= t.r * 0.85 + BARRIER_RADIUS);
  for (const hit of hits) takeOut(world, hit, rand);
}

function harm(world: World, ship: Ship, damage: number, rand: () => number): void {
  world.shields = Math.max(0, world.shields - damage);
  world.safe = SAFE_AFTER_HIT;
  if (!world.shields) {
    world.over = true;
    world.shots = [];
    world.missiles = [];
    explode(world, { x: ship.x, y: ship.y, vx: 0, vy: 0, r: SHIP_RADIUS, hp: 0, flash: 0, corners: [] }, rand);
  }
}

/** The ship flying into something costs shields, and what it hit blows up with no points. */
function crash(world: World, ship: Ship, rand: () => number): void {
  const things = world.ufo ? [world.ufo, ...world.targets] : world.targets;
  const hit = things.find((t) => Math.hypot(t.x - ship.x, t.y - ship.y) <= t.r * 0.85 + SHIP_RADIUS);
  if (!hit) return;
  const damage = hit === world.ufo ? DAMAGE.ufo : hit.size === "giant" ? DAMAGE.giant : hit.corners ? DAMAGE.rock : DAMAGE.dot;
  destroy(world, hit, rand);
  harm(world, ship, damage, rand);
}

/** The saucer takes pot shots, and missiles already fired fly on. */
function flyMissiles(world: World, ship: Ship | null, dt: number, rand: () => number): void {
  const u = world.ufo;
  if (u && ship && !world.over) {
    u.fireIn -= dt;
    // Only while it is on screen.
    if (u.fireIn <= 0 && u.x > 0 && u.x < world.w) {
      const a = Math.atan2(ship.y - u.y, ship.x - u.x) + (rand() - 0.5) * 2 * MISSILE_SPREAD;
      world.missiles.push({ x: u.x, y: u.y, vx: Math.cos(a) * MISSILE_SPEED, vy: Math.sin(a) * MISSILE_SPEED });
      u.fireIn = between(MISSILE_GAP, rand);
    }
  }
  world.missiles = world.missiles.filter((m) => {
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    return m.x > -10 && m.x < world.w + 10 && m.y > -10 && m.y < world.h + 10;
  });
  if (!ship || world.over) return;
  if (world.barrier) {
    // Missiles stop at the barrier.
    world.missiles = world.missiles.filter((m) => Math.hypot(m.x - ship.x, m.y - ship.y) > MISSILE_RADIUS + BARRIER_RADIUS);
    return;
  }
  if (world.safe) return;
  const struck = world.missiles.findIndex((m) => Math.hypot(m.x - ship.x, m.y - ship.y) <= MISSILE_RADIUS + SHIP_RADIUS);
  if (struck < 0) return;
  const [m] = world.missiles.splice(struck, 1);
  world.rings.push({ x: m.x, y: m.y, r: 4, life: RING_LIFE });
  harm(world, ship, DAMAGE.missile, rand);
}

function flyUfo(world: World, dt: number, rand: () => number): void {
  const u = world.ufo;
  if (!u) {
    world.ufoIn -= dt;
    if (world.ufoIn <= 0) world.ufo = makeUfo(world.w, world.h, rand);
    return;
  }
  u.age += dt;
  u.flash = Math.max(0, u.flash - dt);
  u.x += u.vx * dt;
  // Two waves out of step, so the path never quite repeats.
  const y = u.baseY + Math.sin(u.age * u.rate) * u.swing + Math.sin(u.age * u.rate * 2.7) * u.swing * 0.3;
  u.vy = dt ? (y - u.y) / dt : 0;
  u.y = y;
  if (u.vx > 0 ? u.x > world.w + u.r : u.x < -u.r) {
    world.ufo = null;
    world.ufoIn = ufoWait(rand);
  }
}
export const RING_LIFE = 0.35;
const RESPAWN_GAP = 0.9;

export const targetCount = (w: number, h: number) => Math.min(40, Math.max(8, Math.round((w * h) / 42000)));

export type Kind = "dot" | "rock" | "mid" | "giant";

/**
 * A new target, anywhere in the window or just outside an edge and drifting in. Without a kind
 * it is a dot or a rock by chance.
 */
export function makeTarget(w: number, h: number, anywhere: boolean, rand: () => number = Math.random, kind?: Kind): Target {
  const chance = rand();
  const what = kind ?? (chance < ROCK_SHARE ? "rock" : "dot");
  const rock = what !== "dot";
  const r = what === "giant" ? GIANT_RADIUS + rand() * 8 : (3.5 + rand() * 3) * (rock ? 2 : 1);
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
    target.hp = what === "giant" ? GIANT_HITS : ROCK_HITS;
    if (what === "giant" || what === "mid") target.size = what;
    // Corners alternate roughly out and in, which keeps every rock jagged.
    const count = (what === "giant" ? 15 : 9) + Math.floor(rand() * 4);
    target.corners = Array.from({ length: count }, (_, i) => (i % 2 ? 0.52 : 1) + rand() * 0.32);
    target.angle = rand() * Math.PI * 2;
    target.spin = (rand() - 0.5) * 1.2;
  }
  return target;
}

export function createWorld(w: number, h: number): World {
  const targets = Array.from({ length: targetCount(w, h) }, () => makeTarget(w, h, true));
  return { w, h, targets, shots: [], sparks: [], rings: [], reload: 0, respawn: RESPAWN_GAP, game: false, score: 0, ufo: null, ufoIn: UFO_WAIT[0], shields: SHIELDS, safe: 0, over: false, missiles: [], giantIn: GIANT_WAIT[0], barrier: 0 };
}

export function resizeWorld(world: World, w: number, h: number): void {
  world.w = w;
  world.h = h;
  // A game keeps what is in play and tops itself up.
  if (world.game) return;
  const want = targetCount(w, h);
  while (world.targets.length < want) world.targets.push(makeTarget(w, h, true));
  world.targets.length = want;
}

/** The closest target within range of the ship, if any. */
export function aim(world: World, ship: Ship): Target | null {
  let best: Target | null = null;
  let bestD = FIRE_RADIUS;
  for (const t of world.ufo ? [...world.targets, world.ufo] : world.targets) {
    const d = Math.hypot(t.x - ship.x, t.y - ship.y);
    if (d < bestD) { best = t; bestD = d; }
  }
  return best;
}

function explode(world: World, t: Target, rand: () => number): void {
  const pieces = t === world.ufo || t.size === "giant" ? 44 : t.corners ? 28 : 16;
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
    if (t.fresh) t.fresh = Math.max(0, t.fresh - dt);
    if (t.spin) t.angle = (t.angle ?? 0) + t.spin * dt;
    // Off one side, back on the other.
    const m = t.r + 4;
    if (t.x < -m) t.x = w + m; else if (t.x > w + m) t.x = -m;
    if (t.y < -m) t.y = h + m; else if (t.y > h + m) t.y = -m;
  }

  if (world.game) flyUfo(world, dt, rand);

  world.safe = Math.max(0, world.safe - dt);
  world.barrier = Math.max(0, world.barrier - dt);
  if (world.game && !world.over && ship) {
    if (world.barrier) ram(world, ship, rand);
    else if (!world.safe) crash(world, ship, rand);
  }
  if (world.game) flyMissiles(world, ship, dt, rand);
  // A wrecked ship does not fire.
  if (world.over) ship = null;

  const locked = ship ? aim(world, ship) : null;
  world.reload = Math.max(0, world.reload - dt);
  if (ship && locked && world.reload === 0) {
    // Aim where it will be when the shot arrives, which matters for something quick.
    const lead = Math.hypot(locked.x - ship.x, locked.y - ship.y) / SHOT_SPEED;
    const a = Math.atan2(locked.y + locked.vy * lead - ship.y, locked.x + locked.vx * lead - ship.x);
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
    const hit = (world.ufo ? [world.ufo, ...world.targets] : world.targets).find((t) => {
      const u = Math.max(0, Math.min(1, ((t.x - px) * dx + (t.y - py) * dy) / len2));
      return Math.hypot(px + dx * u - t.x, py + dy * u - t.y) <= t.r + 2;
    });
    if (!hit) return s.life > 0;
    hit.hp -= 1;
    hit.flash = 0.08;
    if (hit.hp <= 0) takeOut(world, hit, rand);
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

  replenish(world, dt, rand);
  return locked && (locked === world.ufo || world.targets.includes(locked)) ? locked : null;
}
