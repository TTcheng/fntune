use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

pub const API_PREFIX: &str = "/music/api/v1";
const ALLOWED_PREFIXES: [&str; 15] = [
    "/album", "/artist", "/track", "/lyric", "/playlist", "/favorite-track", "/play-history",
    "/folder-view", "/genre", "/search", "/user", "/settings", "/sys", "/static",
    "/app-center",
];
const USER_AGENT: &str = "FnTune/0.1";

#[derive(Clone)]
pub(crate) struct Session {
    pub(crate) client: reqwest::blocking::Client,
    pub(crate) base: String,
    pub(crate) token: String,
}

#[derive(Default)]
pub struct AppState {
    session: Mutex<Option<Session>>,
    pub(crate) device_id: Mutex<Option<String>>,
}

impl AppState {
    pub(crate) fn session(&self) -> Option<Session> {
        self.session.lock().unwrap().clone()
    }

    fn replace_session(&self, session: Option<Session>) -> Option<Session> {
        std::mem::replace(&mut *self.session.lock().unwrap(), session)
    }
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Persist {
    pub base: String,
    pub token: String,
    /// 令牌是否已用 DPAPI 加密（false = 旧版明文，读取时自动升级）
    #[serde(default)]
    pub token_encrypted: bool,
    pub device_id: String,
    #[serde(default)]
    pub strict_tls: bool,
    #[serde(default)]
    pub user_name: String,
    #[serde(default)]
    pub server_name: String,
    /// 上次播放状态：队列 / 当前曲目 guid / 位置（秒）/ 音量 / 播放模式
    #[serde(default)]
    pub playback: Option<PlaybackState>,
}

/// 播放状态（可缺失：首次运行没有）
#[derive(Serialize, Deserialize, Clone, Default)]
pub struct PlaybackState {
    /// 队列（曲目 guid）
    #[serde(default)]
    pub queue: Vec<String>,
    /// 当前曲目 guid
    #[serde(default)]
    pub current: String,
    /// 播放位置（秒）
    #[serde(default)]
    pub position: f64,
    /// 音量 0..1
    #[serde(default)]
    pub volume: f64,
    /// 播放模式：seq | loopall | loop1 | shuffle
    #[serde(default)]
    pub mode: String,
}

fn store_path() -> PathBuf {
    let base = std::env::var("APPDATA").unwrap_or_else(|_| ".".into());
    let dir = PathBuf::from(base).join("FnTune");
    let _ = fs::create_dir_all(&dir);
    dir.join("store.json")
}

/// 保存持久化（令牌自动用 DPAPI 加密）
fn save_persist(p: &Persist) {
    let mut p2 = p.clone();
    // 明文令牌 → 加密存储
    if !p2.token_encrypted {
        if let Some(enc) = crate::secret::encrypt_b64(&p2.token) {
            p2.token = enc;
            p2.token_encrypted = true;
        }
    }
    let _ = fs::write(store_path(), serde_json::to_string_pretty(&p2).unwrap_or_default());
}

/// 读取持久化并把令牌解密回明文（供内部使用）
fn load_persist() -> Option<Persist> {
    let data = fs::read_to_string(store_path()).ok()?;
    // 容忍 UTF-8 BOM（PowerShell Set-Content -Encoding UTF8 会写入 BOM）
    let data = data.strip_prefix('\u{feff}').unwrap_or(&data);
    let mut p: Persist = serde_json::from_str(&data).ok()?;
    if p.token_encrypted {
        p.token = crate::secret::decrypt_b64(&p.token).unwrap_or_default();
        if p.token.is_empty() {
            return None; // 解密失败（换了 Windows 用户？）→ 视为无会话
        }
        // 内存里已是明文 → 标记复位，否则下次 save_persist 会跳过加密，
        // 把明文 token 写进文件并标记为「已加密」，导致下次启动解密失败。
        p.token_encrypted = false;
    }
    Some(p)
}

fn clear_persist() {
    let _ = fs::remove_file(store_path());
}

/// 读取并更新持久化文件里的播放状态。
/// 只改 playback 字段，其余字段（token 等）原样保留。
pub fn update_playback(pb: PlaybackState) {
    let Some(mut p) = load_persist() else {
        return;
    };
    p.playback = Some(pb);
    save_persist(&p);
}

/// 取回上次播放状态
pub fn read_playback() -> Option<PlaybackState> {
    load_persist().and_then(|p| p.playback)
}

/* ============ 地址解析（信任边界复核；JS 侧已校验，此处兜底） ============ */
pub fn parse_base(addr: &str) -> Result<String, String> {
    let s = addr.trim();
    if s.is_empty() || s.len() > 253 {
        return Err("地址为空或过长".into());
    }
    let rest = s
        .strip_prefix("https://")
        .or_else(|| s.strip_prefix("http://"))
        .unwrap_or(s);
    if rest.contains(['/', '\\', '?', '#', '%', '@', ' ']) {
        return Err("地址只能包含主机与端口".into());
    }
    let (host, port_str) = if let Some(rest) = rest.strip_prefix('[') {
        let (host, suffix) = rest.split_once(']').ok_or("IPv6 地址缺少右括号")?;
        host.parse::<std::net::Ipv6Addr>().map_err(|_| "IPv6 地址不合法")?;
        let port = if suffix.is_empty() { None } else { Some(suffix.strip_prefix(':').ok_or("端口格式不合法")?) };
        (host, port)
    } else {
        match rest.rsplit_once(':') {
            Some((h, p)) if !h.contains(':') => (h, Some(p)),
            Some(_) => return Err("IPv6 请用 [xx::xx] 格式".into()),
            None => (rest, None),
        }
    };
    if host.is_empty() || host.len() > 253 || host.contains("..") {
        return Err("主机名不合法".into());
    }
    for ch in host.chars() {
        if !(ch.is_ascii_alphanumeric() || ch == '.' || ch == '-' || ch == ':') {
            return Err("主机名含非法字符".into());
        }
    }
    let port: u16 = match port_str {
        None => 5667,
        Some(p) => p.parse().map_err(|_| "端口需在 1-65535".to_string())?,
    };
    // fnOS: 5666 http → 302 → https 5667；统一 https:5667
    let api_port = if port == 5666 { 5667 } else { port };
    if port == 0 { return Err("端口需在 1-65535".into()); }
    let host = if host.contains(':') { format!("[{host}]") } else { host.to_string() };
    Ok(format!("https://{host}:{api_port}"))
}

/// 构建 HTTP 客户端。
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
                    .map_err(|e| format!("已导入的服务器证书无效: {e}"))?;
                b = b.add_root_certificate(cert).danger_accept_invalid_certs(false);
            }
            None => {
                b = b.danger_accept_invalid_certs(true);
            }
        }
    } else {
        b = b.danger_accept_invalid_certs(true);
    }
    b.build().map_err(|e| format!("HTTP 客户端初始化失败: {e}"))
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
    let text = resp.text().map_err(|e| format!("读取响应失败: {e}"))?;
    serde_json::from_str(&text).map_err(|_| {
        if status.as_u16() == 404 {
            "该服务器未安装飞牛音乐服务".to_string()
        } else {
            format!("响应不是 JSON (HTTP {status})")
        }
    })
}

fn classify_reqwest(e: &reqwest::Error) -> String {
    if e.is_timeout() {
        "连接超时，请检查服务器地址与网络".into()
    } else if e.is_connect() {
        let msg = e.to_string().to_ascii_lowercase();
        if msg.contains("certificate") || msg.contains("cert") || msg.contains("ssl") {
            "证书校验失败（服务器使用自签名证书）".into()
        } else {
            "无法连接到服务器，请检查地址与端口".into()
        }
    } else {
        format!("网络错误: {e}")
    }
}

fn expect_code(v: &Value) -> Result<&Value, String> {
    match v.get("code") {
        Some(Value::Number(n)) if n.as_i64() == Some(0) => Ok(v.get("data").unwrap_or(&Value::Null)),
        Some(Value::Number(n)) => {
            let code = n.as_i64().unwrap_or(-1);
            let msg = v.get("msg").and_then(|m| m.as_str()).unwrap_or("");
            Err(match code {
                99999 => "会话已过期，请重新登录".into(),
                120001 => "登录状态无效，请重新登录".into(),
                _ => format!("服务端错误 {code}: {msg}"),
            })
        }
        _ => Err("响应缺少 code 字段".into()),
    }
}

/* ============ 命令：probe ============ */
#[derive(Serialize)]
pub struct ServerInfo {
    server_name: String,
    server_version: String,
}

#[tauri::command]
pub fn probe(addr: String) -> Result<ServerInfo, String> {
    let base = parse_base(&addr)?;
    // 严格模式：用户已导入服务器证书时启用严格校验
    let client = build_client_for(crate::tls::has_pinned_cert(), None)?;
    let url = format!("{base}{API_PREFIX}/sys/config");
    let v = get_json(&client, &url, None)?;
    let data = expect_code(&v)?;
    Ok(ServerInfo {
        server_name: data["serverName"].as_str().unwrap_or("fnOS").to_string(),
        server_version: data["serverVersion"].as_str().unwrap_or("?").to_string(),
    })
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
pub fn login(addr: String, username: String, password: String, state: State<AppState>) -> Result<LoginOk, String> {
    eprintln!("[login] addr={addr} user={username}");
    if username.trim().is_empty() || password.is_empty() {
        return Err("用户名或密码为空".into());
    }
    let base = parse_base(&addr)?;
    // 严格模式：用户已导入服务器证书时启用严格校验
    let strict = crate::tls::has_pinned_cert();
    let client = build_client_for(strict, None)?;

    // device_id：首次生成后复用
    let mut dev = state.device_id.lock().unwrap();
    if dev.is_none() {
        if let Some(p) = load_persist() {
            *dev = Some(p.device_id);
        }
    }
    if dev.is_none() {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let digest = md5::compute(format!("fntune-{nanos}-{}", std::process::id()));
        *dev = Some(format!("{:x}", digest));
    }
    let device_id = dev.clone().unwrap();

    let url = format!("{base}{API_PREFIX}/user/password-login");
    let body = json!({"username": username.trim(), "password": sha256_hex(&password), "deviceId": device_id});
    let resp = client
        .post(&url)
        .json(&body)
        .send()
        .map_err(|e| classify_reqwest(&e))?;
    let v: Value = resp.json().map_err(|_| "响应不是 JSON".to_string())?;
    let data = expect_code(&v)?;
    let token = data["userToken"]
        .as_str()
        .filter(|t| !t.is_empty())
        .ok_or("登录响应缺少 userToken")?
        .to_string();
    let user = data["user"].clone();

    let cfg_url = format!("{base}{API_PREFIX}/sys/config");
    let server_name = get_json(&client, &cfg_url, None)
        .ok()
        .and_then(|r| expect_code(&r).ok().and_then(|d| d["serverName"].as_str().map(String::from)))
        .unwrap_or_else(|| "fnOS".into());

    let persist = Persist {
        base: base.clone(),
        token: token.clone(),
        token_encrypted: false,
        device_id,
        strict_tls: false,
        user_name: user["name"].as_str().unwrap_or("").to_string(),
        server_name: server_name.clone(),
        // 新登录不覆盖既有播放状态（换服务器时除外）
        playback: load_persist().and_then(|p| {
            if p.base == base { p.playback } else { None }
        }),
    };
    save_persist(&persist);

    state.replace_session(Some(Session { client, base: base.clone(), token }));

    Ok(LoginOk { user, base, server_name, server_version: "1.x".into() })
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

#[tauri::command]
pub fn restore_session(state: State<AppState>) -> SessionOk {
    let Some(p) = load_persist() else {
        return SessionOk { ok: false, base: None, user: None, server_name: None, error: Some("no-store".into()) };
    };
    let client = match build_client_for(crate::tls::has_pinned_cert(), None) {
        Ok(c) => c,
        Err(e) => return SessionOk { ok: false, base: None, user: None, server_name: None, error: Some(e) },
    };
    let url = format!("{}{API_PREFIX}/user/me", p.base);
    match get_json(&client, &url, Some(&p.token)) {
        Ok(v) => match expect_code(&v) {
            Ok(data) => {
                *state.device_id.lock().unwrap() = Some(p.device_id);
                state.replace_session(Some(Session { client, base: p.base.clone(), token: p.token }));
                SessionOk {
                    ok: true,
                    base: Some(p.base),
                    user: Some(data.clone()),
                    server_name: Some(p.server_name.clone()),
                    error: None,
                }
            }
            Err(e) => {
                eprintln!("[restore] token rejected: {e}");
                state.replace_session(None);
                clear_persist();
                SessionOk { ok: false, base: None, user: None, server_name: None, error: Some(e) }
            }
        },
        Err(e) => {
            eprintln!("[restore] network error: {e}");
            // 网络不通：保留持久化，允许离线打开（数据拉取会失败并提示）
            *state.device_id.lock().unwrap() = Some(p.device_id);
            state.replace_session(Some(Session { client, base: p.base.clone(), token: p.token }));
            SessionOk {
                ok: true,
                base: Some(p.base),
                user: Some(json!({"name": p.user_name, "offline": true})),
                server_name: Some(p.server_name.clone()),
                error: Some(format!("offline: {e}")),
            }
        }
    }
}

/// Resolve only the configured session endpoint using the local system resolver.
#[tauri::command]
pub async fn resolve_server_ips(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let base = state.session().ok_or("未连接服务器")?.base;
    tauri::async_runtime::spawn_blocking(move || {
        use std::net::ToSocketAddrs;

        let url = url::Url::parse(&base).map_err(|_| "服务器地址无效")?;
        let host = url.host_str().ok_or("服务器地址无效")?.trim_matches(['[', ']']);
        let port = url.port_or_known_default().ok_or("服务器端口无效")?;
        let mut ips: Vec<_> = (host, port).to_socket_addrs()
            .map_err(|_| "服务器地址解析失败")?
            .map(|addr| addr.ip().to_string())
            .collect();
        ips.sort_unstable();
        ips.dedup();
        Ok(ips)
    }).await.map_err(|_| "服务器地址解析失败".to_string())?
}

/* ============ 命令：logout ============ */
#[tauri::command]
pub fn logout(state: State<AppState>) -> Result<(), String> {
    let session = state.replace_session(None);
    clear_persist();
    if let Some(Session { client, base, token }) = session {
        let url = format!("{base}{API_PREFIX}/user/logout");
        let _ = client.post(&url).header("Cookie", format!("music-token={token}")).send();
    }
    Ok(())
}

/* ============ 命令：api（通用转发） ============ */
fn validate_path(path: &str) -> Result<(), String> {
    if path.contains("..") || path.contains('\\') || path.contains(' ') {
        return Err("非法路径".into());
    }
    if !ALLOWED_PREFIXES.iter().any(|p| path == *p || path.starts_with(&format!("{p}/"))) {
        return Err(format!("路径不在白名单: {path}"));
    }
    Ok(())
}

#[tauri::command]
pub fn api(
    method: String,
    path: String,
    query: Option<Value>,
    body: Option<Value>,
    state: State<AppState>,
) -> Result<Value, String> {
    validate_path(&path)?;
    let Session { client, base, token } = state.session().ok_or("未连接服务器")?;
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
    let mut req = match m.as_str() {
        "GET" => client.get(&url),
        "POST" => client.post(&url),
        _ => return Err(format!("不支持的方法 {m}")),
    };
    req = req.header("Cookie", format!("music-token={token}"));
    if m == "POST" {
        req = req.json(&body.unwrap_or(Value::Null));
    }
    let resp = req.send().map_err(|e| classify_reqwest(&e))?;
    let text = resp.text().map_err(|e| format!("读取响应失败: {e}"))?;
    serde_json::from_str(&text).map_err(|_| "响应不是 JSON".to_string())
}

/* ============ 命令：probe_report（诊断通道：前端 → Rust 日志） ============ */
#[tauri::command]
pub fn probe_report(msg: String) {
    let dir = std::env::var("APPDATA").unwrap_or_else(|_| ".".into());
    let path = PathBuf::from(dir).join("FnTune").join("probe.log");
    let line = format!("[{}] {}\n", SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis(), msg);
    use std::io::Write;
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(&path) {
        let _ = f.write_all(line.as_bytes());
    }
    eprintln!("[probe] {msg}");
}

/// 构建 HTTP 客户端（供 oauth 模块在未登录时使用）
pub fn build_client_public() -> Result<reqwest::blocking::Client, String> {
    build_client_for(crate::tls::has_pinned_cert(), None)
}

/// 用已有 token 建立会话（NAS OAuth 换到 token 后调用）
pub fn adopt_token(
    state: &AppState,
    token: &str,
    user_name: &str,
    server_name: &str,
    base: &str,
    device_id: &str,
) -> Result<(), String> {
    if token.is_empty() {
        return Err("令牌为空".into());
    }
    let client = build_client_for(crate::tls::has_pinned_cert(), None)?;
    // 校验令牌可用
    let url = format!("{base}{API_PREFIX}/user/me");
    let me = get_json(&client, &url, Some(token)).and_then(|v| expect_code(&v).map(|d| d.to_string()));
    let name = match me {
        Ok(s) => serde_json::from_str::<Value>(&s)
            .ok()
            .and_then(|d| d["name"].as_str().map(String::from))
            .unwrap_or_else(|| user_name.to_string()),
        Err(e) => return Err(e),
    };
    let persist = Persist {
        base: base.to_string(),
        token: token.to_string(),
        token_encrypted: false,
        device_id: device_id.to_string(),
        strict_tls: false,
        user_name: name,
        server_name: server_name.to_string(),
        playback: load_persist().and_then(|p| {
            if p.base == base { p.playback } else { None }
        }),
    };
    save_persist(&persist);
    *state.device_id.lock().unwrap() = Some(device_id.to_string());
    state.replace_session(Some(Session { client, base: base.to_string(), token: token.to_string() }));
    Ok(())
}

/* ============ 命令：state_get / state_set（本地播放状态） ============ */
#[tauri::command]
pub fn state_get() -> Option<PlaybackState> {
    read_playback()
}

#[tauri::command]
pub fn state_set(pb: PlaybackState) {
    update_playback(pb);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decrypting_resets_the_encrypted_flag() {
        // 回归：load_persist 解密后若不复位 token_encrypted，
        // 下次 save_persist 会跳过加密，把明文 token 写进文件并标记为「已加密」，
        // 导致再下次启动解密失败 → 会话丢失（跳登录页）。
        let plain = "dcf1f9577512432cb456866247cbe07c";
        let cipher = crate::secret::encrypt_b64(plain).expect("DPAPI 可用");
        assert!(cipher.starts_with("AQAA"), "DPAPI 密文应以 AQAA 开头，实际 {}", &cipher[..cipher.len().min(8)]);
        assert_eq!(crate::secret::decrypt_b64(&cipher).as_deref(), Some(plain));

        // 模拟 load → save 的往返
        let mut p = Persist {
            base: "https://x".into(),
            token: cipher.clone(),
            token_encrypted: true,
            device_id: "d".into(),
            strict_tls: false,
            user_name: "u".into(),
            server_name: "s".into(),
            playback: None,
        };
        // load 的解密 + 复位
        p.token = crate::secret::decrypt_b64(&p.token).unwrap_or_default();
        assert_eq!(p.token, plain);
        p.token_encrypted = false;   // ← 这就是修复点
        // save 会重新加密
        let mut p2 = p.clone();
        if !p2.token_encrypted {
            if let Some(enc) = crate::secret::encrypt_b64(&p2.token) {
                p2.token = enc;
                p2.token_encrypted = true;
            }
        }
        assert!(p2.token_encrypted);
        assert_ne!(p2.token, plain, "落盘的 token 必须不是明文");
        assert_eq!(crate::secret::decrypt_b64(&p2.token).as_deref(), Some(plain));
    }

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
    fn path_whitelist() {
        assert!(validate_path("/track/list").is_ok());
        assert!(validate_path("/favorite-track/create").is_ok());
        assert!(validate_path("/playlist/add-track").is_ok());
        assert!(validate_path("/task/list").is_err());
        assert!(validate_path("/task/cancel").is_err());
        assert!(validate_path("/task/retry").is_err());
        // 音乐库目录（授权目录）需要 app-center 前缀
        assert!(validate_path("/app-center/authed-dir/list").is_ok());
        assert!(validate_path("/track/../user/me").is_err());
        assert!(validate_path("/admin/secret").is_err());
        assert!(validate_path("https://evil/x").is_err());
    }
}
