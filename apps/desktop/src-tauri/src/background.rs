use std::{fs, sync::mpsc, thread, time::Duration};

use tauri::{
    AppHandle, Manager, WebviewWindow, Window, WindowEvent,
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
            "quit" => quit(app),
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
    let WindowEvent::CloseRequested { api, .. } = event else { return };
    if closed.label() == MAIN && app.tray_by_id(TRAY).is_some() {
        api.prevent_close();
        window::hide_main(app);
        explain_once(app);
    } else if let Some(page) = app.get_webview_window(closed.label()) {
        api.prevent_close();
        // 화면의 답은 창 메시지를 처리하는 이 스레드로 오므로 따로 기다린다.
        thread::spawn(move || {
            if !holds(&page, false) {
                let _ = page.destroy();
            }
        });
    }
}

/// 저장하지 않은 내용이 있는 창이 하나라도 있으면 그 창이 사용자에게 묻고, 없으면 앱을 끝낸다.
fn quit(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || {
        if !app.webview_windows().values().any(|page| holds(page, true)) {
            app.exit(0);
        }
    });
}

/// 사용자가 저장하지 않고 나가겠다고 답했다. 끝내는 중이었으면 남은 창에도 이어서 묻는다.
#[tauri::command]
pub fn leave(app: AppHandle, window: WebviewWindow, quit: bool) -> tauri::Result<()> {
    window.destroy()?;
    if quit {
        self::quit(&app);
    }
    Ok(())
}

/// 화면이 저장하지 않은 내용이 있다며 `mingle:leave` 이벤트를 멈췄는지. 그러면 창을 앞에 내놓아 화면의 확인 창이 보이게 한다.
/// 답이 없는 화면 때문에 앱을 끝내지 못하는 일이 없도록 2초만 기다린다. 창 메시지를 처리하는 스레드에서 부르면 안 된다.
pub fn holds(page: &WebviewWindow, quit: bool) -> bool {
    let (answer, answered) = mpsc::channel();
    let ask = format!("dispatchEvent(new CustomEvent('mingle:leave', {{ cancelable: true, detail: {quit} }}))");
    let sent = page.eval_with_callback(ask, move |result| {
        let _ = answer.send(result == "false");
    });
    let held = sent.is_ok() && answered.recv_timeout(Duration::from_secs(2)).unwrap_or(false);
    if held {
        window::show(page);
    }
    held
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
