use crate::api::{session_parts, AppState};
use tauri::Manager;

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
            let state = handle.state::<AppState>();
            let resp = proxy(&state, &uri, range.as_deref(), &method);
            responder.respond(resp);
        });
    })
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
    if let Some(ct) = content_type {
        b = b.header("Content-Type", ct);
    }
    if let Some(cr) = content_range {
        b = b.header("Content-Range", cr).header("Accept-Ranges", "bytes");
    }
    b.body(msg.as_bytes().to_vec()).unwrap()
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
    let Some((client, base, token)) = session_parts(state) else {
        return simple_resp(401, "not connected", None, None);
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

    let upstream_url = if let Some(guid) = path_query.strip_prefix("track/") {
        let guid = guid.split('?').next().unwrap_or(guid);
        if !guid_ok(guid) {
            return simple_resp(400, "bad guid", None, None);
        }
        format!("{base}/music/api/v1/track/stream?guid={guid}")
    } else if let Some(rest) = path_query.strip_prefix("hls/") {
        // /hls/<guid>/<file>  →  /music/api/v1/track/hls/<guid>/<file>
        let (guid, file) = match rest.split_once('/') {
            Some((g, f)) => (g, f),
            None => return simple_resp(400, "bad hls path", None, None),
        };
        if !guid_ok(guid) || !file_ok(file) {
            return simple_resp(400, "bad hls path", None, None);
        }
        format!("{base}/music/api/v1/track/hls/{guid}/{file}")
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
        format!("{base}/music/api/v1/static/cover?coverId={cid}")
    } else {
        return simple_resp(404, "not found", None, None);
    };

    let cookie = format!("music-token={token}");
    let mut req = client.get(&upstream_url).header("Cookie", cookie);
    if let Some(r) = range {
        req = req.header("Range", r);
    }
    // 封面走独立短超时；流媒体沿用 client 默认
    match req.send() {
        Ok(resp) => {
            let status = resp.status();
            let ct = resp
                .headers()
                .get("content-type")
                .and_then(|v| v.to_str().ok())
                .map(String::from);
            let cr = resp
                .headers()
                .get("content-range")
                .and_then(|v| v.to_str().ok())
                .map(String::from);
            let cl = resp
                .headers()
                .get("content-length")
                .and_then(|v| v.to_str().ok())
                .map(String::from);
            match resp.bytes() {
                Ok(body) => {
                    let mut b = http::Response::builder().status(status.as_u16());
                    // hls.js 用 XHR 拉 m3u8 / 分片，属于跨域，必须放行
                    b = b.header("Access-Control-Allow-Origin", "*");
                    b = b.header("Access-Control-Allow-Headers", "Range, Content-Type");
                    b = b.header("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges");
                    if let Some(ct) = &ct {
                        b = b.header("Content-Type", ct.as_str());
                    }
                    if let Some(cl) = &cl {
                        b = b.header("Content-Length", cl.as_str());
                    }
                    if let Some(cr) = &cr {
                        b = b.header("Content-Range", cr.as_str());
                    }
                    if status.as_u16() == 206 || status.as_u16() == 200 {
                        b = b.header("Accept-Ranges", "bytes");
                    }
                    b.body(body.to_vec()).unwrap_or_else(|_| simple_resp(502, "body error", None, None))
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
}
