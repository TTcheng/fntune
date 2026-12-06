//! 令牌加密存储（Windows DPAPI）
//!
//! 会话令牌（`music-token`）此前以明文存在 `%APPDATA%\FnTune\store.json`。
//! 这里用 Windows DPAPI（`CryptProtectData` / `CryptUnprotectData`）加密，
//! 密文只对当前 Windows 用户可解 —— 同机器的其他账号读不到。
//!
//! DPAPI 是 Windows 自带的，**不引入任何 Rust 依赖**（直接调用 `advapi32`）。

#[cfg(target_os = "windows")]
mod imp {
    use std::ffi::c_void;

    #[repr(C)]
    struct DataBlob {
        cb_data: u32,
        pb_data: *mut u8,
    }

    extern "system" {
        fn CryptProtectData(
            p_data_in: *const DataBlob,
            sz_description: *const u16,
            p_entropy: *const DataBlob,
            p_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
        fn CryptUnprotectData(
            p_data_in: *const DataBlob,
            p_description: *mut *mut u16,
            p_entropy: *const DataBlob,
            p_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
        fn LocalFree(h_mem: *mut c_void) -> *mut c_void;
    }

    const CRYPTPROTECT_UI_FORBIDDEN: u32 = 0x1;

    fn protect(data: &[u8]) -> Option<Vec<u8>> {
        let in_blob = DataBlob {
            cb_data: data.len() as u32,
            pb_data: data.as_ptr() as *mut u8,
        };
        let mut out = DataBlob {
            cb_data: 0,
            pb_data: std::ptr::null_mut(),
        };
        let desc: Vec<u16> = "FnTune session token\0".encode_utf16().collect();
        let rc = unsafe {
            CryptProtectData(
                &in_blob,
                desc.as_ptr(),
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if rc == 0 || out.pb_data.is_null() {
            return None;
        }
        let v = unsafe { std::slice::from_raw_parts(out.pb_data, out.cb_data as usize) }.to_vec();
        unsafe {
            LocalFree(out.pb_data as *mut c_void);
        }
        Some(v)
    }

    fn unprotect(data: &[u8]) -> Option<Vec<u8>> {
        let in_blob = DataBlob {
            cb_data: data.len() as u32,
            pb_data: data.as_ptr() as *mut u8,
        };
        let mut out = DataBlob {
            cb_data: 0,
            pb_data: std::ptr::null_mut(),
        };
        let rc = unsafe {
            CryptUnprotectData(
                &in_blob,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if rc == 0 || out.pb_data.is_null() {
            return None;
        }
        let v = unsafe { std::slice::from_raw_parts(out.pb_data, out.cb_data as usize) }.to_vec();
        unsafe {
            LocalFree(out.pb_data as *mut c_void);
        }
        Some(v)
    }

    pub fn encrypt(plain: &[u8]) -> Option<Vec<u8>> {
        protect(plain)
    }
    pub fn decrypt(cipher: &[u8]) -> Option<Vec<u8>> {
        unprotect(cipher)
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    pub fn encrypt(_plain: &[u8]) -> Option<Vec<u8>> {
        None
    }
    pub fn decrypt(_cipher: &[u8]) -> Option<Vec<u8>> {
        None
    }
}

/// 加密为 base64 字符串（存入 JSON）
pub fn encrypt_b64(plain: &str) -> Option<String> {
    imp::encrypt(plain.as_bytes()).map(|v| base64_encode(&v))
}

/// 从 base64 解密
pub fn decrypt_b64(b64: &str) -> Option<String> {
    let raw = base64_decode(b64)?;
    imp::decrypt(&raw).and_then(|v| String::from_utf8(v).ok())
}

/// base64 编码
pub fn base64_encode(data: &[u8]) -> String {
    const T: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for chunk in data.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

/// base64 解码
pub fn base64_decode(s: &str) -> Option<Vec<u8>> {
    fn val(c: u8) -> Option<u32> {
        match c {
            b'A'..=b'Z' => Some((c - b'A') as u32),
            b'a'..=b'z' => Some((c - b'a') as u32 + 26),
            b'0'..=b'9' => Some((c - b'0') as u32 + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let bytes: Vec<u8> = s.bytes().filter(|c| !c.is_ascii_whitespace()).collect();
    let mut out = Vec::new();
    let mut acc = 0u32;
    let mut bits = 0u32;
    for c in bytes {
        if c == b'=' {
            break;
        }
        let v = val(c)?;
        acc = (acc << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
        }
    }
    Some(out)
}

/// 是否为已加密的令牌（便于兼容旧版明文）
#[allow(dead_code)]
pub fn looks_encrypted(v: &str) -> bool {
    // DPAPI 密文经 base64 后通常以 "AQAA" 开头（带头部的 blob）
    v.starts_with("AQAA")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_when_supported() {
        let msg = "dcf1f9577512432cb456866247cbe07c";
        match encrypt_b64(msg) {
            Some(c) => {
                assert!(!c.contains(msg));
                assert_eq!(decrypt_b64(&c).as_deref(), Some(msg));
            }
            None => {
                // 非 Windows 或 DPAPI 不可用：解密返回 None（前端需回退明文）
                assert_eq!(decrypt_b64("AQAAxxx"), None);
            }
        }
    }

    #[test]
    fn detects_encrypted_shape() {
        assert!(looks_encrypted("AQAAabc"));
        assert!(!looks_encrypted("dcf1f9577512432cb"));
    }
}
