fn main() {
    // 여기에 적은 명령만 권한 이름(allow-…)이 생기고, 그 밖의 호출은 거부된다.
    let commands = tauri_build::AppManifest::new().commands(&[
        "check_update",
        "install_update",
        "push_permission",
        "push_show",
        "push_clear",
        "push_opened",
        "keep_running",
        "leave",
        "auto_start",
        "set_auto_start",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands)).expect("tauri build");
    println!("cargo:rerun-if-env-changed=MINGLE_SERVER");
}
