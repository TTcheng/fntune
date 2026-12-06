//! 本地持久化：会话 / 设备 / 播放 / 设置四份文件，各自原子写。
//!
//! 之前凭据与播放状态共用一个 `store.json`，`fs::write` 直接覆盖：
//! 写入中断会同时损坏会话和播放状态，且播放状态每次落盘都要过一遍 DPAPI。
//! 现在拆成四份，播放状态写入永不触碰令牌。
//!
//! 每个文件：写 `*.tmp` → `fsync` → 旧文件复制为 `.bak` → `rename`。
//! 读取优先主文件，解析失败回退 `.bak` 并上报。

use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

const SESSION: &str = "session.json";
const DEVICE: &str = "device.json";
const PLAYBACK: &str = "playback.json";
const SETTINGS: &str = "settings.json";
const LEGACY: &str = "store.json";

/// 串行化本进程的所有写入，避免 `state_set` 与 `login`/`logout` 互相覆盖。
static WRITE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct SessionFile {
    #[serde(default)]
    pub base: String,
    #[serde(default)]
    pub token: String,
    /// 令牌是否已用 DPAPI 加密（false = 明文，读取时自动升级）
    #[serde(default)]
    pub token_encrypted: bool,
    #[serde(default)]
    pub user_name: String,
    #[serde(default)]
    pub server_name: String,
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

#[derive(Serialize, Deserialize)]
struct DeviceFile {
    device_id: String,
}

/// 旧版单文件格式（仅用于迁移）
#[derive(Deserialize)]
struct Legacy {
    #[serde(default)]
    base: String,
    #[serde(default)]
    token: String,
    #[serde(default)]
    token_encrypted: bool,
    #[serde(default)]
    device_id: String,
    #[serde(default)]
    user_name: String,
    #[serde(default)]
    server_name: String,
    #[serde(default)]
    playback: Option<PlaybackState>,
}

pub fn dir() -> PathBuf {
    let base = std::env::var("APPDATA").unwrap_or_else(|_| ".".into());
    let dir = PathBuf::from(base).join("FnTune");
    let _ = fs::create_dir_all(&dir);
    dir
}

/// 默认位置（`%APPDATA%\FnTune`）
pub fn store() -> Store {
    Store { dir: dir() }
}

pub struct Store {
    dir: PathBuf,
}

impl Store {
    /// 指定目录（测试用）
    #[cfg(test)]
    pub fn at(dir: impl Into<PathBuf>) -> Self {
        Store { dir: dir.into() }
    }

    fn path(&self, name: &str) -> PathBuf {
        self.dir.join(name)
    }

    /// 写 `name.tmp` → fsync → 旧文件存为 `name.bak` → rename。
    fn write_atomic(&self, name: &str, bytes: &[u8]) -> std::io::Result<()> {
        let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let path = self.path(name);
        let tmp = self.path(&format!("{name}.tmp"));
        {
            let mut f = fs::File::create(&tmp)?;
            f.write_all(bytes)?;
            f.sync_all()?;
        }
        if path.exists() {
            // 备份失败不阻断写入：主文件随后会被 rename 覆盖，备份只是多一层回退
            let _ = fs::copy(&path, self.path(&format!("{name}.bak")));
        }
        fs::rename(&tmp, &path)
    }

    fn write_json<T: Serialize>(&self, name: &str, v: &T) -> std::io::Result<()> {
        let bytes = serde_json::to_vec_pretty(v)
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
        self.write_atomic(name, &bytes)
    }

    /// 主文件解析失败时回退 `.bak`
    fn read_json<T: DeserializeOwned>(&self, name: &str) -> Option<T> {
        for path in [self.path(name), self.path(&format!("{name}.bak"))] {
            let Ok(data) = fs::read_to_string(&path) else { continue };
            // 容忍 UTF-8 BOM（PowerShell Set-Content -Encoding UTF8 会写入 BOM）
            let data = data.strip_prefix('\u{feff}').unwrap_or(&data);
            match serde_json::from_str::<T>(data) {
                Ok(v) => return Some(v),
                Err(e) => eprintln!("[store] {} 解析失败（{e}），尝试回退", path.display()),
            }
        }
        None
    }

    /* ---------- 会话 ---------- */

    /// 读会话并把令牌解密回明文。解密失败（换了 Windows 用户）视为无会话，但保留文件不删。
    pub fn load_session(&self) -> Option<SessionFile> {
        let mut s: SessionFile = self.read_json(SESSION)?;
        if s.token.is_empty() || s.base.is_empty() {
            return None;
        }
        if s.token_encrypted {
            s.token = crate::secret::decrypt_b64(&s.token).unwrap_or_default();
            if s.token.is_empty() {
                eprintln!("[store] 令牌解密失败，保留 session.json 待重新登录");
                return None;
            }
            // 内存里已是明文 → 标记复位，否则下次保存会跳过加密，把明文写进文件并标记为「已加密」
            s.token_encrypted = false;
        }
        Some(s)
    }

    pub fn save_session(&self, s: &SessionFile) -> std::io::Result<()> {
        let mut s2 = s.clone();
        if !s2.token_encrypted {
            if let Some(enc) = crate::secret::encrypt_b64(&s2.token) {
                s2.token = enc;
                s2.token_encrypted = true;
            }
        }
        self.write_json(SESSION, &s2)
    }

    /// 只删会话文件；device / playback / settings 保留
    pub fn clear_session(&self) {
        let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        for suffix in ["", ".bak", ".tmp"] {
            let _ = fs::remove_file(self.path(&format!("{SESSION}{suffix}")));
        }
    }

    /* ---------- 设备 ---------- */

    /// device_id 独立成文件：登出 / 换服务器不再轮换
    pub fn device_id(&self) -> String {
        if let Some(d) = self.read_json::<DeviceFile>(DEVICE) {
            if !d.device_id.is_empty() {
                return d.device_id;
            }
        }
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let digest = md5::compute(format!("fntune-{nanos}-{}", std::process::id()));
        let id = format!("{:x}", digest);
        if let Err(e) = self.write_json(DEVICE, &DeviceFile { device_id: id.clone() }) {
            eprintln!("[store] device_id 落盘失败: {e}");
        }
        id
    }

    /* ---------- 播放状态 ---------- */

    pub fn read_playback(&self) -> Option<PlaybackState> {
        self.read_json(PLAYBACK)
    }

    pub fn write_playback(&self, pb: &PlaybackState) -> std::io::Result<()> {
        self.write_json(PLAYBACK, pb)
    }

    /* ---------- 设置 ---------- */

    pub fn read_settings(&self) -> Value {
        self.read_json(SETTINGS).unwrap_or(Value::Null)
    }

    pub fn write_settings(&self, v: &Value) -> std::io::Result<()> {
        self.write_json(SETTINGS, v)
    }

    /* ---------- 迁移 ---------- */

    /// 首次启动把旧 `store.json` 拆成三份新文件。
    /// 解析或写入失败时保留原文件不动（不静默丢弃）。
    pub fn init(&self) {
        let legacy = self.path(LEGACY);
        if !legacy.exists() {
            return;
        }
        if [SESSION, DEVICE, PLAYBACK].iter().any(|n| self.path(n).exists()) {
            return; // 已迁移过
        }
        let data = match fs::read_to_string(&legacy) {
            Ok(d) => d,
            Err(e) => {
                eprintln!("[store] 读取旧 store.json 失败，保留原文件: {e}");
                return;
            }
        };
        let data = data.strip_prefix('\u{feff}').unwrap_or(&data);
        let old: Legacy = match serde_json::from_str(data) {
            Ok(v) => v,
            Err(e) => {
                eprintln!("[store] 旧 store.json 解析失败，保留原文件: {e}");
                return;
            }
        };
        let result = (|| -> std::io::Result<()> {
            self.save_session(&SessionFile {
                base: old.base.clone(),
                token: old.token.clone(),
                token_encrypted: old.token_encrypted,
                user_name: old.user_name.clone(),
                server_name: old.server_name.clone(),
            })?;
            if !old.device_id.is_empty() {
                self.write_json(DEVICE, &DeviceFile { device_id: old.device_id.clone() })?;
            }
            if let Some(pb) = &old.playback {
                self.write_playback(pb)?;
            }
            Ok(())
        })();
        match result {
            // 全部写成功才把旧文件挪走；否则保留原文件，下次启动再试
            Ok(()) => {
                let _ = fs::rename(&legacy, self.path(&format!("{LEGACY}.migrated")));
                eprintln!("[store] 已从 store.json 迁移到分文件存储");
            }
            Err(e) => eprintln!("[store] 迁移写入失败，保留 store.json: {e}"),
        }
    }
}

/// 仅这两类服务端码代表会话失效；其他非 0 码（瞬时错误）不能清会话
pub fn is_session_invalid(code: i64) -> bool {
    matches!(code, 99999 | 120001)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> Store {
        let dir = std::env::temp_dir().join(format!("fntune-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        Store::at(dir)
    }

    fn session(base: &str) -> SessionFile {
        SessionFile {
            base: base.into(),
            token: "dcf1f9577512432cb456866247cbe07c".into(),
            token_encrypted: false,
            user_name: "u".into(),
            server_name: "s".into(),
        }
    }

    #[test]
    fn playback_roundtrip_and_bak_fallback() {
        let s = tmp("roundtrip");
        let pb = PlaybackState { queue: vec!["a".into(), "b".into()], current: "a".into(), position: 12.0, volume: 0.5, mode: "seq".into() };
        s.write_playback(&pb).unwrap();
        assert_eq!(s.read_playback().unwrap().queue, vec!["a".to_string(), "b".to_string()]);

        // 第二次写入会产生 .bak
        let pb2 = PlaybackState { current: "b".into(), ..pb.clone() };
        s.write_playback(&pb2).unwrap();
        assert!(s.path("playback.json.bak").exists());

        // 主文件损坏 → 回退 .bak（仍是第一次成功落盘的内容）
        fs::write(s.path("playback.json"), "{ not json").unwrap();
        assert_eq!(s.read_playback().unwrap().current, "a");
    }

    #[test]
    fn playback_write_never_touches_the_session() {
        let s = tmp("isolated");
        s.save_session(&session("https://nas.local:5667")).unwrap();
        let before = fs::read(s.path("session.json")).unwrap();
        s.write_playback(&PlaybackState { current: "x".into(), ..Default::default() }).unwrap();
        assert_eq!(fs::read(s.path("session.json")).unwrap(), before, "写播放状态不得改动会话文件");
        assert_eq!(s.load_session().unwrap().token, "dcf1f9577512432cb456866247cbe07c");
    }

    #[test]
    fn logout_keeps_device_and_playback() {
        let s = tmp("logout");
        s.save_session(&session("https://nas.local:5667")).unwrap();
        let dev = s.device_id();
        s.write_playback(&PlaybackState { current: "x".into(), position: 3.0, ..Default::default() }).unwrap();

        s.clear_session();
        assert!(s.load_session().is_none());
        assert_eq!(s.device_id(), dev, "device_id 不得随登出轮换");
        assert_eq!(s.read_playback().unwrap().position, 3.0, "登出后队列与进度必须保留");
    }

    #[test]
    fn device_id_is_stable_and_survives_a_corrupt_file() {
        let s = tmp("device");
        let first = s.device_id();
        assert_eq!(s.device_id(), first);
        fs::write(s.path("device.json"), "garbage").unwrap();
        // 主文件与 .bak 都不可用时重新生成，但不清掉已有备份
        assert!(!s.device_id().is_empty());
    }

    #[test]
    fn migration_splits_legacy_and_keeps_it_on_failure() {
        let s = tmp("migrate");
        let legacy = r#"{"base":"https://nas.local:5667","token":"tok","token_encrypted":false,
            "device_id":"dev-1","user_name":"u","server_name":"s",
            "playback":{"queue":["a"],"current":"a","position":9,"volume":0.4,"mode":"loop1"}}"#;
        fs::write(s.path(LEGACY), legacy).unwrap();
        s.init();
        assert!(!s.path(LEGACY).exists(), "迁移成功后旧文件应挪走");
        assert!(s.path("store.json.migrated").exists());
        let sess = s.load_session().unwrap();
        assert_eq!((sess.base.as_str(), sess.token.as_str()), ("https://nas.local:5667", "tok"));
        assert_eq!(s.device_id(), "dev-1");
        assert_eq!(s.read_playback().unwrap().position, 9.0);

        // 解析失败：原文件必须保留
        let s2 = tmp("migrate-bad");
        fs::write(s2.path(LEGACY), "{ broken").unwrap();
        s2.init();
        assert!(s2.path(LEGACY).exists(), "迁移失败必须保留原文件");
        assert!(!s2.path(SESSION).exists());
    }

    #[test]
    fn only_session_codes_invalidate() {
        assert!(is_session_invalid(99999));
        assert!(is_session_invalid(120001));
        assert!(!is_session_invalid(100001));
        assert!(!is_session_invalid(0));
        assert!(!is_session_invalid(-1));
    }

    #[test]
    fn settings_roundtrip() {
        let s = tmp("settings");
        assert!(s.read_settings().is_null());
        s.write_settings(&serde_json::json!({"theme": "light", "lrcSize": 21})).unwrap();
        assert_eq!(s.read_settings()["lrcSize"], 21);
    }
}
