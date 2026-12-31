// 화면과 업무 규칙은 서버의 웹 화면이 맡는다. 여기에는 창·내려받기·외부 링크·업데이트·알림만 둔다.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod background;
mod notify;
mod startup;
mod update;
mod window;

use tauri::RunEvent;
use tauri_plugin_window_state::StateFlags;

fn main() {
    tauri::Builder::default()
        // 두 번째 실행이 다른 준비를 하기 전에 끝나도록 가장 먼저 등록한다.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            window::show_main(app);
        }))
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .with_filter(|label| label == window::MAIN)
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(update::Ready::default())
        .manage(notify::Notes::default())
        .invoke_handler(tauri::generate_handler![
            update::check_update,
            update::install_update,
            notify::push_permission,
            notify::push_show,
            notify::push_clear,
            notify::push_opened,
            background::keep_running,
            background::leave,
            startup::auto_start,
            startup::set_auto_start,
        ])
        .on_window_event(background::closing)
        .setup(|app| {
            notify::forget(app.handle());
            window::allow_commands(app.handle())?;
            window::open_main(app.handle())?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("mingle app")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                notify::forget(app);
            }
        });
}
