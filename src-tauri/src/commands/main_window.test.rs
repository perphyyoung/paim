//! `main_window.rs` 托盘判定的纯逻辑测试。
//! 真点托盘交给手工验收：前台点一次收回、后台点一次置前、最小化 / 托盘中点一次唤起。

use super::{tray_should_hide, TRAY_FRONT_GRACE};
use std::time::Duration;

#[test]
fn tray_left_click_hides_only_when_it_was_just_in_front() {
    assert!(tray_should_hide(
        true,
        false,
        Some(Duration::from_millis(61))
    ));
    assert!(!tray_should_hide(
        true,
        false,
        Some(Duration::from_secs(17))
    ));
}

#[test]
fn tray_grace_is_inclusive_at_the_boundary() {
    assert!(tray_should_hide(true, false, Some(TRAY_FRONT_GRACE)));
    assert!(!tray_should_hide(
        true,
        false,
        Some(TRAY_FRONT_GRACE + Duration::from_millis(1))
    ));
}

#[test]
fn tray_never_hides_when_hidden_minimized_or_never_blurred() {
    assert!(!tray_should_hide(
        false,
        false,
        Some(Duration::from_millis(1))
    ));
    assert!(!tray_should_hide(false, false, None));
    assert!(!tray_should_hide(
        true,
        true,
        Some(Duration::from_millis(1))
    ));
    assert!(!tray_should_hide(true, false, None));
}
