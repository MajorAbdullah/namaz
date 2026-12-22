import { islandCollapsedSize, isLinux, isWindows, sessionKind, shouldPosition } from "../platform/os";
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

/**
 * Windows: asks the app's native side to stop this window, inside Windows' own drag, where `grip`
 * (logical pixels within the window; null for the whole window) meets the screen's edge. Moving it
 * back afterwards instead fights the drag, which moves it straight out again, and it shakes.
 */
async function keepOnScreen(grip: Box | null): Promise<void> {
  if (!isTauri || !isWindows()) return;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("keep_on_screen", { grip });
  } catch {
    // The move-back below still keeps the window on screen, if less smoothly.
  }
}

/**
 * How far past an edge (logical pixels) a dragged window must be found before the page moves it
 * back. On Windows the drag itself stops at the edge, so only rounding is left, and moving the
 * window then would only make it twitch.
 */
const pushThreshold = () => (isWindows() ? 2 : 0.5);

/** Starts a drag of the island by the pointer. Linux and Windows; a failure just leaves the island where it is. */
export async function dragIsland(): Promise<void> {
  if (!isWindows()) return classicDragIsland();
  if (!isTauri) return;
  userDragUntil = Date.now() + DRAG_START_GRACE_MS;
  // What must stay on screen is the closed island, wherever it sits in the window.
  await keepOnScreen({ ...(islandOffset ?? { x: 0, y: 0 }), ...islandCollapsedSize() });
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
  if (!isWindows()) {
    await classicPlaceIsland(width, height, gap);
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
  let saved = readAnchor();
  // The closed island, which is what the saved point is, must lie wholly on a screen: it is the
  // closed island that is grabbed, and the window it opens into may reach past the bottom edge.
  // One left off screen, or half of it, is pulled back to the nearest screen.
  const pill = isWindows() ? islandCollapsedSize() : { width, height };
  if (saved && bounds) {
    const screen = await nearestArea(saved.x, saved.y + pill.height / 2, availableMonitors);
    if (screen) {
      const fitted = fitInside({ x: saved.x - pill.width / 2, y: saved.y, width: pill.width, height: pill.height }, screen);
      const kept = { x: fitted.x + pill.width / 2, y: fitted.y };
      if (Math.abs(kept.x - saved.x) > 0.5 || Math.abs(kept.y - saved.y) > 0.5) {
        saved = kept;
        try {
          localStorage.setItem("islandAnchor", JSON.stringify(kept));
        } catch {
          // The island is still put right for now.
        }
      }
    }
  }
  const onScreen = saved !== null && bounds !== null;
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

/** Something that says where the pointer is relative to this window, cheaply enough to ask often. */
export interface PointerWatch {
  read: () => Promise<{ x: number; y: number; window: { x: number; y: number } } | null>;
  /** Asks the window where it is again, after the app has moved it. */
  refresh: () => Promise<void>;
  stop: () => void;
}

/**
 * Like pointerInWindow, but the window's place and scale are remembered and kept up to date from
 * the window's own move and scale events, so each look costs one call rather than three. They
 * are also asked for afresh every few seconds, in case an event was missed.
 */
export async function watchPointer(): Promise<PointerWatch | null> {
  if (!isTauri) return null;
  try {
    const { getCurrentWindow, cursorPosition } = await api();
    const window = getCurrentWindow();
    let position = await window.outerPosition();
    let scale = await window.scaleFactor();
    let refreshedAt = Date.now();
    const refresh = async () => {
      [position, scale] = await Promise.all([window.outerPosition(), window.scaleFactor()]);
      refreshedAt = Date.now();
    };
    const stops = await Promise.all([
      window.onMoved(({ payload }) => void (position = payload)),
      window.onScaleChanged(({ payload }) => void (scale = payload.scaleFactor)),
    ]);
    return {
      read: async () => {
        try {
          if (Date.now() - refreshedAt > POINTER_REFRESH_MS) await refresh();
          const cursor = await cursorPosition();
          return { x: (cursor.x - position.x) / scale, y: (cursor.y - position.y) / scale, window: { x: position.x, y: position.y } };
        } catch {
          return null;
        }
      },
      refresh: () => refresh().catch(() => {}),
      stop: () => stops.forEach((stop) => stop()),
    };
  } catch {
    return null;
  }
}

const POINTER_REFRESH_MS = 3000;

/**
 * How long to wait before looking for the pointer again: often when it is on or near the island,
 * where opening and letting clicks through must answer at once, and seldom when it is far away.
 * Pure so it can be tested.
 */
export function nextLookIn(distance: number, busy: boolean): number {
  if (busy || distance <= POINTER_NEAR_PX) return POINTER_NEAR_MS;
  return POINTER_FAR_MS;
}
export const POINTER_NEAR_PX = 200;
export const POINTER_NEAR_MS = 60;
export const POINTER_FAR_MS = 250;

/** How far a point is from a box, in the same pixels; zero inside it. */
export function distanceToBox(point: { x: number; y: number }, box: Box): number {
  return Math.hypot(Math.max(box.x - point.x, 0, point.x - (box.x + box.width)), Math.max(box.y - point.y, 0, point.y - (box.y + box.height)));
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
  if (!isWindows()) return classicRememberIslandPosition();
  if (!isTauri) return () => {};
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
      let at = { x: payload.x / scale, y: payload.y / scale };
      // The island never leaves the screen, not even while it is being dragged. On Windows the
      // drag stops at the edge by itself; elsewhere whatever goes past one is put back at once.
      const box = open
        ? { x: at.x + islandOffset!.x, y: at.y + islandOffset!.y, width: pill.width, height: pill.height }
        : { x: at.x, y: at.y, width: size.width / scale, height: size.height / scale };
      const push = await pushBackOnScreen(box);
      if (move !== latest) return;
      if (Math.abs(push.dx) > pushThreshold() || Math.abs(push.dy) > pushThreshold()) {
        at = { x: at.x + push.dx, y: at.y + push.dy };
        const { LogicalPosition } = await api();
        islandTargets.push({ x: Math.round(at.x * scale), y: Math.round(at.y * scale), at: Date.now() });
        await window.setPosition(new LogicalPosition(Math.round(at.x), Math.round(at.y)));
      }
      const anchor = open
        ? { x: at.x + islandOffset!.x + pill.width / 2, y: at.y + islandOffset!.y }
        : { x: at.x + size.width / scale / 2, y: at.y };
      localStorage.setItem("islandAnchor", JSON.stringify(anchor));
    } catch {
      // Not saving one move only means the island comes back to the previous spot.
    }
  });
}

/** Where the user last left the desktop card, if that is still on a screen; otherwise its top right. */
export async function placeWidget(width: number, height: number): Promise<void> {
  if (!isWindows()) return classicPlaceWidget(width, height);
  if (!isTauri) return;
  const { getCurrentWindow, LogicalPosition, LogicalSize, availableMonitors } = await api();
  const window = getCurrentWindow();
  await window.setSize(new LogicalSize(Math.ceil(width), Math.ceil(height)));
  const bounds = await primaryArea();
  let target: { x: number; y: number } | null = null;
  try {
    const saved = JSON.parse(localStorage.getItem("widgetTopLeft") ?? "null") as { x: number; y: number } | null;
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      // Wholly on the nearest screen, however it was left.
      const screen = await nearestArea(saved.x + width / 2, saved.y + height / 2, availableMonitors);
      target = screen ? fitInside({ x: saved.x, y: saved.y, width, height }, screen) : null;
    }
  } catch {
    // An unreadable saved position is the same as none.
  }
  if (!target && bounds) target = { x: bounds.x + bounds.width - width - 24, y: bounds.y + 24 };
  if (target && shouldPosition(await sessionKind())) await window.setPosition(new LogicalPosition(Math.round(target.x), Math.round(target.y)));
}

/**
 * The usable part of the monitor nearest the point (the one holding it, when one does), so a thing
 * that has been dragged beyond every screen is pulled back to the closest one.
 */
async function nearestArea(
  x: number,
  y: number,
  availableMonitors: () => Promise<Parameters<typeof area>[0][]>,
): Promise<Area | null> {
  let best: Area | null = null;
  let bestDistance = Infinity;
  for (const monitor of await availableMonitors()) {
    const a = area(monitor);
    const distance = Math.hypot(Math.max(a.x - x, 0, x - (a.x + a.width)), Math.max(a.y - y, 0, y - (a.y + a.height)));
    if (distance < bestDistance) {
      best = a;
      bestDistance = distance;
    }
  }
  return best;
}

/** How far `box` must move (logical pixels) to lie wholly on the usable screen nearest it. Zero when it already does. */
export async function pushBackOnScreen(box: Box): Promise<{ dx: number; dy: number }> {
  if (!isTauri) return { dx: 0, dy: 0 };
  const { availableMonitors } = await api();
  const screen = await nearestArea(box.x + box.width / 2, box.y + box.height / 2, availableMonitors);
  if (!screen) return { dx: 0, dy: 0 };
  const fitted = fitInside(box, screen);
  return { dx: fitted.x - box.x, dy: fitted.y - box.y };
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

/** Remembers where the user drags the desktop card. */
export async function rememberWidgetPosition(): Promise<() => void> {
  if (!isWindows()) return classicRememberWidgetPosition();
  if (!isTauri) return () => {};
  const { getCurrentWindow } = await api();
  const window = getCurrentWindow();
  await keepOnScreen(null);
  let latest = 0;
  return window.onMoved(async ({ payload }) => {
    const move = ++latest;
    const [scale, size] = await Promise.all([window.scaleFactor(), window.outerSize()]);
    let at = { x: payload.x / scale, y: payload.y / scale };
    // The card never leaves the screen, even while being dragged.
    const push = await pushBackOnScreen({ x: at.x, y: at.y, width: size.width / scale, height: size.height / scale });
    if (move !== latest) return;
    if (Math.abs(push.dx) > pushThreshold() || Math.abs(push.dy) > pushThreshold()) {
      at = { x: at.x + push.dx, y: at.y + push.dy };
      const { LogicalPosition } = await api();
      await window.setPosition(new LogicalPosition(Math.round(at.x), Math.round(at.y)));
    }
    localStorage.setItem("widgetTopLeft", JSON.stringify(at));
  });
}

// ---- Mac and Linux ---------------------------------------------------------------------------
// The island and card as they were before the Windows changes, kept word for word so those
// systems behave exactly as they always have. Only Windows takes the code above.

/** Where the app last put the island itself, in physical pixels (Mac and Linux). */
let islandTarget: { x: number; y: number } | null = null;

/** Starts a drag of the island by the pointer. Linux only; a failure just leaves the island where it is. */
async function classicDragIsland(): Promise<void> {
  if (!isTauri || !isLinux()) return;
  try {
    await (await api()).getCurrentWindow().startDragging();
  } catch {
    // Nothing to do: the island stays put.
  }
}

/**
 * Like placeTopCenter, but on Linux the island stays where the user dragged it, since the desktop
 * there lets windows be moved freely. Other systems keep the fixed top-centre spot. The anchor is
 * kept in logical pixels, which assumes the screens share one scale factor.
 */
async function classicPlaceIsland(width: number, height: number, gap: number): Promise<void> {
  if (!isTauri) return;
  if (!isLinux()) return placeTopCenter(width, height, gap);
  const { getCurrentWindow, LogicalPosition, LogicalSize, availableMonitors } = await api();
  const window = getCurrentWindow();
  clearTimeout(settleTimer);
  // Mid-drag the window is the user's; resizing alone keeps it under the pointer. A size changed
  // then (the island closing as the pointer leaves it) is centred on the drop point once the drag
  // has settled, since nothing else would place it again.
  const sinceDrag = Date.now() - islandDraggedAt;
  const dragging = sinceDrag < ISLAND_SETTLE_MS;
  if (dragging) settleTimer = setTimeout(() => void classicPlaceIsland(width, height, gap).catch(() => {}), ISLAND_SETTLE_MS - sinceDrag);
  const bounds = dragging ? null : await primaryArea();
  const saved = readAnchor();
  const onScreen = saved && bounds ? await isReachable(saved.x - width / 2, saved.y, width, height, availableMonitors) : false;
  const target = bounds ? islandTopLeft(saved, width, gap, bounds, onScreen) : null;
  const position = bounds && target && shouldPosition(await sessionKind()) ? { x: Math.round(target.x), y: Math.round(target.y) } : null;
  // Marked before resizing too, since a resize can also be reported as a move. The window turns
  // logical pixels into physical ones with the scale of the monitor it is on, not the primary's.
  if (position) {
    const scale = await window.scaleFactor();
    islandTarget = { x: Math.round(position.x * scale), y: Math.round(position.y * scale) };
  }
  await window.setSize(new LogicalSize(Math.ceil(width), Math.ceil(height)));
  if (position) await window.setPosition(new LogicalPosition(position.x, position.y));
}

/** Remembers where the user drags the island (its horizontal centre and top edge). Linux only. */
async function classicRememberIslandPosition(): Promise<() => void> {
  if (!isTauri || !isLinux()) return () => {};
  const { getCurrentWindow } = await api();
  const window = getCurrentWindow();
  let latest = 0;
  return window.onMoved(async ({ payload }) => {
    if (isAppMove(payload, islandTarget ? [islandTarget] : [])) return;
    islandDraggedAt = Date.now();
    const move = ++latest;
    try {
      const [scale, size] = await Promise.all([window.scaleFactor(), window.outerSize()]);
      // A drag reports many moves, and their answers can come back out of order; keep the last.
      if (move !== latest) return;
      localStorage.setItem("islandAnchor", JSON.stringify({ x: payload.x / scale + size.width / scale / 2, y: payload.y / scale }));
    } catch {
      // Not saving one move only means the island comes back to the previous spot.
    }
  });
}

/** Where the user last left the desktop card, if that is still on a screen; otherwise its top right. */
async function classicPlaceWidget(width: number, height: number): Promise<void> {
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
    if (shownWidth >= 80 && shownHeight >= 40) return true;
  }
  return false;
}

/** Remembers where the user drags the desktop card. */
async function classicRememberWidgetPosition(): Promise<() => void> {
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
