import { isTauri } from "./runtime";

/**
 * True on desktop Linux. Its tray (libappindicator) delivers no click events and shows no
 * tooltips, so the tray there is a menu that carries the status itself.
 */
export function isLinux(userAgent: string = typeof navigator === "undefined" ? "" : navigator.userAgent): boolean {
  return userAgent.includes("Linux") && !userAgent.includes("Android");
}

/** True on Windows. The island is tuned for it separately: Mac and Linux keep the original behaviour. */
export function isWindows(userAgent: string = typeof navigator === "undefined" ? "" : navigator.userAgent): boolean {
  return userAgent.includes("Windows");
}

/** Where the user may drag the island to and have it stay: Linux and Windows, not Mac. */
export function islandIsMovable(userAgent?: string): boolean {
  return isLinux(userAgent) || isWindows(userAgent);
}

export type IslandShape = "capsule" | "circle" | "squircle" | "tall" | "clock" | "clockBold" | "clockRing" | "clockOpen";

const SHAPE_SIZES: Record<IslandShape, { width: number; height: number }> = {
  capsule: { width: 168, height: 28 },
  circle: { width: 92, height: 92 },
  squircle: { width: 92, height: 92 },
  tall: { width: 72, height: 116 },
  clock: { width: 100, height: 100 },
  clockBold: { width: 100, height: 100 },
  clockRing: { width: 100, height: 100 },
  clockOpen: { width: 100, height: 100 },
};

let shape: IslandShape = "capsule";

/** Windows: the shape the user chose for the closed island, which the sizes below follow. */
export function setIslandShape(next: IslandShape): void {
  shape = next;
}

export function currentIslandShape(): IslandShape {
  return shape;
}

/** The closed island: a small capsule (or smaller) on Windows, which has no notch to blend with, and the wide pill elsewhere. */
export function islandCollapsedSize(userAgent?: string): { width: number; height: number } {
  return isWindows(userAgent) ? SHAPE_SIZES[shape] : { width: 224, height: 30 };
}

/**
 * Windows: the island's window is always this big, room for the island open, and never changes size.
 * What is not the island lets clicks through, so it covers nothing it does not draw.
 */
export function islandWindowSize(): { width: number; height: number } {
  return { width: 400, height: 200 };
}

/**
 * How long the pointer must rest on the island before it opens, and how long it may be away before
 * it closes again. On Windows the island hangs over the top of other apps' windows, where the
 * pointer often passes on the way to a tab or a menu, so opening is not immediate and a brief slip
 * off the edge does not close it. Elsewhere it opens and closes at once, as it always has.
 */
export function islandHoverDelays(userAgent?: string): { open: number; close: number } {
  return isWindows(userAgent) ? { open: 600, close: 250 } : { open: 0, close: 0 };
}

/** The kind of desktop session the shell runs in, as `session_kind` in the Rust shell reads it. */
export type SessionKind = "wayland" | "x11" | "other";

let session: Promise<SessionKind> | null = null;

/**
 * Asked once and kept: the session cannot change while the app runs. Wayland ignores moving
 * windows, keeping them on top and global shortcuts, so callers skip or back those up there.
 * Outside the shell, or if the shell cannot say, the answer is "other", which changes nothing.
 */
export function sessionKind(): Promise<SessionKind> {
  session ??= (async (): Promise<SessionKind> => {
    try {
      if (!isTauri) return "other";
      const { invoke } = await import("@tauri-apps/api/core");
      const kind = await invoke<string>("session_kind");
      return kind === "wayland" || kind === "x11" ? kind : "other";
    } catch {
      return "other";
    }
  })();
  return session;
}

/** Wayland places windows itself and ignores where an app asks to put them. */
export function shouldPosition(kind: SessionKind): boolean {
  return kind !== "wayland";
}

/**
 * On Wayland a global shortcut never arrives, so the cover also shows its Quit button there, which
 * otherwise appears only when the shortcut could not be reserved.
 */
export function coverOffersQuit(kind: SessionKind, shortcutReserved: boolean): boolean {
  return !shortcutReserved || kind === "wayland";
}

/**
 * Ctrl+Alt+Q pressed inside the cover, which has the keyboard, does what the global shortcut does.
 * Ctrl+Alt is AltGr on many layouts, so the Q key can type another character; its physical key is
 * still KeyQ, which is what the global shortcut matches too. So the physical key decides when it is
 * known, and on AZERTY the key that types "q" (KeyA) does not quit. The character is only a fallback.
 */
export function isCoverQuitKey(event: { key: string; code?: string; ctrlKey: boolean; altKey: boolean }): boolean {
  const isQ = event.code ? event.code === "KeyQ" : event.key.toLowerCase() === "q";
  return event.ctrlKey && event.altKey && isQ;
}
