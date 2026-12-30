use std::fs;

use tauri::{
    AppHandle, Manager, Window, WindowEvent,
    menu::MenuBuilder,
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

use crate::{
    notify::{self, Note},
    window::{self, MAIN},
};

const TRAY: &str = "background";

/// 알림을 켜고 로그인한 동안에만 작업 표시줄 아이콘을 두고, 그동안은 창을 닫아도 앱을 끝내지 않는다.
#[tauri::command]
pub fn keep_running(app: AppHandle, on: bool) -> tauri::Result<()> {
    if on {
        window::keep_main(&app);
    }
    if on == app.tray_by_id(TRAY).is_some() {
        return Ok(());
    }
    if on {
        return add_icon(&app);
    }
    app.remove_tray_by_id(TRAY);
    // 아이콘도 창도 없이 남으면 사용자가 앱을 끝낼 방법이 없다.
    match app.get_webview_window(MAIN) {
        Some(main) if !main.is_visible()? => main.destroy(),
        _ => Ok(()),
    }
}

fn add_icon(app: &AppHandle) -> tauri::Result<()> {
    let menu = MenuBuilder::new(app).text("open", "열기").text("quit", "종료").build()?;
    let mut icon = TrayIconBuilder::with_id(TRAY)
        .tooltip("밍글")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => window::show_main(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|icon, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                window::show_main(icon.app_handle());
            }
        });
    if let Some(image) = app.default_window_icon() {
        icon = icon.icon(image.clone());
    }
    icon.build(app).map(|_| ())
}

pub fn closing(closed: &Window, event: &WindowEvent) {
    let app = closed.app_handle();
    if let WindowEvent::CloseRequested { api, .. } = event
        && closed.label() == MAIN
        && app.tray_by_id(TRAY).is_some()
    {
        api.prevent_close();
        window::hide_main(app);
        explain_once(app);
    }
}

/// 창이 사라져도 앱이 실행 중이라는 안내는 기기마다 한 번만 보여 준다.
fn explain_once(app: &AppHandle) {
    let Ok(folder) = app.path().app_config_dir() else { return };
    let told = folder.join("background-told");
    if told.exists() {
        return;
    }
    let note = Note {
        id: None,
        title: "밍글이 계속 실행 중이에요".into(),
        body: "종료하려면 작업 표시줄의 밍글 아이콘을 오른쪽 클릭하세요.".into(),
        sound: false,
    };
    if notify::show(app, note).is_ok() {
        let _ = fs::create_dir_all(&folder).and_then(|()| fs::write(told, ""));
    }
}
