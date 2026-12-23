// 화면과 업무 규칙은 서버의 웹 화면이 맡는다. 여기에는 창·내려받기·외부 링크·업데이트만 둔다.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod update;
mod window;

use tauri_plugin_window_state::StateFlags;

fn main() {
    tauri::Builder::default()
        // 두 번째 실행이 다른 준비를 하기 전에 끝나도록 가장 먼저 등록한다.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            let app = app.clone();
            // Windows에서 창을 만드는 동안 메시지 처리가 막히지 않게 따로 실행한다.
            std::thread::spawn(move || window::show_main(&app));
        }))
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .with_filter(|label| label == window::MAIN)
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(update::Ready::default())
        .invoke_handler(tauri::generate_handler![update::check_update, update::install_update])
        .setup(|app| {
            window::allow_updates(app.handle())?;
            window::open_main(app.handle())?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("mingle app");
}
