use crate::api::AppState;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
use url::Url;

/// NAS 账号 OAuth 登录
///
/// 流程（对齐官方 Web 端）：
///   1. GET /sys/config → data.nasOAuth.clientId
///   2. 打开 https://<host>:5667/signin?client_id=…&redirect_uri=<回调>&app_name=brand.music
///   3. 用户在 fnOS 页面完成授权 → 浏览器跳到 redirect_uri?code=xxx
///   4. 拦截该导航，取 code → POST /user/auth-login {code, deviceId} → userToken
///
/// 回调地址用自定义协议 fnmusic://oauth/，避免与官方 Web 端抢 /oauth/result。
///
/// ponytail: 未加 state/PKCE —— 上游是否回传 state 未验证，先确认 fnOS 行为再加。
pub const CALLBACK_URL: &str = "fnmusic://oauth";

/// 生成 signin URL
pub fn signin_url(base: &str, client_id: &str) -> String {
    let redirect = urlencoding(CALLBACK_URL);
    let app = urlencoding("brand.music");
    format!(
        "{base}/signin?client_id={}&redirect_uri={}&app_name={}",
        urlencoding(client_id),
        redirect,
        app
    )
}

fn urlencoding(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// 打开授权窗口。`addr` 始终决定本次登录的服务器：已有会话不再覆盖它。
#[tauri::command]
pub async fn oauth_start(addr: String, app: tauri::AppHandle) -> Result<(), String> {
    let base = crate::api::parse_base(&addr)?;
    let strict = crate::tls::has_pinned_cert();
    let api_base = base.clone();

    let client_id = tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let client = crate::api::build_client_for(strict, None)?;
        let cfg_url = format!("{api_base}/music/api/v1/sys/config");
        let cfg: serde_json::Value = client
            .get(&cfg_url)
            .send()
            .map_err(|e| format!("无法读取服务器配置: {e}"))?
            .json()
            .map_err(|_| "服务器配置响应异常".to_string())?;
        cfg["data"]["nasOAuth"]["clientId"]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(String::from)
            .ok_or_else(|| "该服务器未启用 NAS 账号登录".to_string())
    })
    .await
    .map_err(|_| "读取服务器配置失败".to_string())??;

    let url = signin_url(&base, &client_id);
    eprintln!("[oauth] opening {url}");
    let parsed: Url = url.parse().map_err(|e: url::ParseError| e.to_string())?;

    let label = "oauth";
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.navigate(parsed);
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(&app, label, WebviewUrl::External(parsed))
        .title("飞牛账号授权")
        .inner_size(880.0, 720.0)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// 从回调 URL 里取 code
pub fn extract_code(url: &str) -> Option<String> {
    let u = Url::parse(url).ok()?;
    // fnmusic://oauth?code=xxx
    u.query_pairs()
        .find(|(k, _)| k == "code")
        .map(|(_, v)| v.into_owned())
        .filter(|s| !s.is_empty())
}

/// 用授权码换 token，并直接建立会话。`addr` 始终决定本次登录的服务器。
#[tauri::command]
pub async fn oauth_exchange(
    code: String,
    addr: String,
    app: tauri::AppHandle,
) -> Result<serde_json::Value, String> {
    let base = crate::api::parse_base(&addr)?;
    let strict = crate::tls::has_pinned_cert();
    let device_id = crate::store::store().device_id();
    let (api_base, dev) = (base.clone(), device_id);

    let (token, user_name) = tauri::async_runtime::spawn_blocking(move || -> Result<(String, String), String> {
        let client = crate::api::build_client_for(strict, None)?;
        let url = format!("{api_base}/music/api/v1/user/auth-login");
        let body = serde_json::json!({ "code": code, "deviceId": dev });
        let v: serde_json::Value = client
            .post(&url)
            .json(&body)
            .send()
            .map_err(|e| format!("授权失败: {e}"))?
            .json()
            .map_err(|_| "授权响应异常".to_string())?;

        let code = v.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
        if code != 0 {
            let msg = v.get("msg").and_then(|m| m.as_str()).unwrap_or("未知错误");
            return Err(format!("授权失败（{code}）: {msg}"));
        }
        let data = v.get("data").cloned().unwrap_or(serde_json::Value::Null);
        let token = data
            .get("userToken")
            .and_then(|t| t.as_str())
            .filter(|s| !s.is_empty())
            .ok_or("授权响应缺少 userToken")?
            .to_string();
        let user_name = data["user"]["name"].as_str().unwrap_or("").to_string();
        Ok((token, user_name))
    })
    .await
    .map_err(|_| "授权任务异常退出".to_string())??;

    // 建会话并落盘（阻塞：含校验请求与文件写入）。State 借用 app，不能跨线程 → 在闭包内取
    let (out_base, out_name) = (base.clone(), user_name.clone());
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        crate::api::adopt_token(&state, &token, &user_name, "fnOS", &base)
    })
    .await
    .map_err(|_| "会话建立失败".to_string())??;

    Ok(serde_json::json!({ "base": out_base, "user": { "name": out_name }, "server_name": "fnOS" }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signin_url_has_client_id_and_callback() {
        let u = signin_url("https://nas.local:5667", "EDDLUH2WLY");
        assert!(u.starts_with("https://nas.local:5667/signin?"));
        assert!(u.contains("client_id=EDDLUH2WLY"));
        assert!(u.contains("redirect_uri=fnmusic%3A%2F%2Foauth"));
        assert!(u.contains("app_name=brand.music"));
    }

    #[test]
    fn extract_code_from_callback() {
        assert_eq!(extract_code("fnmusic://oauth?code=abc123").as_deref(), Some("abc123"));
        assert_eq!(extract_code("fnmusic://oauth?state=x&code=zz").as_deref(), Some("zz"));
        assert_eq!(extract_code("fnmusic://oauth"), None);
        assert_eq!(extract_code("fnmusic://oauth?code="), None);
        assert_eq!(extract_code("not a url"), None);
    }

    #[test]
    fn client_id_is_url_encoded() {
        // 上游返回的 clientId 不得能改写查询串
        let u = signin_url("https://nas.local:5667", "a b&x=1");
        assert!(u.contains("client_id=a%20b%26x%3D1"));
    }
}
