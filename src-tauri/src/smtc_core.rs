//! SMTC 纯逻辑：不引用 windows / tauri，可在任意平台单独跑测试。
//!
//! 这里只放「能被单元测试证明」的部分：时间轴单位换算、系统按钮到前端动作的映射、
//! 元数据变化的判定。真正的 WinRT 调用在 `smtc.rs` 的 windows 分支里。

/// 秒 → 100ns tick（SMTC 的 `TimeSpan.Duration` 单位）。
/// 负数、NaN、无穷大一律按 0 处理；超出 i64 的有限值饱和到 i64::MAX。
pub fn ticks(secs: f64) -> i64 {
    if !secs.is_finite() || secs <= 0.0 {
        return 0;
    }
    let t = (secs * 10_000_000.0).round();
    if t >= i64::MAX as f64 {
        i64::MAX
    } else {
        t as i64
    }
}

/// Windows `SystemMediaTransportControlsButton` 的数值 → 前端动作名。
/// 数值与 WinRT 枚举保持一致：0 Play / 1 Pause / 2 Stop / 4 FastForward / 5 Rewind / 6 Next / 7 Previous。
/// 其余按钮（Record / ChannelUp / ChannelDown）返回 None，前端不处理。
pub fn action_for_button(code: i32) -> Option<&'static str> {
    Some(match code {
        0 => "play",
        1 => "pause",
        2 => "stop",
        4 => "forward",
        5 => "rewind",
        6 => "next",
        7 => "previous",
        _ => return None,
    })
}

/// 规范化后的曲目元数据（去掉首尾空白，空字段保留为空串）。
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Meta {
    pub title: String,
    pub artist: String,
    pub album: String,
}

impl Meta {
    pub fn from_parts(title: &str, artist: &str, album: &str) -> Self {
        Self {
            title: title.trim().to_string(),
            artist: artist.trim().to_string(),
            album: album.trim().to_string(),
        }
    }
}

/// 只有元数据真的变了才调用 DisplayUpdater.Update()，避免每秒进度 tick 都重刷面板。
pub fn meta_changed(prev: Option<&Meta>, next: &Meta) -> bool {
    prev != Some(next)
}

/// 标题为空时给系统面板一个兜底名，避免显示空白。
pub fn display_title(title: &str) -> &str {
    let t = title.trim();
    if t.is_empty() {
        "FnTune"
    } else {
        t
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ticks_converts_seconds_to_100ns() {
        assert_eq!(ticks(0.0), 0);
        assert_eq!(ticks(3.5), 35_000_000);
        assert_eq!(ticks(338.55), 3_385_500_000);
    }

    #[test]
    fn ticks_rejects_invalid_and_saturates_huge_values() {
        assert_eq!(ticks(-1.0), 0);
        assert_eq!(ticks(f64::NAN), 0);
        assert_eq!(ticks(f64::INFINITY), 0);
        assert_eq!(ticks(1e300), i64::MAX);
    }

    #[test]
    fn buttons_map_to_frontend_actions() {
        assert_eq!(action_for_button(0), Some("play"));
        assert_eq!(action_for_button(1), Some("pause"));
        assert_eq!(action_for_button(2), Some("stop"));
        assert_eq!(action_for_button(4), Some("forward"));
        assert_eq!(action_for_button(5), Some("rewind"));
        assert_eq!(action_for_button(6), Some("next"));
        assert_eq!(action_for_button(7), Some("previous"));
    }

    #[test]
    fn unsupported_buttons_are_ignored() {
        assert_eq!(action_for_button(3), None, "Record");
        assert_eq!(action_for_button(8), None, "ChannelUp");
        assert_eq!(action_for_button(9), None, "ChannelDown");
        assert_eq!(action_for_button(99), None);
    }

    #[test]
    fn metadata_is_trimmed() {
        let m = Meta::from_parts("  晴天 ", " 周杰伦 ", " 叶惠美 ");
        assert_eq!(m.title, "晴天");
        assert_eq!(m.artist, "周杰伦");
        assert_eq!(m.album, "叶惠美");
    }

    #[test]
    fn metadata_diff_only_when_changed() {
        let a = Meta::from_parts("晴天", "周杰伦", "叶惠美");
        let b = Meta::from_parts(" 晴天 ", "周杰伦", "叶惠美");
        let c = Meta::from_parts("七里香", "周杰伦", "七里香");
        assert_eq!(meta_changed(None, &a), true);
        assert_eq!(meta_changed(Some(&a), &b), false);
        assert_eq!(meta_changed(Some(&a), &c), true);
    }

    #[test]
    fn blank_title_falls_back() {
        assert_eq!(display_title(""), "FnTune");
        assert_eq!(display_title("   "), "FnTune");
        assert_eq!(display_title(" 晴天 "), "晴天");
    }
}
