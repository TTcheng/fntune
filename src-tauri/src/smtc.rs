//! Windows 系统媒体控制（SMTC）
//!
//! WebView2 不把 `navigator.mediaSession` 映射到 Windows 的 SMTC，
//! 因此需要在原生侧维护一个会话：设置曲目信息、播放状态、进度。
//!
//! API 位于 `windows` crate 0.52 的 `Windows::Media::Control`（较新版本已移除该模块）。

use serde::{Deserialize, Serialize};
use std::sync::Mutex;

#[cfg(target_os = "windows")]
mod imp {
    use super::*;
    use windows::core::HSTRING;
    use windows::Foundation::Collections::PropertySet;
    use windows::Foundation::TimeSpan;
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSession,
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackInfo,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    };
    use windows::Media::MediaPlaybackType;

    static SESSION: Mutex<Option<GlobalSystemMediaTransportControlsSession>> = Mutex::new(None);

    /// 取得（或创建）当前 SMTC 会话
    fn ensure_session() -> Option<GlobalSystemMediaTransportControlsSession> {
        let mut guard = SESSION.lock().unwrap();
        if let Some(s) = guard.as_ref() {
            return Some(s.clone());
        }
        // RequestAsync 返回 IAsyncOperation；这里只取 manager 的当前会话。
        // 注意：manager 需在 STA 线程创建，Tauri 命令运行在主线程（Windows 上是 STA）。
        let op = GlobalSystemMediaTransportControlsSessionManager::RequestAsync().ok()?;
        let mgr = wait(op)?;
        let session = mgr.GetCurrentSession().ok()?;
        *guard = Some(session.clone());
        Some(session)
    }

    /// 等待 WinRT IAsyncOperation 完成（轮询 Status）
    fn wait<T>(mut op: windows::Foundation::IAsyncOperation<T>) -> Option<T> {
        loop {
            match op.Status() {
                Ok(windows::Foundation::AsyncStatus::Completed) => return op.GetResults().ok(),
                Ok(_) => std::thread::sleep(std::time::Duration::from_millis(25)),
                Err(_) => return None,
            }
        }
    }

    /// 设置曲目信息（标题/艺人/专辑）
    pub fn set_metadata(title: &str, artist: &str, album: &str) -> Result<(), String> {
        let session = ensure_session().ok_or("无法创建 SMTC 会话")?;
        let mut props = PropertySet::new().map_err(|e| e.to_string())?;
        props
            .Insert(HSTRING::from("System.Media.Metadata.Title"), HSTRING::from(title))
            .map_err(|e| e.to_string())?;
        props
            .Insert(HSTRING::from("System.Media.Metadata.Artist"), HSTRING::from(artist))
            .map_err(|e| e.to_string())?;
        if !album.is_empty() {
            props
                .Insert(HSTRING::from("System.Media.Metadata.AlbumTitle"), HSTRING::from(album))
                .map_err(|e| e.to_string())?;
        }
        session
            .TrySetMediaPropertiesAsync(props)
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    /// 设置播放状态与进度
    pub fn set_state(playing: bool, position: f64, duration: f64) -> Result<(), String> {
        let session = ensure_session().ok_or("无法创建 SMTC 会话")?;
        let info = GlobalSystemMediaTransportControlsSessionPlaybackInfo::default();
        let status = if playing {
            GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing
        } else {
            GlobalSystemMediaTransportControlsSessionPlaybackStatus::Paused
        };
        info.SetPlaybackStatus(status).ok();
        info.SetPlaybackType(windows::Foundation::IReference::from(&MediaPlaybackType::Music))
            .ok();
        session.SetPlaybackInfo(&info).map_err(|e| e.to_string())?;

        let tl = session.GetTimelineProperties().map_err(|e| e.to_string())?;
        tl.SetStartTime(TimeSpan::from(0)).ok();
        tl.SetEndTime(TimeSpan::from((duration * 10_000_000.0) as i64)).ok();
        tl.SetPosition(TimeSpan::from((position * 10_000_000.0) as i64)).ok();
        tl.SetMinSeekTime(TimeSpan::from(0)).ok();
        tl.SetMaxSeekTime(TimeSpan::from((duration * 10_000_000.0) as i64)).ok();
        session.SetTimelineProperties(&tl).map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn is_available() -> bool {
        ensure_session().is_some()
    }
}

/// 非 Windows 平台的空实现
#[cfg(not(target_os = "windows"))]
mod imp {
    pub fn set_metadata(_t: &str, _a: &str, _al: &str) -> Result<(), String> {
        Err("仅 Windows 支持系统媒体控制".into())
    }
    pub fn set_state(_p: bool, _pos: f64, _dur: f64) -> Result<(), String> {
        Err("仅 Windows 支持系统媒体控制".into())
    }
    pub fn is_available() -> bool {
        false
    }
}

/// 前端上报的媒体状态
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

/// 更新系统媒体控制状态
#[tauri::command]
pub fn smtc_update(state: MediaState) -> Result<(), String> {
    if !state.title.is_empty() {
        imp::set_metadata(&state.title, &state.artist, &state.album)?;
    }
    imp::set_state(state.playing, state.position, state.duration)
}

/// 查询 SMTC 是否可用
#[tauri::command]
pub fn smtc_available() -> bool {
    imp::is_available()
}
