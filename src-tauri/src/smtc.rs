//! Windows 系统媒体控制（SMTC）发布端。
//!
//! 与 `navigator.mediaSession` 并存：原生侧负责把曲目、播放状态和进度发布到
//! Windows 媒体面板 / 锁屏 / 媒体键；WebView2 的桥接是否生效不再影响可用性。
//!
//! 关键点：发布自己的会话要用 `Windows.Media.SystemMediaTransportControls`，
//! 桌面应用必须经 `ISystemMediaTransportControlsInterop::GetForWindow(HWND)` 获取，
//! 而不是 `Windows.Media.Control` 那套「读取其他应用会话」的 API。
//! 该对象绑定创建它的 UI 线程，因此初始化与更新都排到主线程执行。

use serde::{Deserialize, Serialize};

#[path = "smtc_core.rs"]
mod smtc_core;

/// 前端上报的媒体状态（字段名与 client/net.js 的 smtcPayload 对齐）
#[derive(Serialize, Deserialize, Clone, Default)]
pub struct MediaState {
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub artist: String,
    #[serde(default)]
    pub album: String,
    #[serde(default)]
    pub playing: bool,
    #[serde(default)]
    pub position: f64,
    #[serde(default)]
    pub duration: f64,
}

/// 在窗口创建后调用一次；失败只记日志，不影响应用启动（Web 媒体会话仍可用）。
pub fn init(app: &tauri::AppHandle) {
    #[cfg(target_os = "windows")]
    imp::init(app);
    #[cfg(not(target_os = "windows"))]
    let _ = app;
}

/// 更新系统媒体面板。实际写 WinRT 的调用排到主线程执行。
#[tauri::command]
pub fn smtc_update(app: tauri::AppHandle, state: MediaState) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        imp::update(app, state)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, state);
        Err("仅 Windows 支持系统媒体控制".into())
    }
}

/// 原生 SMTC 是否已成功初始化。
#[tauri::command]
pub fn smtc_available() -> bool {
    #[cfg(target_os = "windows")]
    {
        imp::available()
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

#[cfg(target_os = "windows")]
mod imp {
    use super::smtc_core;
    use super::MediaState;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{Mutex, OnceLock};
    use tauri::{AppHandle, Emitter, Manager};
    use windows::core::{factory, HSTRING};
    use windows::Foundation::{TimeSpan, TypedEventHandler};
    use windows::Media::{
        MediaPlaybackStatus, MediaPlaybackType, SystemMediaTransportControls,
        SystemMediaTransportControlsButtonPressedEventArgs,
        SystemMediaTransportControlsTimelineProperties,
    };
    use windows::Win32::System::WinRT::ISystemMediaTransportControlsInterop;

    /// 已经发布到面板的元数据 / 播放状态；只有变化时才刷新 DisplayUpdater。
    struct Applied {
        meta: smtc_core::Meta,
        playing: bool,
    }

    static CONTROLS: OnceLock<SystemMediaTransportControls> = OnceLock::new();
    static APPLIED: Mutex<Option<Applied>> = Mutex::new(None);
    /// 初始化失败后的重试次数上限，避免每 2 秒往 probe.log 里灌一条同样的错误。
    static INIT_TRIES: AtomicUsize = AtomicUsize::new(0);

    fn log(msg: &str) {
        eprintln!("[smtc] {msg}");
        crate::api::append_log_line(&format!("[smtc] {msg}\n"));
    }

    pub fn init(app: &AppHandle) {
        if CONTROLS.get().is_some() {
            return;
        }
        let Some(window) = app.get_webview_window("main") else {
            log("init: 主窗口不存在，跳过");
            return;
        };
        let hwnd = match window.hwnd() {
            Ok(h) => h,
            Err(e) => {
                log(&format!("init: 取窗口句柄失败: {e}"));
                return;
            }
        };
        let interop: ISystemMediaTransportControlsInterop =
            match factory::<SystemMediaTransportControls, ISystemMediaTransportControlsInterop>() {
                Ok(i) => i,
                Err(e) => {
                    log(&format!("init: 取互操作工厂失败: {e}"));
                    return;
                }
            };
        // SAFETY: hwnd 是本进程主窗口的有效句柄，调用发生在主线程。
        let controls: SystemMediaTransportControls = match unsafe { interop.GetForWindow(hwnd) } {
            Ok(c) => c,
            Err(e) => {
                log(&format!("init: GetForWindow 失败: {e}"));
                return;
            }
        };

        let _ = controls.SetIsEnabled(true);
        let _ = controls.SetIsPlayEnabled(true);
        let _ = controls.SetIsPauseEnabled(true);
        let _ = controls.SetIsStopEnabled(true);
        let _ = controls.SetIsNextEnabled(true);
        let _ = controls.SetIsPreviousEnabled(true);
        let _ = controls.SetIsFastForwardEnabled(true);
        let _ = controls.SetIsRewindEnabled(true);
        let _ = controls.SetIsRecordEnabled(false);

        let handle = app.clone();
        let handler = TypedEventHandler::<
            SystemMediaTransportControls,
            SystemMediaTransportControlsButtonPressedEventArgs,
        >::new(move |_sender, args| {
            if let Some(args) = args.as_ref() {
                if let Ok(button) = args.Button() {
                    if let Some(action) = smtc_core::action_for_button(button.0) {
                        let _ = handle.emit("fntune:smtc", action);
                    }
                }
            }
            Ok(())
        });
        match controls.ButtonPressed(&handler) {
            Ok(_token) => {}
            Err(e) => log(&format!("init: 注册 ButtonPressed 失败: {e}")),
        }

        match CONTROLS.set(controls) {
            Ok(()) => log("init: 已发布系统媒体会话"),
            Err(_) => log("init: 会话已被其他线程初始化，忽略重复初始化"),
        }
    }

    /// 命令线程 → 主线程；WinRT 对象创建在 UI 线程，属性写入也放回主线程。
    pub fn update(app: AppHandle, state: MediaState) -> Result<(), String> {
        let main = app.clone();
        app.run_on_main_thread(move || {
            if CONTROLS.get().is_none() && INIT_TRIES.load(Ordering::Relaxed) < 3 {
                INIT_TRIES.fetch_add(1, Ordering::Relaxed);
                init(&main);
            }
            if let Err(e) = apply(&state) {
                log(&format!("update: {e}"));
            }
        })
        .map_err(|e| e.to_string())
    }

    fn apply(state: &MediaState) -> Result<(), String> {
        let controls = CONTROLS.get().ok_or("SMTC 未初始化")?;
        let meta = smtc_core::Meta::from_parts(&state.title, &state.artist, &state.album);
        let mut applied = APPLIED.lock().map_err(|_| "SMTC 状态锁已中毒")?;
        let meta_changed = smtc_core::meta_changed(applied.as_ref().map(|a| &a.meta), &meta);
        let playing_changed = applied.as_ref().map(|a| a.playing) != Some(state.playing);

        if meta_changed {
            let updater = controls.DisplayUpdater().map_err(|e| e.to_string())?;
            updater
                .SetType(MediaPlaybackType::Music)
                .map_err(|e| e.to_string())?;
            let props = updater.MusicProperties().map_err(|e| e.to_string())?;
            props
                .SetTitle(&HSTRING::from(smtc_core::display_title(&state.title)))
                .map_err(|e| e.to_string())?;
            if !meta.artist.is_empty() {
                props
                    .SetArtist(&HSTRING::from(meta.artist.as_str()))
                    .map_err(|e| e.to_string())?;
            }
            if !meta.album.is_empty() {
                props
                    .SetAlbumTitle(&HSTRING::from(meta.album.as_str()))
                    .map_err(|e| e.to_string())?;
            }
            updater.Update().map_err(|e| e.to_string())?;
        }

        if meta_changed || playing_changed {
            let status = if state.playing {
                MediaPlaybackStatus::Playing
            } else {
                MediaPlaybackStatus::Paused
            };
            controls
                .SetPlaybackStatus(status)
                .map_err(|e| e.to_string())?;
        }

        let duration = smtc_core::ticks(state.duration);
        let position = smtc_core::ticks(state.position).min(duration.max(0));
        let timeline =
            SystemMediaTransportControlsTimelineProperties::new().map_err(|e| e.to_string())?;
        timeline
            .SetStartTime(TimeSpan { Duration: 0 })
            .map_err(|e| e.to_string())?;
        timeline
            .SetEndTime(TimeSpan { Duration: duration })
            .map_err(|e| e.to_string())?;
        timeline
            .SetPosition(TimeSpan { Duration: position })
            .map_err(|e| e.to_string())?;
        timeline
            .SetMinSeekTime(TimeSpan { Duration: 0 })
            .map_err(|e| e.to_string())?;
        timeline
            .SetMaxSeekTime(TimeSpan { Duration: duration })
            .map_err(|e| e.to_string())?;
        controls
            .UpdateTimelineProperties(&timeline)
            .map_err(|e| e.to_string())?;

        *applied = Some(Applied {
            meta,
            playing: state.playing,
        });
        Ok(())
    }

    pub fn available() -> bool {
        CONTROLS.get().is_some()
    }
}
