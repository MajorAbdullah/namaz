import { describe, expect, it } from "vitest";
import { POINTER_FAR_MS, POINTER_NEAR_MS, POINTER_NEAR_PX, distanceToBox, nextLookIn } from "../shell/windowing";

const pill = { x: 100, y: 0, width: 138, height: 24 };

describe("how often the island looks for the pointer", () => {
  it("looks often when the pointer is on the island or near it", () => {
    expect(nextLookIn(distanceToBox({ x: 150, y: 10 }, pill), false)).toBe(POINTER_NEAR_MS);
    expect(nextLookIn(distanceToBox({ x: 100 + 138 + POINTER_NEAR_PX - 1, y: 10 }, pill), false)).toBe(POINTER_NEAR_MS);
  });

  it("looks seldom when the pointer is far away", () => {
    expect(nextLookIn(distanceToBox({ x: 1200, y: 700 }, pill), false)).toBe(POINTER_FAR_MS);
  });

  it("keeps looking often while the island is open, held or being moved, wherever the pointer is", () => {
    expect(nextLookIn(distanceToBox({ x: 1200, y: 700 }, pill), true)).toBe(POINTER_NEAR_MS);
  });

  it("measures the distance to the nearest edge, and none inside", () => {
    expect(distanceToBox({ x: 150, y: 10 }, pill)).toBe(0);
    expect(distanceToBox({ x: 100 + 138 + 30, y: 10 }, pill)).toBe(30);
    expect(distanceToBox({ x: 100 - 30, y: 24 + 40 }, pill)).toBe(50);
  });
});
