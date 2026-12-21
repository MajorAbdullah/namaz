import type { AppSettings, IslandShape, WidgetHome } from "../app";
import { isTauri } from "../platform/runtime";

/** What the island's right-click menu can do; each is the app's own business, not the menu's. */
export interface IslandMenuActions {
  setShape: (shape: IslandShape) => void;
  setStaysOnTop: (on: boolean) => void;
  setHome: (home: WidgetHome) => void;
  moveToTopCentre: () => void;
  openSettings: () => void;
  close: () => void;
}

export const SHAPES: { id: IslandShape; label: string }[] = [
  { id: "capsule", label: "Capsule" },
  { id: "circle", label: "Circle" },
  { id: "squircle", label: "Rounded square" },
  { id: "tall", label: "Tall pill" },
  { id: "clock", label: "Analogue clock: classic" },
  { id: "clockBold", label: "Analogue clock: bold hands" },
  { id: "clockRing", label: "Analogue clock: ring" },
  { id: "clockOpen", label: "Analogue clock: open ring" },
];

/** The entries of the menu, apart from how they are drawn, so they can be checked without a window. */
export function islandMenuEntries(settings: Pick<AppSettings, "islandShape" | "islandStaysOnTop">, actions: IslandMenuActions) {
  return {
    shapes: SHAPES.map((shape) => ({
      id: `shape-${shape.id}`,
      text: shape.label,
      checked: settings.islandShape === shape.id,
      action: () => actions.setShape(shape.id),
    })),
    onTop: { id: "on-top", text: "Keep above other windows", checked: settings.islandStaysOnTop, action: () => actions.setStaysOnTop(!settings.islandStaysOnTop) },
    toTaskbar: { id: "to-taskbar", text: "Move to the taskbar", action: () => actions.setHome("taskbar") },
    toNotifications: { id: "to-notifications", text: "Show only in notifications", action: () => actions.setHome("notifications") },
    reset: { id: "reset", text: "Move to the top centre", action: actions.moveToTopCentre },
    settings: { id: "settings", text: "Settings…", action: actions.openSettings },
    close: { id: "close", text: "Close the widget", action: actions.close },
  };
}

/** Opens the menu at the pointer, the way any Windows context menu opens. */
export async function showIslandMenu(settings: Pick<AppSettings, "islandShape" | "islandStaysOnTop">, actions: IslandMenuActions): Promise<void> {
  if (!isTauri) return;
  const { CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu } = await import("@tauri-apps/api/menu");
  const entries = islandMenuEntries(settings, actions);
  const shape = await Submenu.new({ text: "Shape", items: await Promise.all(entries.shapes.map((entry) => CheckMenuItem.new(entry))) });
  const menu = await Menu.new({
    items: [
      shape,
      await CheckMenuItem.new(entries.onTop),
      await MenuItem.new(entries.reset),
      await MenuItem.new(entries.toTaskbar),
      await MenuItem.new(entries.toNotifications),
      await PredefinedMenuItem.new({ item: "Separator" }),
      await MenuItem.new(entries.settings),
      await MenuItem.new(entries.close),
    ],
  });
  await menu.popup();
}

/** The right-click menu of the widget in the taskbar: where it lives, Settings, and closing it. */
export async function showTaskbarMenu(actions: { setHome: (home: WidgetHome) => void; openSettings: () => void; close: () => void }): Promise<void> {
  if (!isTauri) return;
  const { Menu, MenuItem, PredefinedMenuItem } = await import("@tauri-apps/api/menu");
  const menu = await Menu.new({
    items: [
      await MenuItem.new({ id: "to-screen", text: "Show on the screen instead", action: () => actions.setHome("screen") }),
      await MenuItem.new({ id: "to-notifications", text: "Show only in notifications", action: () => actions.setHome("notifications") }),
      await PredefinedMenuItem.new({ item: "Separator" }),
      await MenuItem.new({ id: "settings", text: "Settings…", action: actions.openSettings }),
      await MenuItem.new({ id: "close", text: "Close the widget", action: actions.close }),
    ],
  });
  await menu.popup();
}
