//! 媒体代理的纯逻辑：按窗口读取上游响应，避免上游忽略 Range 时把整个大文件读进内存。
//! 纯 std、无外部依赖，可直接 `rustc --test`。

use std::io::{self, Read};

/// 最多读取 `limit` 字节；如果上游还有剩余，标记 `truncated = true`。
pub fn read_limited<R: Read>(r: &mut R, limit: u64) -> io::Result<(Vec<u8>, bool)> {
    let mut buf = Vec::new();
    let mut limited = r.take(limit.saturating_add(1));
    limited.read_to_end(&mut buf)?;
    let truncated = buf.len() as u64 > limit;
    if truncated {
        buf.truncate(limit as usize);
    }
    Ok((buf, truncated))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn reads_full_body_when_smaller_than_limit() {
        let mut c = Cursor::new(vec![1u8, 2, 3]);
        let (buf, truncated) = read_limited(&mut c, 8).unwrap();
        assert_eq!(buf, vec![1, 2, 3]);
        assert!(!truncated);
    }

    #[test]
    fn truncates_when_body_exceeds_limit() {
        let mut c = Cursor::new((0..10u8).collect::<Vec<_>>());
        let (buf, truncated) = read_limited(&mut c, 4).unwrap();
        assert_eq!(buf, vec![0, 1, 2, 3]);
        assert!(truncated);
    }

    #[test]
    fn exact_limit_is_not_truncated() {
        let mut c = Cursor::new(vec![1u8, 2, 3, 4]);
        let (buf, truncated) = read_limited(&mut c, 4).unwrap();
        assert_eq!(buf.len(), 4);
        assert!(!truncated);
    }

    #[test]
    fn zero_limit_reads_nothing() {
        let mut c = Cursor::new(vec![1u8]);
        let (buf, truncated) = read_limited(&mut c, 0).unwrap();
        assert!(buf.is_empty());
        assert!(truncated);
    }
}
