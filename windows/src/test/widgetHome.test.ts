import { describe, expect, it } from "vitest";
import { defaultSettings, readSettings } from "../app";
import { bannerSpot, stripOf } from "../shell/windowing";

const screen = { x: 0, y: 0, width: 1536, height: 816 }; // a work area, taskbar already taken off

describe("where the alarm banner opens", () => {
  it("expands beside the tray in the bottom right, just above the taskbar", () => {
    const spot = bannerSpot("tray", screen, 430, 90);
    expect(spot).toEqual({ x: 1536 - 430 - 12, y: 816 - 90 - 12 });
  });

  it("drops from the top right when the taskbar runs along the top", () => {
    const spot = bannerSpot("tray", { x: 0, y: 48, width: 1536, height: 768 }, 430, 90, "top");
    expect(spot).toEqual({ x: 1536 - 430 - 12, y: 48 + 12 });
  });

  it("comes out of the middle of the left edge for the notification panel", () => {
    const spot = bannerSpot("notifications", screen, 430, 90);
    expect(spot.x).toBe(12);
    expect(spot.y).toBe(Math.round((816 - 90) / 2));
  });

  it("stays at the top centre on the screen", () => {
    expect(bannerSpot("screen", screen, 430, 90)).toEqual({ x: Math.round((1536 - 430) / 2), y: 12 });
  });

  it("keeps to a work area that does not start at the corner", () => {
    const second = { x: 1536, y: 40, width: 1920, height: 1000 };
    const spot = bannerSpot("tray", second, 430, 90);
    expect(spot.x).toBe(1536 + 1920 - 430 - 12);
    expect(spot.y).toBe(40 + 1000 - 90 - 12);
  });
});

describe("the widget's home", () => {
  it("starts on the screen, and an unknown saved value is ignored", () => {
    expect(defaultSettings("Asia/Karachi").widgetHome).toBe("screen");
    expect(readSettings({ widgetHome: "moon" }, "Asia/Karachi").widgetHome).toBe("screen");
    expect(readSettings({ widgetHome: "tray" }, "Asia/Karachi").widgetHome).toBe("tray");
  });
});

describe("finding the taskbar", () => {
  const monitor = { position: { x: 0, y: 0 }, size: { width: 1920, height: 1200 } };
  it("is the strip under the work area when the taskbar is at the bottom", () => {
    const strip = stripOf(monitor, { position: { x: 0, y: 0 }, size: { width: 1920, height: 1140 } }, 1.25);
    expect(strip).toEqual({ edge: "bottom", y: 1140 / 1.25, height: 60 / 1.25, left: 0, right: 1920 / 1.25 });
  });
  it("is the strip above the work area when it is at the top", () => {
    const strip = stripOf(monitor, { position: { x: 0, y: 60 }, size: { width: 1920, height: 1140 } }, 1.25);
    expect(strip.edge).toBe("top");
    expect(strip.y).toBe(0);
    expect(strip.height).toBe(60 / 1.25);
  });
  it("says there is none when the work area is the whole screen, as with a hidden or side taskbar", () => {
    expect(stripOf(monitor, { position: { x: 0, y: 0 }, size: { width: 1920, height: 1200 } }, 1).edge).toBe("none");
    expect(stripOf(monitor, { position: { x: 60, y: 0 }, size: { width: 1860, height: 1200 } }, 1).edge).toBe("none");
  });
});
