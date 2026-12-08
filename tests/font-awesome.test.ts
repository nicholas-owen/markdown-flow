import { describe, expect, it } from "vitest";
import solid from "@iconify-json/fa6-solid/icons.json";
import brands from "@iconify-json/fa6-brands/icons.json";
import type { IconifyJSON } from "@iconify/types";
import { combine, OLD_NAMES, usesIcons } from "../src/export/fontAwesome";

const fa = combine("fa", [solid as unknown as IconifyJSON, brands as unknown as IconifyJSON]);
const has = (name: string) => !!(fa.icons[name] || fa.aliases![name]);

describe("Font Awesome in diagrams", () => {
  it("knows when a diagram uses an icon", () => {
    expect(usesIcons("A[fa:fa-car Car]")).toBe(true);
    expect(usesIcons("B[fab:fa-github Code]")).toBe(true);
    expect(usesIcons("service db(fa:database)[DB]")).toBe(true);
    expect(usesIcons("A[A fact: far from it]")).toBe(false);
  });

  it("has solid and brand icons, each with its size", () => {
    expect(has("car")).toBe(true);
    expect(has("github")).toBe(true);
    expect(fa.icons.car.width).toBeGreaterThan(0);
    expect(fa.icons.github.height).toBeGreaterThan(0);
  });

  it("still answers to the older names", () => {
    for (const name of Object.keys(OLD_NAMES)) expect(has(name), name).toBe(true);
  });
});
