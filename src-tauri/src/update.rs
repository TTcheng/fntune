//! 自动更新检测：查询 GitHub Releases，与当前版本比较。
//!
//! 只做「检测 + 打开下载页」，不静默替换安装包 —— 未签名的安装包
//! 静默替换风险太高（SmartScreen、企业环境），由用户自己决定下载与安装。
//!
//! 服务端是 GitHub 的公开 API：无需鉴权，但有速率限制（未登录 60 次/小时/IP），
//! 所以启动时最多查一次，且失败不打扰用户。
//!
//! 版本比较与链接白名单在 `update_core`（纯逻辑，可单独跑单测）。

use crate::i18n;
use crate::update_core::{clean_notes, is_newer, url_allowed};
use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

/// Release 只从这个仓库取：命令注入与「跳到别的站」的防线都建立在它上面。
const REPO_OWNER: &str = "TTcheng";
const REPO_NAME: &str = "fntune";
const RELEASES_API: &str = "https://api.github.com/repos/TTcheng/fntune/releases/latest";

#[derive(Serialize)]
pub struct UpdateInfo {
    /// 当前版本（Cargo.toml 里的版本号）
    pub current: String,
    /// 最新发布版本（tag，可能带 v 前缀）
    pub latest: String,
    /// 最新版本的发布页
    pub url: String,
    /// 是否有更新
    pub has_update: bool,
    /// 发布说明（截断后）
    pub notes: String,
}

/// 当前应用版本
#[tauri::command]
pub fn app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// 检查更新。网络失败返回 Err（前端提示「检查失败」，不弹错误）。
#[tauri::command]
pub async fn update_check() -> Result<UpdateInfo, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let client = reqwest::blocking::Client::builder()
            .user_agent(crate::api::USER_AGENT)
            .timeout(Duration::from_secs(15))
            .connect_timeout(Duration::from_secs(10))
            .build()
            .map_err(|e| i18n::detail("error.update.clientInit", e))?;
        let resp = client
            .get(RELEASES_API)
            .header("Accept", "application/vnd.github+json")
            .send()
            .map_err(|e| i18n::detail("error.update.github", e))?;
        if !resp.status().is_success() {
            return Err(i18n::params(
                "error.update.http",
                serde_json::json!({ "status": resp.status().as_u16() }),
            ));
        }
        let v: Value = resp
            .json()
            .map_err(|_| i18n::err("error.update.json"))?;
        let tag = v["tag_name"].as_str().unwrap_or("").trim().to_string();
        if tag.is_empty() {
            return Err(i18n::err("error.update.noVersion"));
        }
        // URL 来自网络响应 —— 只接受本仓库发布页，否则退回 releases 列表页
        let url = v["html_url"]
            .as_str()
            .filter(|u| url_allowed(u, REPO_OWNER, REPO_NAME))
            .unwrap_or(&format!(
                "https://github.com/{REPO_OWNER}/{REPO_NAME}/releases"
            ))
            .to_string();
        let notes = clean_notes(v["body"].as_str().unwrap_or(""));
        Ok(UpdateInfo {
            has_update: is_newer(&tag, &current),
            latest: tag,
            current,
            url,
            notes,
        })
    })
    .await
    .map_err(|_| i18n::err("error.update.task"))?
}

/// 在系统默认浏览器里打开下载页。
///
/// 不用 shell 插件：直接起 `cmd /c start`，并且**只允许**指向本仓库
/// 发布页的 https 链接 —— URL 来自网络响应，这里再做一次边界校验。
#[tauri::command]
pub fn open_release_page(url: String) -> Result<(), String> {
    if !url_allowed(&url, REPO_OWNER, REPO_NAME) {
        return Err(i18n::err("error.update.openRestricted"));
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &url])
            .spawn()
            .map_err(|e| i18n::detail("error.update.browser", e))?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        // 开发机（Linux/macOS）没有 shell 插件时的兜底：只打印，不静默失败
        eprintln!("[update] open release page: {url}");
    }
    Ok(())
}
