//! 版本比较与链接白名单（纯逻辑，不依赖 tauri / 网络）。
//!
//! 单独成文件是为了能脱离 Tauri 依赖直接跑单元测试
//! （`rustc --test src-tauri/src/update_core.rs`）。

/// 解析版本号：`v0.2.0` / `0.2.0` / `0.2.0-beta.1` → (0,2,0)
/// 解析不了的部分按 0 处理（保守：宁可说不更新，也不误报）。
pub fn parse_version(v: &str) -> (u64, u64, u64) {
    let s = v.trim();
    let s = s.strip_prefix('v').or_else(|| s.strip_prefix('V')).unwrap_or(s);
    // 预发布后缀（-beta.1）不参与比较
    let core = s.split(['-', '+']).next().unwrap_or(s);
    let mut out = [0u64; 3];
    for (i, part) in core.split('.').take(3).enumerate() {
        out[i] = part.trim().parse::<u64>().unwrap_or(0);
    }
    (out[0], out[1], out[2])
}

/// latest 是否比 current 新
pub fn is_newer(latest: &str, current: &str) -> bool {
    let l = parse_version(latest);
    let c = parse_version(current);
    l > c
}

/// 截断发布说明，去掉超长内容
pub fn clean_notes(raw: &str) -> String {
    let t = raw.trim();
    if t.is_empty() {
        return String::new();
    }
    let mut s: String = t.chars().take(400).collect();
    if t.chars().count() > 400 {
        s.push('…');
    }
    s.replace('\r', "")
}

/// 链接是否允许打开：只允许本仓库的发布页（https）。
/// 换行 / 引号 / 百分号一律拒绝 —— 它们是命令注入面。
pub fn url_allowed(url: &str, owner: &str, repo: &str) -> bool {
    let allowed_prefix = format!("https://github.com/{owner}/{repo}/releases");
    url.starts_with(&allowed_prefix)
        && !url.contains('\r')
        && !url.contains('\n')
        && !url.contains('"')
        && !url.contains('%')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_comparison() {
        assert!(is_newer("v0.2.0", "0.1.0"));
        assert!(is_newer("0.1.1", "0.1.0"));
        assert!(is_newer("1.0.0", "0.9.9"));
        assert!(!is_newer("0.1.0", "0.1.0"));
        assert!(!is_newer("v0.1.0", "0.1.0"));
        assert!(!is_newer("v0.0.9", "0.1.0"));
        // 预发布后缀不参与比较：0.2.0-beta 比 0.1.0 新
        assert!(is_newer("v0.2.0-beta.1", "0.1.0"));
    }

    #[test]
    fn version_parsing_handles_garbage() {
        assert_eq!(parse_version("v1.2.3"), (1, 2, 3));
        assert_eq!(parse_version("1.2"), (1, 2, 0));
        assert_eq!(parse_version("1"), (1, 0, 0));
        assert_eq!(parse_version(""), (0, 0, 0));
        assert_eq!(parse_version("not-a-version"), (0, 0, 0));
    }

    #[test]
    fn notes_are_truncated_and_cleaned() {
        assert_eq!(clean_notes(""), "");
        assert_eq!(clean_notes("  hi  "), "hi");
        let long = "x".repeat(500);
        let out = clean_notes(&long);
        assert_eq!(out.chars().count(), 401, "超长要截断并加省略号");
        assert!(out.ends_with('…'));
    }

    #[test]
    fn only_release_pages_can_be_opened() {
        let (o, r) = ("TTcheng", "fntune");
        assert!(url_allowed("https://github.com/TTcheng/fntune/releases/tag/v0.2.0", o, r));
        assert!(!url_allowed("https://evil.example/x", o, r));
        assert!(!url_allowed("https://github.com/other/repo", o, r));
        assert!(!url_allowed("file:///C:/Windows/System32/x.exe", o, r));
        assert!(!url_allowed("https://github.com/TTcheng/fntune/releases\r\ncalc", o, r));
        assert!(!url_allowed("https://github.com/TTcheng/fntune/releases\"", o, r));
    }
}
