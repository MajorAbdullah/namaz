import { describe, expect, it, vi } from "vitest";
import { defaultSettings, readSettings } from "../app";
import { SHAPES, islandMenuEntries } from "../shell/islandMenu";
import { islandCollapsedSize, setIslandShape } from "../platform/os";

const WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";

const actions = () => ({ setShape: vi.fn(), setStaysOnTop: vi.fn(), moveToTopCentre: vi.fn(), setHome: vi.fn(), openSettings: vi.fn(), close: vi.fn() });

describe("the island's right-click menu", () => {
  it("offers every shape, with the one in use ticked", () => {
    const entries = islandMenuEntries({ islandShape: "circle", islandStaysOnTop: true }, actions());
    expect(entries.shapes.map((entry) => entry.id)).toEqual(SHAPES.map((shape) => `shape-${shape.id}`));
    expect(entries.shapes.filter((entry) => entry.checked).map((entry) => entry.id)).toEqual(["shape-circle"]);
  });

  it("changes the shape, flips staying on top, moves it home, opens Settings and closes it", () => {
    const fake = actions();
    const entries = islandMenuEntries({ islandShape: "capsule", islandStaysOnTop: true }, fake);
    entries.shapes[2].action();
    expect(fake.setShape).toHaveBeenCalledWith("squircle");
    entries.onTop.action();
    expect(fake.setStaysOnTop).toHaveBeenCalledWith(false);
    entries.toTaskbar.action();
    entries.toNotifications.action();
    expect(fake.setHome).toHaveBeenNthCalledWith(1, "taskbar");
    expect(fake.setHome).toHaveBeenNthCalledWith(2, "notifications");
    entries.reset.action();
    entries.settings.action();
    entries.close.action();
    expect(fake.moveToTopCentre).toHaveBeenCalled();
    expect(fake.openSettings).toHaveBeenCalled();
    expect(fake.close).toHaveBeenCalled();
  });
});

describe("the island's shapes", () => {
  it("are different sizes on Windows; the circle, square and clock are as wide as they are tall, the tall pill is not", () => {
    const sizes = Object.fromEntries(
      (["capsule", "circle", "squircle", "tall", "clock", "clockBold", "clockRing", "clockOpen"] as const).map((shape) => {
        setIslandShape(shape);
        return [shape, islandCollapsedSize(WIN)];
      }),
    );
    setIslandShape("capsule");
    for (const round of ["circle", "squircle", "clock", "clockBold", "clockRing", "clockOpen"]) expect(sizes[round].width).toBe(sizes[round].height);
    expect(sizes.tall.height).toBeGreaterThan(sizes.tall.width);
    expect(sizes.capsule.height).toBeLessThan(sizes.circle.height);
    // Each fits inside the window the island lives in, even beside the open island's size.
    for (const shape of Object.values(sizes)) expect(shape.height).toBeLessThanOrEqual(200);
  });

  it("make no difference off Windows", () => {
    setIslandShape("circle");
    expect(islandCollapsedSize(MAC)).toEqual({ width: 224, height: 30 });
    setIslandShape("capsule");
  });

  it("start as the capsule, and an unknown saved shape is ignored", () => {
    expect(defaultSettings("Asia/Karachi").islandShape).toBe("capsule");
    expect(readSettings({ islandShape: "triangle" }, "Asia/Karachi").islandShape).toBe("capsule");
    expect(readSettings({ islandShape: "circle" }, "Asia/Karachi").islandShape).toBe("circle");
    // The small capsule is gone; a saved one falls back to the capsule.
    expect(readSettings({ islandShape: "compact" }, "Asia/Karachi").islandShape).toBe("capsule");
  });
});
