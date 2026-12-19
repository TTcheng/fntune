//! `probe.log` 按日期轮转。
//!
//! 活跃文件固定叫 `probe.log`（README / E2E 仍读它）；跨天后的第一次写入会把
//! 旧文件改名为 `probe-YYYY-MM-DD.log`（日期取旧文件的最后修改时间，本地时区），
//! 再创建新的 `probe.log`。同一天内的多次写入只追加、不再按大小切分。

use chrono::{DateTime, Local, NaiveDate};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

static LOCK: Mutex<()> = Mutex::new(());

/// 追加一行；跨天时先归档旧文件。多线程安全。
pub fn append_log(path: &Path, line: &str) {
    append_log_on(path, line, Local::now().date_naive());
}

/// 可注入“今天”的版本，方便测试。
pub fn append_log_on(path: &Path, line: &str, today: NaiveDate) {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    rotate_for_date(path, today);
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            let _ = fs::create_dir_all(parent);
        }
    }
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = f.write_all(line.as_bytes());
    }
}

/// 旧文件的最后修改日期不是今天时，把它改名为带日期的归档文件。
fn rotate_for_date(path: &Path, today: NaiveDate) -> Option<PathBuf> {
    let meta = fs::metadata(path).ok()?;
    if meta.len() == 0 {
        return None;
    }
    let modified = meta.modified().ok()?;
    let file_date = DateTime::<Local>::from(modified).date_naive();
    if file_date == today {
        return None;
    }
    let archive = unique_dated_archive(path, file_date);
    fs::rename(path, &archive).ok()?;
    Some(archive)
}

fn split_name(path: &Path) -> (String, Option<String>) {
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "probe".into());
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .map(String::from);
    (stem, ext)
}

fn compose(stem: &str, ext: Option<&str>, suffix: &str) -> String {
    match ext {
        Some(e) => format!("{stem}-{suffix}.{e}"),
        None => format!("{stem}-{suffix}"),
    }
}

fn dated_archive_path(path: &Path, date: NaiveDate) -> PathBuf {
    let (stem, ext) = split_name(path);
    let stamp = date.format("%Y-%m-%d").to_string();
    path.with_file_name(compose(&stem, ext.as_deref(), &stamp))
}

/// 归档名冲突时追加 `-2`、`-3`…，不覆盖已有归档。
fn unique_dated_archive(path: &Path, date: NaiveDate) -> PathBuf {
    let base = dated_archive_path(path, date);
    if !base.exists() {
        return base;
    }
    let (stem, ext) = split_name(path);
    let stamp = date.format("%Y-%m-%d").to_string();
    for i in 2..10_000 {
        let cand = path.with_file_name(compose(&stem, ext.as_deref(), &format!("{stamp}-{i}")));
        if !cand.exists() {
            return cand;
        }
    }
    base
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, SystemTime, UNIX_EPOCH};

    fn temp_dir(tag: &str) -> PathBuf {
        let n = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("fntune-log-{tag}-{}-{n}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn set_mtime_days_ago(path: &Path, days: u64) {
        let f = OpenOptions::new().write(true).open(path).unwrap();
        let t = SystemTime::now() - Duration::from_secs(days * 86400);
        f.set_modified(t).unwrap();
    }

    #[test]
    fn same_day_only_appends() {
        let dir = temp_dir("append");
        let p = dir.join("probe.log");
        let today = Local::now().date_naive();
        append_log_on(&p, "one\n", today);
        append_log_on(&p, "two\n", today);
        assert_eq!(fs::read_to_string(&p).unwrap(), "one\ntwo\n");
        let files: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(
            files,
            vec!["probe.log".to_string()],
            "同一天不应产生归档文件"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn archives_previous_day_as_dated_file() {
        let dir = temp_dir("newday");
        let p = dir.join("probe.log");
        let today = Local::now().date_naive();
        let yesterday = today.pred_opt().unwrap();
        append_log_on(&p, "old-line\n", yesterday);
        set_mtime_days_ago(&p, 1);
        append_log_on(&p, "new-line\n", today);

        let dated = dir.join(format!("probe-{}.log", yesterday.format("%Y-%m-%d")));
        assert_eq!(
            fs::read_to_string(&p).unwrap(),
            "new-line\n",
            "活跃日志只剩今天的内容"
        );
        assert_eq!(
            fs::read_to_string(&dated).unwrap(),
            "old-line\n",
            "旧内容应归档到带日期的文件"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn archive_name_collision_gets_numeric_suffix() {
        let dir = temp_dir("collision");
        let p = dir.join("probe.log");
        let today = Local::now().date_naive();
        let yesterday = today.pred_opt().unwrap();
        let stamp = yesterday.format("%Y-%m-%d").to_string();
        append_log_on(&p, "old-line\n", yesterday);
        set_mtime_days_ago(&p, 1);
        let existing = dir.join(format!("probe-{stamp}.log"));
        fs::write(&existing, "keep-me\n").unwrap();

        append_log_on(&p, "new-line\n", today);
        assert_eq!(
            fs::read_to_string(&existing).unwrap(),
            "keep-me\n",
            "既有归档不能被覆盖"
        );
        let second = dir.join(format!("probe-{stamp}-2.log"));
        assert_eq!(fs::read_to_string(&second).unwrap(), "old-line\n");
        assert_eq!(fs::read_to_string(&p).unwrap(), "new-line\n");
        let _ = fs::remove_dir_all(&dir);
    }
}
