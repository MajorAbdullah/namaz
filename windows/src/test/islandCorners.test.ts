import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The island placed in every corner of a screen, at ordinary and 150% scaling: opened, closed,
 * left alone while Windows reports late echoes of the app's own moves, minimized, and dragged
 * while open. A fake window stands in for Tauri's, and keeps its place and size in physical
 * pixels as the real one does.
 */

const PILL = { width: 168, height: 28 };
const OPEN = { width: 400, height: 164 };
const GAP = 6;

const state = vi.hoisted(() => ({
  scale: 1,
  position: { x: 0, y: 0 },
  size: { width: 0, height: 0 },
  listeners: [] as ((event: { payload: { x: number; y: number } }) => void)[],
  storage: new Map<string, string>(),
}));

vi.mock("../platform/runtime", () => ({ isTauri: true }));
vi.mock("../platform/os", () => ({
  isWindows: () => true,
  islandIsMovable: () => true,
  islandCollapsedSize: () => ({ width: 168, height: 28 }),
  sessionKind: async () => "other",
  shouldPosition: () => true,
}));
vi.mock("@tauri-apps/api/window", () => {
  class LogicalSize {
    constructor(
      public width: number,
      public height: number,
    ) {}
  }
  class LogicalPosition {
    constructor(
      public x: number,
      public y: number,
    ) {}
  }
  const monitor = () => ({
    position: { x: 0, y: 0 },
    size: { width: 1920 * state.scale, height: 1080 * state.scale },
    scaleFactor: state.scale,
    workArea: { position: { x: 0, y: 0 }, size: { width: 1920 * state.scale, height: 1040 * state.scale } },
  });
  const window = {
    scaleFactor: async () => state.scale,
    outerSize: async () => ({ ...state.size }),
    outerPosition: async () => ({ ...state.position }),
    setSize: async (size: LogicalSize) => {
      state.size = { width: Math.round(size.width * state.scale), height: Math.round(size.height * state.scale) };
    },
    setPosition: async (position: LogicalPosition) => {
      state.position = { x: Math.round(position.x * state.scale), y: Math.round(position.y * state.scale) };
    },
    startDragging: async () => {},
    onMoved: async (listener: (event: { payload: { x: number; y: number } }) => void) => {
      state.listeners.push(listener);
      return () => {
        state.listeners = state.listeners.filter((other) => other !== listener);
      };
    },
  };
  return {
    getCurrentWindow: () => window,
    LogicalPosition,
    LogicalSize,
    primaryMonitor: async () => monitor(),
    availableMonitors: async () => [monitor()],
  };
});

const SCREEN = { width: 1920, height: 1040 };

async function setup(scale: number) {
  vi.resetModules();
  state.scale = scale;
  state.position = { x: 0, y: 0 };
  state.size = { width: 0, height: 0 };
  state.listeners = [];
  state.storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => state.storage.get(key) ?? null,
    setItem: (key: string, value: string) => void state.storage.set(key, value),
    removeItem: (key: string) => void state.storage.delete(key),
  });
  const windowing = await import("../shell/windowing");
  const stop = await windowing.rememberIslandPosition();
  return { windowing, stop };
}

/** The window as the screen has it, in logical pixels. */
const rect = () => ({
  x: state.position.x / state.scale,
  y: state.position.y / state.scale,
  width: state.size.width / state.scale,
  height: state.size.height / state.scale,
});

/** Windows reports a move after it is made; deliver every report of where the window now is. */
const echo = () => state.listeners.forEach((listener) => listener({ payload: { ...state.position } }));

const savePill = (left: number, top: number) =>
  state.storage.set("islandAnchor", JSON.stringify({ x: left + PILL.width / 2, y: top }));
const anchor = () => JSON.parse(state.storage.get("islandAnchor") ?? "null") as { x: number; y: number } | null;

const corners: Record<string, { left: number; top: number }> = {
  "top left": { left: 0, top: GAP },
  "bottom left": { left: 0, top: SCREEN.height - PILL.height },
  "top right": { left: SCREEN.width - PILL.width, top: GAP },
  "bottom right": { left: SCREEN.width - PILL.width, top: SCREEN.height - PILL.height },
  "middle of the left edge": { left: 0, top: 500 },
  "middle of the bottom edge": { left: 900, top: SCREEN.height - PILL.height },
};

const inside = (box: { x: number; y: number; width: number; height: number }) =>
  box.x >= 0 && box.y >= 0 && box.x + box.width <= SCREEN.width && box.y + box.height <= SCREEN.height;

describe.each([1, 1.5])("the island in the corners, at %sx scaling", (scale) => {
  beforeEach(() => vi.useRealTimers());

  describe.each(Object.entries(corners))("in the %s", (_name, corner) => {
    it("closes onto the very spot it opened from, however often it opens and closes", async () => {
      const { windowing, stop } = await setup(scale);
      savePill(corner.left, corner.top);
      for (let round = 0; round < 3; round++) {
        await windowing.placeIsland(PILL.width, PILL.height, GAP);
        expect(rect()).toMatchObject({ x: corner.left, y: corner.top });

        const offset = await windowing.placeIsland(OPEN.width, OPEN.height, GAP);
        expect(inside(rect())).toBe(true);
        // The closed island stays where it was; the open one fills the window.
        expect({ x: rect().x + offset!.x, y: rect().y + offset!.y }).toEqual({ x: corner.left, y: corner.top });
        echo(); // Windows' report of the move arrives
      }
      await windowing.placeIsland(PILL.width, PILL.height, GAP);
      echo();
      expect(rect()).toMatchObject({ x: corner.left, y: corner.top, width: PILL.width, height: PILL.height });
      expect(anchor()).toEqual({ x: corner.left + PILL.width / 2, y: corner.top });
      stop();
    });

    it("is not moved by late reports of its own moves, even after a quick open and close", async () => {
      const { windowing, stop } = await setup(scale);
      savePill(corner.left, corner.top);
      await windowing.placeIsland(OPEN.width, OPEN.height, GAP);
      const openAt = { ...state.position };
      await windowing.placeIsland(PILL.width, PILL.height, GAP);
      // The reports of both moves arrive only now, in order.
      state.listeners.forEach((listener) => listener({ payload: openAt }));
      echo();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(anchor()).toEqual({ x: corner.left + PILL.width / 2, y: corner.top });
      stop();
    });

    it("stays put when Windows parks it off screen for a minimize", async () => {
      const { windowing, stop } = await setup(scale);
      savePill(corner.left, corner.top);
      await windowing.placeIsland(PILL.width, PILL.height, GAP);
      state.listeners.forEach((listener) => listener({ payload: { x: -32000, y: -32000 } }));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(anchor()).toEqual({ x: corner.left + PILL.width / 2, y: corner.top });
      await windowing.placeIsland(PILL.width, PILL.height, GAP);
      expect(rect()).toMatchObject({ x: corner.left, y: corner.top });
      stop();
    });
  });

  it("saves where the closed island would be when the user drags it open", async () => {
    const { windowing, stop } = await setup(scale);
    savePill(1700, 500); // near the right edge, so the open window has been pushed left
    const offset = await windowing.placeIsland(OPEN.width, OPEN.height, GAP);
    expect(offset!.x).toBeGreaterThan(0);
    await windowing.dragIsland();
    // The user drags the open window 300 logical pixels left and 100 down.
    state.position = { x: state.position.x - 300 * scale, y: state.position.y + 100 * scale };
    echo();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(anchor()).toEqual({ x: 1700 + PILL.width / 2 - 300, y: 600 });
    stop();
  });

  it("does not take a move for a drag unless the user began one", async () => {
    const { windowing, stop } = await setup(scale);
    savePill(300, 400);
    await windowing.placeIsland(PILL.width, PILL.height, GAP);
    // Something else moves the window (a monitor being unplugged, say).
    state.position = { x: 5 * scale, y: 5 * scale };
    echo();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(anchor()).toEqual({ x: 300 + PILL.width / 2, y: 400 });
    stop();
  });

  it("still finds a closed island resting on the bottom edge, which the open one would overhang", async () => {
    const { windowing, stop } = await setup(scale);
    savePill(0, SCREEN.height - PILL.height);
    // Judged by the open window's size (400 x 164) this point has only 28 pixels showing.
    await windowing.placeIsland(OPEN.width, OPEN.height, GAP);
    expect(rect().y).toBeGreaterThan(GAP); // not sent back to the top centre
    expect(rect().x).toBe(0);
    stop();
  });
});

describe("an island saved or dragged where it cannot be seen", () => {
  it("is pulled back onto the nearest screen, wholly, when saved beyond every edge", async () => {
    const { windowing, stop } = await setup(1);
    savePill(5000, 5000);
    await windowing.placeIsland(PILL.width, PILL.height, GAP);
    expect(rect()).toMatchObject({ x: SCREEN.width - PILL.width, y: SCREEN.height - PILL.height });
    expect(anchor()).toEqual({ x: SCREEN.width - PILL.width / 2, y: SCREEN.height - PILL.height });
    stop();
  });

  it("is brought wholly inside when only half of it was showing", async () => {
    const { windowing, stop } = await setup(1);
    savePill(-84, 400); // half off the left edge
    await windowing.placeIsland(OPEN.width, OPEN.height, GAP);
    expect(rect().x).toBe(0);
    expect(anchor()).toEqual({ x: PILL.width / 2, y: 400 });
    stop();
  });
});

describe.each([1, 1.5])("dragging the open window at %sx scaling", (scale) => {
  const targets: Record<string, { x: number; y: number }> = {
    "far past the left edge": { x: -900, y: 300 },
    "far past the right edge": { x: 4000, y: 300 },
    "far above the top": { x: 600, y: -700 },
    "far below the bottom": { x: 600, y: 3000 },
    "off the top left corner": { x: -800, y: -800 },
    "off the bottom right corner": { x: 4000, y: 3000 },
  };
  it.each(Object.entries(targets))("never leaves the screen when dragged %s", async (_name, drop) => {
    const { windowing, stop } = await setup(scale);
    savePill(900, 400);
    const offset = await windowing.placeIsland(OPEN.width, OPEN.height, GAP);
    await windowing.dragIsland();
    state.position = { x: drop.x * scale, y: drop.y * scale };
    echo();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const window = rect();
    expect(inside({ x: window.x + offset!.x, y: window.y + offset!.y, ...PILL }), JSON.stringify(window)).toBe(true);
    // What is remembered is that corrected place, not where the pointer went.
    const saved = anchor()!;
    expect(inside({ x: saved.x - PILL.width / 2, y: saved.y, ...PILL })).toBe(true);
    stop();
  });
});
