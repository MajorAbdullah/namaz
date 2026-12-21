import { useEffect, useRef } from "preact/hooks";
import { Countdown } from "../app";
import { publishEvent, sendCommand } from "../platform/bus";
import { isTauri } from "../platform/runtime";
import { showTaskbarMenu } from "../shell/islandMenu";
import { TASKBAR_WIDGET_WIDTH } from "../shell/windows";
import { clampX, currentWindow, isDragGesture, placeTaskbarWidget, primaryStrip } from "../shell/windowing";
import { Icon, prayerIcon } from "./icons";
import { skyTheme, urgencyColor, urgencyIcon } from "./theme";
import { useCardContent, useNow, useSnapshot } from "./hooks";

const SAVED_X = "taskbarX";

function savedX(): number | null {
  const value = Number(localStorage.getItem(SAVED_X));
  return localStorage.getItem(SAVED_X) !== null && Number.isFinite(value) ? value : null;
}

/**
 * The widget on Windows when it lives in the taskbar: a small tile in the empty part of the bar,
 * left of the tray, drawn like one of the taskbar's own buttons. It shows the next prayer and
 * how long is left, opens the prayer times when clicked, and can be dragged along the bar.
 */
export function TaskbarWindow() {
  const snapshot = useSnapshot();
  const now = useNow(snapshot);
  const content = useCardContent(snapshot, now);
  const pressed = useRef<{ x: number; y: number } | null>(null);
  const dragging = useRef(false);

  useEffect(() => {
    if (!isTauri) return;
    let stopped = false;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const put = async () => {
      if (!stopped) await placeTaskbarWidget(TASKBAR_WIDGET_WIDTH, savedX()).catch(() => {});
    };
    void put();
    // The taskbar can come up over the widget, or move when the screen changes: look again now and then.
    const again = setInterval(() => {
      if (!dragging.current) void put();
    }, 4000);
    let stopMoved: (() => void) | undefined;
    void currentWindow().then(async (window) => {
      stopMoved = await window?.onMoved(() => {
        if (!dragging.current) return;
        // Once a drag has settled, the widget goes back onto the bar and remembers how far along it was left.
        clearTimeout(settle);
        settle = setTimeout(async () => {
          dragging.current = false;
          const strip = await primaryStrip();
          const at = await window.outerPosition();
          const scale = await window.scaleFactor();
          if (strip) localStorage.setItem(SAVED_X, String(clampX(at.x / scale, strip, TASKBAR_WIDGET_WIDTH)));
          await put();
        }, 350);
      });
    });
    return () => {
      stopped = true;
      clearInterval(again);
      clearTimeout(settle);
      stopMoved?.();
    };
  }, []);

  if (!snapshot || !content) return null;
  const kind = content.headline.kind;
  const warning = content.warning !== null;
  const next = content.rows.find((row) => row.state === "next");
  const accent = urgencyColor(content.urgency) ?? skyTheme(content.period).glow;
  const icon = kind === "ringing" ? "bellRinging" : warning ? urgencyIcon(content.urgency) : next ? prayerIcon(next.prayer) : "moonStars";
  const name = kind === "unavailable" ? "Namaz" : warning ? (content.openTitle ?? content.headline.title) : content.headline.title;
  const time = kind === "upcoming" ? Countdown.precise(content.remaining) : kind === "ringing" ? "now" : "No times";

  const openTimes = async () => {
    const window = await currentWindow();
    if (!window) return;
    const at = await window.outerPosition();
    const size = await window.outerSize();
    // The prayer times open above the widget, over the middle of it.
    await publishEvent("toggle-popover", { x: at.x + size.width / 2, y: at.y });
  };

  return (
    <div class="taskbar-frame">
      <div
        class={`taskbar-tile ${kind === "ringing" ? "taskbar-ringing" : ""}`}
        style={warning ? { boxShadow: `inset 0 0 0 1.5px ${urgencyColor(content.urgency)}` } : undefined}
        title={snapshot.menuBarTitle || "Namaz"}
        onContextMenu={(event) => {
          event.preventDefault();
          const patch = (change: Record<string, unknown>) => sendCommand({ type: "patchSettings", patch: change });
          void showTaskbarMenu({
            setHome: (widgetHome) => patch({ widgetHome }),
            openSettings: () => void publishEvent("open-settings"),
            close: () => patch({ showsWidget: false }),
          }).catch(() => {});
        }}
        onMouseDown={(event) => {
          if (event.button === 0) pressed.current = { x: event.screenX, y: event.screenY };
        }}
        onMouseMove={(event) => {
          const from = pressed.current;
          if (!from || !isDragGesture(from, { x: event.screenX, y: event.screenY })) return;
          pressed.current = null;
          dragging.current = true;
          void currentWindow().then((window) => window?.startDragging().catch(() => {}));
        }}
        onMouseUp={(event) => {
          if (event.button === 0 && pressed.current) void openTimes();
          pressed.current = null;
        }}
        onMouseLeave={() => (pressed.current = null)}
      >
        <span class={`taskbar-icon ${kind === "ringing" ? "ring-bell" : ""}`} style={{ color: accent }}>
          <Icon name={icon} size={16} />
        </span>
        <span class="taskbar-name">{name}</span>
        <span class="digits taskbar-time" style={{ color: urgencyColor(content.urgency) ?? undefined }}>
          {time}
        </span>
      </div>
    </div>
  );
}
