use crate::i18n;
use crate::store::{self, PlaybackState, SessionFile};
use serde::Serialize;
use serde_json::{json, Value};
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

#[path = "log_rotate.rs"]
mod log_rotate;

pub const API_PREFIX: &str = "/music/api/v1";
pub(crate) const USER_AGENT: &str = "FnTune/0.1";

/// 端点级白名单：(method, path, 是否写)。未登记的端点默认拒绝。
/// 表内容取自 `client/net.js` 与 `client/app.js` 的全部 `GET`/`POST` 调用点。
/// `/user`、`/settings`、`/sys` 不在通用通道内（登录、登出、会话校验走专用命令）。
const ENDPOINTS: &[(&str, &str, bool)] = &[
    ("GET", "/album/detail", false),
    ("GET", "/album/list", false),
    ("GET", "/app-center/authed-dir/list", false),
    ("GET", "/app-center/authed-dir/sub/list", false),
    ("GET", "/artist/detail", false),
    ("GET", "/artist/list", false),
    ("GET", "/favorite-track/list", false),
    ("GET", "/folder-view/list", false),
    ("GET", "/genre/detail", false),
    ("GET", "/genre/list", false),
    ("GET", "/lyric/list", false),
    ("GET", "/play-history/list", false),
    ("GET", "/playlist/detail", false),
    ("GET", "/playlist/list", false),
    ("GET", "/search/album", false),
    ("GET", "/search/artist", false),
    ("GET", "/search/playlist", false),
    ("GET", "/search/suggest", false),
    ("GET", "/search/track", false),
    ("GET", "/shared-library/list", false),
    ("GET", "/track/album-detail/list", false),
    ("GET", "/track/artist-detail/list", false),
    ("GET", "/track/genre-detail/list", false),
    ("GET", "/track/list", false),
    ("GET", "/track/playlist-detail/list", false),
    ("POST", "/favorite-track/create", true),
    ("POST", "/favorite-track/delete", true),
    ("POST", "/play-history/delete", true),
    ("POST", "/playlist/add-track", true),
    ("POST", "/playlist/create", true),
    ("POST", "/playlist/delete", true),
    ("POST", "/playlist/edit", true),
    ("POST", "/playlist/remove-track", true),
    ("POST", "/track/transcode", true),
    ("POST", "/track/transcode/heartbeat", true),
    ("POST", "/track/transcode/quit", true),
];

#[derive(Clone)]
pub(crate) struct Session {
    pub(crate) client: reqwest::blocking::Client,
    pub(crate) base: String,
    pub(crate) token: String,
}

#[derive(Default)]
pub struct AppState {
    session: Mutex<Option<Session>>,
    /// 媒体专用客户端缓存，键为「是否严格 TLS」，避免每个分片请求都重建客户端
    pub(crate) media_client: Mutex<Option<(bool, reqwest::blocking::Client)>>,
}

impl AppState {
    pub(crate) fn session(&self) -> Option<Session> {
        self.session.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    fn replace_session(&self, session: Option<Session>) -> Option<Session> {
        std::mem::replace(&mut *self.session.lock().unwrap_or_else(|e| e.into_inner()), session)
    }

    /// 媒体通道客户端：无总超时（只限连接），与 API 的 20s 总超时分开
    pub(crate) fn media_client(&self, strict_tls: bool) -> Result<reqwest::blocking::Client, String> {
        let mut slot = self.media_client.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((strict, c)) = slot.as_ref() {
            if *strict == strict_tls {
                return Ok(c.clone());
            }
        }
        let c = crate::media::build_media_client(strict_tls)?;
        *slot = Some((strict_tls, c.clone()));
        Ok(c)
    }
}

/* ============ 地址解析（信任边界复核；JS 侧已校验，此处兜底） ============ */
pub fn parse_base(addr: &str) -> Result<String, String> {
    let s = addr.trim();
    if s.is_empty() || s.len() > 253 {
        return Err(i18n::err("error.address.required"));
    }
    let rest = s
        .strip_prefix("https://")
        .or_else(|| s.strip_prefix("http://"))
        .unwrap_or(s);
    if rest.contains(['/', '\\', '?', '#', '%', '@', ' ']) {
        return Err(i18n::err("error.address.hostPortOnly"));
    }
    let (host, port_str) = if let Some(rest) = rest.strip_prefix('[') {
        let (host, suffix) = rest
            .split_once(']')
            .ok_or_else(|| i18n::err("error.address.ipv6Invalid"))?;
        host.parse::<std::net::Ipv6Addr>()
            .map_err(|_| i18n::err("error.address.ipv6Invalid"))?;
        let port = if suffix.is_empty() {
            None
        } else {
            Some(
                suffix
                    .strip_prefix(':')
                    .ok_or_else(|| i18n::err("error.address.portRange"))?,
            )
        };
        (host, port)
    } else {
        match rest.rsplit_once(':') {
            Some((h, p)) if !h.contains(':') => (h, Some(p)),
            Some(_) => return Err(i18n::err("error.address.ipv6Format")),
            None => (rest, None),
        }
    };
    if host.is_empty() || host.len() > 253 || host.contains("..") {
        return Err(i18n::err("error.address.hostInvalid"));
    }
    for ch in host.chars() {
        if !(ch.is_ascii_alphanumeric() || ch == '.' || ch == '-' || ch == ':') {
            return Err(i18n::err("error.address.hostInvalid"));
        }
    }
    let port: u16 = match port_str {
        None => 5667,
        Some(p) => p
            .parse()
            .map_err(|_| i18n::err("error.address.portRange"))?,
    };
    // fnOS: 5666 http → 302 → https 5667；统一 https:5667
    let api_port = if port == 5666 { 5667 } else { port };
    if port == 0 { return Err(i18n::err("error.address.portRange")); }
    let host = if host.contains(':') { format!("[{host}]") } else { host.to_string() };
    Ok(format!("https://{host}:{api_port}"))
}

/// 构建 API 客户端。
/// 严格模式：用户已放置 `%APPDATA%\FnTune\server.pem` 时加载为 root CA，
/// 证书一旦更换则握手失败（而不是静默接受）。
pub fn build_client_for(
    strict_tls: bool,
    _pinned_host: Option<&str>,
) -> Result<reqwest::blocking::Client, String> {
    let mut b = reqwest::blocking::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(std::time::Duration::from_secs(20))
        .connect_timeout(std::time::Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::limited(4));
    if strict_tls {
        match crate::tls::pinned_cert() {
            Some(der) => {
                let cert = reqwest::Certificate::from_pem(&der)
                    .map_err(|e| i18n::detail("error.tls.certInvalid", e))?;
                b = b.add_root_certificate(cert).danger_accept_invalid_certs(false);
            }
            None => {
                b = b.danger_accept_invalid_certs(true);
            }
        }
    } else {
        b = b.danger_accept_invalid_certs(true);
    }
    b.build()
        .map_err(|e| i18n::detail("error.http.clientInit", e))
}

fn get_json(
    client: &reqwest::blocking::Client,
    url: &str,
    token: Option<&str>,
) -> Result<Value, String> {
    let mut req = client.get(url);
    if let Some(t) = token {
        req = req.header("Cookie", format!("music-token={t}"));
    }
    let resp = req.send().map_err(|e| classify_reqwest(&e))?;
    let status = resp.status();
    let text = resp
        .text()
        .map_err(|e| i18n::detail("error.response.read", e))?;
    serde_json::from_str(&text).map_err(|_| {
        if status.as_u16() == 404 {
            i18n::err("error.server.notMusicService")
        } else {
            i18n::params("error.server.invalidJson", json!({ "status": status.as_u16() }))
        }
    })
}

fn classify_reqwest(e: &reqwest::Error) -> String {
    if e.is_timeout() {
        i18n::err("error.network.timeout")
    } else if e.is_connect() {
        let msg = e.to_string().to_ascii_lowercase();
        if msg.contains("certificate") || msg.contains("cert") || msg.contains("ssl") {
            i18n::err("error.network.tlsSelfSigned")
        } else {
            i18n::err("error.network.unreachable")
        }
    } else {
        i18n::detail("error.network.generic", e)
    }
}

fn expect_code(v: &Value) -> Result<&Value, String> {
    match v.get("code") {
        Some(Value::Number(n)) if n.as_i64() == Some(0) => Ok(v.get("data").unwrap_or(&Value::Null)),
        Some(Value::Number(n)) => {
            let code = n.as_i64().unwrap_or(-1);
            let msg = v.get("msg").and_then(|m| m.as_str()).unwrap_or("");
            Err(match code {
                99999 => i18n::err("error.auth.expired"),
                120001 => i18n::err("error.auth.invalid"),
                _ => i18n::params(
                    "error.server.response",
                    json!({ "code": code, "message": msg }),
                ),
            })
        }
        _ => Err(i18n::err("error.server.missingCode")),
    }
}

/// 响应里的 code；缺失视为 -1
fn code_of(v: &Value) -> i64 {
    v.get("code").and_then(|c| c.as_i64()).unwrap_or(-1)
}

/* ============ 命令：probe ============ */
#[derive(Serialize)]
pub struct ServerInfo {
    server_name: String,
    server_version: String,
}

#[tauri::command]
pub async fn probe(addr: String) -> Result<ServerInfo, String> {
    let base = parse_base(&addr)?;
    // 严格模式：用户已导入服务器证书时启用严格校验
    let strict = crate::tls::has_pinned_cert();
    tauri::async_runtime::spawn_blocking(move || {
        let client = build_client_for(strict, None)?;
        let url = format!("{base}{API_PREFIX}/sys/config");
        let v = get_json(&client, &url, None)?;
        let data = expect_code(&v)?;
        Ok(ServerInfo {
            server_name: data["serverName"].as_str().unwrap_or("fnOS").to_string(),
            server_version: data["serverVersion"].as_str().unwrap_or("?").to_string(),
        })
    })
    .await
    .map_err(|_| i18n::err("error.request.taskFailed"))?
}

/* ============ 命令：login ============ */
#[derive(Serialize)]
pub struct LoginOk {
    user: Value,
    base: String,
    server_name: String,
    server_version: String,
}

#[tauri::command]
pub async fn login(
    addr: String,
    username: String,
    password: String,
    state: State<'_, AppState>,
) -> Result<LoginOk, String> {
    eprintln!("[login] addr={addr}");
    if username.trim().is_empty() || password.is_empty() {
        return Err(i18n::err("error.auth.emptyCredentials"));
    }
    let base = parse_base(&addr)?;
    let strict = crate::tls::has_pinned_cert();
    let device_id = store::store().device_id();
    let api_base = base.clone();

    let (client, token, user, server_name, server_version) =
        tauri::async_runtime::spawn_blocking(move || -> Result<_, String> {
            let client = build_client_for(strict, None)?;
            let url = format!("{api_base}{API_PREFIX}/user/password-login");
            let body = json!({
                "username": username.trim(),
                "password": sha256_hex(&password),
                "deviceId": device_id
            });
            let resp = client
                .post(&url)
                .json(&body)
                .send()
                .map_err(|e| classify_reqwest(&e))?;
            let v: Value = resp
                .json()
                .map_err(|_| i18n::err("error.response.notJson"))?;
            let data = expect_code(&v)?;
            let token = data["userToken"]
                .as_str()
                .filter(|t| !t.is_empty())
                .ok_or_else(|| i18n::err("error.auth.missingToken"))?
                .to_string();
            let user = data["user"].clone();

            // 服务器信息（失败不影响登录）
            let cfg = get_json(&client, &format!("{api_base}{API_PREFIX}/sys/config"), None)
                .ok()
                .and_then(|r| expect_code(&r).ok().map(|d| d.clone()))
                .unwrap_or(Value::Null);
            let server_name = cfg["serverName"].as_str().unwrap_or("fnOS").to_string();
            let server_version = cfg["serverVersion"].as_str().unwrap_or("1.x").to_string();

            store::store().save_session(&SessionFile {
                base: api_base.clone(),
                token: token.clone(),
                token_encrypted: false,
                user_name: user["name"].as_str().unwrap_or("").to_string(),
                server_name: server_name.clone(),
            })
            .map_err(|e| i18n::detail("error.auth.sessionSave", e))?;

            Ok((client, token, user, server_name, server_version))
        })
        .await
        .map_err(|_| i18n::err("error.auth.loginTask"))??;

    state.replace_session(Some(Session { client, base: base.clone(), token }));
    Ok(LoginOk { user, base, server_name, server_version })
}

/* ============ 命令：restore_session ============ */
#[derive(Serialize)]
pub struct SessionOk {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    base: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    user: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    server_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

impl SessionOk {
    fn none(error: &str) -> Self {
        SessionOk { ok: false, base: None, user: None, server_name: None, error: Some(error.into()) }
    }
}

#[tauri::command]
pub async fn restore_session(state: State<'_, AppState>) -> Result<SessionOk, String> {
    let Some(p) = store::store().load_session() else {
        return Ok(SessionOk::none("no-store"));
    };
    let strict = crate::tls::has_pinned_cert();

    enum Outcome {
        Live(Value),
        Invalid(String),
        Keep(String),
    }

    let probe = p.clone();
    let (client, outcome) = tauri::async_runtime::spawn_blocking(move || {
        let client = build_client_for(strict, None)?;
        let url = format!("{}{API_PREFIX}/user/me", probe.base);
        let outcome = match get_json(&client, &url, Some(&probe.token)) {
            Ok(v) if code_of(&v) == 0 => Outcome::Live(v.get("data").cloned().unwrap_or(Value::Null)),
            // 只有会话失效码才清会话；其他非 0 码（瞬时错误）按「暂不可用」处理，保留会话
            Ok(v) if store::is_session_invalid(code_of(&v)) => Outcome::Invalid(expect_code(&v).unwrap_err()),
            Ok(v) => Outcome::Keep(expect_code(&v).unwrap_err()),
            Err(e) => Outcome::Keep(e),
        };
        Ok::<_, String>((client, outcome))
    })
    .await
    .map_err(|_| i18n::err("error.request.taskFailed"))??;

    let base = p.base;
    match outcome {
        Outcome::Live(user) => {
            state.replace_session(Some(Session { client, base: base.clone(), token: p.token }));
            Ok(SessionOk { ok: true, base: Some(base), user: Some(user), server_name: Some(p.server_name), error: None })
        }
        Outcome::Invalid(e) => {
            eprintln!("[restore] token rejected: {e}");
            state.replace_session(None);
            store::store().clear_session();
            Ok(SessionOk::none(&e))
        }
        Outcome::Keep(e) => {
            // 网络不通或服务端瞬时错误：保留会话，允许离线打开（数据拉取会失败并提示）
            eprintln!("[restore] session kept: {e}");
            state.replace_session(Some(Session { client, base: base.clone(), token: p.token }));
            Ok(SessionOk {
                ok: true,
                base: Some(base),
                user: Some(json!({ "name": p.user_name, "offline": true })),
                server_name: Some(p.server_name),
                error: Some(format!("offline: {e}")),
            })
        }
    }
}

/// Resolve only the configured session endpoint using the local system resolver.
#[tauri::command]
pub async fn resolve_server_ips(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let base = state
        .session()
        .ok_or_else(|| i18n::err("error.auth.noServer"))?
        .base;
    tauri::async_runtime::spawn_blocking(move || {
        use std::net::ToSocketAddrs;

        let url = url::Url::parse(&base)
            .map_err(|_| i18n::err("error.server.badAddress"))?;
        let host = url
            .host_str()
            .ok_or_else(|| i18n::err("error.server.badAddress"))?
            .trim_matches(['[', ']']);
        let port = url
            .port_or_known_default()
            .ok_or_else(|| i18n::err("error.server.badPort"))?;
        let mut ips: Vec<_> = (host, port).to_socket_addrs()
            .map_err(|_| i18n::err("error.server.resolve"))?
            .map(|addr| addr.ip().to_string())
            .collect();
        ips.sort_unstable();
        ips.dedup();
        Ok(ips)
    }).await.map_err(|_| i18n::err("error.server.resolve"))?
}

/* ============ 命令：logout ============ */
#[tauri::command]
pub async fn logout(state: State<'_, AppState>) -> Result<(), String> {
    let session = state.replace_session(None);
    // 只清会话文件：device_id、播放队列与设置保留
    store::store().clear_session();
    if let Some(Session { client, base, token }) = session {
        tauri::async_runtime::spawn_blocking(move || {
            let url = format!("{base}{API_PREFIX}/user/logout");
            let _ = client.post(&url).header("Cookie", format!("music-token={token}")).send();
        })
        .await
        .map_err(|_| i18n::err("error.logout.taskFailed"))?;
    }
    Ok(())
}

/* ============ 命令：api（通用转发，端点级白名单） ============ */
fn validate_path(path: &str) -> Result<(), String> {
    if path.contains("..") || path.contains('\\') || path.contains(' ') || path.contains("//") {
        return Err(i18n::err("error.path.illegal"));
    }
    // 查询串与片段一律走 query 参数，禁止拼进 path
    if path.contains('?') || path.contains('#') {
        return Err(i18n::err("error.path.query"));
    }
    Ok(())
}

/// (method, path) 必须同时命中同一表项
fn authorize(method: &str, path: &str) -> Result<bool, String> {
    validate_path(path)?;
    let m = method.to_ascii_uppercase();
    match ENDPOINTS.iter().find(|(em, ep, _)| *em == m && *ep == path) {
        Some((_, _, is_write)) => Ok(*is_write),
        None => Err(i18n::params(
            "error.endpoint.unknown",
            json!({ "method": m, "path": path }),
        )),
    }
}

#[tauri::command]
pub async fn api(
    method: String,
    path: String,
    query: Option<Value>,
    body: Option<Value>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let is_write = authorize(&method, &path)?;
    let Session { client, base, token } = state
        .session()
        .ok_or_else(|| i18n::err("error.auth.noServer"))?;
    let mut url = format!("{base}{API_PREFIX}{path}");
    if let Some(Value::Object(map)) = query {
        let pairs: Vec<String> = map
            .iter()
            .filter_map(|(k, v)| {
                let vs = match v {
                    Value::String(s) => s.clone(),
                    Value::Number(n) => n.to_string(),
                    Value::Bool(b) => b.to_string(),
                    _ => return None,
                };
                Some(format!("{}={}", urlencoding_lite(k), urlencoding_lite(&vs)))
            })
            .collect();
        if !pairs.is_empty() {
            url.push('?');
            url.push_str(&pairs.join("&"));
        }
    }
    let m = method.to_ascii_uppercase();
    if is_write {
        // 脱敏审计：只记方法与路径，不记 query 与 body
        let line = format!(
            "[{}] {} {}\n",
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis(),
            m,
            path
        );
        audit(line);
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut req = match m.as_str() {
            "GET" => client.get(&url),
            "POST" => client.post(&url),
            _ => return Err(i18n::params("error.method.unsupported", json!({ "method": m }))),
        };
        req = req.header("Cookie", format!("music-token={token}"));
        if m == "POST" {
            req = req.json(&body.unwrap_or(Value::Null));
        }
        let resp = req.send().map_err(|e| classify_reqwest(&e))?;
        let text = resp
            .text()
            .map_err(|e| i18n::detail("error.response.read", e))?;
        serde_json::from_str(&text).map_err(|_| i18n::err("error.response.notJson"))
    })
    .await
    .map_err(|_| i18n::err("error.request.taskFailed"))?
}

fn audit(line: String) {
    let path = store::dir().join("audit.log");
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = f.write_all(line.as_bytes());
    }
}

/* ============ 命令：probe_report（诊断通道：前端 → Rust 日志） ============ */
#[tauri::command]
pub async fn probe_report(msg: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let line = format!("[{}] {}\n", SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis(), msg);
        append_log_line(&line);
        eprintln!("[probe] {msg}");
    })
    .await
    .map_err(|_| i18n::err("error.request.taskFailed"))
}

/* ============ 命令：state_get / state_set（本地播放状态） ============ */
#[tauri::command]
pub async fn state_get() -> Result<Option<PlaybackState>, String> {
    tauri::async_runtime::spawn_blocking(|| Ok(store::store().read_playback()))
        .await
        .map_err(|_| i18n::err("error.playback.read"))?
}

#[tauri::command]
pub async fn state_set(pb: PlaybackState) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        store::store()
            .write_playback(&pb)
            .map_err(|e| i18n::detail("error.playback.write", e))
    })
    .await
    .map_err(|_| i18n::err("error.playback.writeFailed"))?
}

/* ============ 命令：settings_get / settings_set（本地界面设置） ============ */
#[tauri::command]
pub async fn settings_get() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(|| Ok(store::store().read_settings()))
        .await
        .map_err(|_| i18n::err("error.settings.read"))?
}

#[tauri::command]
pub async fn settings_set(v: Value) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        store::store()
            .write_settings(&v)
            .map_err(|e| i18n::detail("error.settings.write", e))
    })
    .await
    .map_err(|_| i18n::err("error.settings.writeFailed"))?
}

/* ============ 命令：app_exit（关窗握手完成） ============ */
#[tauri::command]
pub fn app_exit(app: tauri::AppHandle) {
    eprintln!("[close] handshake complete");
    app.exit(0);
}

fn urlencoding_lite(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// 登录前把明文密码做 SHA-256（对齐 Web 端 `password: sha256(raw)`）
fn sha256_hex(s: &str) -> String {
    use sha2::{Digest, Sha256};
    let mut h = Sha256::new();
    h.update(s.as_bytes());
    let out = h.finalize();
    out.iter().map(|b| format!("{b:02x}")).collect()
}

/// 供 main.rs 在启动时做一次性迁移
pub fn init_store() {
    store::store().init();
}

/// 诊断日志路径（main.rs 关窗超时用）
pub fn log_path() -> PathBuf {
    store::dir().join("probe.log")
}

/// 追加一行诊断日志；跨天首次写入时把旧文件归档为 `probe-YYYY-MM-DD.log`。
pub fn append_log_line(line: &str) {
    log_rotate::append_log(&log_path(), line);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_replacement_preserves_existing_snapshot() {
        let state = AppState::default();
        let client = reqwest::blocking::Client::new();
        let session = |base: &str, token: &str| Session {
            client: client.clone(),
            base: base.into(),
            token: token.into(),
        };

        state.replace_session(Some(session("https://old.example", "fixture-old")));
        let snapshot = state.session().unwrap();
        state.replace_session(Some(session("https://new.example", "fixture-new")));
        let current = state.replace_session(None).unwrap();

        assert_eq!((snapshot.base.as_str(), snapshot.token.as_str()), ("https://old.example", "fixture-old"));
        assert_eq!((current.base.as_str(), current.token.as_str()), ("https://new.example", "fixture-new"));
        assert!(state.session().is_none());
    }

    #[test]
    fn sha256_matches_login_format() {
        assert_eq!(
            sha256_hex("eucIE8PjV50ZIfRw"),
            "950b2f3483f0dcd4892d0ee15d6f0fcf7cbd4480265feee087774aafe64bb213"
        );
    }

    #[test]
    fn parse_base_ok() {
        assert_eq!(parse_base("192.0.2.10:5666").unwrap(), "https://192.0.2.10:5667");
        assert_eq!(parse_base("[::1]:5666").unwrap(), "https://[::1]:5667");
        assert_eq!(parse_base("nas.local").unwrap(), "https://nas.local:5667");
        assert_eq!(parse_base("https://nas.local:5667").unwrap(), "https://nas.local:5667");
    }

    #[test]
    fn parse_base_rejects() {
        assert!(parse_base("").is_err());
        assert!(parse_base("nas.local/music").is_err());
        assert!(parse_base("nas.local:99999").is_err());
        assert!(parse_base("a b.c").is_err());
    }

    #[test]
    fn endpoint_table_allows_registered_pairs() {
        assert_eq!(authorize("GET", "/track/list").unwrap(), false);
        assert_eq!(authorize("get", "/playlist/detail").unwrap(), false);
        assert_eq!(authorize("POST", "/playlist/add-track").unwrap(), true);
        assert_eq!(authorize("POST", "/track/transcode/quit").unwrap(), true);
        // 文件夹浏览 / 播放历史清理（2026-12-07 接入）
        assert_eq!(authorize("GET", "/folder-view/list").unwrap(), false);
        assert_eq!(authorize("GET", "/shared-library/list").unwrap(), false);
        assert_eq!(authorize("POST", "/play-history/delete").unwrap(), true);
    }

    #[test]
    fn endpoint_table_denies_everything_else() {
        // 写操作不能走 GET，反之亦然
        assert!(authorize("GET", "/playlist/add-track").is_err());
        assert!(authorize("POST", "/track/list").is_err());
        // 原前缀白名单里的管理面端点已移出通用通道
        for p in ["/user/me", "/user/password-login", "/settings/list", "/sys/config", "/static/cover"] {
            assert!(authorize("GET", p).is_err(), "should reject: {p}");
        }
        // 扫描任务端点从未存在
        assert!(authorize("POST", "/task/list").is_err());
        assert!(authorize("POST", "/task/cancel").is_err());
        assert!(authorize("GET", "/admin/secret").is_err());
        assert!(authorize("GET", "https://evil/x").is_err());
    }

    #[test]
    fn path_injection_is_rejected() {
        // 查询参数注入
        assert!(authorize("GET", "/track/list?admin=1").is_err());
        assert!(authorize("GET", "/track/list#frag").is_err());
        assert!(authorize("GET", "/track/../user/me").is_err());
        assert!(authorize("GET", "/track//list").is_err());
        assert!(authorize("GET", "/track\\list").is_err());
        assert!(authorize("GET", "/track/ list").is_err());
        // 前缀绕过
        assert!(authorize("GET", "/track/list/../../user/me").is_err());
        assert!(authorize("GET", "/playlist/listx").is_err());
    }

    #[test]
    fn endpoint_table_has_no_duplicates() {
        let mut seen = std::collections::BTreeSet::new();
        for (m, p, _) in ENDPOINTS {
            assert!(seen.insert((*m, *p)), "重复端点 {m} {p}");
        }
    }
}
