import { describe, expect, it } from "vitest";
import { createWorld, FIRE_RADIUS, HITS, makeTarget, ROCK_HITS, targetCount, update, World } from "../src/fx/blaster";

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
