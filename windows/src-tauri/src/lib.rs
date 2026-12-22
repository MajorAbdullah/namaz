//! The shell around Namaz's web views: the plugins they use, a native clock tick, and the few
//! things a web page cannot do for itself. Everything the app decides lives in `src/`.

use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, RunEvent};

/// Switches for exercising the app without waiting for a real prayer time, read from the
/// environment:
///
/// ```text
/// NAMAZ_FAKE_NOW=2026-10-04T18:15:50+05:00   start the clock at this instant
/// NAMAZ_TZ=Asia/Karachi                      use this time zone instead of the computer's
/// NAMAZ_MUTE=1                               play alarm sounds at zero volume
/// ```
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Diagnostics {
    fake_now: Option<String>,
    time_zone: Option<String>,
    mute: bool,
}

fn read_diagnostics(var: impl Fn(&str) -> Option<String>) -> Diagnostics {
    let nonempty = |name: &str| var(name).filter(|value| !value.trim().is_empty());
    Diagnostics {
        fake_now: nonempty("NAMAZ_FAKE_NOW"),
        time_zone: nonempty("NAMAZ_TZ"),
        mute: var("NAMAZ_MUTE").is_some(),
    }
}

#[tauri::command]
fn diagnostics() -> Diagnostics {
    read_diagnostics(|name| std::env::var(name).ok())
}

/// What kind of desktop session this is. Wayland ignores where windows are asked to go and never
/// delivers global shortcuts, so the pages skip or back those up there. `XDG_SESSION_TYPE` is what
/// the login manager says; `WAYLAND_DISPLAY` covers sessions started without one. `GDK_BACKEND=x11`
/// comes first: it runs the app through XWayland, where windows can be placed as on X11.
fn read_session_kind(var: impl Fn(&str) -> Option<String>) -> &'static str {
    if var("GDK_BACKEND").is_some_and(|value| value.trim().to_ascii_lowercase().starts_with("x11")) {
        return "x11";
    }
    match var("XDG_SESSION_TYPE").map(|value| value.trim().to_ascii_lowercase()).as_deref() {
        Some("wayland") => "wayland",
        Some("x11") => "x11",
        _ if var("WAYLAND_DISPLAY").is_some_and(|value| !value.trim().is_empty()) => "wayland",
        _ if var("DISPLAY").is_some_and(|value| !value.trim().is_empty()) => "x11",
        _ => "other",
    }
}

#[tauri::command]
fn session_kind() -> &'static str {
    if cfg!(target_os = "linux") {
        read_session_kind(|name| std::env::var(name).ok())
    } else {
        "other"
    }
}

/// Whether the pointer is near the island's window now, for an island page that has just loaded
/// and has not yet heard. Elsewhere than Windows the island always watches for itself.
#[tauri::command]
fn island_near() -> bool {
    #[cfg(windows)]
    return island::NEAR.load(std::sync::atomic::Ordering::Relaxed);
    #[cfg(not(windows))]
    true
}

/// Windows: tells the island when the pointer comes near it and when it goes away, so the island
/// can stop looking for the pointer itself while it is far away, which is nearly all the time.
/// Looking here is two calls to Windows and wakes nothing else; the island's own look goes through
/// the web view, the browser process and this one.
#[cfg(windows)]
mod island {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::Duration;
    use tauri::{AppHandle, Emitter, Manager};
    use windows_sys::Win32::Foundation::{HWND, POINT, RECT};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetCursorPos, GetWindowRect, IsWindowVisible};

    pub static NEAR: AtomicBool = AtomicBool::new(true);

    /// How often to look, and how far around the window counts as near, in physical pixels. The
    /// margin is wide enough that a quick pointer is seen before it reaches the island.
    const EVERY: Duration = Duration::from_millis(100);
    const MARGIN: i32 = 260;

    pub fn near(point: (i32, i32), window: (i32, i32, i32, i32), margin: i32) -> bool {
        let (left, top, right, bottom) = window;
        point.0 >= left - margin && point.0 < right + margin && point.1 >= top - margin && point.1 < bottom + margin
    }

    pub fn watch(handle: AppHandle) {
        std::thread::spawn(move || {
            let mut window: Option<isize> = None;
            let mut told: Option<bool> = None;
            loop {
                std::thread::sleep(EVERY);
                if handle.get_webview_window("island").is_none() {
                    window = None;
                    told = None;
                    continue;
                }
                // Asked once per island window: asking Tauri goes through the main thread.
                if window.is_none() {
                    window = handle.get_webview_window("island").and_then(|w| w.hwnd().ok()).map(|h| h.0 as isize);
                    told = None;
                }
                let Some(hwnd) = window else { continue };
                let mut rect = RECT { left: 0, top: 0, right: 0, bottom: 0 };
                let mut point = POINT { x: 0, y: 0 };
                // SAFETY: plain reads of a window handle that may have gone, which Windows reports.
                let found = unsafe { GetWindowRect(hwnd as HWND, &mut rect) } != 0;
                if !found {
                    window = None;
                    continue;
                }
                let visible = unsafe { IsWindowVisible(hwnd as HWND) } != 0;
                let pointed = unsafe { GetCursorPos(&mut point) } != 0;
                // Where the pointer cannot be read (a secure desktop), the island goes on watching.
                let is_near = !pointed || (visible && near((point.x, point.y), (rect.left, rect.top, rect.right, rect.bottom), MARGIN));
                NEAR.store(is_near, Ordering::Relaxed);
                if told != Some(is_near) && handle.emit_to("island", "island-near", is_near).is_ok() {
                    told = Some(is_near);
                }
            }
        });
    }
}

/// The part of a window (logical pixels from its top-left corner) that must stay on screen while
/// the window is dragged: the closed island inside the island's larger window, say.
#[derive(serde::Deserialize, Clone, Copy, Debug, PartialEq)]
// Read only by the Windows code below.
#[cfg_attr(not(windows), allow(dead_code))]
pub struct Grip {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// Windows: from now on, dragging the calling window stops where `grip` (or, with none, the whole
/// window) meets the edge of the screen the pointer is on. Elsewhere the pages push it back.
#[tauri::command]
fn keep_on_screen(window: tauri::WebviewWindow, grip: Option<Grip>) {
    #[cfg(windows)]
    if let Ok(hwnd) = window.hwnd() {
        drag::hold(&window, hwnd.0 as isize, grip);
    }
    #[cfg(not(windows))]
    let _ = (window, grip);
}

/// Windows: keeps a dragged window on screen inside Windows' own drag. The pages used to move the
/// window back after each step past an edge, but the drag then moved it out again at once, so it
/// shook. Here the place Windows proposes is corrected before the window is ever drawn there
/// (WM_MOVING), so the window just stops at the edge while the pointer goes on.
#[cfg(windows)]
mod drag {
    use super::Grip;
    use std::collections::HashMap;
    use std::sync::Mutex;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
    use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows_sys::Win32::UI::HiDpi::GetDpiForWindow;
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetCursorPos, WM_MOVING, WM_NCDESTROY};

    /// Each held window's grip, by window handle; None for the whole window.
    static GRIPS: Mutex<Option<HashMap<isize, Option<Grip>>>> = Mutex::new(None);
    const SUBCLASS_ID: usize = 0x4e41_4d5a;

    pub fn hold(window: &tauri::WebviewWindow, hwnd: isize, grip: Option<Grip>) {
        let first = {
            let mut grips = GRIPS.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            grips.get_or_insert_with(HashMap::new).insert(hwnd, grip).is_none()
        };
        if first {
            // A window's procedure can only be hooked from the thread that owns it.
            let _ = window.run_on_main_thread(move || unsafe {
                SetWindowSubclass(hwnd as HWND, Some(procedure), SUBCLASS_ID, 0);
            });
        }
    }

    /// How far to move a window (left, top, right, bottom) so that its grip, at `grip` from its
    /// corner, lies inside `area`. A grip wider or taller than the area keeps to its left or top.
    pub fn correction(window: (i32, i32, i32, i32), grip: (i32, i32, i32, i32), area: (i32, i32, i32, i32)) -> (i32, i32) {
        let along = |start: i32, size: i32, low: i32, high: i32| {
            if start < low || size > high - low {
                low - start
            } else if start + size > high {
                high - (start + size)
            } else {
                0
            }
        };
        let (gx, gy, gw, gh) = grip;
        (along(window.0 + gx, gw, area.0, area.2), along(window.1 + gy, gh, area.1, area.3))
    }

    unsafe extern "system" fn procedure(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM, _id: usize, _data: usize) -> LRESULT {
        if message == WM_NCDESTROY {
            if let Some(grips) = GRIPS.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).as_mut() {
                grips.remove(&(hwnd as isize));
            }
        }
        let result = DefSubclassProc(hwnd, message, wparam, lparam);
        if message != WM_MOVING || lparam == 0 {
            return result;
        }
        let grip = match GRIPS.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).as_ref().and_then(|g| g.get(&(hwnd as isize)).copied()) {
            Some(grip) => grip,
            None => return result,
        };
        // SAFETY: for WM_MOVING, lparam points at the window's proposed place, which may be changed.
        let rect = &mut *(lparam as *mut RECT);
        let scale = match GetDpiForWindow(hwnd) {
            0 => 1.0,
            dpi => dpi as f64 / 96.0,
        };
        let grip = match grip {
            Some(g) => ((g.x * scale).round() as i32, (g.y * scale).round() as i32, (g.width * scale).round() as i32, (g.height * scale).round() as i32),
            None => (0, 0, rect.right - rect.left, rect.bottom - rect.top),
        };
        // The screen the pointer is on, less the taskbar: the window can still be carried to another.
        let mut point = POINT { x: 0, y: 0 };
        if GetCursorPos(&mut point) == 0 {
            return result;
        }
        let mut info: MONITORINFO = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(MonitorFromPoint(point, MONITOR_DEFAULTTONEAREST), &mut info) == 0 {
            return result;
        }
        let work = info.rcWork;
        let (dx, dy) = correction((rect.left, rect.top, rect.right, rect.bottom), grip, (work.left, work.top, work.right, work.bottom));
        rect.left += dx;
        rect.right += dx;
        rect.top += dy;
        rect.bottom += dy;
        1
    }
}

/// Quits the whole app. The windows cannot, since the hidden one that runs it must outlive them.
#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

/// WebKitGTK, the web view on Linux, ignores the `--autoplay-policy` argument WebView2 is given and
/// refuses to play sound that no click started, which is every adhan. Its own setting allows it.
/// Set on each page load, so windows made later from script get it too.
#[cfg(target_os = "linux")]
fn allow_sound_without_a_click<R: tauri::Runtime>(webview: &tauri::Webview<R>) {
    let _ = webview.with_webview(|platform| {
        use webkit2gtk::{SettingsExt, WebViewExt};
        if let Some(settings) = platform.inner().settings() {
            settings.set_media_playback_requires_user_gesture(false);
        }
    });
}

pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "linux")]
    let builder = builder.on_page_load(|webview, _| allow_sound_without_a_click(webview));
    let app = builder
        // Opening Namaz again while it runs shows its settings, as on the Mac.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _ = app.emit("second-instance", ());
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![diagnostics, quit_app, session_kind, island_near, keep_on_screen])
        .setup(|app| {
            // A native tick about once a second. The window that keeps time is hidden, and a
            // hidden web view may hold back its own timers, but not messages sent to it.
            let handle = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_secs(1));
                let _ = handle.emit("beat", ());
            });
            #[cfg(windows)]
            island::watch(app.handle().clone());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Namaz");

    app.run(|_app, event| {
        // Closing every visible window must not end the app: it lives in the tray. Only
        // `quit_app` (an explicit exit, which carries a code) does.
        if let RunEvent::ExitRequested { api, code, .. } = event {
            if code.is_none() {
                api.prevent_exit();
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn the_pointer_is_near_inside_the_margin_and_not_beyond() {
        let window = (100, 0, 500, 200);
        assert!(island::near((300, 100), window, 260));
        assert!(island::near((100 - 260, 459), window, 260));
        assert!(!island::near((100 - 261, 100), window, 260));
        assert!(!island::near((300, 200 + 260), window, 260));
    }
    #[cfg(windows)]
    #[test]
    fn a_dragged_window_stops_where_its_grip_meets_the_edge() {
        let area = (0, 0, 1920, 1040);
        // The grip (a 120 by 40 island at 140, 0 in a 400 by 200 window) is kept inside the area.
        assert_eq!(drag::correction((100, 100, 500, 300), (140, 0, 120, 40), area), (0, 0));
        assert_eq!(drag::correction((-200, 100, 200, 300), (140, 0, 120, 40), area), (60, 0));
        assert_eq!(drag::correction((1700, 1020, 2100, 1220), (140, 0, 120, 40), area), (-40, -20));
        // The window around the grip may hang over the edge.
        assert_eq!(drag::correction((-140, -10, 260, 190), (140, 10, 120, 40), area), (0, 0));
        // A grip bigger than the screen keeps to its top-left.
        assert_eq!(drag::correction((50, 50, 2050, 1150), (0, 0, 2000, 1100), area), (-50, -50));
    }
    use std::collections::HashMap;

    fn env(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let map: HashMap<String, String> = pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        move |name| map.get(name).cloned()
    }

    #[test]
    fn nothing_set_means_a_normal_run() {
        assert_eq!(
            read_diagnostics(env(&[])),
            Diagnostics { fake_now: None, time_zone: None, mute: false }
        );
    }

    #[test]
    fn each_switch_is_read_by_its_name() {
        let diagnostics = read_diagnostics(env(&[
            ("NAMAZ_FAKE_NOW", "2026-10-04T18:15:50+05:00"),
            ("NAMAZ_TZ", "Asia/Karachi"),
            ("NAMAZ_MUTE", "1"),
        ]));
        assert_eq!(diagnostics.fake_now.as_deref(), Some("2026-10-04T18:15:50+05:00"));
        assert_eq!(diagnostics.time_zone.as_deref(), Some("Asia/Karachi"));
        assert!(diagnostics.mute);
    }

    #[test]
    fn an_empty_value_is_the_same_as_none() {
        assert_eq!(read_diagnostics(env(&[("NAMAZ_FAKE_NOW", "  ")])).fake_now, None);
    }

    #[test]
    fn the_session_type_names_the_session() {
        assert_eq!(read_session_kind(env(&[("XDG_SESSION_TYPE", "wayland")])), "wayland");
        assert_eq!(read_session_kind(env(&[("XDG_SESSION_TYPE", "X11")])), "x11");
        // XWayland sets DISPLAY as well; the session type wins.
        assert_eq!(
            read_session_kind(env(&[("XDG_SESSION_TYPE", "wayland"), ("DISPLAY", ":0")])),
            "wayland"
        );
    }

    #[test]
    fn without_a_session_type_the_displays_decide() {
        assert_eq!(read_session_kind(env(&[("WAYLAND_DISPLAY", "wayland-0"), ("DISPLAY", ":0")])), "wayland");
        assert_eq!(read_session_kind(env(&[("DISPLAY", ":0")])), "x11");
        assert_eq!(read_session_kind(env(&[("XDG_SESSION_TYPE", "tty")])), "other");
        assert_eq!(read_session_kind(env(&[])), "other");
    }

    #[test]
    fn an_x11_backend_on_wayland_is_x11() {
        let session = |backend| read_session_kind(env(&[("XDG_SESSION_TYPE", "wayland"), ("DISPLAY", ":0"), ("GDK_BACKEND", backend)]));
        assert_eq!(session("x11"), "x11");
        assert_eq!(session("x11,wayland"), "x11");
        assert_eq!(session("wayland"), "wayland");
    }
}
