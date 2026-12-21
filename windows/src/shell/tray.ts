import type { TrayIcon } from "@tauri-apps/api/tray";
import { isLinux } from "../platform/os";
import { isTauri } from "../platform/runtime";

export interface TrayActions {
  togglePopover: (anchor: { x: number; y: number }) => void;
  openSettings: () => void;
  toggleWidget: () => void;
  /** Windows: where the widget lives. */
  setHome?: (home: "screen" | "tray" | "notifications") => void;
  quit: () => void;
}

type MenuEntry = { id: string; text: string; enabled?: boolean; action?: () => void } | { item: "Separator" };

/**
 * The tray menu. On Linux there are no clicks on the icon and no tooltip, so the menu opens on
 * any click and starts with a way to the popover and a line saying what is next.
 */
export function buildMenuItems(linux: boolean, actions: TrayActions, status: string, showPopover: () => void): MenuEntry[] {
  const setHome = actions.setHome;
  const common: MenuEntry[] = [
    { id: "settings", text: "Settings…", action: actions.openSettings },
    { id: "widget", text: "Show or Hide Widget", action: actions.toggleWidget },
    // Windows: the way back to the widget on the screen, from the tray or from notifications only.
    ...(setHome
      ? ([
          { id: "home-screen", text: "Widget on the screen", action: () => setHome("screen") },
          { id: "home-tray", text: "Widget in the tray only", action: () => setHome("tray") },
          { id: "home-notifications", text: "Notifications only", action: () => setHome("notifications") },
        ] as MenuEntry[])
      : []),
    { item: "Separator" },
    { id: "quit", text: "Quit Namaz", action: actions.quit },
  ];
  if (!linux) return common;
  return [
    { id: "show", text: "Show Prayer Times", action: showPopover },
    { id: "status", text: status || "Namaz", enabled: false },
    { item: "Separator" },
    ...common,
  ];
}

/** Where the popover opens with no tray click to anchor it: the top-right of the primary monitor. */
export async function topRightAnchor(): Promise<{ x: number; y: number }> {
  try {
    const { primaryMonitor } = await import("@tauri-apps/api/window");
    const monitor = await primaryMonitor();
    if (!monitor) return { x: 0, y: 0 };
    // The monitor's last column, not the first one past it, which belongs to any monitor on its
    // right. placeAbove opens downwards when the anchor is at the top edge, and keeps it on screen.
    return { x: monitor.position.x + monitor.size.width - 1, y: monitor.position.y };
  } catch {
    // The popover still opens, in the corner of whichever screen placeAbove falls back to.
    return { x: 0, y: 0 };
  }
}

/**
 * The tray icon. A Windows tray cannot show text beside its icon, so what the Mac menu bar shows
 * (the next prayer, a countdown, "Dhuhr ends in 12m") goes in its tooltip, and the icon gets a
 * red dot while an alarm rings.
 */
export class Tray {
  private icon: TrayIcon | null = null;
  private plain: { rgba: Uint8Array; width: number; height: number } | null = null;
  private ringing = false;
  private tooltip = "Namaz";
  private statusItem: { setText: (text: string) => Promise<void> } | null = null;

  async start(actions: TrayActions, showsWidget: () => boolean): Promise<void> {
    if (!isTauri) return;
    const { TrayIcon } = await import("@tauri-apps/api/tray");
    const { Menu } = await import("@tauri-apps/api/menu");
    const { defaultWindowIcon } = await import("@tauri-apps/api/app");

    // A page that reloads (as in development) must not leave its old icon behind or fail to make a new one.
    try {
      await (await TrayIcon.getById("namaz"))?.close();
    } catch {
      // There was none to replace.
    }
    const image = await defaultWindowIcon();
    if (image) {
      const size = await image.size();
      this.plain = { rgba: await image.rgba(), width: size.width, height: size.height };
    }
    const linux = isLinux();
    const menu = await Menu.new({
      items: buildMenuItems(linux, actions, this.tooltip, () => void topRightAnchor().then(actions.togglePopover)),
    });
    if (linux) this.statusItem = await menu.get("status");
    this.icon = await TrayIcon.new({
      id: "namaz",
      icon: image ?? undefined,
      tooltip: this.tooltip,
      menu,
      showMenuOnLeftClick: linux,
      action: (event) => {
        if (event.type === "Click" && event.button === "Left" && event.buttonState === "Up") {
          actions.togglePopover({ x: event.position.x, y: event.position.y });
        }
      },
    });
    void showsWidget;
  }

  /** Updates what the tooltip says and whether the icon wears its alarm dot. */
  async update(title: string, ringing: boolean): Promise<void> {
    if (!this.icon) return;
    const tooltip = title ? `Namaz · ${title}` : "Namaz";
    if (tooltip !== this.tooltip) {
      this.tooltip = tooltip;
      await this.icon.setTooltip(tooltip).catch(() => {});
      await this.statusItem?.setText(title || "Namaz").catch(() => {});
    }
    if (ringing !== this.ringing) {
      this.ringing = ringing;
      await this.setIcon(ringing);
    }
  }

  private async setIcon(withDot: boolean): Promise<void> {
    if (!this.icon || !this.plain) return;
    try {
      const { Image } = await import("@tauri-apps/api/image");
      const { rgba, width, height } = this.plain;
      if (!withDot) {
        await this.icon.setIcon(await Image.new(rgba, width, height));
        return;
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
      const radius = Math.max(4, Math.round(width * 0.2));
      context.fillStyle = "#e5384a";
      context.strokeStyle = "#ffffff";
      context.lineWidth = Math.max(1, radius * 0.25);
      context.beginPath();
      context.arc(width - radius - 1, radius + 1, radius, 0, Math.PI * 2);
      context.fill();
      context.stroke();
      const dotted = context.getImageData(0, 0, width, height);
      await this.icon.setIcon(await Image.new(new Uint8Array(dotted.data.buffer), width, height));
    } catch {
      // The tooltip still says what is happening.
    }
  }
}
