# Changelog

What changed in each version of Namaz, newest first.

## Unreleased

Windows only. The Mac and Linux apps are unchanged.

### New

- **Move the island anywhere (Windows).** Drag it to any place on the screen and it stays there,
  also after a restart. Double-click it, or choose **Move to the top centre** from its menu, to put
  it back.
- **Choose the island's shape (Windows).** Right-click the island, or go to Settings, General.
  Besides the capsule there is a circle, a rounded square and a tall pill, which show the prayer's
  icon, the time left and its name one above the other, and an analogue clock with the time left
  in front of it.
- **A right-click menu on the island (Windows).** Change its shape, keep it above other windows or
  not, move it back to the top centre, open Settings, or close it.
- **Let clicks pass through (Windows).** With **Let clicks pass through the island while it is
  closed** on, the closed island never gets in the way of a browser tab or a button under it. Rest
  the pointer on it to open it.
- **Keep the island above other windows, or not (Windows).** An alarm or a warning still brings it
  to the front.
- **A notification at each warning step (Windows).** As a prayer's time runs out, a notification
  is also posted, and it stays in the notification panel. Turn it off in Settings, Running Out.
- **Time left in the tray tooltip (Windows).** It now reads, for example, "Maghrib 6:16 PM · in
  1h 19m".

### Improved

- **The island opens when the pointer rests on it (Windows),** not as soon as the pointer crosses
  it on the way to a tab or a menu, and it never opens while you drag it.
- **It stays on the screen (Windows).** Neither the island nor the card can be dragged off the
  screen: the drag stops at the edge, without shaking, and the taskbar is kept clear. Near an
  edge or a corner the island opens towards the room there is, and closes back onto the spot it
  opened from.
- **A smaller island (Windows).** Windows has no notch to fit around, so the closed island is a
  small capsule, just big enough for the icon, the prayer's name and the countdown, which are
  never cut short.
- **Easier to read when open (Windows).** The prayer and its countdown are shown as large as on the
  card, and the margins are even all round.
- **NOW in the strip of times (Windows).** On the card and the open island, the current prayer's
  tile says NOW.
- **Tidier Settings (Windows).** Only the options for the widget you use are shown.
- **Lighter at rest (Windows).** While the pointer is away from the island, the island stops
  watching for it, and the tray's window rests while hidden and closes after five minutes unused.
  At rest Namaz uses slightly less of the processor than 1.4.1, with the same memory.

### Fixed

- **No flicker (Windows).** The island no longer disappears for a moment when you point at it, and
  opening and closing no longer stutter.
- **No jumping back (Windows).** The island no longer jumps back to the top after you move it, and
  is no longer moved by being minimized.
- **A warning can no longer leave the island open (Windows).** If you pressed Prayed while a
  warning had briefly opened the island, it could stay open for good.
- **The tray icon always appears (Windows).** The app was not allowed to read its own icon, so the
  tray icon could fail to appear. Linux may need the same permission
  (`core:app:allow-default-window-icon`); it is left unchanged there.

## 1.4.1 (5 December 2026)

- **The screen cover stays up (Mac).** The cover could disappear, for example when the app was
  hidden with another app's Hide Others, and then not come back. It can no longer be hidden, it
  appears on every Stage Manager stage, and it is put back on top when you change Space or app,
  and once a second.
- **Locked down while the cover is up (Mac).** Namaz comes to the front, and app switching
  (Command-Tab), Hide, the Dock, the menu bar and, on macOS 27, hot corners are turned off. The
  ways out are holding **Prayed**, and **Command-Q**; the cover also goes when the prayer's time
  ends.
- **Windows and Linux.** There are no code changes; they are rebuilt under the new version number.

## 1.4.0 (23 October 2026)

- **Namaz for Linux.** The same app now runs on Linux, from the system tray: the prayer times, the
  adhan, **Prayed** marks, the end-of-time alerts and the screen cover, and the same settings.
  Download `Namaz-1.4.0-linux-amd64.deb` (Debian, Ubuntu) or
  `Namaz-1.4.0-linux-x86_64.AppImage` (any 64-bit distribution) from the release. The tray cannot
  be clicked on every desktop, so the menu shows the next prayer instead. For the adhan, install
  the GStreamer plugins (`gstreamer1.0-plugins-good`, and `gstreamer1.0-libav` for the recording
  itself). On Wayland the island cannot be placed, and the way out of the screen cover is
  **Ctrl+Alt+Q** inside it or its Quit button.
- **The island opens when you click it (Mac).** It used to open as soon as the pointer touched it,
  which happened every time you reached for the menu bar next to the notch. Now click it to open
  it, and click it again or move the pointer away to close it. Alarms and end-of-time warnings
  still open it by themselves. On Windows the island still opens when you point at it.

## 1.3.1 (14 October 2026)

- **Much lighter on the battery and memory (Mac).** Namaz used about 15% of a processor core
  while doing nothing, and its memory grew by roughly 2 MB every second until the app was quit.
  The cause was the rolling animation on the countdown digits, which ran every second. The
  countdown now simply changes. At rest the app uses under 1% of a core and stays at about 24 MB.

## 1.3.0 (8 October 2026)

- **Namaz for Windows.** The same app now runs on Windows 10 and later, from the system tray:
  the prayer times, the adhan, **Prayed** marks, the end-of-time alerts and the screen cover, and
  the same settings. Windows has no notch, so the island is a pill at the top of the screen; a
  tray icon cannot show text, so what the Mac shows in the menu bar is in the icon's tooltip; and
  **Ctrl+Alt+Q** takes the place of ⌘Q as the way out of the screen cover. Download
  `Namaz-1.3.0-windows-setup.exe` from the release.
- The Mac app is unchanged.

## 1.2.1 (7 October 2026)

- **No more quitting at midnight.** The app could close by itself when the day changed, and take
  the island with it until you opened it again. It now keeps running through midnight, and when
  the clock or time zone changes.

## 1.2.0 (6 October 2026)

- **Mark a prayer as prayed.** Press **Prayed** on the island, the card or the menu bar popover,
  and a tick appears beside that prayer. In the popover you can tick or untick any prayer that
  has started.
- **A warning as a prayer's time runs out.** For a prayer you have not marked, the island and card
  turn gold 20 minutes before its time ends, then amber at 15, orange at 10 and red at 5. They
  pulse, a chime sounds at each step, and the menu bar counts down, unless you have set it to
  show only the icon. Asr counts down to 20 minutes before Maghrib, when its time is disliked,
  not to Maghrib itself.
- **A cover over the screen for the last 10 minutes.** Every screen is covered with a setting sun
  that sinks as the time runs out. Press and hold **Prayed** for three seconds to clear it, or
  press ⌘Q to quit Namaz. Turn the cover or the alerts off in Settings → Running Out.
- **Quiet the alerts for a while.** Pause them for an hour, the rest of today, 3 days or 7 days
  from the popover or Settings. They come back by themselves.

## 1.1.1 (5 October 2026)

- **See at a glance which alarms are off.** In the island and the compact card, a prayer whose
  alarm is switched off now has a small crossed-out bell on its column. Before, the only way to
  tell was to open the menu bar popover or Settings, so an alarm turned off by accident went
  unnoticed until it failed to ring.

## 1.1 (5 October 2026)

- **Set any prayer to any time.** Settings → Calculation → Adjust Times now has a time field for
  each prayer: type the time you want, or use the arrows. Before, a time could only be moved by
  up to 30 minutes either way.
- An adjusted prayer shows how far it has been moved, with a Reset link to undo it.
- The adjustment is kept as a difference from the calculated time, so it carries over to every
  day and keeps following the sun. Adjustments made in 1.0 are kept.

## 1.0 (4 October 2026)

The first release.

- Menu bar item showing the next prayer, with the day's timetable and a bell for each prayer.
- Island at the MacBook notch, in the manner of the iPhone's Dynamic Island, which opens into
  the timetable when pointed at. Or a card on the desktop that can be dragged anywhere.
- The adhan at each prayer time, with a Stop button, and an optional reminder beforehand.
- Location from Location Services or a chosen city; eleven calculation methods; Standard or
  Hanafi Asr; the Hijri date and the Qibla bearing.
- Runs on Apple Silicon and Intel Macs, macOS 14 or later.
