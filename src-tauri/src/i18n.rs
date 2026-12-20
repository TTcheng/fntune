//! Rust 侧用户可见错误的结构化编码：`fntune-i18n:` + JSON。
//! 前端 `I18N.errorText` 会按当前界面语言翻译 code；无法识别的字符串保持原样。

use serde_json::{json, Value};

pub const PREFIX: &str = "fntune-i18n:";

fn encode(code: &str, params: Option<Value>, detail: Option<String>) -> String {
    let mut obj = serde_json::Map::new();
    obj.insert("code".into(), Value::String(code.to_string()));
    if let Some(p) = params {
        obj.insert("params".into(), p);
    }
    if let Some(d) = detail {
        obj.insert("detail".into(), Value::String(d));
    }
    format!("{PREFIX}{}", Value::Object(obj))
}

/// 只需错误码的已知错误。
pub fn err(code: &str) -> String {
    encode(code, None, None)
}

/// 需要把底层细节追加给用户看的错误。
pub fn detail(code: &str, detail: impl ToString) -> String {
    encode(code, None, Some(detail.to_string()))
}

/// 需要插值参数（status / method / path / code / message 等）的错误。
pub fn params(code: &str, params: Value) -> String {
    encode(code, Some(params), None)
}

pub fn code_message(code: &str, message: &str) -> String {
    params(code, json!({ "message": message }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_code_and_detail() {
        let s = detail("error.response.read", "boom");
        assert!(s.starts_with(PREFIX));
        let v: Value = serde_json::from_str(s.trim_start_matches(PREFIX)).unwrap();
        assert_eq!(v["code"], "error.response.read");
        assert_eq!(v["detail"], "boom");
    }

    #[test]
    fn encodes_params() {
        let s = params("error.server.invalidJson", json!({ "status": 502 }));
        let v: Value = serde_json::from_str(s.trim_start_matches(PREFIX)).unwrap();
        assert_eq!(v["params"]["status"], 502);
    }
}
