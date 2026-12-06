//! TLS 证书信任
//!
//! fnOS 使用自签名证书（`CN=fnOS`），无法用公共 CA 校验。三种模式：
//!
//! 1. **宽松**（默认）：不校验证书。局域网自用场景下可接受。
//! 2. **严格**：用户把 fnOS 证书放到 `%APPDATA%\FnTune\server.pem`，
//!    客户端用 `add_root_certificate` 加载并正常校验（证书换了就连不上）。
//! 3. **指纹核对**：展示服务器证书的 SHA-256 指纹，供用户人工比对。
//!
//! 指纹获取此前用一次性 PowerShell 脚本把主机名插值进脚本文本，存在命令注入面。
//! 现在直接用 `native-tls` 握手取对端证书；`native-tls` 已有（reqwest 的 TLS 后端），
//! 不引入新依赖。自动 TOFU（首连记录指纹、之后自动比对）仍未实现。

use serde::Serialize;
use std::io::Read;
use std::net::{TcpStream, ToSocketAddrs};
use std::path::PathBuf;
use std::time::Duration;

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

/// 对端证书的 SHA-256 指纹（64 位十六进制）。
/// 只用于展示：握手时接受自签名证书，不参与连接路径的校验。
pub fn probe_fingerprint(host: &str, port: u16) -> Result<String, String> {
    let addrs = (host, port)
        .to_socket_addrs()
        .map_err(|_| "服务器地址解析失败".to_string())?
        .collect::<Vec<_>>();
    let addr = addrs.first().ok_or("服务器地址解析失败")?;
    let tcp = TcpStream::connect_timeout(addr, Duration::from_secs(10))
        .map_err(|_| "无法连接到服务器".to_string())?;
    tcp.set_read_timeout(Some(Duration::from_secs(10)))
        .map_err(|e| format!("连接设置失败: {e}"))?;
    let connector = native_tls::TlsConnector::builder()
        .danger_accept_invalid_certs(true)
        .danger_accept_invalid_hostnames(true)
        .build()
        .map_err(|e| format!("TLS 初始化失败: {e}"))?;
    let mut tls = connector
        .connect(host, tcp)
        .map_err(|e| format!("无法读取服务器证书: {e}"))?;
    // 握手后立刻读一次，避免对端迟迟不发数据时挂住；读失败不影响指纹
    let mut sink = [0u8; 1];
    let _ = tls.read(&mut sink);
    let cert = tls
        .peer_certificate()
        .map_err(|e| format!("无法读取服务器证书: {e}"))?
        .ok_or("服务器未提供证书")?;
    let der = cert.to_der().map_err(|e| format!("证书解析失败: {e}"))?;
    Ok(sha256_hex(&der))
}

fn sha256_hex(data: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut h = Sha256::new();
    h.update(data);
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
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

/// 入口统一校验：地址必须过 `api::parse_base`，再结构化取 host/port
fn split_base(base: &str) -> Result<(String, u16), String> {
    let normalized = crate::api::parse_base(base)?;
    let url = url::Url::parse(&normalized).map_err(|_| "地址无效".to_string())?;
    let host = url.host_str().ok_or("地址无效")?.trim_matches(['[', ']']).to_string();
    let port = url.port_or_known_default().ok_or("地址无效")?;
    Ok((host, port))
}

/// 严格模式 + 指纹查询
#[tauri::command]
pub async fn tls_info(base: String) -> Result<TlsInfo, String> {
    let (host, port) = split_base(&base)?;
    let strict = has_pinned_cert();
    let fp = tauri::async_runtime::spawn_blocking(move || probe_fingerprint(&host, port).unwrap_or_default())
        .await
        .unwrap_or_default();
    Ok(TlsInfo { strict, fingerprint: short_fp(&fp) })
}

/// 重新生成证书指纹（用于「证书已变更，重新信任」）
#[tauri::command]
pub async fn tls_fingerprint(base: String) -> Result<String, String> {
    let (host, port) = split_base(&base)?;
    tauri::async_runtime::spawn_blocking(move || probe_fingerprint(&host, port))
        .await
        .map_err(|_| "指纹任务异常退出".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn split_base_works() {
        assert_eq!(split_base("https://192.0.2.10:5667").unwrap(), ("192.0.2.10".to_string(), 5667));
        assert_eq!(split_base("nas.local").unwrap(), ("nas.local".to_string(), 5667));
        assert_eq!(split_base("[::1]:5667").unwrap(), ("::1".to_string(), 5667));
        assert_eq!(split_base("https://[fd00::1]:5666").unwrap(), ("fd00::1".to_string(), 5667));
    }

    #[test]
    fn split_base_rejects_anything_that_is_not_host_and_port() {
        // 诊断入口不再接受任意字符串：脚本注入面已移除
        for bad in ["", "ftp://x", "nas.local/music", "nas.local; calc", "a b.c", "nas.local:99999", "u:p@nas.local"] {
            assert!(split_base(bad).is_err(), "should reject: {bad:?}");
        }
    }

    #[test]
    fn short_fp_format() {
        // 超过 16 位才截断为「前 8 … 后 8」
        assert_eq!(short_fp("0123456789abcdef"), "0123456789abcdef");
        assert_eq!(short_fp("0123456789abcdef0123"), "01234567…cdef0123");
        assert_eq!(short_fp("abc"), "abc");
    }

    #[test]
    fn sha256_of_empty_matches_known_vector() {
        assert_eq!(
            sha256_hex(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
    }
}
