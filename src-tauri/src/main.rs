#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod api;
mod media;
mod oauth;
mod secret;
mod store;
mod tls;

use api::AppState;
use tauri::Manager;
use tauri::WindowEvent;

/// 关窗握手的最长等待：前端没在限时内确认落盘与转码清理就放行，并记一条日志。
const CLOSE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(3);

/// 把字符串安全地嵌入 JS 字面量
#[cfg(debug_assertions)]
fn js_str(s: &str) -> String {
    serde_json::to_string(s).unwrap_or_else(|_| "\"\"".into())
}

/// E2E 自动化钩子（仅 debug 构建）。
/// UI 自动化工具无法向 WebView2 注入键盘文本，因此端到端测试通过环境变量
/// FT_E2E_ADDR / FT_E2E_USER / FT_E2E_PASS 让应用自行填表并提交，走真实登录代码路径。
/// release 构建不含此逻辑（整个 setup 块被 cfg 剔除）。
#[cfg(debug_assertions)]
fn e2e_auto_login(handle: tauri::AppHandle) {
    use tauri::Manager;
    let (addr, user, pass) = (
        std::env::var("FT_E2E_ADDR").unwrap_or_default(),
        std::env::var("FT_E2E_USER").unwrap_or_default(),
        std::env::var("FT_E2E_PASS").unwrap_or_default(),
    );
    if user.is_empty() {
        return;
    }
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(2));
        let fill = format!(
            "try{{FN.fillLogin({},{},{});}}catch(e){{console.log('fillerr '+e);}}",
            js_str(&addr),
            js_str(&user),
            js_str(&pass)
        );
        if let Some(w) = handle.get_webview_window("main") {
            let _ = w.eval(&fill);
        }
        std::thread::sleep(std::time::Duration::from_millis(800));
        let click = "try{var b=document.querySelector('#win .overlay .login [data-act=\"loginsubmit\"]');if(b){b.click();}}catch(e){}";
        if let Some(w) = handle.get_webview_window("main") {
            let _ = w.eval(click);
        }
        // 数据灌入完成后自动切到音乐库并播放第一首，验证 fnmedia 媒体链路
        std::thread::sleep(std::time::Duration::from_secs(8));
        let nav = "try{var n=[].slice.call(document.querySelectorAll('#sidebar .nav')).find(function(e){return e.textContent.indexOf('音乐库')>=0;});if(n){n.click();}}catch(e){FN.reportErr('E2E naverr '+e);}";
        if let Some(w) = handle.get_webview_window("main") {
            let _ = w.eval(nav);
        }
        std::thread::sleep(std::time::Duration::from_secs(2));
        // 若已恢复上次状态（未登录场景），回报恢复结果
        let restored = "try{FN.reportErr('E2E restored '+JSON.stringify(FN.getState()));}catch(e){}";
        if let Some(w) = handle.get_webview_window("main") {
            let _ = w.eval(restored);
        }
        let play = "try{var r=document.querySelector('#content .tbl tbody tr .tt');if(r){r.click();}else{FN.reportErr('E2E no-track');}}catch(e){FN.reportErr('E2E playerr '+e);}";
        if let Some(w) = handle.get_webview_window("main") {
            let _ = w.eval(play);
        }
        // 4 秒后回报播放状态
        std::thread::sleep(std::time::Duration::from_secs(4));
        let state = "try{FN.reportErr('E2E playback '+JSON.stringify(FN.playbackState()));}catch(e){}";
        if let Some(w) = handle.get_webview_window("main") {
            let _ = w.eval(state);
        }
        // 第二批功能自检（放在转码播放之前，避免媒体缓冲占用主线程导致 eval 排队不执行）
        std::thread::sleep(std::time::Duration::from_secs(1));
        let b2 = "FN.reportErr('E2E b2 ping FN='+(typeof FN)+' st='+(typeof FN.selftestBatch2));";
        if let Some(w) = handle.get_webview_window("main") {
            let _ = w.eval(b2);
        }
        std::thread::sleep(std::time::Duration::from_secs(2));
        let b2b = "try{FN.selftestBatch2().then(function(r){FN.reportErr('E2E b2 '+JSON.stringify(r));}).catch(function(e){FN.reportErr('E2E b2 err '+e);});}catch(e){FN.reportErr('E2E b2 syncerr '+e);}";
        if let Some(w) = handle.get_webview_window("main") {
            let _ = w.eval(b2b);
        }
        // 导航到音乐库管理并回报渲染内容
        std::thread::sleep(std::time::Duration::from_secs(4));
        let nav = "try{var n=[].slice.call(document.querySelectorAll('#sidebar .nav')).find(function(e){return e.textContent.indexOf('音乐库管理')>=0;});if(n){n.click();setTimeout(function(){var c=document.querySelector('#content');FN.reportErr('E2E musicset '+JSON.stringify({len:c?c.textContent.length:0, txt:c?c.textContent.slice(0,180):''}));},1500);}else{FN.reportErr('E2E musicset no-nav');}}catch(e){FN.reportErr('E2E musicset err '+e);}";
        if let Some(w) = handle.get_webview_window("main") {
            let _ = w.eval(nav);
        }
        // 布局自检：真实封面的渲染尺寸必须贴合容器，不能撑开（先回首页）
        std::thread::sleep(std::time::Duration::from_secs(3));
        let layout = "try{var h=[].slice.call(document.querySelectorAll('#sidebar .nav')).find(function(e){return e.textContent.indexOf('首页')>=0;});if(h){h.click();}setTimeout(function(){var els=[].slice.call(document.querySelectorAll('#content .cover img, #content .cell .cover img'));var bad=els.filter(function(i){var r=i.getBoundingClientRect();return r.width>400||r.height>400;});var first=els[0]?els[0].getBoundingClientRect():null;var cont=document.querySelector('#content');FN.reportErr('E2E layout covers='+els.length+' oversized='+bad.length+' first='+(first?Math.round(first.width)+'x'+Math.round(first.height):'none')+' contentH='+Math.round(cont.getBoundingClientRect().height)+' scrollH='+cont.scrollHeight);},1200);}catch(e){FN.reportErr('E2E layout err '+e);}";
        if let Some(w) = handle.get_webview_window("main") {
            let _ = w.eval(layout);
        }
        // 转码播放测试：强制走服务端转码 + fMP4 HLS + hls.js
        std::thread::sleep(std::time::Duration::from_secs(2));
        let hls = "try{FN.reportErr('E2E hls-start '+JSON.stringify(FN.testTranscodePlay()));}catch(e){FN.reportErr('E2E hls-err '+e);}";
        if let Some(w) = handle.get_webview_window("main") {
            let _ = w.eval(hls);
        }
        std::thread::sleep(std::time::Duration::from_secs(8));
        let hls2 = "try{FN.reportErr('E2E hls-state '+JSON.stringify(FN.playbackState()));}catch(e){}";
        if let Some(w) = handle.get_webview_window("main") {
            let _ = w.eval(hls2);
        }
    });
}

/// 把未完成项追加到诊断日志（关窗握手超时用）
fn append_log(msg: &str) {
    use std::io::Write;
    let line = format!(
        "[{}] {msg}
",
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis()
    );
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(api::log_path()) {
        let _ = f.write_all(line.as_bytes());
    }
}

fn main() {
    // 前端资源在编译期被 generate_context! 嵌入，但 rustc 不追踪 crate 目录外的文件，
    // 所以改动 client/ 后 cargo 不会重新编译 → 跑的还是旧资源。
    // 用 include_str! 把前端文件变成 crate 的真实依赖：任一文件变化都会触发重编译。
    const _FRONTEND_DEP: [&str; 3] = [
        include_str!("../../client/index.html"),
        include_str!("../../client/app.js"),
        include_str!("../../client/net.js"),
    ];

    // 一次性迁移旧的单文件 store.json；失败时保留原文件
    api::init_store();

    let builder = media::register(tauri::Builder::default());
    let builder = builder
        // 关窗握手：拦下关闭请求，让前端先落盘播放状态并清理转码任务，再由 app_exit 退出。
        // 前端没在 CLOSE_TIMEOUT 内确认就放行，并把未完成记进日志。
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                use tauri::Emitter;
                let _ = window.emit("fntune:close", ());
                let handle = window.app_handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(CLOSE_TIMEOUT);
                    // 前端确认后会调 app_exit 并销毁窗口；仍可见说明握手没完成
                    if handle.get_webview_window("main").is_some() {
                        eprintln!("[close] handshake timed out, exiting anyway");
                        append_log("CLOSE_TIMEOUT 关闭握手超时，未确认落盘与转码清理即退出");
                        handle.exit(0);
                    }
                });
            }
        })
        .register_asynchronous_uri_scheme_protocol("fnmusic", |ctx, request, responder| {
            let url = request.uri().to_string();
            let app = ctx.app_handle().clone();
            if let Some(code) = oauth::extract_code(&url) {
                eprintln!("[oauth] callback code captured");
                let app2 = app.clone();
                tauri::async_runtime::spawn(async move {
                    // 把 code 交给主窗口处理
                    if let Some(w) = app2.get_webview_window("main") {
                        let _ = w.eval(&format!(
                            "window.__FN_OAUTH_CODE && window.__FN_OAUTH_CODE({})",
                            serde_json::to_string(&code).unwrap_or_default()
                        ));
                    }
                    // 关闭授权窗口
                    if let Some(w) = app2.get_webview_window("oauth") {
                        let _ = w.close();
                    }
                });
            }
            responder.respond(
                http::Response::builder()
                    .status(200)
                    .header("Content-Type", "text/html; charset=utf-8")
                    .body("<!doctype html><meta charset=utf-8><title>授权完成</title><body style=\"font:16px sans-serif;padding:40px;background:#14121b;color:#f4f2f8\">授权完成，可以关闭此窗口。</body>".as_bytes().to_vec())
                    .unwrap(),
            );
        });
    builder
        // 只用这一个 setup：Tauri 2 的 `Builder::setup` 是覆盖语义（`self.setup = Box::new(setup)`），
        // 链式调用两次只有最后一个生效。下面的布局自检与 E2E 钩子必须放在同一处。
        .setup(|app| {
            let handle = app.handle().clone();
            // 布局自检：真实封面必须贴合容器，不能被原图尺寸撑开
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(6));
                let script = "try{var els=[].slice.call(document.querySelectorAll('#content .cover img'));var bad=els.filter(function(i){var r=i.getBoundingClientRect();return r.width>420||r.height>420;});var f=els[0]?els[0].getBoundingClientRect():null;var c=document.querySelector('#content');FN.reportErr('LAYOUT covers='+els.length+' oversized='+bad.length+' first='+(f?Math.round(f.width)+'x'+Math.round(f.height):'none')+' scrollH='+(c?c.scrollHeight:0)+' clientH='+(c?Math.round(c.getBoundingClientRect().height):0));}catch(e){}";
                if let Some(w) = handle.get_webview_window("main") {
                    let _ = w.eval(script);
                }
            });
            #[cfg(debug_assertions)]
            {
                e2e_auto_login(app.handle().clone());
            }
            Ok(())
        })
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            api::probe,
            api::login,
            api::restore_session,
            api::resolve_server_ips,
            api::logout,
            api::api,
            api::probe_report,
            api::state_get,
            api::state_set,
            api::settings_get,
            api::settings_set,
            api::app_exit,
            tls::tls_info,
            tls::tls_fingerprint,
            oauth::oauth_start,
            oauth::oauth_exchange
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
