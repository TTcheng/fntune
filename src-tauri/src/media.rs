use crate::api::{AppState, Session};
use std::io::Read;
use std::sync::{Condvar, Mutex, OnceLock};

#[path = "media_core.rs"]
mod media_core;
use tauri::Manager;

/// 音频分片窗口：上游按 Range 分窗返回，避免整段文件进内存。
/// Tauri 2 的 `UriSchemeResponder` 一次只能交完整字节体，因此窗口定长而非流式。
const WINDOW: u64 = 4 * 1024 * 1024;
/// 同时在跑的代理线程上限（封面 + 音频 + HLS 分片）
const MAX_INFLIGHT: usize = 6;

fn gate() -> &'static (Mutex<usize>, Condvar) {
    static GATE: OnceLock<(Mutex<usize>, Condvar)> = OnceLock::new();
    GATE.get_or_init(|| (Mutex::new(0), Condvar::new()))
}

struct Permit;
impl Drop for Permit {
    fn drop(&mut self) {
        let (lock, cv) = gate();
        let mut n = lock.lock().unwrap_or_else(|e| e.into_inner());
        *n = n.saturating_sub(1);
        cv.notify_one();
    }
}

fn acquire() -> Permit {
    let (lock, cv) = gate();
    let mut n = lock.lock().unwrap_or_else(|e| e.into_inner());
    while *n >= MAX_INFLIGHT {
        n = cv.wait(n).unwrap_or_else(|e| e.into_inner());
    }
    *n += 1;
    Permit
}

/// 注册 fnmedia:// 协议：WebView 里 <audio>/<img> 无法带 Cookie，
/// 由 Rust 代理注入 music-token 并转发 Range。
/// Windows 上实际 URL 形如 http://fnmedia.localhost/track/<guid>，
/// 因此两种形态都要兼容。
pub fn register<R: tauri::Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder.register_asynchronous_uri_scheme_protocol("fnmedia", move |ctx, request, responder| {
        // AppHandle 是 'static 克隆；State 借用 ctx，不能跨线程 —— 先解引用取出所有权数据
        let handle = ctx.app_handle().clone();
        let uri = request.uri().to_string();
        let range = request
            .headers()
            .get("range")
            .and_then(|v| v.to_str().ok())
            .map(String::from);
        let method = request.method().as_str().to_string();
        std::thread::spawn(move || {
            let _permit = acquire();
            let state = handle.state::<AppState>();
            let resp = proxy(&state, &uri, range.as_deref(), &method);
            responder.respond(resp);
        });
    })
}

/// 媒体通道客户端：无总超时（reqwest 的 `timeout` 含 body 读取，大文件会被中途掐断），
/// 只限连接阶段。封面与 HLS 分片由调用方按请求单独设限。
pub fn build_media_client(strict_tls: bool) -> Result<reqwest::blocking::Client, String> {
    let mut b = reqwest::blocking::Client::builder()
        .user_agent(crate::api::USER_AGENT)
        .timeout(None)
        .connect_timeout(std::time::Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::limited(4));
    if strict_tls {
        match crate::tls::pinned_cert() {
            Some(der) => {
                let cert = reqwest::Certificate::from_pem(&der)
                    .map_err(|e| format!("已导入的服务器证书无效: {e}"))?;
                b = b.add_root_certificate(cert).danger_accept_invalid_certs(false);
            }
            None => b = b.danger_accept_invalid_certs(true),
        }
    } else {
        b = b.danger_accept_invalid_certs(true);
    }
    b.build().map_err(|e| format!("媒体客户端初始化失败: {e}"))
}

fn guid_ok(s: &str) -> bool {
    !s.is_empty() && s.len() <= 128 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn cover_id_ok(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 128
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// HLS 分片文件名白名单：init.mp4 / 00000.m4s / preset.m3u8 等
fn file_ok(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-')
}

fn simple_resp(
    status: u16,
    msg: &str,
    content_type: Option<&str>,
    content_range: Option<&str>,
) -> http::Response<Vec<u8>> {
    let mut b = http::Response::builder().status(status);
    // 媒体元素设了 crossOrigin='anonymous'（接入 WebAudio 图的前提），
    // 错误响应也必须带 CORS 头，否则浏览器只报「跨域失败」，真实状态码被吞掉。
    b = b
        .header("Access-Control-Allow-Origin", "*")
        .header("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges");
    if let Some(ct) = content_type {
        b = b.header("Content-Type", ct);
    }
    if let Some(cr) = content_range {
        b = b.header("Content-Range", cr).header("Accept-Ranges", "bytes");
    }
    b.body(msg.as_bytes().to_vec()).unwrap()
}

/// 把入站 Range 收成不超过一个窗口的上游 Range。
///
/// - 无 Range / `bytes=A-` → `bytes=A-(A+WINDOW-1)`
/// - 闭区间超过窗口 → 截断 end
/// - 后缀范围 `bytes=-N` → 保留原样（大小未知，无法定窗）
/// - 解析不了 → 保留原样，交给上游决定
fn clamp_range(header: Option<&str>, window: u64) -> String {
    let Some(h) = header else { return format!("bytes=0-{}", window - 1) };
    let Some(spec) = h.trim().strip_prefix("bytes=") else { return h.to_string() };
    // 多段范围不支持：只取第一段
    let spec = spec.split(',').next().unwrap_or(spec).trim();
    let Some((start, end)) = spec.split_once('-') else { return h.to_string() };
    if start.is_empty() {
        return h.to_string();
    }
    let Ok(start) = start.trim().parse::<u64>() else { return h.to_string() };
    match end.trim() {
        "" => format!("bytes={start}-{}", start + window - 1),
        e => match e.parse::<u64>() {
            Ok(end) if end >= start && end - start + 1 <= window => format!("bytes={start}-{end}"),
            Ok(end) if end >= start => format!("bytes={start}-{}", start + window - 1),
            _ => h.to_string(),
        },
    }
}

fn proxy(
    state: &AppState,
    uri: &str,
    range: Option<&str>,
    method: &str,
) -> http::Response<Vec<u8>> {
    // CORS 预检
    if method.eq_ignore_ascii_case("OPTIONS") {
        return http::Response::builder()
            .status(204)
            .header("Access-Control-Allow-Origin", "*")
            .header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
            .header("Access-Control-Allow-Headers", "Range, Content-Type, Accept")
            .header("Access-Control-Max-Age", "86400")
            .body(Vec::new())
            .unwrap();
    }
    let Some(Session { base, token, .. }) = state.session() else {
        return simple_resp(401, "not connected", None, None);
    };
    let strict = crate::tls::has_pinned_cert();
    let client = match state.media_client(strict) {
        Ok(c) => c,
        Err(e) => return simple_resp(502, &e, None, None),
    };

    // 兼容两种宿主形态：
    //   fnmedia://localhost/track/<guid>        (macOS/Linux)
    //   http://fnmedia.localhost/track/<guid>   (Windows 默认)
    let path_query = match uri.split("fnmedia.localhost/").nth(1) {
        Some(p) => p.to_string(),
        None => match uri.split("fnmedia://localhost/").nth(1) {
            Some(p) => p.to_string(),
            None => return simple_resp(400, "bad uri", None, None),
        },
    };

    // (上游 URL, 是否按窗口收 Range, 单请求超时)
    let (upstream_url, windowed, timeout) = if let Some(guid) = path_query.strip_prefix("track/") {
        let guid = guid.split('?').next().unwrap_or(guid);
        if !guid_ok(guid) {
            return simple_resp(400, "bad guid", None, None);
        }
        (format!("{base}/music/api/v1/track/stream?guid={guid}"), true, None)
    } else if let Some(rest) = path_query.strip_prefix("hls/") {
        // /hls/<guid>/<file>  →  /music/api/v1/track/hls/<guid>/<file>
        let (guid, file) = match rest.split_once('/') {
            Some((g, f)) => (g, f),
            None => return simple_resp(400, "bad hls path", None, None),
        };
        if !guid_ok(guid) || !file_ok(file) {
            return simple_resp(400, "bad hls path", None, None);
        }
        (
            format!("{base}/music/api/v1/track/hls/{guid}/{file}"),
            false,
            Some(std::time::Duration::from_secs(60)),
        )
    } else if let Some(q) = path_query.strip_prefix("cover?") {
        let mut cover_id = None;
        for pair in q.split('&') {
            let mut kv = pair.splitn(2, '=');
            if kv.next() == Some("coverId") {
                cover_id = kv.next().map(String::from);
            }
        }
        let Some(cid) = cover_id else {
            return simple_resp(400, "missing coverId", None, None);
        };
        if !cover_id_ok(&cid) {
            return simple_resp(400, "bad coverId", None, None);
        }
        (
            format!("{base}/music/api/v1/static/cover?coverId={cid}"),
            false,
            Some(std::time::Duration::from_secs(60)),
        )
    } else {
        return simple_resp(404, "not found", None, None);
    };

    let cookie = format!("music-token={token}");
    let mut req = client.get(&upstream_url).header("Cookie", cookie);
    let upstream_range = if windowed { Some(clamp_range(range, WINDOW)) } else { None };
    if let Some(r) = &upstream_range {
        req = req.header("Range", r.as_str());
    } else if let Some(r) = range {
        req = req.header("Range", r);
    }
    if let Some(t) = timeout {
        req = req.timeout(t);
    }
    match req.send() {
        Ok(resp) => {
            let status = resp.status().as_u16();
            let header = |name: &str| {
                resp.headers()
                    .get(name)
                    .and_then(|v| v.to_str().ok())
                    .map(String::from)
            };
            let ct = header("content-type");
            let cr = header("content-range");
            let cl = header("content-length").and_then(|v| v.parse::<u64>().ok());
            let mut resp = resp;
            let read = if windowed {
                // 上游忽略 Range 回 200 整包时，最多只读一个窗口，避免整段大文件进内存
                media_core::read_limited(&mut resp, WINDOW)
            } else {
                let mut body = Vec::new();
                match resp.read_to_end(&mut body) {
                    Ok(_) => Ok((body, false)),
                    Err(e) => Err(e),
                }
            };
            match read {
                Ok((body, truncated)) => {
                    // 上游忽略 Range 直接回 200 整包：截到一个窗口并合成 206；
                    // 总长未知时用 `*`（RFC 允许），长度仍为实际窗口大小。
                    let (status, cr, cl) = if windowed
                        && status == 200
                        && (truncated || cl.map(|n| n > WINDOW).unwrap_or(false))
                    {
                        let cr = match cl {
                            Some(total) => format!("bytes 0-{}/{}", WINDOW - 1, total),
                            None => format!("bytes 0-{}/*", WINDOW - 1),
                        };
                        (206, Some(cr), Some(body.len() as u64))
                    } else if windowed && truncated {
                        (status, Some(format!("bytes 0-{}/*", body.len().saturating_sub(1))), Some(body.len() as u64))
                    } else if windowed {
                        (status, cr, Some(body.len() as u64))
                    } else {
                        (status, cr, cl)
                    };
                    let mut b = http::Response::builder().status(status);
                    // hls.js 用 XHR 拉 m3u8 / 分片，属于跨域，必须放行
                    b = b.header("Access-Control-Allow-Origin", "*");
                    b = b.header("Access-Control-Allow-Headers", "Range, Content-Type");
                    b = b.header("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges");
                    if let Some(ct) = &ct {
                        b = b.header("Content-Type", ct.as_str());
                    }
                    if let Some(cl) = cl {
                        b = b.header("Content-Length", cl.to_string());
                    }
                    if let Some(cr) = &cr {
                        b = b.header("Content-Range", cr.as_str());
                    }
                    if status == 206 || status == 200 {
                        b = b.header("Accept-Ranges", "bytes");
                    }
                    b.body(body).unwrap_or_else(|_| simple_resp(502, "body error", None, None))
                }
                Err(_) => simple_resp(502, "upstream read failed", None, None),
            }
        }
        Err(_) => simple_resp(502, "upstream failed", None, None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const W: u64 = 4 * 1024 * 1024;

    #[test]
    fn hls_file_name_whitelist() {
        assert!(file_ok("init.mp4"));
        assert!(file_ok("00000.m4s"));
        assert!(file_ok("preset.m3u8"));
        assert!(!file_ok("../secret"));
        assert!(!file_ok("a/b"));
        assert!(!file_ok(""));
    }

    #[test]
    fn guid_whitelist() {
        assert!(guid_ok("c88c561293ed4e2aa590be468ca0d905"));
        assert!(!guid_ok("../etc/passwd"));
        assert!(!guid_ok(""));
        assert!(!guid_ok("a b"));
    }

    #[test]
    fn clamp_range_never_exceeds_one_window() {
        // 无 Range：从 0 起一个窗口
        assert_eq!(clamp_range(None, W), format!("bytes=0-{}", W - 1));
        // 开区间：从 start 起一个窗口
        assert_eq!(clamp_range(Some("bytes=100-"), W), format!("bytes=100-{}", 100 + W - 1));
        // 闭区间在窗口内：原样
        assert_eq!(clamp_range(Some("bytes=0-99"), W), "bytes=0-99");
        assert_eq!(clamp_range(Some("bytes=10-11"), W), "bytes=10-11");
        // 闭区间超过窗口：截断 end
        assert_eq!(clamp_range(Some("bytes=0-99999999"), W), format!("bytes=0-{}", W - 1));
        assert_eq!(clamp_range(Some("bytes=5-6"), 1), "bytes=5-5");
        // 多段只取第一段
        assert_eq!(clamp_range(Some("bytes=0-10,20-30"), W), "bytes=0-10");
    }

    #[test]
    fn clamp_range_passes_through_what_it_cannot_window() {
        // 后缀范围大小未知，无法定窗
        assert_eq!(clamp_range(Some("bytes=-500"), W), "bytes=-500");
        // 非 bytes 单位
        assert_eq!(clamp_range(Some("frames=0-10"), W), "frames=0-10");
        // 起止颠倒
        assert_eq!(clamp_range(Some("bytes=10-5"), W), "bytes=10-5");
        // 无法解析
        assert_eq!(clamp_range(Some("bytes=abc-"), W), "bytes=abc-");
        assert_eq!(clamp_range(Some("garbage"), W), "garbage");
    }

    #[test]
    fn gate_bounds_concurrency() {
        let mut held = Vec::new();
        for _ in 0..MAX_INFLIGHT {
            held.push(acquire());
        }
        assert_eq!(*gate().0.lock().unwrap(), MAX_INFLIGHT);
        drop(held.pop());
        assert_eq!(*gate().0.lock().unwrap(), MAX_INFLIGHT - 1);
    }
}
