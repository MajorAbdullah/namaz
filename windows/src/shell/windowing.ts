import { islandCollapsedSize, islandIsMovable, isWindows, sessionKind, shouldPosition } from "../platform/os";
import { isTauri } from "../platform/runtime";

/**
 * The browser has no windows to move, so everything here quietly does nothing outside the shell.
 * Wayland ignores where a window is asked to go, so placing is skipped there and only sizing is done.
 */
async function api() {
  return import("@tauri-apps/api/window");
}

export async function currentWindow() {
  if (!isTauri) return null;
  return (await api()).getCurrentWindow();
}

export async function setWindowSize(width: number, height: number): Promise<void> {
  if (!isTauri) return;
  const { getCurrentWindow, LogicalSize } = await api();
  await getCurrentWindow().setSize(new LogicalSize(Math.ceil(width), Math.ceil(height)));
}

interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
}

/** The part of a monitor not taken by the taskbar, in logical pixels. */
function area(monitor: {
  position: { x: number; y: number };
  size: { width: number; height: number };
  scaleFactor: number;
  workArea?: { position: { x: number; y: number }; size: { width: number; height: number } };
}): Area {
  const scale = monitor.scaleFactor;
  const box = monitor.workArea ?? { position: monitor.position, size: monitor.size };
  return {
    x: box.position.x / scale,
    y: box.position.y / scale,
    width: box.size.width / scale,
    height: box.size.height / scale,
    scale,
  };
}

export async function primaryArea(): Promise<Area | null> {
  if (!isTauri) return null;
  const { primaryMonitor } = await api();
  const monitor = await primaryMonitor();
  return monitor ? area(monitor) : null;
}

/** Every monitor's whole bounds, in physical pixels, for covering them. */
export async function monitorBounds(): Promise<{ x: number; y: number; width: number; height: number }[]> {
  if (!isTauri) return [];
  const { availableMonitors } = await api();
  return (await availableMonitors()).map((monitor) => ({
    x: monitor.position.x,
    y: monitor.position.y,
    width: monitor.size.width,
    height: monitor.size.height,
  }));
}

/** The taskbar as a strip of the main monitor, in logical pixels, found from what the work area leaves out. */
export interface Strip {
  edge: "bottom" | "top" | "none";
  y: number;
  height: number;
  left: number;
  right: number;
}

export function stripOf(
  monitor: { position: { x: number; y: number }; size: { width: number; height: number } },
  work: { position: { x: number; y: number }; size: { width: number; height: number } },
  scale: number,
): Strip {
  const left = monitor.position.x / scale;
  const right = (monitor.position.x + monitor.size.width) / scale;
  const sideways = work.position.x !== monitor.position.x || work.size.width !== monitor.size.width;
  const below = monitor.position.y + monitor.size.height - (work.position.y + work.size.height);
  const above = work.position.y - monitor.position.y;
  if (!sideways && below > 0) return { edge: "bottom", y: (monitor.position.y + monitor.size.height - below) / scale, height: below / scale, left, right };
  if (!sideways && above > 0) return { edge: "top", y: monitor.position.y / scale, height: above / scale, left, right };
  return { edge: "none", y: 0, height: 0, left, right };
}

/** Finds the taskbar on the main monitor. */
export async function primaryStrip(): Promise<Strip | null> {
  if (!isTauri) return null;
  const { primaryMonitor } = await api();
  const monitor = await primaryMonitor();
  if (!monitor) return null;
  const work = (monitor as { workArea?: { position: { x: number; y: number }; size: { width: number; height: number } } }).workArea ?? { position: monitor.position, size: monitor.size };
  return stripOf(monitor, work, monitor.scaleFactor);
}

/**
 * Puts the taskbar widget in the empty part of the taskbar, left of the tray by default or where
 * the user dragged it along the bar. Without a taskbar to sit in (one that hides itself, or runs
 * down a side) it sits just above the bottom right corner instead.
 */
export async function placeTaskbarWidget(width: number, savedX: number | null): Promise<{ x: number; y: number; height: number } | null> {
  if (!isTauri) return null;
  const strip = await primaryStrip();
  if (!strip) return null;
  const { getCurrentWindow, LogicalPosition, LogicalSize } = await api();
  const height = strip.edge === "none" ? 40 : Math.round(strip.height);
  const x = clampX(savedX ?? strip.right - 260 - width, strip, width);
  const y = strip.edge === "none" ? (await primaryArea())!.y + (await primaryArea())!.height - height - 12 : strip.y;
  const window = getCurrentWindow();
  await window.setSize(new LogicalSize(width, height));
  await window.setPosition(new LogicalPosition(Math.round(x), Math.round(y)));
  // The taskbar raises itself whenever it is used; asking again keeps the widget above it.
  await window.setAlwaysOnTop(true).catch(() => {});
  return { x, y, height };
}

export function clampX(x: number, strip: { left: number; right: number }, width: number): number {
  return Math.min(Math.max(x, strip.left + 8), strip.right - width - 8);
}

/**
 * Where the alarm banner opens on Windows. Beside the taskbar it rises out of its corner, just
 * above it; for the notification panel it comes out of the middle of the left edge.
 */
export function bannerSpot(home: "screen" | "taskbar" | "notifications", area: Box, width: number, height: number): { x: number; y: number } {
  const margin = 12;
  if (home === "taskbar") return { x: area.x + area.width - width - margin, y: area.y + area.height - height - margin };
  if (home === "notifications") return { x: area.x + margin, y: area.y + Math.round((area.height - height) / 2) };
  return { x: area.x + Math.round((area.width - width) / 2), y: area.y + 12 };
}

/** Puts the banner where `bannerSpot` says, on the main screen. */
export async function placeBanner(home: "screen" | "taskbar" | "notifications", width: number, height: number): Promise<void> {
  if (!isTauri) return;
  const { getCurrentWindow, LogicalPosition, LogicalSize } = await api();
  const bounds = await primaryArea();
  const window = getCurrentWindow();
  await window.setSize(new LogicalSize(Math.ceil(width), Math.ceil(height)));
  if (bounds && shouldPosition(await sessionKind())) {
    const spot = bannerSpot(home, bounds, width, height);
    await window.setPosition(new LogicalPosition(spot.x, spot.y));
  }
}

/** Puts this window at the top centre of the main screen, hanging `gap` below its top edge. */
export async function placeTopCenter(width: number, height: number, gap: number): Promise<void> {
  if (!isTauri) return;
  const { getCurrentWindow, LogicalPosition, LogicalSize } = await api();
  const bounds = await primaryArea();
  const window = getCurrentWindow();
  await window.setSize(new LogicalSize(Math.ceil(width), Math.ceil(height)));
  if (bounds && shouldPosition(await sessionKind())) await window.setPosition(new LogicalPosition(Math.round(bounds.x + (bounds.width - width) / 2), Math.round(bounds.y + gap)));
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Moves `box` the least it takes to lie wholly inside `area` (a box larger than the area is aligned to its top-left). */
export function fitInside(box: Box, area: Box): { x: number; y: number } {
  const x = Math.min(Math.max(box.x, area.x), area.x + area.width - box.width);
  const y = Math.min(Math.max(box.y, area.y), area.y + area.height - box.height);
  return { x: Math.max(x, area.x), y: Math.max(y, area.y) };
}

/**
 * Where the closed island sits inside its window once the window has been pushed back onto the
 * screen: the pill stays exactly where the user put it, and the open island grows out of it
 * towards the room there is. Zero when the window was not moved.
 */
/**
 * Whether the closed island sits in the middle of its window, as it does when the window opened
 * round it with room to spare. Then it is simply centred, and nothing needs hiding or placing by
 * hand; only a window pushed back from an edge puts it elsewhere.
 */
export function isCentred(offset: { x: number; y: number }, windowWidth: number, pillWidth: number): boolean {
  return Math.abs(offset.x - (windowWidth - pillWidth) / 2) <= 1 && Math.abs(offset.y) <= 1;
}

export function pillOffset(pillTopLeft: { x: number; y: number }, windowTopLeft: { x: number; y: number }): { x: number; y: number } {
  return { x: Math.round(pillTopLeft.x - windowTopLeft.x), y: Math.round(pillTopLeft.y - windowTopLeft.y) };
}

/**
 * Where the island's top-left goes: under the point the user dragged it to (horizontal centre and
 * top edge are saved, so a change of width keeps it centred there), or top centre when nothing
 * usable is saved. Pure so it can be tested without a window.
 */
export function islandTopLeft(
  savedCenter: { x: number; y: number } | null,
  width: number,
  gap: number,
  primary: Box,
  onScreen: boolean,
): { x: number; y: number } {
  if (savedCenter && onScreen) return { x: savedCenter.x - width / 2, y: savedCenter.y };
  return { x: primary.x + (primary.width - width) / 2, y: primary.y + gap };
}

/**
 * Where the app has lately put the island itself, in physical pixels. A move is reported some time
 * after it is made, so a placement soon followed by another (the island opening and closing) must
 * not make the first one's report look like the user's doing.
 */
let islandTargets: { x: number; y: number; at: number }[] = [];
const TARGET_MEMORY_MS = 3000;
let islandDraggedAt = -Infinity;

/** Until when moves count as the user's drag. Set when a drag starts and kept up while it moves. */
let userDragUntil = -Infinity;
const DRAG_START_GRACE_MS = 1500;
const DRAG_QUIET_MS = 800;

/** Where the closed island sits in its window as last placed, for saving its place from an open one. */
let islandOffset: { x: number; y: number } | null = null;

/** Windows parks a minimized window far off screen; that is not a place the user chose. */
export function isParkedPosition(position: { x: number; y: number }): boolean {
  return position.x <= -30000 || position.y <= -30000;
}

/** How long after a user move the app leaves the island's position alone, so it does not jump mid-drag. */
export const ISLAND_SETTLE_MS = 500;

/** A placement put off because the island was being dragged, to be done once the drag settles. */
let settleTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Whether a reported move (physical pixels) is just the echo of the app's own setPosition. Saving
 * that would pin the fallback top-centre spot as if the user had chosen it.
 */
export function isAppMove(reported: { x: number; y: number }, targets: readonly { x: number; y: number }[]): boolean {
  return targets.some((target) => Math.abs(reported.x - target.x) <= 2 && Math.abs(reported.y - target.y) <= 2);
}

/** Whether the pointer has moved far enough since the press to mean a drag rather than a click. */
export function isDragGesture(from: { x: number; y: number }, to: { x: number; y: number }): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) >= 3;
}

function readAnchor(): { x: number; y: number } | null {
  try {
    const saved = JSON.parse(localStorage.getItem("islandAnchor") ?? "null") as { x?: unknown; y?: unknown } | null;
    if (saved && typeof saved.x === "number" && typeof saved.y === "number" && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      return { x: saved.x, y: saved.y };
    }
  } catch {
    // An unreadable saved position is the same as none.
  }
  return null;
}

/** Starts a drag of the island by the pointer. Linux and Windows; a failure just leaves the island where it is. */
export async function dragIsland(): Promise<void> {
  if (!isTauri || !islandIsMovable()) return;
  userDragUntil = Date.now() + DRAG_START_GRACE_MS;
  try {
    await (await api()).getCurrentWindow().startDragging();
  } catch {
    // Nothing to do: the island stays put.
  }
}

/**
 * Like placeTopCenter, but on Linux and Windows the island stays where the user dragged it. Mac
 * keeps the fixed top-centre spot. The anchor is kept in logical pixels, which assumes the screens
 * share one scale factor.
 *
 * On Windows an island that opens near an edge or corner is pushed back inside that screen, and
 * the answer says where the closed island then sits within its window (null: nothing to say, as
 * when the window was left alone mid-drag), so the page can keep it where it was and let it grow
 * towards the room there is.
 */
export async function placeIsland(
  width: number,
  height: number,
  gap: number,
  beforeMove?: (offset: { x: number; y: number }) => Promise<void> | void,
): Promise<{ x: number; y: number } | null> {
  if (!isTauri) return null;
  if (!islandIsMovable()) {
    await placeTopCenter(width, height, gap);
    return null;
  }
  const { getCurrentWindow, LogicalPosition, LogicalSize, availableMonitors } = await api();
  const window = getCurrentWindow();
  clearTimeout(settleTimer);
  // Mid-drag the window is the user's; resizing alone keeps it under the pointer. A size changed
  // then (the island closing as the pointer leaves it) is centred on the drop point once the drag
  // has settled, since nothing else would place it again.
  const sinceDrag = Date.now() - islandDraggedAt;
  const dragging = sinceDrag < ISLAND_SETTLE_MS;
  if (dragging) settleTimer = setTimeout(() => void placeIsland(width, height, gap).catch(() => {}), ISLAND_SETTLE_MS - sinceDrag);
  const bounds = dragging ? null : await primaryArea();
  const saved = readAnchor();
  // Whether the island can still be found is a matter of the closed island, which is what the saved
  // point is, not of the window it opens into: that may reach past the bottom of the screen.
  const pill = isWindows() ? islandCollapsedSize() : { width, height };
  const onScreen = saved && bounds ? await isReachable(saved.x - pill.width / 2, saved.y, pill.width, pill.height, availableMonitors) : false;
  let target = bounds ? islandTopLeft(saved, width, gap, bounds, onScreen) : null;
  let offset: { x: number; y: number } | null = dragging ? null : { x: 0, y: 0 };
  if (isWindows() && target && bounds) {
    // Keep the whole window on the screen the island is on, not the main one by default.
    const screen = (await containingArea(target.x + width / 2, target.y, availableMonitors)) ?? bounds;
    const fitted = fitInside({ x: target.x, y: target.y, width, height }, screen);
    if (width > pill.width) offset = pillOffset({ x: target.x + (width - pill.width) / 2, y: target.y }, fitted);
    target = fitted;
  }
  const position = bounds && target && shouldPosition(await sessionKind()) ? { x: Math.round(target.x), y: Math.round(target.y) } : null;
  // Marked before resizing too, since a resize can also be reported as a move. The window turns
  // logical pixels into physical ones with the scale of the monitor it is on, not the primary's.
  if (position) {
    const scale = await window.scaleFactor();
    const now = Date.now();
    islandTargets = islandTargets.filter((old) => now - old.at < TARGET_MEMORY_MS);
    islandTargets.push({ x: Math.round(position.x * scale), y: Math.round(position.y * scale), at: now });
  }
  if (offset) islandOffset = offset;
  // The page may need to hide the island across the move: the window and the island inside it
  // cannot be changed at the same instant.
  if (offset && beforeMove) await beforeMove(offset);
  // Sent together, so the window is not seen at its new size in its old place for a frame.
  await Promise.all([
    window.setSize(new LogicalSize(Math.ceil(width), Math.ceil(height))),
    position ? window.setPosition(new LogicalPosition(position.x, position.y)) : Promise.resolve(),
  ]);
  return offset;
}

/** Forgets where the user left the island, so it goes back to the top centre of the main screen. */
export async function resetIslandPosition(width: number, height: number, gap: number): Promise<{ x: number; y: number } | null> {
  try {
    localStorage.removeItem("islandAnchor");
  } catch {
    // Nothing was saved to forget.
  }
  islandOffset = null;
  return placeIsland(width, height, gap);
}

/**
 * Lets the pointer go straight through this window to whatever is under it (or not). Windows only,
 * for the closed island: it then never blocks a browser tab or a title-bar button beneath it.
 */
export async function setClickThrough(through: boolean): Promise<void> {
  if (!isTauri) return;
  try {
    await (await api()).getCurrentWindow().setIgnoreCursorEvents(through);
  } catch {
    // Without it the island simply stays clickable.
  }
}

/**
 * Where the system pointer is, in logical pixels from this window's top-left corner, with the
 * window's own place (physical pixels) so a move of the window can be noticed. A window that lets
 * clicks through hears nothing from the pointer, so this is how it is found.
 */
export async function pointerInWindow(): Promise<{ x: number; y: number; window: { x: number; y: number } } | null> {
  if (!isTauri) return null;
  try {
    const { getCurrentWindow, cursorPosition } = await api();
    const window = getCurrentWindow();
    const [cursor, position, scale] = await Promise.all([cursorPosition(), window.outerPosition(), window.scaleFactor()]);
    return { x: (cursor.x - position.x) / scale, y: (cursor.y - position.y) / scale, window: { x: position.x, y: position.y } };
  } catch {
    return null;
  }
}

/** Whether the system pointer is over this window now, which a click-through window cannot hear for itself. */
export async function pointerIsOverWindow(): Promise<boolean> {
  if (!isTauri) return false;
  try {
    const { getCurrentWindow, cursorPosition } = await api();
    const window = getCurrentWindow();
    const [cursor, position, size] = await Promise.all([cursorPosition(), window.outerPosition(), window.outerSize()]);
    return cursor.x >= position.x && cursor.x < position.x + size.width && cursor.y >= position.y && cursor.y < position.y + size.height;
  } catch {
    return false;
  }
}

/** Remembers where the user drags the island (its horizontal centre and top edge). Linux and Windows. */
export async function rememberIslandPosition(): Promise<() => void> {
  if (!isTauri || !islandIsMovable()) return () => {};
  const { getCurrentWindow } = await api();
  const window = getCurrentWindow();
  let latest = 0;
  return window.onMoved(async ({ payload }) => {
    // Only a drag the user started moves the saved place: not the app's own moves (reported late),
    // not Windows parking a minimized window off screen, not a screen being plugged or unplugged.
    const now = Date.now();
    if (now > userDragUntil || isParkedPosition(payload) || isAppMove(payload, islandTargets.filter((target) => now - target.at < TARGET_MEMORY_MS))) return;
    userDragUntil = now + DRAG_QUIET_MS;
    islandDraggedAt = now;
    const move = ++latest;
    try {
      const [scale, size] = await Promise.all([window.scaleFactor(), window.outerSize()]);
      // A drag reports many moves, and their answers can come back out of order; keep the last.
      if (move !== latest) return;
      // Dragged open, the island's place is that of the closed island inside the window.
      const pill = islandCollapsedSize();
      const open = isWindows() && islandOffset !== null && size.width / scale > pill.width + 1;
      const anchor = open
        ? { x: payload.x / scale + islandOffset!.x + pill.width / 2, y: payload.y / scale + islandOffset!.y }
        : { x: payload.x / scale + size.width / scale / 2, y: payload.y / scale };
      localStorage.setItem("islandAnchor", JSON.stringify(anchor));
    } catch {
      // Not saving one move only means the island comes back to the previous spot.
    }
  });
}

/** Where the user last left the desktop card, if that is still on a screen; otherwise its top right. */
export async function placeWidget(width: number, height: number): Promise<void> {
  if (!isTauri) return;
  const { getCurrentWindow, LogicalPosition, LogicalSize, availableMonitors } = await api();
  const window = getCurrentWindow();
  await window.setSize(new LogicalSize(Math.ceil(width), Math.ceil(height)));
  const bounds = await primaryArea();
  let target: { x: number; y: number } | null = null;
  try {
    const saved = JSON.parse(localStorage.getItem("widgetTopLeft") ?? "null") as { x: number; y: number } | null;
    if (saved && (await isReachable(saved.x, saved.y, width, height, availableMonitors))) target = saved;
  } catch {
    // An unreadable saved position is the same as none.
  }
  if (!target && bounds) target = { x: bounds.x + bounds.width - width - 24, y: bounds.y + 24 };
  if (target && shouldPosition(await sessionKind())) await window.setPosition(new LogicalPosition(Math.round(target.x), Math.round(target.y)));
}

/** The usable part of whichever monitor holds the point, in logical pixels. */
async function containingArea(
  x: number,
  y: number,
  availableMonitors: () => Promise<Parameters<typeof area>[0][]>,
): Promise<Area | null> {
  for (const monitor of await availableMonitors()) {
    const a = area(monitor);
    if (x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height) return a;
  }
  return null;
}

async function isReachable(
  x: number,
  y: number,
  width: number,
  height: number,
  availableMonitors: () => Promise<Parameters<typeof area>[0][]>,
): Promise<boolean> {
  for (const monitor of await availableMonitors()) {
    const a = area(monitor);
    const shownWidth = Math.min(x + width, a.x + a.width) - Math.max(x, a.x);
    const shownHeight = Math.min(y + height, a.y + a.height) - Math.max(y, a.y);
    // Enough showing to find and grab, but never more than the window is: the closed island is
    // only 28 pixels tall and must not count as lost for being shorter than a card.
    if (shownWidth >= Math.min(80, width) && shownHeight >= Math.min(40, height)) return true;
  }
  return false;
}

/** Remembers where the user drags the desktop card. */
export async function rememberWidgetPosition(): Promise<() => void> {
  if (!isTauri) return () => {};
  const { getCurrentWindow } = await api();
  const window = getCurrentWindow();
  return window.onMoved(async ({ payload }) => {
    const scale = await window.scaleFactor();
    localStorage.setItem("widgetTopLeft", JSON.stringify({ x: payload.x / scale, y: payload.y / scale }));
  });
}

/** Puts the popover's bottom edge just above `anchor` (a tray click, in physical pixels), kept on screen. */
export async function placeAbove(anchor: { x: number; y: number }, width: number, height: number): Promise<void> {
  if (!isTauri) return;
  const { getCurrentWindow, PhysicalPosition, PhysicalSize, availableMonitors } = await api();
  const window = getCurrentWindow();
  const scale = await window.scaleFactor();
  const w = Math.ceil(width * scale);
  const h = Math.ceil(height * scale);
  await window.setSize(new PhysicalSize(w, h));

  const monitors = await availableMonitors();
  const screen =
    monitors.find(
      (m) => anchor.x >= m.position.x && anchor.x < m.position.x + m.size.width && anchor.y >= m.position.y && anchor.y < m.position.y + m.size.height,
    ) ?? monitors[0];
  const gap = Math.round(8 * scale);
  let x = Math.round(anchor.x - w / 2);
  let y = anchor.y - h - gap;
  if (screen) {
    const right = screen.position.x + screen.size.width;
    const bottom = screen.position.y + screen.size.height;
    x = Math.min(Math.max(x, screen.position.x + gap), right - w - gap);
    // A taskbar along the top: open downwards instead.
    if (y < screen.position.y + gap) y = Math.min(anchor.y + gap, bottom - h - gap);
  }
  if (shouldPosition(await sessionKind())) await window.setPosition(new PhysicalPosition(x, y));
}

/** Calls `onSize` with the size of `element` whenever it changes. */
export function observeSize(element: Element, onSize: (width: number, height: number) => void): () => void {
  const observer = new ResizeObserver(() => {
    const box = element.getBoundingClientRect();
    onSize(box.width, box.height);
  });
  observer.observe(element);
  const box = element.getBoundingClientRect();
  onSize(box.width, box.height);
  return () => observer.disconnect();
}
