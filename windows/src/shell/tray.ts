import type { TrayIcon } from "@tauri-apps/api/tray";
import { isLinux } from "../platform/os";
import { isTauri } from "../platform/runtime";

/** Windows, with the widget in the taskbar: what the tray icon itself shows. */
export interface Glance {
  text: string;
  color: string;
}

/** The time to a prayer as short as an icon needs: 4:23 over an hour, 23m under, "<1m" in the last minute. */
export function glanceText(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
  return minutes < 1 ? "<1m" : `${minutes}m`;
}

export interface TrayActions {
  togglePopover: (anchor: { x: number; y: number }) => void;
  openSettings: () => void;
  toggleWidget: () => void;
  quit: () => void;
}

type MenuEntry = { id: string; text: string; enabled?: boolean; action?: () => void } | { item: "Separator" };

/**
 * The tray menu. On Linux there are no clicks on the icon and no tooltip, so the menu opens on
 * any click and starts with a way to the popover and a line saying what is next.
 */
export function buildMenuItems(linux: boolean, actions: TrayActions, status: string, showPopover: () => void): MenuEntry[] {
  const common: MenuEntry[] = [
    { id: "settings", text: "Settings…", action: actions.openSettings },
    { id: "widget", text: "Show or Hide Widget", action: actions.toggleWidget },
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
    await (await TrayIcon.getById("namaz").catch(() => null))?.close().catch(() => {});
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
  async update(title: string, ringing: boolean, glance: Glance | null = null): Promise<void> {
    if (!this.icon) return;
    const key = glance ? `${glance.text}|${glance.color}|${ringing}` : `${ringing}`;
    if (key !== this.iconKey) {
      this.iconKey = key;
      if (glance) await this.setGlanceIcon(glance, ringing);
      else await this.setIcon(ringing);
    }
    const tooltip = title ? `Namaz · ${title}` : "Namaz";
    if (tooltip !== this.tooltip) {
      this.tooltip = tooltip;
      await this.icon.setTooltip(tooltip).catch(() => {});
      await this.statusItem?.setText(title || "Namaz").catch(() => {});
    }
    this.ringing = ringing;
  }

  private iconKey = "";

  /** The icon as a small dark tile with the time to the next prayer on it, for the taskbar. */
  private async setGlanceIcon(glance: Glance, ringing: boolean): Promise<void> {
    if (!this.icon) return;
    try {
      const { Image } = await import("@tauri-apps/api/image");
      const size = 64;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext("2d");
      if (!context) return;
      const tile = (inset: number, radius: number) => {
        context.beginPath();
        context.roundRect(inset, inset, size - inset * 2, size - inset * 2, radius);
      };
      context.fillStyle = ringing ? "#c4283a" : "#15171c";
      tile(2, 14);
      context.fill();
      context.strokeStyle = ringing ? "#ffffff" : glance.color;
      context.lineWidth = 4;
      tile(4, 12);
      context.stroke();
      context.fillStyle = "#ffffff";
      context.textAlign = "center";
      context.textBaseline = "middle";
      // Long text such as 4:23 is set a little smaller so it always fits.
      const text = ringing ? "now" : glance.text;
      context.font = `700 ${text.length > 3 ? 27 : 32}px "Segoe UI", sans-serif`;
      context.fillText(text, size / 2, size / 2 + 2, size - 12);
      const data = context.getImageData(0, 0, size, size);
      await this.icon.setIcon(await Image.new(new Uint8Array(data.data.buffer), size, size));
    } catch (error) {
      console.warn("namaz: could not draw the tray icon", error);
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
