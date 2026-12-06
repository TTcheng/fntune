fn main() {
    // 用 try_build + codegen：把资源嵌入与 ACL 解析移到 build script，
    // 它会为 frontendDist 的资源 emit cargo:rerun-if-changed，
    // 这样改前端文件会触发 build script 重跑 → crate 重编 → 资源重新嵌入。
    //
    // 注意：不要在这里额外 emit 别的路径 —— 一旦 build script 输出了
    // rerun-if-changed，cargo 就只按列出的路径判定是否重跑，
    // 其他源码改动会被忽略（曾导致 main.rs 改动不触发重编）。
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .codegen(tauri_build::CodegenContext::new()),
    )
    .expect("failed to run tauri-build");
}
