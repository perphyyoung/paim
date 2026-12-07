//! 主窗口显隐与托盘左键判定：托盘、右键菜单、二次启动共用。
//!
//! 不是 `#[tauri::command]`，只在 Rust 侧调用；不进 specta 命令表与 bindings。

use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};

/// 托盘左键判定阈值：点托盘会先夺焦，只有「刚刚失过焦」才说明窗口刚才在前台。
const TRAY_FRONT_GRACE: Duration = Duration::from_secs(1);
static LAST_BLUR: Mutex<Option<Instant>> = Mutex::new(None);

/// 唤起主窗口并聚焦（托盘菜单、二次启动）。
pub fn show_main_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// 把主窗口收回托盘。
pub fn hide_main_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
}

/// 记录主窗口失焦时刻（`WindowEvent::Focused(false)`）。
pub fn note_blur() {
    if let Ok(mut at) = LAST_BLUR.lock() {
        *at = Some(Instant::now());
    }
}

fn last_blur_ago() -> Option<Duration> {
    LAST_BLUR
        .lock()
        .ok()
        .and_then(|at| *at)
        .map(|at| at.elapsed())
}

/// 托盘左键：**刚刚还在前台**才收回，否则唤起并置前。
///
/// 不能用 `is_focused()`：点击托盘时主窗口已经失焦，恒走唤起分支会让前台窗口收不起来。
/// 只按可见性也不行：可见但被别的窗口压住时会误判为收回，用户要点两次。
pub fn toggle_from_tray(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let visible = w.is_visible().unwrap_or(false);
        let minimized = w.is_minimized().unwrap_or(false);
        let blurred_ago = last_blur_ago();
        let hide = tray_should_hide(visible, minimized, blurred_ago);
        crate::log_info!(
            "托盘左键：visible={visible} minimized={minimized} 最近失焦={blurred_ago:?} → {}",
            if hide { "收回" } else { "唤起" }
        );
        if hide {
            hide_main_window(app);
        } else {
            show_main_window(app);
        }
    }
}

/// 纯判定：可见 + 未最小化 + 刚刚失过焦 → 收回；否则唤起。
fn tray_should_hide(visible: bool, minimized: bool, blurred_ago: Option<Duration>) -> bool {
    visible && !minimized && blurred_ago.is_some_and(|ago| ago <= TRAY_FRONT_GRACE)
}

#[cfg(test)]
#[path = "main_window.test.rs"]
mod tests;
