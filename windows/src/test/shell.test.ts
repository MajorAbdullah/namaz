import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseDiagnostics } from "../platform/diagnostics";
import { BROWSER_ARGS } from "../platform/runtime";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

describe("the shell's configuration", () => {
  it("makes the engine window with the same browser arguments as every window made from script", () => {
    // WebView2 refuses a window whose arguments differ from the first one's.
    const config = JSON.parse(read("src-tauri/tauri.conf.json"));
    const engine = config.app.windows.find((window: { label: string }) => window.label === "engine");
    expect(engine.additionalBrowserArgs).toBe(BROWSER_ARGS);
  });

  it("lets every window act on the things the code asks of the shell", () => {
    const capability = JSON.parse(read("src-tauri/capabilities/default.json")).permissions
      .map((entry: string | { identifier: string }) => (typeof entry === "string" ? entry : entry.identifier));
    for (const needed of [
      "core:tray:default",
      // The tray icon is made from the app's own icon; without this the engine stops before it starts.
      "core:app:allow-default-window-icon",
      "core:webview:allow-create-webview-window",
      "core:window:allow-set-fullscreen",
      "core:window:allow-destroy",
      "global-shortcut:allow-register",
      "global-shortcut:allow-unregister",
      "autostart:allow-enable",
      "dialog:allow-open",
      "notification:default",
      "fs:allow-write-text-file",
    ]) {
      expect(capability, needed).toContain(needed);
    }
  });

  it("builds the Windows installer and the Linux packages", () => {
    expect(JSON.parse(read("src-tauri/tauri.conf.json")).bundle.targets).toEqual(["nsis", "deb", "appimage"]);
  });

  it("lists the Linux dependencies and a PNG icon", () => {
    const bundle = JSON.parse(read("src-tauri/tauri.conf.json")).bundle;
    expect(bundle.linux.deb.depends).toEqual([
      "libwebkit2gtk-4.1-0",
      "gstreamer1.0-plugins-good",
      "gstreamer1.0-libav",
      "geoclue-2.0",
    ]);
    expect(bundle.icon).toContain("icons/icon.png");
  });
});

describe("diagnostics", () => {
  const at = Date.parse("2026-10-04T13:00:00Z");

  it("is a normal run when nothing is set", () => {
    expect(parseDiagnostics({}, at)).toEqual({ clockOffset: 0, mutesSound: false, timeZone: null, isActive: false });
  });

  it("starts the clock at the given instant", () => {
    const diagnostics = parseDiagnostics({ fakeNow: "2026-10-04T18:15:50+05:00" }, at);
    // 18:15:50+05:00 is 13:15:50Z, so the clock starts 15 minutes 50 seconds ahead.
    expect(diagnostics.clockOffset).toBe(950);
    expect(diagnostics.isActive).toBe(true);
  });

  it("ignores a time it cannot read", () => {
    expect(parseDiagnostics({ fakeNow: "tomorrow" }, at).isActive).toBe(false);
  });

  it("mutes and overrides the zone", () => {
    const diagnostics = parseDiagnostics({ mute: true, timeZone: "Asia/Karachi" }, at);
    expect(diagnostics).toMatchObject({ mutesSound: true, timeZone: "Asia/Karachi", isActive: true });
  });
});

describe("island on Windows", () => {
  const windowsUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";
  const macUA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
  const linuxUA = "Mozilla/5.0 (X11; Linux x86_64)";

  it("waits for the pointer to rest before opening, only on Windows", async () => {
    const { islandHoverDelays } = await import("../platform/os");
    expect(islandHoverDelays(windowsUA).open).toBeGreaterThanOrEqual(300);
    expect(islandHoverDelays(windowsUA).close).toBeGreaterThan(0);
    expect(islandHoverDelays(macUA)).toEqual({ open: 0, close: 0 });
    expect(islandHoverDelays(linuxUA)).toEqual({ open: 0, close: 0 });
  });

  it("lets the island be moved on Windows and Linux but not on a Mac", async () => {
    const { islandIsMovable } = await import("../platform/os");
    expect(islandIsMovable(windowsUA)).toBe(true);
    expect(islandIsMovable(linuxUA)).toBe(true);
    expect(islandIsMovable(macUA)).toBe(false);
  });

  it("grants the Windows window permissions it needs", () => {
    const capability = JSON.parse(read("src-tauri/capabilities/windows.json"));
    expect(capability.platforms).toEqual(["windows"]);
    expect(capability.permissions).toEqual(
      expect.arrayContaining(["core:window:allow-start-dragging", "core:window:allow-set-ignore-cursor-events", "core:window:allow-cursor-position"]),
    );
  });
});

describe("the Windows island's window", () => {
  it("is big enough for the island open, ringing too, whatever the scale", async () => {
    const { islandWindowSize } = await import("../platform/os");
    const { islandSize } = await import("../views/Island");
    const win = islandWindowSize();
    const ringing = islandSize(true, true);
    expect(win.width).toBeGreaterThanOrEqual(ringing.width);
    // The user agent of the test run is not Windows, so the extra Windows height is not counted here.
    expect(win.height).toBeGreaterThanOrEqual(30 + 158); // ringing
    expect(win.height).toBeGreaterThanOrEqual(44 + 148); // open, with the headline
  });
});
