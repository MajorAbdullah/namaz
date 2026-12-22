import { describe, expect, it } from "vitest";
import { isAppMove, isDragGesture, islandTopLeft , fitInside, isCentred, pillOffset } from "../shell/windowing";

const primary = { x: 0, y: 0, width: 1000, height: 800 };

describe("where the island goes", () => {
  it("sits under the saved point when it is still on a screen", () => {
    expect(islandTopLeft({ x: 300, y: 120 }, 200, 10, primary, true)).toEqual({ x: 200, y: 120 });
  });

  it("falls back to top centre when the saved point is off every screen", () => {
    expect(islandTopLeft({ x: 5000, y: 120 }, 200, 10, primary, false)).toEqual({ x: 400, y: 10 });
  });

  it("uses top centre when nothing is saved", () => {
    expect(islandTopLeft(null, 200, 10, { ...primary, x: 100, y: 30 }, true)).toEqual({ x: 500, y: 40 });
  });
});

describe("which island moves are the user's", () => {
  it("ignores the echo of the app's own placing", () => {
    expect(isAppMove({ x: 401, y: 9 }, [{ x: 400, y: 10 }])).toBe(true);
  });

  it("counts a move away from where the app put it", () => {
    expect(isAppMove({ x: 410, y: 10 }, [{ x: 400, y: 10 }])).toBe(false);
    expect(isAppMove({ x: 400, y: 10 }, [])).toBe(false);
  });

  it("treats a press without movement as a click, not a drag", () => {
    expect(isDragGesture({ x: 5, y: 5 }, { x: 6, y: 6 })).toBe(false);
    expect(isDragGesture({ x: 5, y: 5 }, { x: 8, y: 5 })).toBe(true);
  });
});

describe("keeping the open island on the screen", () => {
  const screen = { x: 0, y: 0, width: 1920, height: 1040 };

  it("leaves an island that already fits where it is", () => {
    expect(fitInside({ x: 760, y: 6, width: 400, height: 164 }, screen)).toEqual({ x: 760, y: 6 });
  });

  it("pulls an island opened in the top-right corner back inside, and keeps the pill under the pointer", () => {
    // The pill (168 wide) sits at the right edge; opened, 400 wide, it would reach 232 pixels off screen.
    const pill = { x: 1752, y: 6 };
    const window = fitInside({ x: pill.x - (400 - 168) / 2, y: pill.y, width: 400, height: 164 }, screen);
    expect(window).toEqual({ x: 1520, y: 6 });
    expect(pillOffset(pill, window)).toEqual({ x: 232, y: 0 });
  });

  it("pulls an island opened near the bottom up, and the left edge right", () => {
    const window = fitInside({ x: -50, y: 1000, width: 400, height: 164 }, screen);
    expect(window).toEqual({ x: 0, y: 876 });
    expect(pillOffset({ x: 0, y: 1000 }, window)).toEqual({ x: 0, y: 124 });
  });

  it("aligns a box bigger than the screen to its top-left", () => {
    expect(fitInside({ x: 50, y: 50, width: 3000, height: 2000 }, screen)).toEqual({ x: 0, y: 0 });
  });
});

describe("when the island needs placing by hand", () => {
  it("is centred in a window that opened round it with room to spare", () => {
    // A 168-wide pill in the middle of the screen, opened to 400: 116 pixels either side.
    expect(isCentred({ x: 116, y: 0 }, 400, 168)).toBe(true);
    expect(isCentred({ x: 0, y: 0 }, 168, 168)).toBe(true);
  });

  it("is not when the window was pushed back from an edge", () => {
    expect(isCentred({ x: 232, y: 0 }, 400, 168)).toBe(false);
    expect(isCentred({ x: 0, y: 0 }, 400, 168)).toBe(false);
    expect(isCentred({ x: 116, y: 124 }, 400, 164)).toBe(false);
  });
});
