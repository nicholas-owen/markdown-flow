import { describe, expect, it } from "vitest";
import {
  BARRIER_TIME, createWorld, DAMAGE, FIRE_RADIUS, gameCounts, GIANT_HITS, HITS, makeTarget, makeUfo, MISSILE_SPEED, PIECES, POINTS,
  ROCK_HITS, setGame, SHIELDS, stock, targetCount, update, World,
} from "../src/fx/blaster";

/** A window with one still target at (300, 300). */
function oneTarget(): World {
  const world = createWorld(800, 600);
  world.targets = [{ x: 300, y: 300, vx: 0, vy: 0, r: 5, hp: 5, flash: 0 }];
  return world;
}

const run = (world: World, ship: { x: number; y: number } | null, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) update(world, ship, 1 / 60);
};

describe("blaster background", () => {
  it("holds fire while nothing is in range", () => {
    const world = oneTarget();
    update(world, { x: 300 + FIRE_RADIUS + 20, y: 300 }, 1 / 60);
    expect(world.shots).toHaveLength(0);
  });

  it("shoots a close target until it explodes", () => {
    const world = oneTarget();
    const first = world.targets[0];
    run(world, { x: 200, y: 300 }, 0.2);
    expect(world.shots.length + (5 - first.hp)).toBeGreaterThan(1);
    run(world, { x: 200, y: 300 }, 0.5);
    expect(world.targets).not.toContain(first);
    expect(world.sparks.length).toBeGreaterThan(0);
  });

  it("replaces destroyed targets and clears the debris", () => {
    const world = oneTarget();
    run(world, null, 60);
    expect(world.targets).toHaveLength(targetCount(800, 600));
    expect(world.sparks).toHaveLength(0);
  });

  it("makes some targets rocks: twice the size, jagged and tougher", () => {
    const rock = makeTarget(800, 600, true, () => 0.1);
    const dot = makeTarget(800, 600, true, () => 0.9);
    expect(dot.corners).toBeUndefined();
    expect(dot.hp).toBe(HITS);
    expect(rock.corners!.length).toBeGreaterThanOrEqual(9);
    expect(rock.hp).toBe(ROCK_HITS);
    expect(rock.r).toBeCloseTo((3.5 + 0.1 * 3) * 2);
  });

  it("does not fire when the pointer has left the window", () => {
    const world = oneTarget();
    run(world, null, 0.5);
    expect(world.shots).toHaveLength(0);
  });
});

describe("blaster play mode", () => {
  /** A game with one still target at (300, 300) and no saucer for a while. */
  const game = (corners?: number[]) => {
    const world = oneTarget();
    world.targets[0].corners = corners;
    setGame(world, true);
    world.ufoIn = 999;
    return world;
  };

  it("scores 50 for a dot and 200 for a rock", () => {
    for (const [corners, points] of [[undefined, POINTS.dot], [[1, 0.6, 1, 0.6], POINTS.rock]] as const) {
      const world = game(corners ? [...corners] : undefined);
      const first = world.targets[0];
      // Stop as it breaks, before the pieces are shot too.
      for (let i = 0; i < 90 && world.targets.includes(first); i++) update(world, { x: 200, y: 300 }, 1 / 60);
      expect(world.score).toBe(points);
    }
  });

  it("keeps no score outside a game, and sends no saucer", () => {
    const world = oneTarget();
    world.ufoIn = 0;
    run(world, { x: 200, y: 300 }, 0.7);
    expect(world.score).toBe(0);
    expect(world.ufo).toBeNull();
  });

  it("flies a saucer right across, weaving, and then waits for the next", () => {
    const world = game();
    world.ufoIn = 0;
    update(world, null, 1 / 60);
    const first = world.ufo!;
    const heights: number[] = [];
    for (let i = 0; i < 900 && world.ufo === first; i++) { update(world, null, 1 / 60); heights.push(first.y); }
    expect(world.ufo).toBeNull();
    expect(first.vx > 0 ? first.x > 800 : first.x < 0).toBe(true);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(30);
    expect(world.ufoIn).toBeGreaterThan(0);
  });

  it("lets a nearby ship shoot the saucer down for points", () => {
    const world = game();
    world.targets = [];
    world.ufo = makeUfo(800, 600, () => 0.3);
    world.ufo.x = 400;
    for (let i = 0; i < 90 && world.ufo; i++) {
      world.targets = [];
      update(world, { x: world.ufo.x, y: world.ufo.y + 80 }, 1 / 60);
    }
    expect(world.ufo).toBeNull();
    expect(world.score).toBe(POINTS.ufo);
  });
});

describe("blaster shields", () => {
  /** A game with the ship sitting on one still target, past the safe start. */
  const crashed = (corners?: number[]) => {
    const world = createWorld(800, 600);
    setGame(world, true);
    world.ufoIn = 999;
    world.safe = 0;
    world.targets = [{ x: 300, y: 300, vx: 0, vy: 0, r: 6, hp: 9, flash: 0, corners }];
    update(world, { x: 302, y: 300 }, 1 / 60);
    return world;
  };

  it("loses 1 to a dot and 2 to a rock, which blows up for no points", () => {
    expect(crashed().shields).toBe(SHIELDS - 1);
    const world = crashed([1, 0.6, 1, 0.6]);
    expect(world.shields).toBe(SHIELDS - 2);
    expect(world.targets).toHaveLength(PIECES); // it breaks into dots
    expect(world.targets.every((t) => !t.corners)).toBe(true);
    expect(world.score).toBe(0);
  });

  it("cannot be hit again straight away", () => {
    const world = crashed();
    world.targets = [{ x: 300, y: 300, vx: 0, vy: 0, r: 6, hp: 9, flash: 0 }];
    update(world, { x: 300, y: 300 }, 1 / 60);
    expect(world.shields).toBe(SHIELDS - 1);
  });

  it("ends the game at nothing, and a wrecked ship stops firing", () => {
    const world = crashed();
    world.shields = 1;
    world.safe = 0;
    world.targets = [{ x: 300, y: 300, vx: 0, vy: 0, r: 12, hp: 9, flash: 0, corners: [1, 1, 1] }];
    update(world, { x: 300, y: 300 }, 1 / 60);
    expect(world.shields).toBe(0);
    expect(world.over).toBe(true);
    world.targets = [{ x: 400, y: 300, vx: 0, vy: 0, r: 5, hp: 5, flash: 0 }];
    run(world, { x: 300, y: 300 }, 0.3);
    expect(world.shots).toHaveLength(0);
    setGame(world, true);
    expect([world.over, world.shields, world.score]).toEqual([false, SHIELDS, 0]);
  });

  it("has no crashes outside a game", () => {
    const world = oneTarget();
    update(world, { x: 300, y: 300 }, 1 / 60);
    expect(world.shields).toBe(SHIELDS);
    expect(world.targets).toHaveLength(1);
  });
});

describe("blaster giants and missiles", () => {
  const game = () => {
    const world = createWorld(800, 600);
    setGame(world, true);
    world.ufoIn = world.giantIn = 999;
    world.safe = 0;
    world.targets = [];
    world.respawn = 999;
    return world;
  };

  it("plays with twice the dots and one or two giants", () => {
    const world = createWorld(800, 600);
    setGame(world, true);
    stock(world);
    const { dots, rocks } = gameCounts(800, 600);
    expect(dots).toBe((targetCount(800, 600) - rocks) * 2);
    expect(world.targets.filter((t) => !t.corners)).toHaveLength(dots);
    expect(world.targets.filter((t) => t.corners && !t.size)).toHaveLength(rocks);
    const giants = world.targets.filter((t) => t.size === "giant");
    expect([1, 2]).toContain(giants.length);
    expect(giants[0].hp).toBe(GIANT_HITS);
    expect(giants[0].r).toBeGreaterThan(25);
  });

  it("breaks a giant into middle rocks, and each of those into dots", () => {
    const world = game();
    const giant = makeTarget(800, 600, true, () => 0.5, "giant");
    Object.assign(giant, { x: 300, y: 300, vx: 0, vy: 0, hp: 1 });
    world.targets = [giant];
    update(world, { x: 220, y: 300 }, 1 / 60);
    for (let i = 0; i < 20 && world.targets.includes(giant); i++) update(world, { x: 220, y: 300 }, 1 / 60);
    expect(world.targets.map((t) => t.size)).toEqual(Array(PIECES).fill("mid"));
    expect(world.score).toBe(POINTS.giant);

    const mid = world.targets[0];
    Object.assign(mid, { x: 600, y: 300, vx: 0, vy: 0, hp: 1 });
    world.targets = [mid];
    world.shots = [];
    for (let i = 0; i < 30 && world.targets.includes(mid); i++) update(world, { x: 520, y: 300 }, 1 / 60);
    expect(world.targets).toHaveLength(PIECES);
    expect(world.targets.every((t) => !t.corners)).toBe(true);
  });

  it("breaks an ordinary rock into dots too, but not outside a game", () => {
    for (const playing of [true, false]) {
      const world = game();
      world.game = playing;
      const rock = makeTarget(800, 600, true, () => 0.5, "rock");
      Object.assign(rock, { x: 300, y: 300, vx: 0, vy: 0, hp: 1 });
      world.targets = [rock];
      for (let i = 0; i < 30 && world.targets.includes(rock); i++) update(world, { x: 220, y: 300 }, 1 / 60);
      expect(world.targets).toHaveLength(playing ? PIECES : 0);
      expect(world.targets.every((t) => !t.corners)).toBe(true);
    }
  });

  it("has the saucer fire slow missiles that fly straight and can be dodged", () => {
    const world = game();
    world.ufo = makeUfo(800, 600, () => 0.3);
    Object.assign(world.ufo, { x: 400, fireIn: 0 });
    update(world, { x: 100, y: 500 }, 1 / 60);
    expect(world.missiles).toHaveLength(1);
    const m = world.missiles[0];
    expect(Math.hypot(m.vx, m.vy)).toBeCloseTo(MISSILE_SPEED);
    const { vx, vy } = m;
    world.ufo = null;
    update(world, { x: 700, y: 100 }, 0.5);
    expect([m.vx, m.vy]).toEqual([vx, vy]);
    expect(world.shields).toBe(SHIELDS);
  });

  it("loses a shield to a missile that reaches the ship", () => {
    const world = game();
    world.missiles = [{ x: 290, y: 300, vx: MISSILE_SPEED, vy: 0 }];
    update(world, { x: 300, y: 300 }, 1 / 60);
    expect(world.shields).toBe(SHIELDS - DAMAGE.missile);
    expect(world.missiles).toHaveLength(0);
  });
});

describe("blaster barrier", () => {
  const game = () => {
    const world = createWorld(800, 600);
    setGame(world, true);
    world.ufoIn = world.giantIn = world.respawn = 999;
    world.safe = 0;
    world.targets = [];
    return world;
  };

  it("is won by shooting down the saucer, and lasts ten seconds", () => {
    const world = game();
    world.ufo = makeUfo(800, 600, () => 0.3);
    Object.assign(world.ufo, { x: 400, hp: 1, fireIn: 99 });
    for (let i = 0; i < 40 && world.ufo; i++) update(world, { x: world.ufo.x, y: world.ufo.y + 80 }, 1 / 60);
    expect(world.barrier).toBeGreaterThan(BARRIER_TIME - 0.1);
    run(world, null, BARRIER_TIME + 0.1);
    expect(world.barrier).toBe(0);
  });

  it("breaks a giant one stage per touch, at no cost, and scores it", () => {
    const world = game();
    world.barrier = BARRIER_TIME;
    const giant = makeTarget(800, 600, true, () => 0.5, "giant");
    Object.assign(giant, { x: 300, y: 300, vx: 0, vy: 0 });
    world.targets = [giant];
    update(world, { x: 300, y: 300 }, 1 / 60);
    expect(world.targets.map((t) => t.size)).toEqual(Array(PIECES).fill("mid"));
    expect(world.score).toBe(POINTS.giant);
    update(world, { x: 300, y: 300 }, 1 / 60);
    expect(world.targets).toHaveLength(PIECES); // still fresh
    expect(world.shields).toBe(SHIELDS);
  });

  it("stops missiles", () => {
    const world = game();
    world.barrier = BARRIER_TIME;
    world.missiles = [{ x: 290, y: 300, vx: MISSILE_SPEED, vy: 0 }];
    update(world, { x: 300, y: 300 }, 1 / 60);
    expect(world.missiles).toHaveLength(0);
    expect(world.shields).toBe(SHIELDS);
  });
});
