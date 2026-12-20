//! 托盘驻留：关闭窗口时隐藏到托盘；托盘菜单负责显示主窗口、播放控制与真正退出。
//!
//! 播放控制复用原生 SMTC 那套 `fntune:smtc` 事件，前端用同一个状态机处理。

use std::sync::{Mutex, OnceLock};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};

pub(crate) struct TrayLabels {
    pub(crate) show: &'static str,
    pub(crate) toggle: &'static str,
    pub(crate) prev: &'static str,
    pub(crate) next: &'static str,
    pub(crate) quit: &'static str,
}

struct TrayItems {
    show: MenuItem<tauri::Wry>,
    toggle: MenuItem<tauri::Wry>,
    prev: MenuItem<tauri::Wry>,
    next: MenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
}

static TRAY_ITEMS: OnceLock<Mutex<Option<TrayItems>>> = OnceLock::new();

/// 规范化前端传入的 locale；未知值回退到简体中文。
pub(crate) fn normalize_locale(locale: &str) -> &'static str {
    match locale {
        "zh-TW" => "zh-TW",
        "en-US" => "en-US",
        _ => "zh-CN",
    }
}

/// 每种语言的托盘菜单标签，顺序固定便于测试。
pub(crate) fn labels_for(locale: &str) -> TrayLabels {
    match normalize_locale(locale) {
        "zh-TW" => TrayLabels {
            show: "顯示主視窗",
            toggle: "播放 / 暫停",
            prev: "上一首",
            next: "下一首",
            quit: "結束 FnTune",
        },
        "en-US" => TrayLabels {
            show: "Show main window",
            toggle: "Play / Pause",
            prev: "Previous",
            next: "Next",
            quit: "Quit FnTune",
        },
        _ => TrayLabels {
            show: "显示主窗口",
            toggle: "播放 / 暂停",
            prev: "上一首",
            next: "下一首",
            quit: "退出 FnTune",
        },
    }
}

/// 更新已创建托盘菜单的文本。必须在主线程调用。
pub(crate) fn apply_locale(locale: &str) -> bool {
    let labels = labels_for(locale);
    let Some(store) = TRAY_ITEMS.get() else { return false; };
    let Ok(guard) = store.lock() else { return false; };
    let Some(items) = guard.as_ref() else { return false; };
    let mut ok = true;
    ok &= items.show.set_text(labels.show).is_ok();
    ok &= items.toggle.set_text(labels.toggle).is_ok();
    ok &= items.prev.set_text(labels.prev).is_ok();
    ok &= items.next.set_text(labels.next).is_ok();
    ok &= items.quit.set_text(labels.quit).is_ok();
    ok
}

/// 前端启动和切换语言时调用；真正更新排到主线程执行。
#[tauri::command]
pub fn tray_set_locale(app: AppHandle, locale: String) {
    let code = normalize_locale(&locale).to_string();
    let _ = app.run_on_main_thread(move || {
        if !apply_locale(&code) {
            eprintln!("[tray] set locale failed: {code}");
        }
    });
}

/// 在 setup 里调用（主线程）：创建托盘图标与右键菜单。
pub fn setup(app: &tauri::App) -> tauri::Result<()> {
    let labels = labels_for("zh-CN");
    let show = MenuItem::with_id(app, "show", labels.show, true, None::<&str>)?;
    let toggle = MenuItem::with_id(app, "toggle", labels.toggle, true, None::<&str>)?;
    let prev = MenuItem::with_id(app, "prev", labels.prev, true, None::<&str>)?;
    let next = MenuItem::with_id(app, "next", labels.next, true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", labels.quit, true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &toggle, &prev, &next, &sep, &quit])?;

    let mut builder = TrayIconBuilder::new()
        .menu(&menu)
        .tooltip("FnTune")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show_main(app),
            "toggle" => {
                let _ = app.emit("fntune:smtc", "toggle");
            }
            "prev" => {
                let _ = app.emit("fntune:smtc", "previous");
            }
            "next" => {
                let _ = app.emit("fntune:smtc", "next");
            }
            "quit" => crate::request_exit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            let activate = matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } | TrayIconEvent::DoubleClick {
                    button: MouseButton::Left,
                    ..
                }
            );
            if activate {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    let store = TRAY_ITEMS.get_or_init(|| Mutex::new(None));
    if let Ok(mut guard) = store.lock() {
        *guard = Some(TrayItems { show, toggle, prev, next, quit });
    }
    Ok(())
}

/// 显示并聚焦主窗口（托盘点击、单实例二次启动都用它）。
pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn locale_falls_back_to_simplified_chinese() {
        assert_eq!(normalize_locale("zh-CN"), "zh-CN");
        assert_eq!(normalize_locale("auto"), "zh-CN");
        assert_eq!(normalize_locale("ja-JP"), "zh-CN");
    }

    #[test]
    fn tray_labels_cover_three_languages() {
        let zh = labels_for("zh-CN");
        let tw = labels_for("zh-TW");
        let en = labels_for("en-US");
        assert_eq!(zh.show, "显示主窗口");
        assert_eq!(tw.show, "顯示主視窗");
        assert_eq!(en.toggle, "Play / Pause");
        assert_eq!(labels_for("unknown").show, "显示主窗口");
    }
}
