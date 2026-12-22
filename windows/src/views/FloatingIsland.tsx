import { useEffect, useRef, useState } from "preact/hooks";
import { Urgency, type PrayerEvent } from "../core";
import { sendCommand } from "../platform/bus";
import { islandCollapsedSize, islandHoverDelays, islandWindowSize, setIslandShape } from "../platform/os";
import { publishEvent } from "../platform/bus";
import { showIslandMenu } from "../shell/islandMenu";
import { HOVER_START, hoverStep } from "../shell/hover";
import { POINTER_FAR_MS, distanceToBox, dragIsland, isDragGesture, nextLookIn, placeIsland, rememberIslandPosition, resetIslandPosition, setClickThrough, watchPointer, type PointerWatch } from "../shell/windowing";
import { isTauri } from "../platform/runtime";
import { clockHands } from "./analogClock";
import { ISLAND, IslandContent, islandSize } from "./Island";
import { useCardContent, useNow, useSnapshot } from "./hooks";

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** How far, in pixels, the pointer may drift between looks and still count as resting. */
const STILL_PX = 3;

/** How long the island's window must have sat still, after being dragged, before it is put right. */
const SETTLE_MS = 700;

/**
 * The island on Windows. Its window never changes size or place when the island opens or closes:
 * it is always big enough for the island open, sits where the island's place puts it, and lets
 * clicks through to whatever is beneath everywhere except on the island itself. Opening and
 * closing are then only things drawn inside the window, which cannot flicker, slide or hiccup the
 * way resizing and moving a transparent window does. Mac and Linux keep the original island.
 */
export function FloatingIsland() {
  const snapshot = useSnapshot();
  const now = useNow(snapshot);
  const content = useCardContent(snapshot, now);
  const [hovered, setHovered] = useState(false);
  const [peeking, setPeeking] = useState(false);
  // Where the closed island sits in the window: in the middle unless the window had to be pushed back from a screen edge.
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [placing, setPlacing] = useState(false);
  const previousUrgency = useRef<Urgency>(Urgency.calm);
  const pressedAt = useRef<{ x: number; y: number } | null>(null);
  /** Set by pressing on the closed island: whoever presses on it means to move it, so it stays shut until the pointer has left. */
  const grabbed = useRef(false);

  const ringing = content?.headline.kind === "ringing";
  const urgency = content?.urgency ?? Urgency.calm;
  const open = hovered || peeking || ringing;
  const clickThrough = snapshot?.settings.islandClickThrough === true;

  // The shape the user chose sets the closed island's size, here and wherever the window is placed.
  const shape = snapshot?.settings.islandShape ?? "capsule";
  setIslandShape(shape);
  const pill = islandCollapsedSize();
  const panel = islandSize(true, ringing);
  // Opening from the bottom of the screen, the island grows upward, so it still covers where it was.
  const panelTop = Math.min(offset.y, Math.max(0, offset.y + pill.height - panel.height));

  // A warning that begins or grows more urgent opens the island for a moment, so the change of
  // colour is not missed.
  useEffect(() => {
    if (urgency > previousUrgency.current) setPeeking(true);
    previousUrgency.current = urgency;
  }, [urgency]);
  // The moment ends by itself. Its own effect, so a change of urgency during it (Prayed pressed
  // while it is open, say) cannot cancel the closing and leave the island open for good.
  useEffect(() => {
    if (!peeking) return;
    const stop = setTimeout(() => setPeeking(false), 6000);
    return () => clearTimeout(stop);
  }, [peeking]);

  // What the watcher below needs to know, which it cannot get from a render that is already over.
  const live = useRef({ open, offset, pill, panel, panelTop, clickThrough });
  live.current = { open, offset, pill, panel, panelTop, clickThrough };

  // A new shape changes the island's size, so the window is put right round it.
  const firstShape = useRef(true);
  useEffect(() => {
    if (firstShape.current) return void (firstShape.current = false);
    void place().catch(() => {});
  }, [shape]);

  /** Puts the window where the island's place says, and learns where the island then sits in it. */
  const place = useRef(async (reset = false) => {
    const win = islandWindowSize();
    let hidden = false;
    // The window and what it shows cannot change at one instant, so if the island's place in it
    // changes, the island waits out the move unseen rather than be caught jumping.
    const hide = async (next: { x: number; y: number }) => {
      const current = live.current.offset;
      if (Math.abs(next.x - current.x) < 1 && Math.abs(next.y - current.y) < 1) return;
      hidden = true;
      setPlacing(true);
      await pause(50);
    };
    const placed = reset ? await resetIslandPosition(win.width, win.height, ISLAND.gap) : await placeIsland(win.width, win.height, ISLAND.gap, hide);
    if (placed) setOffset({ x: Math.round(placed.x), y: Math.round(placed.y) });
    if (hidden) {
      await pause(50);
      setPlacing(false);
    }
  }).current;

  useEffect(() => {
    void place().catch(() => {});
    let cancelled = false;
    let stop = () => {};
    void rememberIslandPosition()
      .then((unlisten) => (cancelled ? unlisten() : (stop = unlisten)))
      .catch(() => {});
    return () => {
      cancelled = true;
      stop();
    };
  }, []);

  // Watches the pointer: opens and closes the island by it, lets clicks through everywhere but on
  // the island, and puts the window right after the island has been dragged to a new place.
  useEffect(() => {
    const delays = islandHoverDelays();
    let stopped = false;
    let busy = false;
    let state = HOVER_START;
    let ignoring: boolean | null = null;
    let lastWindow: { x: number; y: number } | null = null;
    let lastPointer: { x: number; y: number } | null = null;
    let movedAt = 0;
    let watch: PointerWatch | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The app's native side says when the pointer comes within reach of the island's window and
    // when it leaves. While it is away and the island is shut, the island does not look at all.
    let near = true;
    let resting = false;
    const unlisteners: (() => void)[] = [];
    const setNear = (value: boolean) => {
      near = value;
      if (near && resting && !stopped) {
        resting = false;
        loop();
      }
    };
    if (isTauri) {
      void (async () => {
        const [{ listen }, { invoke }] = await Promise.all([import("@tauri-apps/api/event"), import("@tauri-apps/api/core")]);
        const unlisten = await listen<boolean>("island-near", ({ payload }) => setNear(payload));
        if (stopped) return unlisten();
        unlisteners.push(unlisten);
        setNear(await invoke<boolean>("island_near").catch(() => true));
      })().catch(() => {});
    }
    // Looked for often while the pointer is on or near the island (or the island is open, held or
    // being moved), and only now and then while it is far away, which is nearly all the time.
    let delay = 60;
    const tick = async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        watch ??= await watchPointer();
        const at = await watch?.read();
        if (!at || stopped) return;
        const here = live.current;
        const box = here.open
          ? { x: 0, y: here.panelTop, width: here.panel.width, height: here.panel.height }
          : { x: here.offset.x, y: here.offset.y, width: here.pill.width, height: here.pill.height };
        const inside = at.x >= box.x && at.x < box.x + box.width && at.y >= box.y && at.y < box.y + box.height;
        delay = nextLookIn(distanceToBox(at, box), here.open || grabbed.current || pressedAt.current !== null || movedAt !== 0);

        // Resting is what asks for the island to open; a pointer still travelling is not, and neither
        // is one that has pressed on the island to move it.
        const still = !lastPointer || Math.hypot(at.x - lastPointer.x, at.y - lastPointer.y) <= STILL_PX;
        lastPointer = { x: at.x, y: at.y };
        if (!inside) grabbed.current = false;
        const next = grabbed.current && !here.open ? { hovered: false, since: 0 } : hoverStep(state, inside, Date.now(), delays, still);
        if (next.hovered !== state.hovered) setHovered(next.hovered);
        state = next;

        // Everything but the island lets clicks through. With "let clicks pass through while closed"
        // chosen, the closed island does too: it still opens when the pointer rests on it.
        const wantIgnore = !inside || (!here.open && here.clickThrough);
        if (wantIgnore !== ignoring) {
          ignoring = wantIgnore;
          void setClickThrough(wantIgnore);
        }

        // The window moved without the app moving it: the island was dragged. Once it has sat
        // still for a moment, put the window right (back inside the screen) and keep the island put.
        if (lastWindow && (lastWindow.x !== at.window.x || lastWindow.y !== at.window.y)) movedAt = Date.now();
        lastWindow = at.window;
        if (movedAt && Date.now() - movedAt >= SETTLE_MS && !pressedAt.current) {
          movedAt = 0;
          await place();
          await watch?.refresh();
          const after = await watch?.read();
          lastWindow = after ? after.window : null;
        }
      } finally {
        busy = false;
      }
    };
    const loop = () => {
      void tick()
        .catch(() => {})
        .finally(() => {
          if (stopped) return;
          // Far from the island and nothing going on: wait to be told the pointer is near.
          if (!near && delay === POINTER_FAR_MS) return void (resting = true);
          timer = setTimeout(loop, delay);
        });
    };
    loop();
    return () => {
      stopped = true;
      clearTimeout(timer);
      watch?.stop();
      unlisteners.forEach((unlisten) => unlisten());
    };
  }, []);

  if (!content) return null;
  return (
    <div
      class="window-fill"
      onContextMenu={(event) => {
        event.preventDefault();
        const settings = snapshot!.settings;
        const patch = (change: Partial<typeof settings>) => sendCommand({ type: "patchSettings", patch: change });
        void showIslandMenu(settings, {
          setShape: (islandShape) => patch({ islandShape }),
          setStaysOnTop: (islandStaysOnTop) => patch({ islandStaysOnTop }),
          moveToTopCentre: () => void place(true).catch(() => {}),
          openSettings: () => void publishEvent("open-settings"),
          close: () => patch({ showsWidget: false }),
        }).catch(() => {});
      }}
      // The island can be moved by dragging it, except by its buttons, and put back by double-clicking.
      onDblClick={(event) => {
        if ((event.target as Element).closest("button")) return;
        const win = islandWindowSize();
        void resetIslandPosition(win.width, win.height, ISLAND.gap)
          .then((placed) => placed && setOffset({ x: Math.round(placed.x), y: Math.round(placed.y) }))
          .catch(() => {});
      }}
      onMouseDown={(event) => {
        if (event.button === 0 && !live.current.open) grabbed.current = true;
        pressedAt.current = event.button === 0 && !(event.target as Element).closest("button") ? { x: event.screenX, y: event.screenY } : null;
      }}
      onMouseMove={(event) => {
        // Only a press that moves is a drag, so a click on the island stays a click.
        const from = pressedAt.current;
        if (!from || (event.buttons & 1) === 0) return void (pressedAt.current = null);
        if (isDragGesture(from, { x: event.screenX, y: event.screenY })) {
          pressedAt.current = null;
          void dragIsland();
        }
      }}
      onMouseUp={() => (pressedAt.current = null)}
    >
      <IslandContent
        content={content}
        expanded={open}
        offset={offset}
        panelTop={panelTop}
        placing={placing}
        clock={shape.startsWith("clock") ? clockHands(now, snapshot!.timeZone) : undefined}
        onPrayed={(event: PrayerEvent) => sendCommand({ type: "setPrayed", prayed: true, event })}
        onStop={() => sendCommand({ type: "stopAlarm" })}
      />
    </div>
  );
}
