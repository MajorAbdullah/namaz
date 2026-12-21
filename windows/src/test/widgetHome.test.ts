import { describe, expect, it } from "vitest";
import { defaultSettings, readSettings } from "../app";
import { bannerSpot } from "../shell/windowing";
import { glanceText } from "../shell/tray";

const screen = { x: 0, y: 0, width: 1536, height: 816 }; // a work area, taskbar already taken off

describe("where the alarm banner opens", () => {
  it("rises in the bottom right, just above the taskbar", () => {
    const spot = bannerSpot("taskbar", screen, 430, 90);
    expect(spot).toEqual({ x: 1536 - 430 - 12, y: 816 - 90 - 12 });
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
    const spot = bannerSpot("taskbar", second, 430, 90);
    expect(spot.x).toBe(1536 + 1920 - 430 - 12);
    expect(spot.y).toBe(40 + 1000 - 90 - 12);
  });
});

describe("the taskbar icon's countdown", () => {
  it("shows hours and minutes over an hour, minutes under it", () => {
    expect(glanceText(4 * 3600 + 23 * 60 + 46)).toBe("4:23");
    expect(glanceText(3600)).toBe("1:00");
    expect(glanceText(3599)).toBe("59m");
    expect(glanceText(12 * 60)).toBe("12m");
    expect(glanceText(59)).toBe("<1m");
  });
});

describe("the widget's home", () => {
  it("starts on the screen, and an unknown saved value is ignored", () => {
    expect(defaultSettings("Asia/Karachi").widgetHome).toBe("screen");
    expect(readSettings({ widgetHome: "moon" }, "Asia/Karachi").widgetHome).toBe("screen");
    expect(readSettings({ widgetHome: "taskbar" }, "Asia/Karachi").widgetHome).toBe("taskbar");
  });
});
