//! TLS 证书信任
//!
//! fnOS 使用自签名证书（`CN=fnOS`），无法用公共 CA 校验。三种模式：
//!
//! 1. **宽松**（默认）：不校验证书。局域网自用场景下可接受。
//! 2. **严格**：用户把 fnOS 证书放到 `%APPDATA%\FnTune\server.pem`，
//!    客户端用 `add_root_certificate` 加载并正常校验（证书换了就连不上）。
//! 3. **指纹核对**：展示服务器证书的 SHA-256 指纹，供用户人工比对。
//!
//! 说明：Rust 生态里 reqwest/native-tls 都**不暴露对端证书**（peer_certificates 未公开），
//! 自动 TOFU（首连记录指纹、之后自动比对）需要在 TLS 层自行取证书，
//! 只有 OpenSSL 后端的 `openssl` crate 支持，而它要求额外的 OpenSSL 运行时 —— 不值得。
//! 因此指纹展示走一次性外部调用（PowerShell/.NET），不在连接路径上。

use serde::Serialize;
use std::path::PathBuf;

/// 用户放置的服务器证书（严格模式）
fn cert_path() -> PathBuf {
    let base = std::env::var("APPDATA").unwrap_or_else(|_| ".".into());
    let dir = PathBuf::from(base).join("FnTune");
    let _ = std::fs::create_dir_all(&dir);
    dir.join("server.pem")
}

/// 严格模式是否可用（用户已放置证书）
pub fn has_pinned_cert() -> bool {
    cert_path().exists()
}

/// 严格模式：加载用户证书；缺失则返回 None（表示未启用严格模式）
pub fn pinned_cert() -> Option<Vec<u8>> {
    std::fs::read(cert_path()).ok()
}

/// 证书指纹（一次性外部调用获取对端证书的 SHA-256）
/// 返回 64 位十六进制字符串；失败返回 Err
pub fn probe_fingerprint(host: &str, port: u16) -> Result<String, String> {
    // 用 PowerShell + .NET SslStream 取对端证书并算 SHA-256
    let script = format!(
        r#"
$ErrorActionPreference = 'Stop'
$h = '{h}'; $p = {p}
$tcp = New-Object System.Net.Sockets.TcpClient
$tcp.Connect($h, $p)
$ssl = New-Object System.Net.Security.SslStream($tcp.GetStream(), $false, {{ param($s,$c,$ch,$e) $true }})
$ssl.AuthenticateAsClient($h)
$cert = $ssl.RemoteCertificate
$hash = [System.Security.Cryptography.SHA256]::Create().ComputeHash($cert.GetRawCertData())
([BitConverter]::ToString($hash) -replace '-','').ToLower()
$ssl.Close(); $tcp.Close()
"#,
        h = host,
        p = port
    );
    let tmp = std::env::temp_dir().join(format!("fntune-fp-{}.ps1", std::process::id()));
    std::fs::write(&tmp, script).map_err(|e| format!("写入临时脚本失败: {e}"))?;
    let out = std::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            tmp.to_str().unwrap_or(""),
        ])
        .output()
        .map_err(|e| format!("调用 PowerShell 失败: {e}"))?;
    let _ = std::fs::remove_file(&tmp);
    if !out.status.success() {
        return Err("无法读取服务器证书".into());
    }
    let s = String::from_utf8_lossy(&out.stdout);
    let fp = s
        .lines()
        .map(str::trim)
        .find(|l| l.len() == 64 && l.chars().all(|c| c.is_ascii_hexdigit()))
        .ok_or("未解析到证书指纹")?;
    Ok(fp.to_ascii_lowercase())
}

/// 指纹显示（短格式）
pub fn short_fp(fp: &str) -> String {
    if fp.len() > 16 {
        format!("{}…{}", &fp[..8], &fp[fp.len() - 8..])
    } else {
        fp.to_string()
    }
}

#[derive(Serialize)]
pub struct TlsInfo {
    /// 严格模式是否启用（用户已导入证书）
    pub strict: bool,
    /// 当前证书指纹（若能取到）
    pub fingerprint: String,
}

/// 严格模式 + 指纹查询
#[tauri::command]
pub fn tls_info(base: String) -> TlsInfo {
    let strict = has_pinned_cert();
    let fp = match split_base(&base) {
        Some((h, p)) => probe_fingerprint(&h, p).unwrap_or_default(),
        None => String::new(),
    };
    TlsInfo { strict, fingerprint: short_fp(&fp) }
}

/// 重新生成证书指纹（用于「证书已变更，重新信任」）
#[tauri::command]
pub fn tls_fingerprint(base: String) -> Result<String, String> {
    let (h, p) = split_base(&base).ok_or("地址无效")?;
    probe_fingerprint(&h, p)
}

/// 从 base（https://host:port）取 (host, port)
pub fn split_base(base: &str) -> Option<(String, u16)> {
    let rest = base
        .strip_prefix("https://")
        .or_else(|| base.strip_prefix("http://"))?;
    let (h, p) = match rest.split_once(':') {
        Some((h, p)) => (h, p),
        None => (rest, ""),
    };
    let port: u16 = p.parse().unwrap_or(443);
    Some((h.trim_matches(['[', ']']).to_string(), port))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn split_base_works() {
        assert_eq!(
            split_base("https://192.0.2.10:5667"),
            Some(("192.0.2.10".to_string(), 5667))
        );
        assert_eq!(
            split_base("https://nas.local"),
            Some(("nas.local".to_string(), 443))
        );
        assert_eq!(split_base("ftp://x"), None);
    }

    #[test]
    fn short_fp_format() {
        // 超过 16 位才截断为「前 8 … 后 8」
        assert_eq!(short_fp("0123456789abcdef"), "0123456789abcdef");
        assert_eq!(short_fp("0123456789abcdef0123"), "01234567…cdef0123");
        assert_eq!(short_fp("abc"), "abc");
    }
}
