import { describe, expect, it, vi } from "vitest";

/**
 * The Windows island and card changes must not reach Linux, whose island and card keep the code
 * they had before: placed where saved while any of them shows, never pushed back mid-drag, and
 * dragged without the Windows edge stop.
 */

const state = vi.hoisted(() => ({
  position: { x: 0, y: 0 },
  size: { width: 0, height: 0 },
  listeners: [] as ((event: { payload: { x: number; y: number } }) => void)[],
  storage: new Map<string, string>(),
  setPositions: 0,
  invoked: [] as string[],
}));

vi.mock("../platform/runtime", () => ({ isTauri: true }));
vi.mock("../platform/os", () => ({
  isWindows: () => false,
  isLinux: () => true,
  islandIsMovable: () => true,
  islandCollapsedSize: () => ({ width: 224, height: 30 }),
  sessionKind: async () => "x11",
  shouldPosition: () => true,
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async (command: string) => void state.invoked.push(command) }));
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
    size: { width: 1920, height: 1080 },
    scaleFactor: 1,
    workArea: { position: { x: 0, y: 0 }, size: { width: 1920, height: 1040 } },
  });
  const window = {
    scaleFactor: async () => 1,
    outerSize: async () => ({ ...state.size }),
    setSize: async (size: LogicalSize) => void (state.size = { width: size.width, height: size.height }),
    setPosition: async (position: LogicalPosition) => {
      state.setPositions++;
      state.position = { x: position.x, y: position.y };
    },
    startDragging: async () => {},
    onMoved: async (listener: (event: { payload: { x: number; y: number } }) => void) => {
      state.listeners.push(listener);
      return () => {};
    },
  };
  return { getCurrentWindow: () => window, LogicalPosition, LogicalSize, primaryMonitor: async () => monitor(), availableMonitors: async () => [monitor()] };
});

async function setup() {
  vi.resetModules();
  Object.assign(state, { position: { x: 0, y: 0 }, size: { width: 0, height: 0 }, listeners: [], setPositions: 0, invoked: [] });
  state.storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => state.storage.get(key) ?? null,
    setItem: (key: string, value: string) => void state.storage.set(key, value),
    removeItem: (key: string) => void state.storage.delete(key),
  });
  return import("../shell/windowing");
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("Linux keeps its island and card as they were", () => {
  it("puts a card that is partly off screen back exactly where it was left", async () => {
    const windowing = await setup();
    state.storage.set("widgetTopLeft", JSON.stringify({ x: 1800, y: 300 }));
    await windowing.placeWidget(364, 200);
    expect(state.position).toEqual({ x: 1800, y: 300 });
  });

  it("does not push the card back while it is dragged past an edge, or ask for the Windows edge stop", async () => {
    const windowing = await setup();
    state.size = { width: 364, height: 200 };
    await windowing.rememberWidgetPosition();
    state.listeners.forEach((listener) => listener({ payload: { x: -150, y: 300 } }));
    await settle();
    expect(state.setPositions).toBe(0);
    expect(JSON.parse(state.storage.get("widgetTopLeft")!)).toEqual({ x: -150, y: 300 });
    expect(state.invoked).toEqual([]);
  });

  it("saves the island wherever it is dropped, without pushing it back", async () => {
    const windowing = await setup();
    state.size = { width: 224, height: 30 };
    await windowing.rememberIslandPosition();
    await windowing.dragIsland();
    state.listeners.forEach((listener) => listener({ payload: { x: -100, y: 500 } }));
    await settle();
    expect(state.setPositions).toBe(0);
    expect(JSON.parse(state.storage.get("islandAnchor")!)).toEqual({ x: 12, y: 500 });
    expect(state.invoked).toEqual([]);
  });
});
